import { createHash } from 'node:crypto'
import { extractImages, getDocumentProxy, getResolvedPDFJS, inspectPages } from 'unpdf'
import { isWorthOcr, toPng } from '@/lib/pdf/images'
import { compoundsIn, pageToMarkdownWithMap, type PdfSpan } from '@/lib/pdf/markdown'
import { MAX_OCR_IMAGES, ocrAll, type Ocr, type OcrJob } from '@/lib/pdf/ocr'
import { IngestError, type PageText, type Span, type TextItem } from '@/lib/types'

export const MAX_PAGES = 300
// ~16 MP, so one declared image can't allocate gigabytes
const MAX_IMAGE_PIXELS = 16_777_216
const EXTRACT_TIMEOUT_MS = 120_000

// TeX's symbol font (cmsy) by char code. PDFs often carry it with a broken unicode map,
// so ≤ and ≥ come out as U+FFFD and ∞ as the digit 1
const CMSY: Record<number, string> = {
  0: '−', 2: '×', 3: '*', 6: '±', 20: '≤', 21: '≥', 24: '∼', 25: '≈', 49: '∞',
}
const CMSY_FONT = /CMSY|CM_Maths_Symbols/i

type PdfDoc = Awaited<ReturnType<typeof getDocumentProxy>>
type PdfPage = Awaited<ReturnType<PdfDoc['getPage']>>
type Ops = Awaited<ReturnType<typeof getResolvedPDFJS>>['OPS']
type FontItem = TextItem & { font: string }
type Viewport = ReturnType<PdfPage['getViewport']>
type Inspected = Awaited<ReturnType<typeof inspectPages>>

async function open(data: Uint8Array): Promise<PdfDoc> {
  try {
    return await getDocumentProxy(data, {
      maxImageSize: MAX_IMAGE_PIXELS,
      // keeps font names around, fixSymbols needs them
      fontExtraProperties: true,
    })
  } catch (err) {
    const name = err instanceof Error ? err.name : ''
    if (name === 'PasswordException') {
      throw new IngestError('This PDF is password-protected. Remove the password and upload it again.')
    }
    throw new IngestError("This file couldn't be read as a PDF. It may be damaged or not a PDF at all.")
  }
}

// swaps what pdf.js made of a cmsy font's glyphs for the real symbols, using the raw char codes
async function fixSymbols(page: PdfPage, items: FontItem[], OPS: Ops) {
  const ops = await page.getOperatorList()
  const codes = new Map<string, number[]>()
  let font = ''
  ops.fnArray.forEach((fn, i) => {
    if (fn === OPS.setFont) font = ops.argsArray[i][0]
    else if (fn === OPS.showText) {
      for (const glyph of ops.argsArray[i][0]) {
        if (!glyph || typeof glyph !== 'object') continue
        if (!codes.has(font)) codes.set(font, [])
        codes.get(font)!.push(glyph.originalCharCode)
      }
    }
  })
  for (const [id, list] of codes) {
    if (!CMSY_FONT.test(page.commonObjs.get(id)?.name ?? '')) continue
    const mine = items.filter((it) => it.font === id)
    // only when glyphs and characters line up one to one, otherwise we'd shift every symbol
    if (mine.reduce((n, it) => n + it.str.replace(/\s/g, '').length, 0) !== list.length) continue
    let i = 0
    for (const it of mine) it.str = it.str.replace(/\S/g, (ch) => CMSY[list[i++]] ?? ch)
  }
}

// PDF space to fractions of the page as it's shown: top-left origin, rotation and crop applied
function toPageSpan(s: PdfSpan, view: Viewport): Span {
  const [x1, y1] = view.convertToViewportPoint(s.x, s.y) as number[]
  const [x2, y2] = view.convertToViewportPoint(s.x + s.w, s.y + s.h) as number[]
  return {
    start: s.start,
    end: s.end,
    x: Math.min(x1, x2) / view.width,
    y: Math.min(y1, y2) / view.height,
    w: Math.abs(x2 - x1) / view.width,
    h: Math.abs(y2 - y1) / view.height,
  }
}

