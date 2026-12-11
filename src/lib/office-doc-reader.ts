import { getBlobFromIndexedDB } from "@/lib/blob-storage"
import { getCachedUri, ensureAttachment } from "@/lib/attachment-store"

const MAX_EXTRACTED_CHARS = 8000

function readUint16LE(buf: Uint8Array, offset: number): number {
    return buf[offset] | (buf[offset + 1] << 8)
}

function readUint32LE(buf: Uint8Array, offset: number): number {
    return (buf[offset] | (buf[offset + 1] << 8) | (buf[offset + 2] << 16) | (buf[offset + 3] << 24)) >>> 0
}

async function inflateRawBytes(compressed: Uint8Array): Promise<Uint8Array> {
    if (typeof DecompressionStream === "undefined") {
        throw new Error("DecompressionStream not supported")
    }
    const ds = new DecompressionStream("deflate-raw")
    const writer = ds.writable.getWriter()
    const copy = new Uint8Array(compressed.byteLength)
    copy.set(compressed)
    const [, outBuf] = await Promise.all([
        writer.write(copy).then(() => writer.close()),
        new Response(ds.readable).arrayBuffer(),
    ])
    return new Uint8Array(outBuf)
}

/** Minimal ZIP entry extractor for .docx / .xlsx / .pptx using Web DecompressionStream */
async function unzipOfficeEntries(bytes: Uint8Array): Promise<Map<string, string>> {
    const entries = new Map<string, string>()
    const decoder = new TextDecoder("utf-8", { fatal: false })

    // Locate End of Central Directory (PK\x05\x06)
    let eocdOffset = -1
    const minSearch = Math.max(0, bytes.length - 65557)
    for (let i = bytes.length - 22; i >= minSearch; i--) {
        if (bytes[i] === 0x50 && bytes[i + 1] === 0x4b && bytes[i + 2] === 0x05 && bytes[i + 3] === 0x06) {
            eocdOffset = i
            break
        }
    }
    if (eocdOffset < 0) return entries

    const cdSize = readUint32LE(bytes, eocdOffset + 12)
    const cdOffset = readUint32LE(bytes, eocdOffset + 16)
    let ptr = cdOffset
    const cdEnd = Math.min(bytes.length, cdOffset + cdSize)

    while (ptr + 46 <= cdEnd) {
        if (bytes[ptr] !== 0x50 || bytes[ptr + 1] !== 0x4b || bytes[ptr + 2] !== 0x01 || bytes[ptr + 3] !== 0x02) break
        const compressionMethod = readUint16LE(bytes, ptr + 10)
        const compressedSize = readUint32LE(bytes, ptr + 20)
        const fileNameLen = readUint16LE(bytes, ptr + 28)
        const extraLen = readUint16LE(bytes, ptr + 30)
        const commentLen = readUint16LE(bytes, ptr + 32)
        const localHeaderOffset = readUint32LE(bytes, ptr + 42)
        const name = decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + fileNameLen))
        ptr += 46 + fileNameLen + extraLen + commentLen

        if (!name.endsWith(".xml") || name.includes("_rels")) continue
        if (localHeaderOffset + 30 > bytes.length) continue
        if (
            bytes[localHeaderOffset] !== 0x50 ||
            bytes[localHeaderOffset + 1] !== 0x4b ||
            bytes[localHeaderOffset + 2] !== 0x03 ||
            bytes[localHeaderOffset + 3] !== 0x04
        ) {
            continue
        }

        const lNameLen = readUint16LE(bytes, localHeaderOffset + 26)
        const lExtraLen = readUint16LE(bytes, localHeaderOffset + 28)
        const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen
        const dataEnd = Math.min(bytes.length, dataStart + compressedSize)
        const rawSlice = bytes.subarray(dataStart, dataEnd)

        try {
            let contentBytes: Uint8Array
            if (compressionMethod === 0) {
                contentBytes = rawSlice
            } else if (compressionMethod === 8) {
                contentBytes = await inflateRawBytes(rawSlice)
            } else {
                continue
            }
            entries.set(name, decoder.decode(contentBytes))
        } catch {
            // Ignore malformed entry
        }
    }

    return entries
}

function decodeXmlEntities(str: string): string {
    return str
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
}

