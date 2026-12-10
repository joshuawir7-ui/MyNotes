import { Capacitor } from "@capacitor/core"
import { Note, Goal, WidgetSync, useStore, computeNetBalance, getLocalDateString } from "@/lib/store"
import { getLocalImageSrc } from "@/lib/image-utils"
import { getBlobFromIndexedDB } from "@/lib/blob-storage"
import { shareNoteAsFile, shareGoalAsFile } from "@/lib/share-package"

export type WhatsAppShareFormat = "jpg" | "mynotes"

const WA_FORMAT_KEY = "mynotes_whatsapp_share_format"

export function getWhatsAppShareFormat(): WhatsAppShareFormat {
    if (typeof window === "undefined") return "jpg"
    try {
        const val = localStorage.getItem(WA_FORMAT_KEY)
        return val === "mynotes" ? "mynotes" : "jpg"
    } catch {
        return "jpg"
    }
}

export function setWhatsAppShareFormat(format: WhatsAppShareFormat): void {
    if (typeof window === "undefined") return
    try {
        localStorage.setItem(WA_FORMAT_KEY, format)
        window.dispatchEvent(new CustomEvent("mynotes:wa-format-changed", { detail: format }))
    } catch {}
}

/** Crisp Full HD portrait canvas dimensions */
const PAGE_W = 1080
const PAGE_H = 1920
const PAD_X = 64
const CONTENT_W = PAGE_W - PAD_X * 2
const TOP_MARGIN = 72
const BOTTOM_FOOTER_H = 86
const MAX_Y = PAGE_H - BOTTOM_FOOTER_H

interface ThemePalette {
    bg: string
    card: string
    text: string
    muted: string
    border: string
    accent: string
    green: string
}

function getPalette(isDark: boolean): ThemePalette {
    return isDark
        ? {
              bg: "#121214",
              card: "#1C1C20",
              text: "#FAFAFA",
              muted: "#A1A1AA",
              border: "#2E2E36",
              accent: "#FFFFFF",
              green: "#10B981",
          }
        : {
              bg: "#FFFFFF",
              card: "#F4F4F5",
              text: "#18181B",
              muted: "#71717A",
              border: "#E4E4E7",
              accent: "#18181B",
              green: "#059669",
          }
}

function slugify(name: string, fallback: string): string {
    const clean = (name || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-zA-Z0-9_-]+/g, "_")
        .replace(/^_+|_+$/g, "")
        .slice(0, 40)
    return clean || fallback
}

async function resolveImageElement(rawSrc: string | undefined): Promise<HTMLImageElement | null> {
    if (!rawSrc) return null
    let url = rawSrc
    try {
        if (rawSrc.startsWith("indexeddb://")) {
            const key = rawSrc.slice("indexeddb://".length)
            const blob = await getBlobFromIndexedDB(key)
            if (typeof blob === "string") url = blob
            else if (blob) url = URL.createObjectURL(blob)
            else return null
        } else if (!rawSrc.startsWith("data:") && !rawSrc.startsWith("http://") && !rawSrc.startsWith("https://") && !rawSrc.startsWith("blob:")) {
            const local = getLocalImageSrc(rawSrc)
            if (local) url = local
        }

        return await new Promise<HTMLImageElement | null>((resolve) => {
            const img = new Image()
            img.crossOrigin = "anonymous"
            img.onload = () => resolve(img)
            img.onerror = () => resolve(null)
            img.src = url
        })
    } catch {
        return null
    }
}

class PaginatedCanvas {
    pages: HTMLCanvasElement[] = []
    ctx!: CanvasRenderingContext2D
    y = TOP_MARGIN
    palette: ThemePalette

    constructor(palette: ThemePalette) {
        this.palette = palette
        this.newPage()
    }

    newPage() {
        const canvas = document.createElement("canvas")
        canvas.width = PAGE_W
        canvas.height = PAGE_H
        const ctx = canvas.getContext("2d")!
        ctx.fillStyle = this.palette.bg
        ctx.fillRect(0, 0, PAGE_W, PAGE_H)
        this.pages.push(canvas)
        this.ctx = ctx
        this.y = TOP_MARGIN
    }

