import { Capacitor } from "@capacitor/core"
import { Filesystem, Directory, Encoding } from "@capacitor/filesystem"
import { Share } from "@capacitor/share"
import { NoteBlock as Block, Goal, GoalObjective, GoalReport, useStore } from "@/lib/store"
import { getBlobFromIndexedDB } from "@/lib/blob-storage"
import { getLocalImageSrc } from "@/lib/image-utils"
import { pick } from "@/lib/i18n-inline"

export interface SharedNotePayload {
    format: "mynotes-share-v1"
    kind: "note"
    exportedAt: number
    note: {
        title: string
        blocks: Block[]
        tags?: string[]
    }
}

export interface SharedGoalPayload {
    format: "mynotes-share-v1"
    kind: "goal"
    exportedAt: number
    goal: {
        title: string
        description: string
        type?: Goal["type"]
        targetDate: string
        photos?: string[]
        objectives?: GoalObjective[]
        targetValue?: number
        currentValue?: number
        startValue?: number
        unit?: string
        reports?: GoalReport[]
    }
}

export type SharedPayload = SharedNotePayload | SharedGoalPayload

function slugify(name: string, fallback: string): string {
    const clean = (name || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-zA-Z0-9_-]+/g, "_")
        .replace(/^_+|_+$/g, "")
        .slice(0, 40)
    return clean || fallback
}

function blobToDataUrl(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onloadend = () => resolve(String(reader.result || ""))
        reader.onerror = () => reject(reader.error)
        reader.readAsDataURL(blob)
    })
}

async function resolvePortableImageSrc(src: string | undefined): Promise<string | undefined> {
    if (!src) return src
    if (src.startsWith("data:") || src.startsWith("http://") || src.startsWith("https://")) {
        return src
    }
    try {
        if (src.startsWith("indexeddb://")) {
            const key = src.slice("indexeddb://".length)
            const blob = await getBlobFromIndexedDB(key)
            if (typeof blob === "string") return blob
            if (blob) return await blobToDataUrl(blob)
        }
        const resolved = getLocalImageSrc(src)
        if (resolved) {
            const res = await fetch(resolved)
            if (res.ok) {
                const blob = await res.blob()
                return await blobToDataUrl(blob)
            }
        }
    } catch {
        // Fallback to original src if conversion fails
    }
    return src
}

type ShareItem = {
    fileName: string
    mimeType: string
    data: string
    isBase64: boolean
}

function base64ToBlob(data: string, mimeType: string): Blob {
    const bin = atob(data)
    const arr = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i)
    return new Blob([arr], { type: mimeType })
}

async function shareFilesNativeOrWeb(items: ShareItem[], shareTitle: string) {
    if (items.length === 0) return

    if (Capacitor.isNativePlatform()) {
        const uris: string[] = []
        for (const item of items) {
            const res = await Filesystem.writeFile({
                path: item.fileName,
                data: item.data,
                directory: Directory.Cache,
                ...(item.isBase64 ? {} : { encoding: Encoding.UTF8 }),
            })
            uris.push(res.uri)
        }
        await Share.share({
            title: shareTitle,
            files: uris,
        })
        return
    }

    const files = items.map((item) => {
        const blob = item.isBase64 ? base64ToBlob(item.data, item.mimeType) : new Blob([item.data], { type: item.mimeType })
        return new File([blob], item.fileName, { type: item.mimeType })
    })

    if (typeof navigator !== "undefined" && navigator.canShare?.({ files })) {
        await navigator.share({ title: shareTitle, files })
        return
    }

    for (const file of files) {
        const url = URL.createObjectURL(file)
        const a = document.createElement("a")
        a.href = url
        a.download = file.name
        document.body.appendChild(a)
        a.click()
        a.remove()
        setTimeout(() => URL.revokeObjectURL(url), 1000)
    }
}