function extractDocxText(entries: Map<string, string>): string {
    const docXml = entries.get("word/document.xml")
    if (!docXml) return ""
    const paragraphs: string[] = []
    const pMatches = docXml.match(/<w:p[\s>][\s\S]*?<\/w:p>/g) || [docXml]
    for (const p of pMatches) {
        const texts = Array.from(p.matchAll(/<w:t[^>]*>([\s\S]*?)<\/w:t>/g)).map((m) => decodeXmlEntities(m[1]))
        const line = texts.join("").trim()
        if (line) paragraphs.push(line)
    }
    return paragraphs.join("\n")
}

function extractXlsxText(entries: Map<string, string>): string {
    const sharedXml = entries.get("xl/sharedStrings.xml") || ""
    const sharedStrings: string[] = []
    if (sharedXml) {
        for (const si of sharedXml.match(/<si[\s>][\s\S]*?<\/si>/g) || []) {
            const parts = Array.from(si.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)).map((m) => decodeXmlEntities(m[1]))
            sharedStrings.push(parts.join(""))
        }
    }

    const sheetNames = Array.from(entries.keys())
        .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))
        .sort((a, b) => {
            const na = Number(a.match(/(\d+)/)?.[1] || 0)
            const nb = Number(b.match(/(\d+)/)?.[1] || 0)
            return na - nb
        })

    const out: string[] = []
    for (const sName of sheetNames) {
        const xml = entries.get(sName) || ""
        const rows: string[] = []
        for (const rowXml of xml.match(/<row[\s>][\s\S]*?<\/row>/g) || []) {
            const cells: string[] = []
            for (const cXml of rowXml.match(/<c\b[\s\S]*?(?:\/>|<\/c>)/g) || []) {
                const typeM = cXml.match(/\bt=["']([^"']+)["']/)
                const cType = typeM?.[1] || ""
                const vMatch = cXml.match(/<v[^>]*>([\s\S]*?)<\/v>/)
                const isMatch = cXml.match(/<is>[\s\S]*?<t[^>]*>([\s\S]*?)<\/t>[\s\S]*?<\/is>/)
                let val = ""
                if (isMatch) {
                    val = decodeXmlEntities(isMatch[1])
                } else if (vMatch) {
                    const rawV = decodeXmlEntities(vMatch[1])
                    if (cType === "s") {
                        val = sharedStrings[Number(rawV)] ?? rawV
                    } else {
                        val = rawV
                    }
                }
                if (val.trim()) cells.push(val.trim())
            }
            if (cells.length > 0) rows.push(cells.join(" | "))
        }
        if (rows.length > 0) {
            const sheetNum = sName.match(/(\d+)/)?.[1] || "1"
            out.push(`[Hoja ${sheetNum}]\n${rows.join("\n")}`)
        }
    }
    return out.join("\n\n")
}

function extractPptxText(entries: Map<string, string>): string {
    const slideKeys = Array.from(entries.keys())
        .filter((k) => /^ppt\/slides\/slide\d+\.xml$/i.test(k))
        .sort((a, b) => {
            const na = Number(a.match(/(\d+)/)?.[1] || 0)
            const nb = Number(b.match(/(\d+)/)?.[1] || 0)
            return na - nb
        })

    const out: string[] = []
    for (const key of slideKeys) {
        const xml = entries.get(key) || ""
        const texts = Array.from(xml.matchAll(/<a:t[^>]*>([\s\S]*?)<\/a:t>/g))
            .map((m) => decodeXmlEntities(m[1]).trim())
            .filter(Boolean)
        if (texts.length > 0) {
            const num = key.match(/(\d+)/)?.[1] || "1"
            out.push(`[Diapositiva ${num}]\n${texts.join(" ")}`)
        }
    }
    return out.join("\n\n")
}

function extractLegacyHtmlOrXmlOffice(text: string, ext: string): string {
    if (ext === "xls" && text.includes("<Row")) {
        const rows: string[] = []
        for (const r of text.match(/<Row[\s>][\s\S]*?<\/Row>/gi) || []) {
            const cells = Array.from(r.matchAll(/<Data[^>]*>([\s\S]*?)<\/Data>/gi)).map((m) => decodeXmlEntities(m[1]).trim())
            if (cells.length > 0) rows.push(cells.join(" | "))
        }
        if (rows.length > 0) return rows.join("\n")
    }
    if (text.includes("<html") || text.includes("<HTML") || text.includes("<body") || text.includes("<p")) {
        return decodeXmlEntities(
            text
                .replace(/<style[\s\S]*?<\/style>/gi, " ")
                .replace(/<script[\s\S]*?<\/script>/gi, " ")
                .replace(/<br\s*\/?>/gi, "\n")
                .replace(/<\/(p|div|li|h[1-6]|tr|section)>/gi, "\n")
                .replace(/<[^>]+>/g, " ")
        )
            .replace(/[ \t]+/g, " ")
            .replace(/\n{3,}/g, "\n\n")
            .trim()
    }
    return ""
}