async function textItems(pdf: PdfDoc): Promise<{ text: TextItem[][]; views: Viewport[] }> {
  const pages: FontItem[][] = []
  const views: Viewport[] = []
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n)
    views.push(page.getViewport({ scale: 1 }))
    const content = await page.getTextContent()
    pages.push(
      content.items.flatMap((it) =>
        'str' in it
          ? [{
              str: it.str,
              x: it.transform[4],
              y: it.transform[5],
              width: it.width,
              fontSize: Math.hypot(it.transform[2], it.transform[3]),
              font: it.fontName,
            }]
          : [],
      ),
    )
  }
  // a U+FFFD anywhere means some font's unicode map is broken, so check them all
  if (pages.some((items) => items.some((it) => it.str.includes('\uFFFD')))) {
    const { OPS } = await getResolvedPDFJS()
    for (let n = 1; n <= pdf.numPages; n++) {
      try {
        await fixSymbols(await pdf.getPage(n), pages[n - 1], OPS)
      } catch (err) {
        console.error(`couldn't repair symbols on page ${n}:`, err instanceof Error ? err.message : err)
      }
    }
  }
  return { text: pages, views }
}

// pdf.js has no time limit of its own, and a crafted file can keep it busy for minutes
function withTimeout<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout>
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new IngestError('This PDF took too long to read.')), EXTRACT_TIMEOUT_MS)
  })
  return Promise.race([work, late]).finally(() => clearTimeout(timer))
}

// every image bigger than a logo, once each, up to the per-document cap
async function imagesToOcr(pdf: PdfDoc, inspected: Inspected): Promise<OcrJob[]> {
  const jobs: OcrJob[] = []
  const seen = new Set<string>()
  let unread = 0
  for (let i = 0; i < pdf.numPages; i++) {
    if (!inspected.pages[i]?.imageCount) continue
    if (jobs.length >= MAX_OCR_IMAGES) {
      unread++
      continue
    }
    try {
      for (const img of await extractImages(pdf, i + 1)) {
        if (!isWorthOcr(img)) continue
        const png = toPng(img.data, img.width, img.height)
        // dedupe so a repeated header or watermark is only sent once
        const hash = createHash('sha256').update(png).digest('hex')
        if (seen.has(hash)) continue
        seen.add(hash)
        if (jobs.length < MAX_OCR_IMAGES) jobs.push({ page: i + 1, png })
      }
    } catch (err) {
      console.error(`couldn't read the images on page ${i + 1}:`, err instanceof Error ? err.message : err)
    }
  }
  if (unread) console.warn(`ocr cap of ${MAX_OCR_IMAGES} images hit, ${unread} later pages with images not checked`)
  return jobs
}

// note: pdf.js takes ownership of `data`, don't reuse the buffer afterwards
export async function extractPages(
  data: Uint8Array,
  opts: { ocr?: Ocr } = {},
): Promise<{ totalPages: number; pages: PageText[]; skipped: number }> {
  const pdf = await open(data)
  const totalPages = pdf.numPages
  if (totalPages > MAX_PAGES) {
    throw new IngestError(`This PDF has ${totalPages} pages. The limit is ${MAX_PAGES}.`)
  }

  let inspected: Inspected
  let text: TextItem[][]
  let views: Viewport[]
  let jobs: OcrJob[]
  try {
    ;[inspected, { text, views }, jobs] = await withTimeout(
      (async () => {
        const inspected = await inspectPages(pdf)
        return [inspected, await textItems(pdf), await imagesToOcr(pdf, inspected)] as const
      })(),
    )
  } catch (err) {
    if (err instanceof IngestError) throw err
    console.error('pdf extraction failed', err)
    throw new IngestError("This PDF couldn't be read. It may be damaged.")
  }

  const ocr = await ocrAll(jobs, opts.ocr)
  const compounds = compoundsIn(text.flat().map((it) => it.str))

  const pages: PageText[] = []
  for (let i = 0; i < totalPages; i++) {
    const info = inspected.pages[i]
    // a page that's basically one big image is a scan, any text layer on it is noise
    const scanned =
      !!info && info.textLength - info.invisibleTextLength < 20 && info.imageCoverage > 0.8

    const items = scanned ? [] : (text[i] ?? [])
    const { markdown, spans } = pageToMarkdownWithMap(items, compounds)
    const parts = [
      // only ever trims the end, so the spans' offsets still hold
      markdown.trim(),
      ...(ocr.texts.get(i + 1) ?? []).map((t) => `Image text (OCR):\n${t}`),
    ].filter(Boolean)
    // ocr text has no spans: we don't know where in the image each line was
    if (parts.length) {
      pages.push({ page: i + 1, markdown: parts.join('\n\n'), spans: spans.map((s) => toPageSpan(s, views[i])) })
    }
  }

  if (pages.length === 0) {
    if (ocr.failed) {
      throw new IngestError("Couldn't read the scanned pages right now. Please try again in a moment.", 502)
    }
    throw new IngestError(
      "No text could be read from this PDF. It has no selectable text and OCR found none in its images.",
    )
  }
  return { totalPages, pages, skipped: totalPages - pages.length }
}