export async function shareGoalAsFile(goal: Goal, language: string) {
    const portablePhotos = (
        await Promise.all((goal.photos || []).map((p) => resolvePortableImageSrc(p)))
    ).filter((p): p is string => Boolean(p))

    const portableObjectives = goal.objectives
        ? await Promise.all(
              goal.objectives.map(async (s) => ({
                  ...s,
                  image: s.image ? await resolvePortableImageSrc(s.image) : undefined,
              }))
          )
        : undefined

    const payload: SharedGoalPayload = {
        format: "mynotes-share-v1",
        kind: "goal",
        exportedAt: Date.now(),
        goal: {
            title: goal.title,
            description: goal.description || "",
            type: goal.type,
            targetDate: goal.targetDate || "",
            photos: portablePhotos,
            objectives: portableObjectives,
            targetValue: goal.targetValue,
            currentValue: goal.currentValue,
            startValue: goal.startValue,
            unit: goal.unit,
            reports: goal.reports?.map((l) => ({ ...l })),
        },
    }
    const fileName = `${slugify(goal.title, "meta")}.mynotes`
    const title = pick(language, {
        es: `Meta: ${goal.title}`,
        en: `Goal: ${goal.title}`,
        zh: `目标：${goal.title}`,
    })
    await shareFilesNativeOrWeb(
        [{ fileName, mimeType: "application/vnd.mynotes", data: JSON.stringify(payload, null, 2), isBase64: false }],
        title
    )
}

export async function shareNoteAsFile(
    note: { title: string; blocks: Block[]; tags?: string[] },
    language: string
) {
    const portableBlocks = await Promise.all(
        (note.blocks || []).map(async (b) => {
            if ((b.type === "image" || b.type === "drawing") && typeof b.content === "string") {
                const portable = await resolvePortableImageSrc(b.content)
                return { ...b, content: portable || b.content }
            }
            return { ...b }
        })
    )

    const payload: SharedNotePayload = {
        format: "mynotes-share-v1",
        kind: "note",
        exportedAt: Date.now(),
        note: {
            title: note.title || "",
            blocks: portableBlocks,
            tags: note.tags ? [...note.tags] : [],
        },
    }
    const fileName = `${slugify(note.title, "nota")}.mynotes`
    const title = pick(language, {
        es: `Nota: ${note.title || "Sin título"}`,
        en: `Note: ${note.title || "Untitled"}`,
        zh: `笔记：${note.title || "无标题"}`,
    })
    await shareFilesNativeOrWeb(
        [{ fileName, mimeType: "application/vnd.mynotes", data: JSON.stringify(payload, null, 2), isBase64: false }],
        title
    )
}

function stripHtml(html: string): string {
    if (!html) return ""
    const div = document.createElement("div")
    div.innerHTML = html.replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li|h[1-6])>/gi, "\n")
    return (div.textContent || div.innerText || "").replace(/\n{3,}/g, "\n\n").trim()
}

function wrapTextLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
    const out: string[] = []
    for (const para of text.split(/\r?\n/)) {
        if (!para.trim()) {
            out.push("")
            continue
        }
        const words = para.split(/\s+/)
        let line = ""
        for (const w of words) {
            const test = line ? `${line} ${w}` : w
            if (ctx.measureText(test).width > maxWidth && line) {
                out.push(line)
                line = w
            } else {
                line = test
            }
        }
        if (line) out.push(line)
    }
    return out
}

function loadHtmlImage(src: string): Promise<HTMLImageElement | null> {
    return new Promise((resolve) => {
        const img = new Image()
        img.crossOrigin = "anonymous"
        img.onload = () => resolve(img)
        img.onerror = () => resolve(null)
        img.src = src
    })
}