export async function extractReadableTextFromBytes(bytes: Uint8Array, fileName: string): Promise<string> {
    const ext = (fileName.split(".").pop() || "").toLowerCase()
    try {
        if (ext === "docx" || ext === "xlsx" || ext === "pptx") {
            const entries = await unzipOfficeEntries(bytes)
            let extracted = ""
            if (ext === "docx") extracted = extractDocxText(entries)
            else if (ext === "xlsx") extracted = extractXlsxText(entries)
            else if (ext === "pptx") extracted = extractPptxText(entries)
            return extracted.slice(0, MAX_EXTRACTED_CHARS).trim()
        }

        const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes)
        if (ext === "doc" || ext === "xls" || ext === "ppt") {
            const legacy = extractLegacyHtmlOrXmlOffice(text, ext)
            if (legacy) return legacy.slice(0, MAX_EXTRACTED_CHARS).trim()
        }

        if (["txt", "md", "csv", "json", "xml", "html", "htm", "log"].includes(ext)) {
            return text.slice(0, MAX_EXTRACTED_CHARS).trim()
        }
    } catch (err) {
        console.error("Failed to extract file text:", err)
    }
    return ""
}

export async function extractReadableTextFromFile(file: File): Promise<string> {
    try {
        const buf = await file.arrayBuffer()
        return await extractReadableTextFromBytes(new Uint8Array(buf), file.name)
    } catch {
        return ""
    }
}

export async function extractReadableTextFromUri(uri: string, fileName: string, driveFileId?: string): Promise<string> {
    if (!uri && !driveFileId) return ""
    try {
        if ((uri && uri.startsWith("drive://")) || (!uri && driveFileId)) {
            const id = driveFileId || uri.slice("drive://".length).trim()
            if (id) {
                const cached = await getCachedUri(id).catch(() => null)
                if (cached && !cached.startsWith("drive://")) {
                    return await extractReadableTextFromUri(cached, fileName)
                }
                const ensured = await ensureAttachment({ driveFileId: id, type: "file", fileName }).catch(() => null)
                if (ensured?.ok && ensured.uri && !ensured.uri.startsWith("drive://")) {
                    return await extractReadableTextFromUri(ensured.uri, fileName)
                }
            }
            return ""
        }

        let bytes: Uint8Array | null = null
        if (uri.startsWith("indexeddb://")) {
            const key = uri.slice("indexeddb://".length)
            const blob = await getBlobFromIndexedDB(key)
            if (typeof blob === "string") {
                return await extractReadableTextFromUri(blob, fileName)
            } else if (blob) {
                bytes = new Uint8Array(await blob.arrayBuffer())
            }
        } else if (uri.startsWith("data:") || uri.startsWith("blob:") || uri.startsWith("http://") || uri.startsWith("https://")) {
            const resp = await fetch(uri)
            if (resp.ok) bytes = new Uint8Array(await resp.arrayBuffer())
        } else {
            const { Capacitor } = await import("@capacitor/core")
            if (Capacitor.isNativePlatform()) {
                try {
                    const { Filesystem } = await import("@capacitor/filesystem")
                    const res = await Filesystem.readFile({ path: uri })
                    if (typeof res.data === "string") {
                        const bin = atob(res.data)
                        const arr = new Uint8Array(bin.length)
                        for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i)
                        bytes = arr
                    }
                } catch {
                    const converted = Capacitor.convertFileSrc(uri.startsWith("/") ? `file://${uri}` : uri)
                    const resp = await fetch(converted)
                    if (resp.ok) bytes = new Uint8Array(await resp.arrayBuffer())
                }
            }
        }
        if (!bytes) return ""
        return await extractReadableTextFromBytes(bytes, fileName)
    } catch {
        return ""
    }
}
