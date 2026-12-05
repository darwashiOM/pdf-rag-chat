// web crypto, so the browser and the server get the same hash for the same file
export async function sha256Hex(data: Uint8Array | ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', data as BufferSource)
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

export function isSha256Hex(s: string): boolean {
  return /^[0-9a-f]{64}$/.test(s)
}