export async function shareNoteAsJpg(
    note: { title: string; blocks: Block[] },
    language: string
) {
    const width = 1080
    const padX = 72
    const maxW = width - padX * 2
    const MAX_PAGE_HEIGHT = 1750
    const FOOTER_H = 72

    const measureCanvas = document.createElement("canvas")
    const mCtx = measureCanvas.getContext("2d")
    if (!mCtx) throw new Error("Canvas 2D unavailable")

    const titleText = (note.title || pick(language, { es: "Nota sin título", en: "Untitled Note", zh: "无标题笔记" })).trim()
    mCtx.font = "bold 48px system-ui, -apple-system, sans-serif"
    const titleLines = wrapTextLines(mCtx, titleText, maxW)

    type RenderLine =
        | { text: string; kind: "text" | "task-done" | "task"; h: number }
        | { kind: "sep" | "gap"; h: number }
        | { kind: "image"; img: HTMLImageElement; drawW: number; drawH: number; h: number }

    const bodyItems: RenderLine[] = []
    const lineHeight = 44
    mCtx.font = "400 30px system-ui, -apple-system, sans-serif"

    for (const b of note.blocks || []) {
        if (b.type === "text") {
            const plain = stripHtml(String(b.content || ""))
            if (plain) {
                for (const l of wrapTextLines(mCtx, plain, maxW)) {
                    bodyItems.push({ text: l, kind: "text", h: lineHeight })
                }
                bodyItems.push({ kind: "gap", h: 20 })
            }
        } else if (b.type === "task-list") {
            const listItems = Array.isArray(b.content)
                ? b.content
                : Array.isArray(b.content?.items)
                    ? b.content.items
                    : []
            if (b.content?.title) {
                bodyItems.push({ text: stripHtml(String(b.content.title)), kind: "text", h: lineHeight })
            }
            for (const it of listItems) {
                const cleanItem = stripHtml(String(it.text || ""))
                const wrapped = wrapTextLines(mCtx, cleanItem, maxW - 44)
                if (wrapped.length === 0) {
                    bodyItems.push({ text: it.checked ? "☑" : "☐", kind: it.checked ? "task-done" : "task", h: lineHeight })
                } else {
                    wrapped.forEach((l, idx) => {
                        bodyItems.push({
                            text: idx === 0 ? `${it.checked ? "☑" : "☐"}  ${l}` : `     ${l}`,
                            kind: it.checked ? "task-done" : "task",
                            h: lineHeight,
                        })
                    })
                }
            }
            bodyItems.push({ kind: "gap", h: 20 })
        } else if (b.type === "table") {
            const rows = Array.isArray(b.content)
                ? b.content
                : Array.isArray(b.content?.rows)
                    ? b.content.rows
                    : []
            for (const row of rows) {
                if (Array.isArray(row)) {
                    const rowStr = row.map((c: any) => String(c ?? "")).join("  |  ")
                    for (const l of wrapTextLines(mCtx, rowStr, maxW)) {
                        bodyItems.push({ text: l, kind: "text", h: lineHeight })
                    }
                }
            }
            bodyItems.push({ kind: "gap", h: 20 })
        } else if (b.type === "separator") {
            bodyItems.push({ kind: "sep", h: 28 })
        } else if ((b.type === "image" || b.type === "drawing") && typeof b.content === "string") {
            const portable = await resolvePortableImageSrc(b.content)
            const img = portable ? await loadHtmlImage(portable) : null
            if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
                const maxImgH = 900
                const scale = Math.min(maxW / img.naturalWidth, maxImgH / img.naturalHeight, 1)
                const drawW = Math.round(img.naturalWidth * scale)
                const drawH = Math.round(img.naturalHeight * scale)
                bodyItems.push({ kind: "image", img, drawW, drawH, h: drawH + 24 })
            } else {
                bodyItems.push({ text: "[Imagen adjunta]", kind: "text", h: lineHeight })
            }
        } else if (b.type === "file") {
            const fname = b.content?.name || b.content?.fileName || "adjunto"
            bodyItems.push({ text: `[Archivo: ${fname}]`, kind: "text", h: lineHeight })
        }
    }

    // Dividir en páginas sin cortar líneas ni imágenes por la mitad para mantener máxima nitidez
    const firstPageHeaderH = 96 + titleLines.length * 60 + 12 + 52
    const nextPageHeaderH = 92
    const pages: RenderLine[][] = [[]]
    let curY = firstPageHeaderH

    for (const item of bodyItems) {
        const currentPage = pages[pages.length - 1]
        if (currentPage.length === 0 && item.kind === "gap") continue

        if (curY + item.h + FOOTER_H > MAX_PAGE_HEIGHT && currentPage.length > 0) {
            pages.push([])
            curY = nextPageHeaderH
            if (item.kind === "gap") continue
        }
        pages[pages.length - 1].push(item)
        curY += item.h
    }

    const totalPages = pages.length
    const baseSlug = slugify(note.title, "nota")
    const shareItems: ShareItem[] = []

    for (let pageIdx = 0; pageIdx < totalPages; pageIdx++) {
        const items = pages[pageIdx]
        const isFirst = pageIdx === 0
        const headerH = isFirst ? firstPageHeaderH : nextPageHeaderH
        const contentH = items.reduce((acc, it) => acc + it.h, 0)
        const height = Math.max(420, Math.min(MAX_PAGE_HEIGHT, headerH + contentH + FOOTER_H))

        const canvas = document.createElement("canvas")
        canvas.width = width
        canvas.height = height
        const ctx = canvas.getContext("2d")
        if (!ctx) throw new Error("Canvas 2D unavailable")

        ctx.fillStyle = "#ffffff"
        ctx.fillRect(0, 0, width, height)

        ctx.fillStyle = "#18181b"
        ctx.fillRect(0, 0, width, 14)

        let y = 96
        if (isFirst) {
            ctx.fillStyle = "#09090b"
            ctx.font = "bold 48px system-ui, -apple-system, sans-serif"
            for (const tl of titleLines) {
                ctx.fillText(tl, padX, y)
                y += 60
            }
            y += 12
            ctx.strokeStyle = "#e4e4e7"
            ctx.lineWidth = 2
            ctx.beginPath()
            ctx.moveTo(padX, y)
            ctx.lineTo(width - padX, y)
            ctx.stroke()
            y += 52
        } else {
            ctx.fillStyle = "#71717a"
            ctx.font = "600 24px system-ui, -apple-system, sans-serif"
            ctx.fillText(`${titleText} (${pageIdx + 1}/${totalPages})`, padX, 64)
            y = nextPageHeaderH
        }

        ctx.font = "400 30px system-ui, -apple-system, sans-serif"
        for (const item of items) {
            if (item.kind === "gap") {
                y += item.h
                continue
            }
            if (item.kind === "sep") {
                ctx.strokeStyle = "#e4e4e7"
                ctx.beginPath()
                ctx.moveTo(padX, y - 10)
                ctx.lineTo(width - padX, y - 10)
                ctx.stroke()
                y += item.h
                continue
            }
            if (item.kind === "image") {
                const imgX = padX + Math.round((maxW - item.drawW) / 2)
                ctx.drawImage(item.img, imgX, y - 24, item.drawW, item.drawH)
                y += item.h
                continue
            }
            if (item.kind === "text" || item.kind === "task" || item.kind === "task-done") {
                ctx.fillStyle = item.kind === "task-done" ? "#71717a" : "#27272a"
                ctx.fillText(item.text, padX, y)
                y += item.h
            }
        }

        ctx.fillStyle = "#a1a1aa"
        ctx.font = "600 22px system-ui, -apple-system, sans-serif"
        ctx.fillText(totalPages > 1 ? `MyNotes · ${pageIdx + 1}/${totalPages}` : "MyNotes", padX, height - 34)

        const dataUrl = canvas.toDataURL("image/jpeg", 0.94)
        const base64 = dataUrl.split(",")[1] || ""
        const fileName = totalPages > 1 ? `${baseSlug}_${pageIdx + 1}.jpg` : `${baseSlug}.jpg`
        shareItems.push({ fileName, mimeType: "image/jpeg", data: base64, isBase64: true })
    }

    await shareFilesNativeOrWeb(shareItems, titleText)
}