    ensureSpace(neededH: number) {
        if (this.y + neededH > MAX_Y && this.y > TOP_MARGIN + 20) {
            this.newPage()
        }
    }

    wrapLines(text: string, font: string, maxW: number): string[] {
        this.ctx.font = font
        const paragraphs = (text || "").split(/\r?\n/)
        const lines: string[] = []
        for (const p of paragraphs) {
            const words = p.split(/\s+/).filter(Boolean)
            if (words.length === 0) {
                lines.push("")
                continue
            }
            let current = ""
            for (const w of words) {
                const candidate = current ? `${current} ${w}` : w
                if (this.ctx.measureText(candidate).width <= maxW) {
                    current = candidate
                } else {
                    if (current) lines.push(current)
                    current = w
                }
            }
            if (current) lines.push(current)
        }
        return lines
    }

    drawTextBlock(text: string, opts: { font?: string; color?: string; lineHeight?: number; maxW?: number; x?: number } = {}) {
        const font = opts.font || "400 30px system-ui, -apple-system, sans-serif"
        const color = opts.color || this.palette.text
        const lineHeight = opts.lineHeight || 44
        const maxW = opts.maxW || CONTENT_W
        const x = opts.x ?? PAD_X

        const lines = this.wrapLines(text, font, maxW)
        this.ctx.font = font
        this.ctx.fillStyle = color
        for (const line of lines) {
            this.ensureSpace(lineHeight)
            if (line) {
                this.ctx.fillText(line, x, this.y + lineHeight * 0.78)
            }
            this.y += lineHeight
        }
    }

    drawRoundRect(x: number, y: number, w: number, h: number, r: number, fill?: string, stroke?: string) {
        const ctx = this.ctx
        ctx.beginPath()
        ctx.roundRect(x, y, w, h, r)
        if (fill) {
            ctx.fillStyle = fill
            ctx.fill()
        }
        if (stroke) {
            ctx.strokeStyle = stroke
            ctx.lineWidth = 2
            ctx.stroke()
        }
    }

    drawTextFit(text: string, x: number, y: number, maxW: number, font: string, color: string) {
        this.ctx.font = font
        this.ctx.fillStyle = color
        let out = text || ""
        if (this.ctx.measureText(out).width > maxW) {
            while (out.length > 1 && this.ctx.measureText(out + "…").width > maxW) {
                out = out.slice(0, -1)
            }
            out = out + "…"
        }
        this.ctx.fillText(out, x, y)
    }

    drawImageBlock(img: HTMLImageElement, maxW = CONTENT_W, maxH = 980) {
        if (!img.width || !img.height || (img.width <= 24 && img.height <= 24)) return
        const ratio = Math.min(maxW / img.width, maxH / img.height, 1.4)
        const drawW = Math.round(img.width * ratio)
        const drawH = Math.round(img.height * ratio)
        this.ensureSpace(drawH + 20)
        const drawX = PAD_X + Math.round((CONTENT_W - drawW) / 2)

        this.ctx.save()
        this.ctx.beginPath()
        this.ctx.roundRect(drawX, this.y, drawW, drawH, 20)
        this.ctx.clip()
        this.ctx.drawImage(img, drawX, this.y, drawW, drawH)
        this.ctx.restore()
        this.y += drawH + 24
    }

    finalizeJpgs(): string[] {
        const total = this.pages.length
        return this.pages.map((canvas, idx) => {
            const ctx = canvas.getContext("2d")!
            // If single page and lots of empty space below, crop height cleanly (min 720px for 1280x720+ legibility, up to 1920px)
            let finalCanvas = canvas
            if (total === 1 && this.y + 110 < PAGE_H) {
                const croppedH = Math.max(720, Math.min(PAGE_H, this.y + 100))
                const c2 = document.createElement("canvas")
                c2.width = PAGE_W
                c2.height = croppedH
                const ctx2 = c2.getContext("2d")!
                ctx2.fillStyle = this.palette.bg
                ctx2.fillRect(0, 0, PAGE_W, croppedH)
                ctx2.drawImage(canvas, 0, 0, PAGE_W, croppedH - 70, 0, 0, PAGE_W, croppedH - 70)
                finalCanvas = c2
            }

            const fctx = finalCanvas.getContext("2d")!
            const fy = finalCanvas.height - 36
            fctx.strokeStyle = this.palette.border
            fctx.lineWidth = 1.5
            fctx.beginPath()
            fctx.moveTo(PAD_X, fy - 28)
            fctx.lineTo(PAGE_W - PAD_X, fy - 28)
            fctx.stroke()

            fctx.font = "700 22px system-ui, -apple-system, sans-serif"
            fctx.fillStyle = this.palette.muted
            fctx.fillText("MyNotes", PAD_X, fy)

            if (total > 1) {
                const label = `${idx + 1} / ${total}`
                const tw = fctx.measureText(label).width
                fctx.fillText(label, PAGE_W - PAD_X - tw, fy)
            }

            return finalCanvas.toDataURL("image/jpeg", 0.92)
        })
    }
}

