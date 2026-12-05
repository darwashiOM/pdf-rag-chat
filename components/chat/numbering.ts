// Citation numbers as the reader sees them: 1, 2, 3 in order of first use, one per cited passage.
// The model's own [n] is a retrieval rank and says nothing useful on the page.

// one pill in the answer, in reading order. sentence is what /api/highlight picked for the claim,
// left out while the lookup is pending or when it came back empty
export type Occurrence = { chunkId: string; claim: string; sentence?: string }

// first = index of the occurrence that introduced this number
export type Numbered = { n: number; first: number; chunkId: string; claim: string; sentence: string }

const flat = (s: string) => s.replace(/\s+/g, ' ').trim()

// two claims that land on the same sentence are the same passage; unresolved ones fall back to the claim
function keyOf(o: Occurrence): string {
  const sentence = flat(o.sentence ?? '')
  return sentence ? `${o.chunkId}\ns\n${sentence}` : `${o.chunkId}\nc\n${flat(o.claim)}`
}

export function numberCitations(occurrences: Occurrence[]): { numbers: number[]; citations: Numbered[] } {
  const byKey = new Map<string, number>()
  const citations: Numbered[] = []
  const numbers = occurrences.map((o, first) => {
    const key = keyOf(o)
    let n = byKey.get(key)
    if (n === undefined) {
      n = citations.length + 1
      byKey.set(key, n)
      citations.push({ n, first, chunkId: o.chunkId, claim: o.claim, sentence: flat(o.sentence ?? '') })
    }
    return n
  })
  return { numbers, citations }
}

// [1][1] reads as one pill: drops a number that repeats the one right before it
export function collapseAdjacent(numbers: number[]): number[] {
  return numbers.filter((n, i) => i === 0 || n !== numbers[i - 1])
}
