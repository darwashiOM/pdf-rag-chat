# PDF RAG chat implementation plan

**Goal:** A Next.js app on Vercel where users upload PDFs and get cited,
grounded answers, with a firm "not found" when the documents don't answer.

**Architecture:** Browser uploads PDFs to Vercel Blob; a route handler
extracts per-page markdown with unpdf, chunks within pages, embeds with
OpenAI and stores in Neon pgvector. Chat is retrieve-then-generate with
sources streamed alongside the answer.

**Tech stack:** Next.js 16 App Router, TypeScript, Tailwind, `@vercel/blob`,
`unpdf`, `@neondatabase/serverless`, AI SDK v7 (`ai`, `@ai-sdk/openai`,
`@ai-sdk/react`), `react-pdf`, vitest.

**Spec:** `docs/design.md`

## Global constraints

- Node 24+. No `export const runtime` or `dynamic` exports.
- OpenAI key env var is `OPEN_AI_KEY`; always go through `lib/openai.ts`.
- Chat model from `process.env.CHAT_MODEL ?? 'gpt-4.1-mini'`. Embeddings
  `text-embedding-3-small`, 1536 dims.
- Not-found sentence, exact: `I couldn't find that in the uploaded documents.`
- Pages are 1-based physical indexes everywhere.
- Never print or open `.env` / `.env.local`.
- Check library APIs against the installed types in `node_modules` and
  current docs, not memory. AI SDK v7, Next 16 and unpdf 2 all changed.
- While tracks run in parallel: touch only your own files, don't run
  `npm install`, `next build` or `next dev`, don't commit. Verify with
  `npx tsc --noEmit` and `npx vitest run <your test files>`.
- Comments short and only where the why isn't obvious.

## Review focus

1. A PDF with no text layer: upload ends in a clear "no selectable text"
   error, not a silent zero-chunk document. (Track B, extract test.)
2. A question on topic but not answered by the sources: the fixed sentence,
   no chips. (Golden set near-miss row.)
3. The model cites `[9]` when only 8 sources exist: no chip, no crash.
   (Track C, citations test.)
4. A file over 4.5 MB on the live site: uploads and ingests. (Deployed
   check.)
5. An ingest URL that isn't on our Blob store: rejected with 400. (Track B,
   route validation test on the pure URL check.)

## Shared interfaces (`lib/types.ts`, written in task 0)

```ts
export const NOT_FOUND = "I couldn't find that in the uploaded documents."

export type TextItem = { str: string; x: number; y: number; width: number;
  height: number; fontSize: number; hasEOL: boolean }
export type PageText = { page: number; markdown: string }
export type Chunk = { page: number; chunkIndex: number;
  heading: string | null; content: string }
export type Source = { n: number; documentId: string; filename: string;
  page: number; url: string; snippet: string }
export type RetrievedChunk = Source & { content: string; score: number }
export type DocStatus = 'processing' | 'ready' | 'failed'
export type DocumentRow = { id: string; filename: string; blobUrl: string;
  pageCount: number | null; status: DocStatus; error: string | null;
  createdAt: string }
export type ChatMessage = UIMessage<never, { sources: Source[] }>
export class IngestError extends Error { status: number }
```

## Task 0: foundation (main session, before the tracks)

- Scaffold Next.js with TypeScript, Tailwind, App Router, no `src/` dir.
- Install all dependencies for every track, plus vitest and tsx.
- `lib/types.ts`, `lib/db.ts` (`export const sql = neon(DATABASE_URL)`),
  `lib/openai.ts` (provider built with `OPEN_AI_KEY`).
- `db/schema.sql` from the design; `scripts/migrate.ts`; run it.
- `package.json` scripts: `test`, `eval`, `reset`, `migrate`.
- Verify: `npx tsc --noEmit` clean, `select extversion from pg_extension
  where extname='vector'` returns a row.

## Track A: markdown and chunking (pure, offline)

**Files:** `lib/pdf/markdown.ts`, `lib/chunk.ts`,
`tests/markdown.test.ts`, `tests/chunk.test.ts`

**Produces:**
- `pageToMarkdown(items: TextItem[]): string`
- `chunkPages(pages: PageText[]): Chunk[]`
- `embedInput(filename: string, chunk: Chunk): string` giving
  `"<filename> > <heading>\n<content>"`, or `"<filename>\n<content>"`
  when heading is null.

**Rules pinned by the spec:** lines grouped by `y`; body size is the
most common font size weighted by characters; a line under 120 characters
whose size is at least 1.15× body is a heading (`#` largest tier, `##`
otherwise); vertical gap over 1.5× line height starts a new paragraph;
bullet glyphs and `1.` become list items. Chunks target 2,000 characters,
300 overlap, split on blank lines then sentences, never cross a page, carry
the nearest heading (inherited from earlier pages when a page has none).

**Tests (write first, watch fail):**
- markdown: larger line becomes `# `; two close lines merge into one
  paragraph; gap gives a blank line; empty items give `''`; items out of
  order are sorted by position.
- chunk: every chunk's `page` matches its source page; no content over
  2,400 characters; consecutive chunks on a long page share overlap text;
  whitespace-only page gives no chunks; heading inherited onto next page;
  same input twice gives deep-equal output; `chunkIndex` runs 0..n-1 over
  the document.

## Track B: storage and ingest

**Files:** `lib/pdf/extract.ts`, `lib/embed.ts`, `lib/ingest.ts`,
`lib/blob-url.ts`, `lib/documents.ts`, `app/api/upload/route.ts`,
`app/api/ingest/route.ts`, `app/api/documents/route.ts`,
`app/api/documents/[id]/route.ts`, `tests/blob-url.test.ts`,
`tests/extract.test.ts`

