import { describe, expect, it } from 'vitest'
import { isSha256Hex, sha256Hex } from '@/lib/hash'

const ABC = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
const EMPTY = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'

describe('sha256Hex', () => {
  it('matches the known digest for "abc"', async () => {
    expect(await sha256Hex(new TextEncoder().encode('abc'))).toBe(ABC)
  })

  it('hashes empty input', async () => {
    expect(await sha256Hex(new Uint8Array())).toBe(EMPTY)
  })

  it('gives the same answer for an ArrayBuffer and a Uint8Array', async () => {
    const bytes = new TextEncoder().encode('abc')
    expect(await sha256Hex(bytes.buffer)).toBe(ABC)
  })

  it('only hashes the view, not the whole underlying buffer', async () => {
    const big = new TextEncoder().encode('xxabcxx')
    expect(await sha256Hex(big.subarray(2, 5))).toBe(ABC)
  })

  it('changes when one byte changes', async () => {
    expect(await sha256Hex(new TextEncoder().encode('abd'))).not.toBe(ABC)
  })
})

describe('isSha256Hex', () => {
  it('accepts a lowercase digest', () => {
    expect(isSha256Hex(ABC)).toBe(true)
  })

  it('rejects uppercase, wrong length and junk', () => {
    expect(isSha256Hex(ABC.toUpperCase())).toBe(false)
    expect(isSha256Hex(ABC.slice(1))).toBe(false)
    expect(isSha256Hex(ABC + 'a')).toBe(false)
    expect(isSha256Hex('z'.repeat(64))).toBe(false)
    expect(isSha256Hex('')).toBe(false)
  })
})