function stripHtmlBasic(html: string): string {
    return (html || "")
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/<\/(p|div|li|h[1-6])>/gi, "\n")
        .replace(/<[^>]+>/g, "")
        .replace(/&nbsp;/g, " ")
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .trim()
}

export async function renderNoteToJpgPages(note: Note, isDark: boolean): Promise<string[]> {
    const palette = getPalette(isDark)
    const doc = new PaginatedCanvas(palette)

    // Header
    doc.drawTextBlock("NOTA", { font: "800 22px system-ui, sans-serif", color: palette.muted, lineHeight: 30 })
    doc.drawTextBlock(note.title || "Sin título", { font: "800 44px system-ui, sans-serif", color: palette.text, lineHeight: 56 })
    doc.y += 10
    doc.ctx.strokeStyle = palette.border
    doc.ctx.lineWidth = 2
    doc.ctx.beginPath()
    doc.ctx.moveTo(PAD_X, doc.y)
    doc.ctx.lineTo(PAGE_W - PAD_X, doc.y)
    doc.ctx.stroke()
    doc.y += 28

    for (const block of note.blocks || []) {
        if (block.type === "text") {
            const html = typeof block.content === "string" ? block.content : ""
            if (typeof DOMParser !== "undefined") {
                const parsed = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html")
                const root = parsed.body.firstElementChild as HTMLElement | null
                let textBuf = ""
                const flushText = () => {
                    const clean = textBuf.replace(/\u00A0/g, " ").replace(/\n{3,}/g, "\n\n").trim()
                    textBuf = ""
                    if (clean) {
                        doc.drawTextBlock(clean, { font: "400 30px system-ui, sans-serif", lineHeight: 44 })
                        doc.y += 10
                    }
                }

                const walk = async (node: Node) => {
                    if (node.nodeType === Node.TEXT_NODE) {
                        textBuf += node.textContent || ""
                        return
                    }
                    if (node.nodeType !== Node.ELEMENT_NODE) return
                    const el = node as HTMLElement
                    const tag = el.tagName.toLowerCase()

                    if (tag === "br") {
                        textBuf += "\n"
                        return
                    }
                    if (el.hasAttribute("data-link-preview")) {
                        flushText()
                        const cardTitle = el.getAttribute("data-title") || el.querySelector("[data-lp-title]")?.textContent || "Enlace"
                        const cardDomain = el.getAttribute("data-domain") || el.getAttribute("data-url") || ""
                        doc.ensureSpace(108)
                        doc.drawRoundRect(PAD_X, doc.y, CONTENT_W, 92, 16, palette.card, palette.border)
                        doc.drawTextFit(cardTitle, PAD_X + 24, doc.y + 40, CONTENT_W - 48, "700 26px system-ui, sans-serif", palette.text)
                        doc.drawTextFit(`🔗 ${cardDomain}`, PAD_X + 24, doc.y + 72, CONTENT_W - 48, "500 21px system-ui, sans-serif", palette.muted)
                        doc.y += 110
                        return
                    }
                    if (el.hasAttribute("data-inline-file") || el.hasAttribute("data-file-card")) {
                        flushText()
                        const fName = el.getAttribute("data-file-name") || el.querySelector("[data-file-title]")?.textContent || "Archivo adjunto"
                        doc.ensureSpace(84)
                        doc.drawRoundRect(PAD_X, doc.y, CONTENT_W, 68, 14, palette.card, palette.border)
                        doc.drawTextFit(`📎  ${fName}`, PAD_X + 22, doc.y + 43, CONTENT_W - 44, "600 25px system-ui, sans-serif", palette.text)
                        doc.y += 84
                        return
                    }
                    if (el.hasAttribute("data-inline-audio")) {
                        flushText()
                        const dur = Number(el.getAttribute("data-audio-duration") || "0")
                        const mm = Math.floor(dur / 60)
                        const ss = Math.floor(dur % 60)
                        const durLabel = dur > 0 ? ` (${mm}:${ss < 10 ? "0" : ""}${ss})` : ""
                        doc.ensureSpace(84)
                        doc.drawRoundRect(PAD_X, doc.y, CONTENT_W, 68, 14, palette.card, palette.border)
                        doc.drawTextFit(`🎙  Nota de voz${durLabel}`, PAD_X + 22, doc.y + 43, CONTENT_W - 44, "600 25px system-ui, sans-serif", palette.text)
                        doc.y += 84
                        return
                    }
                    if (tag === "img") {
                        flushText()
                        const localUri = el.getAttribute("data-local-uri") || ""
                        const srcAttr = el.getAttribute("src") || ""
                        const imgSrc = (localUri && !localUri.startsWith("indexeddb://") ? localUri : srcAttr) || ""
                        if (imgSrc && !imgSrc.includes("/icons/")) {
                            const loaded = await resolveImageElement(imgSrc)
                            if (loaded) doc.drawImageBlock(loaded)
                        }
                        return
                    }

                    const isBlockTag = tag === "p" || tag === "div" || tag === "li" || /^h[1-6]$/.test(tag)
                    for (const child of Array.from(node.childNodes)) {
                        await walk(child)
                    }
                    if (isBlockTag && textBuf && !textBuf.endsWith("\n")) {
                        textBuf += "\n"
                    }
                }

                if (root) {
                    await walk(root)
                    flushText()
                }
            } else {
                const plain = stripHtmlBasic(html)
                if (plain) {
                    doc.drawTextBlock(plain, { font: "400 30px system-ui, sans-serif", lineHeight: 44 })
                    doc.y += 12
                }
            }
        } else if (block.type === "audio") {
            const dur = Number(block.content?.duration || 0)
            const mm = Math.floor(dur / 60)
            const ss = Math.floor(dur % 60)
            const durLabel = dur > 0 ? ` (${mm}:${ss < 10 ? "0" : ""}${ss})` : ""
            doc.ensureSpace(84)
            doc.drawRoundRect(PAD_X, doc.y, CONTENT_W, 68, 14, palette.card, palette.border)
            doc.drawTextFit(`🎙  Nota de voz${durLabel}`, PAD_X + 22, doc.y + 43, CONTENT_W - 44, "600 25px system-ui, sans-serif", palette.text)
            doc.y += 84
        } else if (block.type === "task-list") {
            const items = Array.isArray(block.content) ? block.content : (block.content?.items || [])
            for (const item of items) {
                const prefix = item.checked ? "☑  " : "☐  "
                doc.drawTextBlock(`${prefix}${item.text || ""}`, {
                    font: "500 29px system-ui, sans-serif",
                    color: item.checked ? palette.muted : palette.text,
                    lineHeight: 42,
                })
            }
            doc.y += 12
        } else if (block.type === "image" || block.type === "drawing") {
            const src = typeof block.content === "string" ? block.content : ""
            const loaded = await resolveImageElement(src)
            if (loaded) doc.drawImageBlock(loaded)
        } else if (block.type === "file") {
            const fileName = block.content?.name || "Archivo adjunto"
            doc.ensureSpace(80)
            doc.drawRoundRect(PAD_X, doc.y, CONTENT_W, 64, 14, palette.card, palette.border)
            doc.ctx.font = "600 26px system-ui, sans-serif"
            doc.ctx.fillStyle = palette.text
            doc.ctx.fillText(`📎  ${fileName}`, PAD_X + 20, doc.y + 41)
            doc.y += 80
        } else if (block.type === "separator") {
            doc.ensureSpace(32)
            doc.ctx.strokeStyle = palette.border
            doc.ctx.lineWidth = 2
            doc.ctx.beginPath()
            doc.ctx.moveTo(PAD_X, doc.y + 12)
            doc.ctx.lineTo(PAGE_W - PAD_X, doc.y + 12)
            doc.ctx.stroke()
            doc.y += 32
        }
    }

    return doc.finalizeJpgs()
}

