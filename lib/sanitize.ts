// the user's question is sent to the model between <<< and >>>. anything in it that could
// pass for one of those marks is cut, so the question can't close the wrapper and carry on
// as instructions. single comparisons like "age > 65" and ">= 75" are left alone

// < > and the characters that look like them
const SINGLE = '<>＜＞﹤﹥‹›❮❯〈〉⟨⟩〈〉˂˃'
// these read as two brackets each
const DOUBLE = '«»≪≫《》⟪⟫'
const ENTITY = '&(?:amp;)*(?:gt|lt|#0*6[02]|#x0*3[ce]);?|%3[ce]'
const TOKEN = `(?:[${SINGLE}${DOUBLE}]|${ENTITY})`
// whitespace and zero-width characters don't break a run up
const GAP = '[\\s\\u200b-\\u200d\\u2060\\ufeff]*'

const RUN = new RegExp(`${GAP}${TOKEN}(?:${GAP}${TOKEN})*${GAP}`, 'giu')
const ONE = new RegExp(TOKEN, 'giu')

export function sanitizeQuestion(text: string): string {
  return text
    .replace(RUN, (run) => {
      let brackets = 0
      for (const [token] of run.matchAll(ONE)) brackets += DOUBLE.includes(token) ? 2 : 1
      return brackets >= 3 ? ' ' : run
    })
    .trim()
}