export function importSharedPayload(
    rawJson: string
): { kind: "note"; id: string; title: string } | { kind: "goal"; title: string } | null {
    try {
        const parsed = JSON.parse(rawJson) as Partial<SharedPayload>
        if (!parsed || parsed.format !== "mynotes-share-v1") return null

        const store = useStore.getState()
        if (parsed.kind === "note" && parsed.note) {
            const created = store.addNote({
                title: parsed.note.title || "",
                blocks: Array.isArray(parsed.note.blocks) ? parsed.note.blocks : [],
                tags: Array.isArray(parsed.note.tags) ? parsed.note.tags : [],
            })
            return { kind: "note", id: created.id, title: created.title }
        }

        if (parsed.kind === "goal" && parsed.goal) {
            store.addGoal({
                title: parsed.goal.title || "Meta compartida",
                description: parsed.goal.description || "",
                type: parsed.goal.type || "checklist",
                targetDate: parsed.goal.targetDate || "",
                photos: Array.isArray(parsed.goal.photos) ? parsed.goal.photos : [],
                objectives: Array.isArray(parsed.goal.objectives) ? parsed.goal.objectives : [],
                targetValue: parsed.goal.targetValue,
                currentValue: parsed.goal.currentValue,
                startValue: parsed.goal.startValue,
                unit: parsed.goal.unit,
                reports: Array.isArray(parsed.goal.reports) ? parsed.goal.reports : [],
            })
            return { kind: "goal", title: parsed.goal.title || "Meta compartida" }
        }
        return null
    } catch {
        return null
    }
}
