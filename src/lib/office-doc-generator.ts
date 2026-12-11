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

// Standard IEEE 802.3 CRC-32 table
const CRC_TABLE = (() => {
    const table = new Uint32Array(256)
    for (let i = 0; i < 256; i++) {
        let c = i
        for (let k = 0; k < 8; k++) {
            c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
        }
        table[i] = c >>> 0
    }
    return table
})()

function crc32(bytes: Uint8Array): number {
    let crc = 0xffffffff
    for (let i = 0; i < bytes.length; i++) {
        crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8)
    }
    return (crc ^ 0xffffffff) >>> 0
}

function bytesToBase64(bytes: Uint8Array): string {
    let binary = ""
    const chunkSize = 0x8000
    for (let i = 0; i < bytes.length; i += chunkSize) {
        const sub = bytes.subarray(i, i + chunkSize)
        binary += String.fromCharCode.apply(null, Array.from(sub))
    }
    return btoa(binary)
}

/** Builds a spec-compliant uncompressed (STORE) ZIP archive */
function buildZip(entries: Array<{ path: string; content: string }>): Uint8Array {
    const enc = new TextEncoder()
    const localParts: Uint8Array[] = []
    const centralParts: Uint8Array[] = []
    let offset = 0

    for (const entry of entries) {
        const nameBytes = enc.encode(entry.path)
        const dataBytes = enc.encode(entry.content)
        const crc = crc32(dataBytes)
        const size = dataBytes.length

        // Local File Header (30 bytes + name)
        const lfh = new Uint8Array(30 + nameBytes.length)
        const lv = new DataView(lfh.buffer)
        lv.setUint32(0, 0x04034b50, true)
        lv.setUint16(4, 20, true) // version needed: 2.0
        lv.setUint16(6, 0x0800, true) // UTF-8 filename flag
        lv.setUint16(8, 0, true) // compression: 0 (STORE)
        lv.setUint16(10, 0, true) // mod time
        lv.setUint16(12, 0x5421, true) // mod date
        lv.setUint32(14, crc, true)
        lv.setUint32(18, size, true)
        lv.setUint32(22, size, true)
        lv.setUint16(26, nameBytes.length, true)
        lv.setUint16(28, 0, true)
        lfh.set(nameBytes, 30)

        localParts.push(lfh, dataBytes)

        // Central Directory Header (46 bytes + name)
        const cdh = new Uint8Array(46 + nameBytes.length)
        const cv = new DataView(cdh.buffer)
        cv.setUint32(0, 0x02014b50, true)
        cv.setUint16(4, 20, true)
        cv.setUint16(6, 20, true)
        cv.setUint16(8, 0x0800, true)
        cv.setUint16(10, 0, true)
        cv.setUint16(12, 0, true)
        cv.setUint16(14, 0x5421, true)
        cv.setUint32(16, crc, true)
        cv.setUint32(20, size, true)
        cv.setUint32(24, size, true)
        cv.setUint16(28, nameBytes.length, true)
        cv.setUint16(30, 0, true)
        cv.setUint16(32, 0, true)
        cv.setUint16(34, 0, true)
        cv.setUint16(36, 0, true)
        cv.setUint32(38, 0, true)
        cv.setUint32(42, offset, true)
        cdh.set(nameBytes, 46)

        centralParts.push(cdh)
        offset += lfh.length + dataBytes.length
    }

    const cdSize = centralParts.reduce((acc, p) => acc + p.length, 0)
    const eocd = new Uint8Array(22)
    const ev = new DataView(eocd.buffer)
    ev.setUint32(0, 0x06054b50, true)
    ev.setUint16(4, 0, true)
    ev.setUint16(6, 0, true)
    ev.setUint16(8, entries.length, true)
    ev.setUint16(10, entries.length, true)
    ev.setUint32(12, cdSize, true)
    ev.setUint32(16, offset, true)
    ev.setUint16(20, 0, true)

    const totalLen = offset + cdSize + eocd.length
    const out = new Uint8Array(totalLen)
    let pos = 0
    for (const p of localParts) {
        out.set(p, pos)
        pos += p.length
    }
    for (const p of centralParts) {
        out.set(p, pos)
        pos += p.length
    }
    out.set(eocd, pos)
    return out
}

function buildWordParagraphRuns(line: string): string {
    // Support **bold** segments cleanly inside Word runs
    const parts = line.split(/(\*\*[^*]+\*\*)/g)
    return parts
        .filter((p) => p.length > 0)
        .map((part) => {
            if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
                return `<w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">${escapeXml(part.slice(2, -2))}</w:t></w:r>`
            }
            return `<w:r><w:t xml:space="preserve">${escapeXml(part)}</w:t></w:r>`
        })
        .join("")
}

