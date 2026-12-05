import './env'
import { readFileSync } from 'node:fs'

async function main() {
  const { sql } = await import('../lib/db')
  const statements = readFileSync('db/schema.sql', 'utf8')
    .replace(/--.*$/gm, '')
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean)
  for (const s of statements) await sql.query(s)
  const [row] = await sql`select extversion from pg_extension where extname = 'vector'`
  console.log(`schema applied, pgvector ${row?.extversion}`)
}

main().catch((e) => {
  console.error(e.message)
  process.exit(1)
})
