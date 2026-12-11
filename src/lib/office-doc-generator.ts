import { saveBase64File } from "@/lib/image-utils"

export type OfficeDocType = "word" | "excel" | "powerpoint"

export interface GeneratedOfficeFile {
    url: string
    name: string
    type: string
}

function escapeXml(str: string): string {
    return (str || "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&apos;")
}

function toBase64Utf8(content: string): string {
    const bytes = new TextEncoder().encode(content)
    let binary = ""
    for (let i = 0; i < bytes.length; i++) {
        binary += String.fromCharCode(bytes[i])
    }
    return btoa(binary)
}

function sanitizeFilename(title: string, fallback: string): string {
    const clean = (title || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-zA-Z0-9_\- ]+/g, "")
        .trim()
        .replace(/\s+/g, "_")
        .slice(0, 48)
    return clean || fallback
}

export async function generateOfficeDocument(params: {
    docType: OfficeDocType
    title: string
    content?: string
    rows?: string[][]
    slides?: Array<{ title: string; bullets?: string[]; body?: string }>
}): Promise<GeneratedOfficeFile> {
    const safeTitle = sanitizeFilename(params.title, "Documento")

    if (params.docType === "excel") {
        const rows = Array.isArray(params.rows) && params.rows.length > 0
            ? params.rows
            : (params.content || "")
                  .split(/\r?\n/)
                  .filter((l) => l.trim().length > 0)
                  .map((line) => line.split(/[|,;\t]/).map((c) => c.trim()))

        const finalRows = rows.length > 0 ? rows : [[params.title || "Datos"]]
        const xmlRows = finalRows
            .map((r) => {
                const cells = r
                    .map((cell) => {
                        const trimmed = String(cell ?? "").trim()
                        const isNum = trimmed !== "" && !Number.isNaN(Number(trimmed)) && /^[-+]?\d+(\.\d+)?$/.test(trimmed)
                        return `<Cell><Data ss:Type="${isNum ? "Number" : "String"}">${escapeXml(trimmed)}</Data></Cell>`
                    })
                    .join("")
                return `<Row>${cells}</Row>`
            })
            .join("\n")

        const xml = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Worksheet ss:Name="${escapeXml((params.title || "Hoja1").slice(0, 28))}">
  <Table>
   ${xmlRows}
  </Table>
 </Worksheet>
</Workbook>`

        const mime = "application/vnd.ms-excel"
        const dataUrl = `data:${mime};base64,${toBase64Utf8(xml)}`
        const name = `${safeTitle}.xls`
        const saved = await saveBase64File(dataUrl, name)
        return { url: saved || dataUrl, name, type: mime }
    }

    if (params.docType === "powerpoint") {
        const slideList =
            Array.isArray(params.slides) && params.slides.length > 0
                ? params.slides
                : [
                      {
                          title: params.title || "Presentación",
                          bullets: (params.content || "")
                              .split(/\r?\n/)
                              .map((l) => l.trim())
                              .filter(Boolean),
                      },
                  ]

        const slidesHtml = slideList
            .map((s, idx) => {
                const bulletsHtml =
                    Array.isArray(s.bullets) && s.bullets.length > 0
                        ? `<ul>${s.bullets.map((b) => `<li style="margin:8px 0;font-size:18pt;">${escapeXml(b)}</li>`).join("")}</ul>`
                        : ""
                const bodyHtml = s.body ? `<p style="font-size:16pt;line-height:1.5;">${escapeXml(s.body)}</p>` : ""
                return `<section style="page-break-after:always;padding:48px;font-family:Calibri,Arial,sans-serif;border-bottom:2px solid #e4e4e7;">
  <div style="font-size:11pt;color:#71717a;margin-bottom:8px;">Diapositiva ${idx + 1}</div>
  <h1 style="font-size:28pt;margin:0 0 18px 0;color:#18181b;">${escapeXml(s.title || params.title)}</h1>
  ${bodyHtml}
  ${bulletsHtml}
</section>`
            })
            .join("\n")

        const html = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:p="urn:schemas-microsoft-com:office:powerpoint" xmlns="http://www.w3.org/TR/REC-html40">
<head><meta charset="utf-8"><title>${escapeXml(params.title)}</title></head>
<body>${slidesHtml}</body></html>`

        const mime = "application/vnd.ms-powerpoint"
        const dataUrl = `data:${mime};base64,${toBase64Utf8(html)}`
        const name = `${safeTitle}.ppt`
        const saved = await saveBase64File(dataUrl, name)
        return { url: saved || dataUrl, name, type: mime }
    }

    // Default: Word (.doc)
    const paragraphs = (params.content || "")
        .split(/\r?\n/)
        .map((line) => (line.trim() ? `<p style="margin:0 0 10pt 0;font-size:12pt;line-height:1.5;">${escapeXml(line)}</p>` : `<p>&nbsp;</p>`))
        .join("\n")

    const wordHtml = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
<head><meta charset="utf-8"><title>${escapeXml(params.title)}</title></head>
<body style="font-family:Calibri,Arial,sans-serif;color:#18181b;">
<h1 style="font-size:20pt;margin-bottom:14pt;">${escapeXml(params.title)}</h1>
${paragraphs}
</body></html>`

    const mime = "application/msword"
    const dataUrl = `data:${mime};base64,${toBase64Utf8(wordHtml)}`
    const name = `${safeTitle}.doc`
    const saved = await saveBase64File(dataUrl, name)
    return { url: saved || dataUrl, name, type: mime }
}