function buildDocxBytes(title: string, content: string): Uint8Array {
    const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`

    const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`

    const titlePara = `<w:p><w:pPr><w:spacing w:after="200"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="36"/></w:rPr><w:t xml:space="preserve">${escapeXml(title)}</w:t></w:r></w:p>`
    const bodyParas = (content || "")
        .split(/\r?\n/)
        .map((rawLine) => {
            const trimmed = rawLine.trim()
            if (!trimmed) return `<w:p/>`
            const headingMatch = trimmed.match(/^#{1,3}\s+(.+)$/)
            if (headingMatch) {
                return `<w:p><w:pPr><w:spacing w:before="160" w:after="80"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="28"/></w:rPr><w:t xml:space="preserve">${escapeXml(headingMatch[1].replace(/\*\*/g, ""))}</w:t></w:r></w:p>`
            }
            return `<w:p><w:pPr><w:spacing w:after="100"/></w:pPr>${buildWordParagraphRuns(rawLine)}</w:p>`
        })
        .join("\n")

    const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${titlePara}
    ${bodyParas}
    <w:sectPr>
      <w:pgSz w:w="12240" w:h="15840"/>
      <w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/>
    </w:sectPr>
  </w:body>
</w:document>`

    return buildZip([
        { path: "[Content_Types].xml", content: contentTypes },
        { path: "_rels/.rels", content: rels },
        { path: "word/document.xml", content: documentXml },
    ])
}

function colIndexToLetter(idx: number): string {
    let n = idx + 1
    let s = ""
    while (n > 0) {
        const rem = (n - 1) % 26
        s = String.fromCharCode(65 + rem) + s
        n = Math.floor((n - 1) / 26)
    }
    return s
}

function buildXlsxBytes(title: string, rows: string[][]): Uint8Array {
    const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
</Types>`

    const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`

    const wbRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
</Relationships>`

    const sheetName = escapeXml((title || "Hoja1").replace(/[\\/?*\[\]:]/g, "").slice(0, 28) || "Hoja1")
    const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="${sheetName}" sheetId="1" r:id="rId1"/>
  </sheets>
</workbook>`

    const rowsXml = rows
        .map((row, rIdx) => {
            const cellsXml = row
                .map((cell, cIdx) => {
                    const ref = `${colIndexToLetter(cIdx)}${rIdx + 1}`
                    const trimmed = String(cell ?? "").trim()
                    const isNum = trimmed !== "" && /^[-+]?\d+(\.\d+)?$/.test(trimmed)
                    if (isNum) {
                        return `<c r="${ref}"><v>${trimmed}</v></c>`
                    }
                    return `<c r="${ref}" t="inlineStr"><is><t>${escapeXml(trimmed)}</t></is></c>`
                })
                .join("")
            return `<row r="${rIdx + 1}">${cellsXml}</row>`
        })
        .join("\n")

    const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>
    ${rowsXml}
  </sheetData>
</worksheet>`

    return buildZip([
        { path: "[Content_Types].xml", content: contentTypes },
        { path: "_rels/.rels", content: rels },
        { path: "xl/_rels/workbook.xml.rels", content: wbRels },
        { path: "xl/workbook.xml", content: workbookXml },
        { path: "xl/worksheets/sheet1.xml", content: sheetXml },
    ])
}

function buildPptxBytes(title: string, slides: Array<{ title: string; bullets?: string[]; body?: string }>): Uint8Array {
    const slideOverrides = slides
        .map((_, idx) => `<Override PartName="/ppt/slides/slide${idx + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`)
        .join("\n  ")

    const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
  <Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>
  <Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>
  <Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>
  ${slideOverrides}
</Types>`

    const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/presentation" Target="ppt/presentation.xml"/>
</Relationships>`

    const presRelsList = [
        `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>`,
        ...slides.map((_, idx) => `<Relationship Id="rId${idx + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${idx + 1}.xml"/>`),
    ].join("\n  ")

    const presRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${presRelsList}
</Relationships>`

    const sldIdLst = slides
        .map((_, idx) => `<p:sldId id="${256 + idx}" r:id="rId${idx + 2}"/>`)
        .join("")

    const presentationXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>
  <p:sldIdLst>${sldIdLst}</p:sldIdLst>
  <p:sldSz cx="9144000" cy="6858000" type="screen4x3"/>
  <p:notesSz cx="6858000" cy="9144000"/>
</p:presentation>`

    const slideMasterXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld>
  <p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>
  <p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>
</p:sldMaster>`

    const slideMasterRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/>
</Relationships>`

    const slideLayoutXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="blank" preserve="1">
  <p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld>
</p:sldLayout>`

    const slideLayoutRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/>
</Relationships>`

    const themeXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="MyNotes Theme">
  <a:themeElements>
    <a:clrScheme name="Office"><a:dk1><a:srgbClr val="18181B"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="3F3F46"/></a:dk2><a:lt2><a:srgbClr val="F4F4F5"/></a:lt2><a:accent1><a:srgbClr val="2563EB"/></a:accent1><a:accent2><a:srgbClr val="059669"/></a:accent2><a:accent3><a:srgbClr val="D97706"/></a:accent3><a:accent4><a:srgbClr val="7C3AED"/></a:accent4><a:accent5><a:srgbClr val="DB2777"/></a:accent5><a:accent6><a:srgbClr val="0891B2"/></a:accent6><a:hlink><a:srgbClr val="2563EB"/></a:hlink><a:folHlink><a:srgbClr val="7C3AED"/></a:folHlink></a:clrScheme>
    <a:fontScheme name="Office"><a:majorFont><a:latin typeface="Calibri"/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/></a:minorFont></a:fontScheme>
    <a:fmtScheme name="Office"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme>
  </a:themeElements>
</a:theme>`

    const entries: Array<{ path: string; content: string }> = [
        { path: "[Content_Types].xml", content: contentTypes },
        { path: "_rels/.rels", content: rels },
        { path: "ppt/_rels/presentation.xml.rels", content: presRels },
        { path: "ppt/presentation.xml", content: presentationXml },
        { path: "ppt/slideMasters/slideMaster1.xml", content: slideMasterXml },
        { path: "ppt/slideMasters/_rels/slideMaster1.xml.rels", content: slideMasterRels },
        { path: "ppt/slideLayouts/slideLayout1.xml", content: slideLayoutXml },
        { path: "ppt/slideLayouts/_rels/slideLayout1.xml.rels", content: slideLayoutRels },
        { path: "ppt/theme/theme1.xml", content: themeXml },
    ]

    const slideRel = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>
</Relationships>`

    slides.forEach((s, idx) => {
        const bodyLines: string[] = []
        if (s.body) bodyLines.push(s.body)
        if (Array.isArray(s.bullets)) {
            s.bullets.forEach((b) => bodyLines.push(`• ${b}`))
        }
        const bodyParas = bodyLines.length > 0
            ? bodyLines.map((l) => `<a:p><a:r><a:rPr lang="es-ES" sz="2000"/><a:t>${escapeXml(l)}</a:t></a:r></a:p>`).join("")
            : `<a:p><a:r><a:rPr lang="es-ES" sz="2000"/><a:t></a:t></a:r></a:p>`

        const slideXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr/>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
        <p:spPr><a:xfrm><a:off x="685800" y="457200"/><a:ext cx="7772400" cy="1143000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>
        <p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="es-ES" sz="3200" b="1"/><a:t>${escapeXml(s.title || title)}</a:t></a:r></a:p></p:txBody>
      </p:sp>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="3" name="Content"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
        <p:spPr><a:xfrm><a:off x="685800" y="1752600"/><a:ext cx="7772400" cy="4572000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>
        <p:txBody><a:bodyPr wrap="square"/><a:lstStyle/>${bodyParas}</p:txBody>
      </p:sp>
    </p:spTree>
  </p:cSld>
</p:sld>`

        entries.push({ path: `ppt/slides/slide${idx + 1}.xml`, content: slideXml })
        entries.push({ path: `ppt/slides/_rels/slide${idx + 1}.xml.rels`, content: slideRel })
    })

    return buildZip(entries)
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
        const rows =
            Array.isArray(params.rows) && params.rows.length > 0
                ? params.rows
                : (params.content || "")
                      .split(/\r?\n/)
                      .filter((l) => l.trim().length > 0)
                      .map((line) => line.split(/[|,;\t]/).map((c) => c.trim()))

        const finalRows = rows.length > 0 ? rows : [[params.title || "Datos"]]
        const bytes = buildXlsxBytes(params.title || "Hoja1", finalRows)
        const mime = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        const dataUrl = `data:${mime};base64,${bytesToBase64(bytes)}`
        const name = `${safeTitle}.xlsx`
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

        const bytes = buildPptxBytes(params.title || "Presentación", slideList)
        const mime = "application/vnd.openxmlformats-officedocument.presentationml.presentation"
        const dataUrl = `data:${mime};base64,${bytesToBase64(bytes)}`
        const name = `${safeTitle}.pptx`
        const saved = await saveBase64File(dataUrl, name)
        return { url: saved || dataUrl, name, type: mime }
    }

    // Default: real Word (.docx)
    const bytes = buildDocxBytes(params.title || "Documento", params.content || "")
    const mime = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    const dataUrl = `data:${mime};base64,${bytesToBase64(bytes)}`
    const name = `${safeTitle}.docx`
    const saved = await saveBase64File(dataUrl, name)
    return { url: saved || dataUrl, name, type: mime }
}
