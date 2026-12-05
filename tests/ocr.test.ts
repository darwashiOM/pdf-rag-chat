import { inflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { MAX_PNG_SIDE, isWorthOcr, toPng } from '@/lib/pdf/images'
import { cleanOcrText, ocrAll } from '@/lib/pdf/ocr'

describe('isWorthOcr', () => {
  it('needs both sides to be at least 200px', () => {
    expect(isWorthOcr({ width: 200, height: 450 })).toBe(true)
    expect(isWorthOcr({ width: 199, height: 2000 })).toBe(false)
    expect(isWorthOcr({ width: 2000, height: 199 })).toBe(false)
  })

  it('needs an area of at least 90,000px', () => {
    expect(isWorthOcr({ width: 300, height: 300 })).toBe(true)
    expect(isWorthOcr({ width: 300, height: 299 })).toBe(false)
    expect(isWorthOcr({ width: 200, height: 200 })).toBe(false)
  })
})

// just enough png reading to check our own encoder
function readPng(png: Uint8Array) {
  const buf = Buffer.from(png)
  const idat = buf.indexOf('IDAT')
  return {
    signature: buf.subarray(0, 8).toString('latin1'),
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
    raw: inflateSync(buf.subarray(idat + 4, idat + 4 + buf.readUInt32BE(idat - 4))),
  }
}

describe('toPng', () => {
  it('writes rgb rows and flattens transparency onto white', () => {
    // red, transparent / half-transparent black, blue
    const rgba = new Uint8Array([255, 0, 0, 255, 9, 9, 9, 0, 0, 0, 0, 128, 0, 0, 255, 255])
    const png = readPng(toPng(rgba, 2, 2))
    expect(png.signature).toBe('\x89PNG\r\n\x1a\n')
    expect([png.width, png.height]).toEqual([2, 2])
    expect([...png.raw]).toEqual([0, 255, 0, 0, 255, 255, 255, 0, 127, 127, 127, 0, 0, 255])
  })

  it('shrinks an oversized image by a whole factor', () => {
    const width = MAX_PNG_SIDE + 2
    const rgba = new Uint8Array(width * 4 * 4)
    // left half black, right half white, all opaque
    for (let i = 0; i < width * 4; i++) rgba.set(i % width < width / 2 ? [0, 0, 0, 255] : [255, 255, 255, 255], i * 4)
    const png = readPng(toPng(rgba, width, 4))
    expect([png.width, png.height]).toEqual([width / 2, 2])
    expect(png.raw[1]).toBe(0)
    expect(png.raw[png.raw.length - 1]).toBe(255)
  })
})

describe('cleanOcrText', () => {
  it('treats NONE and blank replies as no text', () => {
    expect(cleanOcrText('NONE')).toBe('')
    expect(cleanOcrText(' none.\n')).toBe('')
    expect(cleanOcrText('   ')).toBe('')
  })

  it('keeps real text, even when it mentions none', () => {
    expect(cleanOcrText(' None of the patients died \n')).toBe('None of the patients died')
  })
})

describe('ocrAll', () => {
  const job = (page: number, id: number) => ({ page, png: new Uint8Array([id]) })

  it('groups text by page in image order and drops NONE', async () => {
    const { texts, failed } = await ocrAll([job(2, 1), job(2, 2), job(5, 3), job(7, 4)], async (png) =>
      png[0] === 3 ? 'NONE' : `text ${png[0]}`,
    )
    expect(failed).toBe(0)
    expect([...texts]).toEqual([
      [2, ['text 1', 'text 2']],
      [7, ['text 4']],
    ])
  })

  it('keeps going when one call fails', async () => {
    const { texts, failed } = await ocrAll([job(1, 1), job(2, 2)], async (png) => {
      if (png[0] === 1) throw new Error('boom')
      return 'fine'
    })
    expect(failed).toBe(1)
    expect([...texts]).toEqual([[2, ['fine']]])
  })

  it('runs at most 4 calls at once', async () => {
    let running = 0
    let peak = 0
    await ocrAll(
      Array.from({ length: 10 }, (_, i) => job(i + 1, i)),
      async () => {
        peak = Math.max(peak, ++running)
        await new Promise((r) => setTimeout(r, 5))
        running--
        return 'x'
      },
    )
    expect(peak).toBe(4)
  })
})
