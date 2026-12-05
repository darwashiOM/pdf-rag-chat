import { crc32, deflateSync } from 'node:zlib'

// "bigger than a logo": both sides and the area have to clear these
export const MIN_OCR_SIDE = 200
export const MIN_OCR_AREA = 90_000
// vision models shrink anything larger anyway, so don't upload more than this
export const MAX_PNG_SIDE = 2048

export function isWorthOcr({ width, height }: { width: number; height: number }): boolean {
  return width >= MIN_OCR_SIDE && height >= MIN_OCR_SIDE && width * height >= MIN_OCR_AREA
}

function pngChunk(type: string, data: Uint8Array): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
  const out = Buffer.alloc(body.length + 8)
  out.writeUInt32BE(data.length, 0)
  body.copy(out, 4)
  out.writeUInt32BE(crc32(body), body.length + 4)
  return out
}

// rgba pixels -> rgb png, flattened onto white and shrunk by a whole factor to fit MAX_PNG_SIDE
export function toPng(rgba: Uint8Array, width: number, height: number): Uint8Array {
  const f = Math.ceil(Math.max(width, height) / MAX_PNG_SIDE)
  const w = Math.floor(width / f)
  const h = Math.floor(height / f)
  const stride = w * 3 + 1 // each row starts with a filter byte, left at 0
  const raw = Buffer.alloc(stride * h)
  const n = f * f
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let r = 0
      let g = 0
      let b = 0
      for (let dy = 0; dy < f; dy++) {
        let i = ((y * f + dy) * width + x * f) * 4
        for (let dx = 0; dx < f; dx++, i += 4) {
          const a = rgba[i + 3]
          const white = 255 * (255 - a)
          r += rgba[i] * a + white
          g += rgba[i + 1] * a + white
          b += rgba[i + 2] * a + white
        }
      }
      const o = y * stride + 1 + x * 3
      raw[o] = Math.round(r / (255 * n))
      raw[o + 1] = Math.round(g / (255 * n))
      raw[o + 2] = Math.round(b / (255 * n))
    }
  }

  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 2 // rgb
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', new Uint8Array(0)),
  ])
}