**Consumes:** Track A's three functions, `sql`, `openai` provider.

**Produces:**
- `extractPages(data: Uint8Array): Promise<{ totalPages: number;
  pages: PageText[]; skipped: number }>`; throws `IngestError` (422) for
  encrypted or corrupt files, over 300 pages, or no usable text.
- `embedTexts(texts: string[]): Promise<number[][]>` (batches of 100),
  `embedQuery(text: string): Promise<number[]>`
- `isOwnBlobUrl(url: string): boolean` (https, host ends with
  `.public.blob.vercel-storage.com`)
- `ingestDocument(input: { url: string; filename: string }):
  Promise<{ documentId: string; pages: number; chunks: number;
  skipped: number }>`; on failure deletes chunks, marks the row failed with
  the message, rethrows.
- `listDocuments(): Promise<DocumentRow[]>`,
  `deleteDocument(id: string): Promise<void>` (rows and blob)
- Routes as in the design. Upload: PDF only, 25 MB cap, random suffix.
  Ingest: `maxDuration = 300`, 400 for a foreign URL, `IngestError.status`
  with `{ error }` otherwise.

**Tests:** `isOwnBlobUrl` accepts a store URL, rejects `http:`, another
host, and a lookalike suffix host (`evil.com/x.public.blob...`). Extract:
a tiny text PDF built in the test gives one page containing its text;
random bytes throw `IngestError` with status 422.

## Track C: retrieval, prompt, chat route

**Files:** `lib/retrieve.ts`, `lib/prompt.ts`, `lib/rag.ts`,
`lib/citations.ts`, `app/api/chat/route.ts`, `tests/citations.test.ts`,
`tests/prompt.test.ts`

**Consumes:** `embedQuery` from Track B (signature above), `sql`.

**Produces:**
- `retrieve(query: string, k?: number): Promise<RetrievedChunk[]>`
  (default 8, `ready` documents only, ordered by `<=>`, `n` is 1..k)
- `buildQuery(userTexts: string[]): string` (last message, prefixed by the
  previous one when present)
- `INSTRUCTIONS: string`, `buildSourcesBlock(chunks: RetrievedChunk[]): string`
  giving `[n] (filename, p. N)\n<content>` blocks
- `prepare(userTexts: string[]): Promise<{ sources: Source[];
  instructions: string; context: string } | null>`; null when nothing was
  retrieved. Used by the chat route and the eval script.
- `splitCitations(text: string, sources: Source[]): Array<{ type: 'text';
  text: string } | { type: 'cite'; source: Source }>`
- `isNotFound(text: string): boolean` (trimmed, tolerant of trailing
  whitespace and a missing final period)
- Chat route: `maxDuration = 60`; writes one persistent `data-sources`
  part, then merges the model stream; when `prepare` is null, streams the
  not-found sentence without a model call.

**Prompt behaviour:** as in design §Chat pipeline step 5, plus partial
answers per the design's "calls made" section.

**Tests:** `splitCitations` turns `a [1] b [2].` into text/cite/text/cite/
text; `[9]` with 2 sources stays plain text; `[1][2]` adjacent gives two
cites; `isNotFound` true for the exact sentence and with trailing newline,
false for an answer that merely contains it; `buildQuery` with one and two
messages; `buildSourcesBlock` format.

## Track D: interface

**Files:** `app/page.tsx`, `app/layout.tsx`, `app/globals.css`,
`components/DocumentPanel.tsx`, `components/Chat.tsx`,
`components/AnswerText.tsx`, `components/PdfViewer.tsx`,
`components/PdfViewerInner.tsx`

**Consumes:** routes from B and C, `ChatMessage`, `Source`, `DocumentRow`,
`splitCitations`, `isNotFound`.

**Behaviour:** layout and states as in design §Interface. Upload with
`upload()` from `@vercel/blob/client` then POST `/api/ingest`, one request
per file, in parallel. Document list polls nothing; it refetches after each
upload or delete. `react-pdf` loaded through `next/dynamic` with
`ssr: false` from a client component, worker set in the same module as
`<Document>`. Chips only for cites; no sources on the not-found sentence.
"Open original" link always visible in the viewer.

## Track E: samples and scripts

**Files:** `samples/*.pdf`, `samples/SOURCES.md`, `eval/golden.json`,
`scripts/eval.ts`, `scripts/reset.ts`

**Consumes:** `prepare`, `ingestDocument`, `listDocuments`,
`deleteDocument`, `isNotFound`.

- `reset.ts`: delete every document, upload each sample to Blob, ingest.
- `eval.ts`: for each golden row run `prepare` then `generateText`; print
  retrieval hit, answer check (normalised `mustInclude`, cites an expected
  page), refusal accuracy; exit 1 under 80%.
- Golden pages checked by hand against the PDFs.

## Task 6: integrate (main session, after the tracks)

- `npx tsc --noEmit`, `npm test`, `next build`.
- `npm run reset`, then run the app locally: upload, ask, click a citation.
- Tune `INSTRUCTIONS` through `codex exec` on saved `prepare` output; then
  one `npm run eval` on the real model.
- Independent review of the whole diff; fix what's real.

## Task 7: ship

- Set `OPEN_AI_KEY` and `CHAT_MODEL` on Vercel; deploy; deployed check
  (review focus 4).
- README: setup, architecture and pipeline, example questions, eval output,
  known limits, how AI tools were used.
- A few logical commits, push.
