import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { extractPages } from '@/lib/pdf/extract'
import { IngestError } from '@/lib/types'

// smallest valid pdf we can write by hand. each page is a line of Helvetica,
// a full-page gray image (the number is its shade), or both.
// under 20 chars of text plus an image reads as a scan, so text pages here use longer lines
type TestPage = { text?: string; image?: number; size?: [number, number]; rotate?: number; origin?: number }

function buildPdf(pages: TestPage[]): Uint8Array {
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>']
  const kids: string[] = []
  for (const p of pages) {
    const [w, h] = p.size ?? [200, 450]
    // origin moves the page box, and the text with it
    const o = p.origin ?? 0
    let stream = p.text ? `BT /F1 18 Tf ${72 + o} ${720 + o} Td (${p.text}) Tj ET` : ''
    let xobject = ''
    if (p.image !== undefined) {
      const pixels = String.fromCharCode(p.image).repeat(w * h)
      objects.push(
        `<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceGray /BitsPerComponent 8 /Length ${pixels.length} >>\nstream\n${pixels}\nendstream`,
      )
      xobject = ` /XObject << /Im1 ${objects.length} 0 R >>`
      stream += ' q 612 0 0 792 0 0 cm /Im1 Do Q'
    }
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`)
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [${o} ${o} ${612 + o} ${792 + o}] /Rotate ${p.rotate ?? 0} /Contents ${objects.length} 0 R /Resources << /Font << /F1 3 0 R >>${xobject} >> >>`,
    )
    kids.push(`${objects.length} 0 R`)
  }
  objects[1] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${kids.length} >>`

  let out = '%PDF-1.4\n'
  const offsets: number[] = []
  objects.forEach((body, i) => {
    offsets.push(out.length)
    out += `${i + 1} 0 obj\n${body}\nendobj\n`
  })
  const xref = out.length
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (const o of offsets) out += `${String(o).padStart(10, '0')} 00000 n \n`
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return new TextEncoder().encode(out)
}

const tinyPdf = (text: string | null) => buildPdf([text ? { text } : {}])

// stands in for the vision model: counts calls, never touches the network
function fakeOcr(reply: (call: number) => string = (n) => `ocr text ${n}`) {
  let calls = 0
  const ocr = async () => reply(++calls)
  return { ocr, calls: () => calls }
}

async function failure(data: Uint8Array, ocr?: () => Promise<string>): Promise<unknown> {
  return extractPages(data, { ocr }).then(
    () => null,
    (e: unknown) => e,
  )
}

describe('extractPages', () => {
  it('reads the text of a tiny pdf', async () => {
    const res = await extractPages(tinyPdf('Hello from the tiny test PDF'))
    expect(res.totalPages).toBe(1)
    expect(res.skipped).toBe(0)
    expect(res.pages).toHaveLength(1)
    expect(res.pages[0].page).toBe(1)
    expect(res.pages[0].markdown).toContain('Hello from the tiny test PDF')
  })

  it('throws a 422 IngestError for random bytes', async () => {
    const junk = new Uint8Array(2048)
    for (let i = 0; i < junk.length; i++) junk[i] = (i * 7919 + 13) % 256
    const err = await failure(junk)
    expect(err).toBeInstanceOf(IngestError)
    expect((err as IngestError).status).toBe(422)
  })

  it('throws a 422 IngestError for an empty file', async () => {
    const err = await failure(new Uint8Array(0))
    expect(err).toBeInstanceOf(IngestError)
    expect((err as IngestError).status).toBe(422)
  })

  it('says so when a pdf has no text layer', async () => {
    const err = await failure(tinyPdf(null))
    expect(err).toBeInstanceOf(IngestError)
    expect((err as IngestError).status).toBe(422)
    expect((err as IngestError).message).toMatch(/no text could be read/i)
  })

  it('puts the ocr text of an image on the page it came from', async () => {
    const { ocr, calls } = fakeOcr(() => 'Figure 1. Survival by group')
    const res = await extractPages(buildPdf([{ text: 'Intro' }, { text: 'Results of the randomized trial', image: 10 }]), { ocr })
    expect(calls()).toBe(1)
    expect(res.pages[0].markdown).not.toContain('OCR')
    expect(res.pages[1].page).toBe(2)
    expect(res.pages[1].markdown).toMatch(/^Results of the randomized trial\n\nImage text \(OCR\):\nFigure 1\. Survival by group$/)
  })

  it('reads a scanned page through ocr instead of skipping it', async () => {
    const { ocr } = fakeOcr(() => 'Scanned letter')
    const res = await extractPages(buildPdf([{ image: 10 }]), { ocr })
    expect(res.skipped).toBe(0)
    // no spans: text read off an image has no positions
    expect(res.pages).toEqual([{ page: 1, markdown: 'Image text (OCR):\nScanned letter', spans: [] }])
  })

  it('leaves logo-sized images alone', async () => {
    const { ocr, calls } = fakeOcr()
    const res = await extractPages(buildPdf([{ text: 'A page with a small logo on it', image: 10, size: [199, 600] }]), { ocr })
    expect(calls()).toBe(0)
    expect(res.pages[0].markdown).not.toContain('OCR')
  })

  it('sends a repeated image once and credits the first page', async () => {
    const { ocr, calls } = fakeOcr(() => 'Letterhead')
    const res = await extractPages(buildPdf([{ image: 10 }, { image: 10 }, { image: 11 }]), { ocr })
    expect(calls()).toBe(2)
    expect(res.pages.map((p) => p.page)).toEqual([1, 3])
    expect(res.skipped).toBe(1)
  })

  it('stops at 20 images and counts the unread scans as skipped', async () => {
    const { ocr, calls } = fakeOcr()
    const scans = Array.from({ length: 22 }, (_, i) => ({ image: i + 1 }))
    const res = await extractPages(buildPdf(scans), { ocr })
    expect(calls()).toBe(20)
    expect(res.pages).toHaveLength(20)
    expect(res.skipped).toBe(2)
  })

  it('treats a NONE reply as an image without text', async () => {
    const { ocr } = fakeOcr((n) => (n === 1 ? 'NONE' : 'Real text'))
    const res = await extractPages(buildPdf([{ image: 10 }, { image: 11 }]), { ocr })
    expect(res.pages).toEqual([{ page: 2, markdown: 'Image text (OCR):\nReal text', spans: [] }])
    expect(res.skipped).toBe(1)
  })

  it('keeps the page text when an ocr call fails', async () => {
    const ocr = async () => {
      throw new Error('vision is down')
    }
    const res = await extractPages(buildPdf([{ text: 'The page text is still here', image: 10 }]), { ocr })
    expect(res.pages).toHaveLength(1)
    expect(res.pages[0].markdown).toBe('The page text is still here')
  })

  it('asks for a retry when a scan fails only because ocr was down', async () => {
    const ocr = async () => {
      throw new Error('vision is down')
    }
    const err = await failure(buildPdf([{ image: 10 }]), ocr)
    expect(err).toBeInstanceOf(IngestError)
    expect((err as IngestError).status).toBe(502)
    expect((err as IngestError).message).toMatch(/try again/i)
  })
})

describe('where the text is on the page', () => {
  const text = 'Hello from the tiny test PDF'
  const boxOf = async (page: TestPage) => {
    const { pages } = await extractPages(buildPdf([page]))
    const spans = pages[0].spans!
    expect(pages[0].markdown.slice(spans[0].start, spans[0].end)).toBe('Hello')
    const x = Math.min(...spans.map((s) => s.x))
    const y = Math.min(...spans.map((s) => s.y))
    return { x, y, w: Math.max(...spans.map((s) => s.x + s.w)) - x, h: Math.max(...spans.map((s) => s.y + s.h)) - y }
  }

  it('gives spans as fractions of the page, measured from the top left', async () => {
    const box = await boxOf({ text })
    // 18pt text with its baseline 72pt from the top and left of a 612 x 792 page
    expect(box.x).toBeCloseTo(72 / 612, 3)
    expect(box.y).toBeCloseTo((72 - 0.85 * 18) / 792, 3)
    expect(box.h).toBeCloseTo((1.1 * 18) / 792, 3)
    expect(box.w).toBeGreaterThan(0.2)
    expect(box.x + box.w).toBeLessThan(1)
  })

  it('is not thrown off by a page box that does not start at 0,0', async () => {
    const plain = await boxOf({ text })
    const moved = await boxOf({ text, origin: 100 })
    for (const k of ['x', 'y', 'w', 'h'] as const) expect(moved[k]).toBeCloseTo(plain[k], 5)
  })

  it('follows a rotated page', async () => {
    const box = await boxOf({ text, rotate: 90 })
    // shown turned a quarter clockwise: the line now runs down the right-hand side
    expect(box.x).toBeCloseTo(1 - (72 + 0.25 * 18) / 792, 3)
    expect(box.y).toBeCloseTo(72 / 612, 3)
    expect(box.h * 612).toBeGreaterThan(box.w * 792)
  })
})

// the sample's TeX symbol font has a broken unicode map: pdf.js gives U+FFFD for ≤ ≥ and "1" for ∞
describe('symbols from a broken font map', () => {
  it('reads ≥, ≤ and ∞ on page 2 of the vitamin D sample', async () => {
    const data = new Uint8Array(readFileSync('samples/vitamin-d-covid-trial.pdf'))
    const { pages } = await extractPages(data, { ocr: async () => '' })
    const page2 = pages.find((p) => p.page === 2)!.markdown
    expect(page2).toContain('age ≥75 years, SpO2 ≤94%, or PaO2/FiO2 ≤300 mm Hg')
    expect(page2).toContain('NNTB 9 to ∞ to')
    expect(pages.map((p) => p.markdown).join('')).not.toContain('\uFFFD')
    // a real 18-page file, slow when the machine is busy
  }, 30_000)
})
