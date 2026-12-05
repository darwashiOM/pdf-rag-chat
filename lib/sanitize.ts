// the user's question is sent to the model between <<< and >>>. anything in it that could
// pass for one of those marks is cut, so the question can't close the wrapper and carry on
// as instructions. single comparisons like "age > 65" and ">= 75" are left alone

// < > and the characters that look like them
const SINGLE = '<>＜＞﹤﹥‹›❮❯〈〉⟨⟩〈〉˂˃ᐸᐳ'
// these read as two brackets each
const DOUBLE = '«»≪≫《》⟪⟫'
// and these as three
const TRIPLE = '⋘⋙'
const ENTITY = '&(?:amp;)*(?:gt|lt|#0*6[02]|#x0*3[ce]);?|%3[ce]'
const TOKEN = `(?:[${SINGLE}${DOUBLE}${TRIPLE}]|${ENTITY})`
// nothing invisible breaks a run up: whitespace, control and format characters (zero-width,
// soft hyphen, bidi marks, tags), combining marks, and the blank-looking fillers
const GAP = '[\\s\\p{Cc}\\p{Cf}\\p{Mn}\\u115f\\u1160\\u2800\\u3164\\uffa0]*'

const RUN = new RegExp(`${GAP}${TOKEN}(?:${GAP}${TOKEN})*${GAP}`, 'giu')
const ONE = new RegExp(TOKEN, 'giu')
// chat-template tokens like <|im_start|>
const SPECIAL = /<\|[^<>|]{0,40}\|>/g

export function sanitizeQuestion(text: string): string {
  return text
    .replace(SPECIAL, ' ')
    .replace(RUN, (run) => {
      let brackets = 0
      for (const [token] of run.matchAll(ONE)) brackets += TRIPLE.includes(token) ? 3 : DOUBLE.includes(token) ? 2 : 1
      return brackets >= 3 ? ' ' : run
    })
    .trim()
}