export async function renderGoalToJpgPages(goal: Goal, isDark: boolean, currency = "$"): Promise<string[]> {
    const palette = getPalette(isDark)
    const doc = new PaginatedCanvas(palette)

    doc.drawTextBlock("META", { font: "800 22px system-ui, sans-serif", color: palette.muted, lineHeight: 30 })
    doc.drawTextBlock(goal.title || "Meta", { font: "800 44px system-ui, sans-serif", color: palette.text, lineHeight: 56 })
    if (goal.description) {
        doc.drawTextBlock(goal.description, { font: "400 28px system-ui, sans-serif", color: palette.muted, lineHeight: 40 })
    }
    if (goal.targetDate) {
        doc.y += 6
        doc.drawTextBlock(`Fecha objetivo: ${goal.targetDate}`, { font: "700 24px system-ui, sans-serif", color: palette.muted, lineHeight: 34 })
    }

    // Progress bar
    doc.y += 14
    doc.ensureSpace(70)
    const pct = Math.max(0, Math.min(100, Math.round(goal.progress || 0)))
    doc.ctx.font = "700 26px system-ui, sans-serif"
    doc.ctx.fillStyle = palette.text
    doc.ctx.fillText(`Progreso: ${pct}%`, PAD_X, doc.y + 24)
    doc.y += 36
    doc.drawRoundRect(PAD_X, doc.y, CONTENT_W, 18, 9, palette.card)
    if (pct > 0) {
        doc.drawRoundRect(PAD_X, doc.y, Math.max(18, Math.round((CONTENT_W * pct) / 100)), 18, 9, palette.accent)
    }
    doc.y += 42

    // Calendar grid if calendar goal
    const isCalendar = goal.type === "calendar" || Boolean(goal.unit && /d[ií]as|days|天/i.test(goal.unit))
    if (isCalendar) {
        const totalDays = Math.max(1, Math.min(365, Number(goal.totalDays || goal.targetValue || 30)))
        const completedSet = new Set(Array.isArray(goal.completedDates) ? goal.completedDates : [])
        const todayStr = getLocalDateString()
        const startBase = goal.createdAt ? goal.createdAt.slice(0, 10) : todayStr
        const [sy, sm, sd] = startBase.split("-").map(Number)
        const startDate = new Date(sy || new Date().getFullYear(), (sm || 1) - 1, sd || 1)

        doc.drawTextBlock(`Calendario Diario · ${completedSet.size} / ${totalDays} días`, {
            font: "800 26px system-ui, sans-serif",
            color: palette.text,
            lineHeight: 38,
        })
        doc.y += 8

        const cols = 6
        const gap = 14
        const cellW = Math.floor((CONTENT_W - gap * (cols - 1)) / cols)
        const cellH = 84

        for (let i = 0; i < totalDays; i++) {
            const col = i % cols
            if (col === 0) doc.ensureSpace(cellH + gap)
            const d = new Date(startDate)
            d.setDate(startDate.getDate() + i)
            const ds = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
            const done = completedSet.has(ds)
            const cx = PAD_X + col * (cellW + gap)
            const cy = doc.y
            doc.drawRoundRect(cx, cy, cellW, cellH, 14, done ? "rgba(16,185,129,0.16)" : palette.card, done ? palette.green : palette.border)
            doc.ctx.font = "700 20px system-ui, sans-serif"
            doc.ctx.fillStyle = done ? palette.green : palette.muted
            doc.ctx.fillText(`Día ${i + 1}`, cx + 14, cy + 34)
            doc.ctx.font = "800 26px system-ui, sans-serif"
            doc.ctx.fillText(done ? "✓" : "·", cx + 14, cy + 68)

            if (col === cols - 1 || i === totalDays - 1) {
                doc.y += cellH + gap
            }
        }
    } else if (goal.type === "checklist" && Array.isArray(goal.objectives) && goal.objectives.length > 0) {
        doc.drawTextBlock("Objetivos", { font: "800 26px system-ui, sans-serif", color: palette.text, lineHeight: 38 })
        for (const obj of goal.objectives) {
            doc.drawTextBlock(`${obj.completed ? "☑" : "☐"}  ${obj.title}`, {
                font: "500 28px system-ui, sans-serif",
                color: obj.completed ? palette.muted : palette.text,
                lineHeight: 42,
            })
        }
        doc.y += 14
    } else if (goal.targetValue && goal.targetValue > 0) {
        const saved = goal.syncWithBalance ? computeNetBalance(useStore.getState().transactions || []) : (goal.currentValue || 0)
        doc.drawTextBlock(`Presupuesto: ${currency} ${saved} / ${goal.targetValue}`, {
            font: "700 28px system-ui, sans-serif",
            color: palette.text,
            lineHeight: 42,
        })
    }

    for (const photo of (goal.photos || []).slice(0, 3)) {
        const loaded = await resolveImageElement(photo)
        if (loaded) doc.drawImageBlock(loaded, CONTENT_W, 760)
    }

    return doc.finalizeJpgs()
}

async function dispatchJpgPagesToWhatsApp(jpgDataUrls: string[], baseName: string, titleText: string) {
    const slug = slugify(baseName, "mynotes")
    if (Capacitor.isNativePlatform()) {
        await (WidgetSync as any).shareToWhatsApp({
            files: jpgDataUrls.map((dataUrl, i) => ({
                base64: dataUrl,
                fileName: jpgDataUrls.length > 1 ? `${slug}_${i + 1}.jpg` : `${slug}.jpg`,
            })),
            mimeType: "image/jpeg",
            text: "",
        })
        return
    }

    // Web / PC
    const files: File[] = await Promise.all(
        jpgDataUrls.map(async (dataUrl, i) => {
            const res = await fetch(dataUrl)
            const blob = await res.blob()
            const fname = jpgDataUrls.length > 1 ? `${slug}_${i + 1}.jpg` : `${slug}.jpg`
            return new File([blob], fname, { type: "image/jpeg" })
        })
    )

    if (typeof navigator !== "undefined" && navigator.canShare && navigator.canShare({ files })) {
        try {
            await navigator.share({ files, title: titleText })
            return
        } catch (err: any) {
            if (err?.name === "AbortError") return
        }
    }

    // Desktop browser fallback: copy first image to clipboard + download JPG(s) + open WhatsApp Web
    try {
        if (navigator.clipboard && typeof ClipboardItem !== "undefined") {
            const c = document.createElement("canvas")
            const img = await resolveImageElement(jpgDataUrls[0])
            if (img) {
                c.width = img.width
                c.height = img.height
                c.getContext("2d")!.drawImage(img, 0, 0)
                const pngBlob = await new Promise<Blob | null>((res) => c.toBlob(res, "image/png"))
                if (pngBlob) {
                    await navigator.clipboard.write([new ClipboardItem({ "image/png": pngBlob })])
                }
            }
        }
    } catch {}

    files.forEach((f) => {
        const a = document.createElement("a")
        a.href = URL.createObjectURL(f)
        a.download = f.name
        a.click()
        setTimeout(() => URL.revokeObjectURL(a.href), 5000)
    })

    window.open("https://web.whatsapp.com/", "_blank", "noopener,noreferrer")
    useStore.getState().showToast("Imagen JPG lista/copiada — pégala o adjúntala en WhatsApp Web", "info")
}

export async function shareNoteToWhatsApp(note: Note, isDark: boolean): Promise<void> {
    const format = getWhatsAppShareFormat()
    if (format === "mynotes") {
        await shareNoteAsFile(note, useStore.getState().language || "es")
        return
    }
    const pages = await renderNoteToJpgPages(note, isDark)
    await dispatchJpgPagesToWhatsApp(pages, note.title || "nota", note.title || "Nota")
}

export async function shareGoalToWhatsApp(goal: Goal, isDark: boolean, currency = "$"): Promise<void> {
    const format = getWhatsAppShareFormat()
    if (format === "mynotes") {
        await shareGoalAsFile(goal, useStore.getState().language || "es")
        return
    }
    const pages = await renderGoalToJpgPages(goal, isDark, currency)
    await dispatchJpgPagesToWhatsApp(pages, goal.title || "meta", goal.title || "Meta")
}
