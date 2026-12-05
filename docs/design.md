# PDF RAG chat: design

Date: 2026-12-05. Status: awaiting approval.

## Intent

A take-home for Rejoy Health (3–4 hour budget). Users upload PDFs and ask
questions about them. Answers come from the documents only, cite filename and
page, and say so plainly when the documents don't contain the answer.

Rejoy sells clinical AI tools and the assignment's own example asks about
dosage, so the things most likely to be graded hardest are: correct citations,
exact numbers, and a firm refusal instead of a guess. (Inferred from their
marketing and the README, not confirmed.)

Deliverables: public GitHub repo with README and sample PDFs, live Vercel
deployment, an unedited recording of the whole build, a short architecture
write-up, example test questions, and a note on how AI tools were used.

## Goals

- Upload one or more PDFs; see them in a document list with status.
- Ask questions in a chat; retrieval runs across all uploaded documents.
- Every answer shows citations as "filename p. N"; clicking one opens that
  page of the original PDF.
- A question the documents don't answer gets one fixed "not found" sentence.
- Clear errors for scanned, encrypted, corrupt or oversized PDFs.
- Works on the live deployment with files larger than 4.5 MB.

## Non-goals

- Login, accounts, or per-user isolation. One shared document library.
- OCR for scanned PDFs.
- Reranking, hybrid search, semantic chunking, table reconstruction.
- Chat history persistence across reloads.
- Using CoderBaba (decided: not used; the write-up will say Claude Code and
  Codex were used instead).

## Anti-goals

- An answer that states something the cited page doesn't say.
- A citation pointing at the wrong page.
- Anything that works locally and breaks on Vercel.
- Complexity a grader has to dig through. They said simple beats elaborate.

## Constraints

- Next.js is required. Deploy target is Vercel Hobby.
- Vercel rejects request bodies over 4.5 MB, so PDFs can't be posted to a
  route handler. Functions get up to 300 s and 2 GB.
- OpenAI key has a $15 cap. Prompt experiments run through the local Codex
  CLI session, not the API key. The real model gets a short confirmation run
  at the end (cents). Codex runs a different model from the app, so that
  confirmation run is required, not optional.
- The env var for the key is `OPEN_AI_KEY` (not the SDK default
  `OPENAI_API_KEY`), so the OpenAI provider is created with an explicit key.
- Node 24+ everywhere (unpdf and AI SDK v7 need it; local is 25.9, Vercel
  default is 26).

## Approaches considered

**A. Server extraction with files in Vercel Blob (chosen).** Browser uploads
the PDF straight to a public Blob store, then asks the server to ingest it by
URL. The server extracts, chunks, embeds and stores. PDFs survive a reload, so
citations stay clickable, and the server never trusts client-supplied text.
Costs one extra service and an untested server PDF library.

**B. Extract in the browser, send only text.** The viewer already ships
pdf.js, so the browser could extract per-page text and post JSON. No server
PDF parsing. But the PDF still has to be stored somewhere for the viewer, and
ingestion would trust whatever text the client sends. Kept as the fallback if
unpdf misbehaves on Vercel.

**C. No file storage at all.** Render the picked file from memory. Least
setup, but PDFs vanish on reload while their chunks remain, so citations stop
working for any grader who refreshes. Rejected.

Chosen: A, by the owner, with B as the fallback.

## Decisions made by the owner

- OpenAI embeddings with Postgres pgvector.
- Chat model `gpt-4.1-mini`. (Noted at decision time: `gpt-6-luna` is priced
  lower. The model name is one env var, `CHAT_MODEL`.)
- unpdf for extraction, with page text converted to markdown.
- Database and file store created through the Vercel CLI under the
  "rivr-share's projects" team.
- Repo `darwashiOM/pdf-rag-chat`, public. Commits as
  `darwashiOM <darwashi@udel.edu>`, no AI attribution.
- No CoderBaba.

The commit identity above was chosen for this repo on 2026-12-05 and
overrides the machine-wide default (`malekbinanas9@gmail.com`), which isn't
on the darwashiOM account.

## Calls made while writing this (not yet confirmed by the owner)

- **Partly answerable questions get a partial answer.** If the sources cover
  the adult dose but not the paediatric one, the answer gives the adult dose
  with its citation and says the documents don't cover the rest. The fixed
  not-found sentence is only for when nothing in the sources answers the
  question. Golden rows keep one `answerable` flag; a partial row is
  `answerable: true` with a `mustInclude` for the part that exists.
- **The live library is seeded with the two sample PDFs** so graders can ask
  questions straight away. One database for local and live. A
  `npm run reset` script wipes documents, chunks and blobs and re-ingests the
  samples; it runs once before submission so test uploads don't leak into
  graders' answers. Delete stays available to everyone, samples included,
  and the README says how to restore them.

## Open: the recording

The assignment wants an unedited recording from initial setup onward. Not
yet decided by the owner: whether planning and provisioning done before the
recording started are acceptable off camera, whether it must be one
continuous take, and whether risky pieces (unpdf on Vercel) may be tried
beforehand. Secrets stay off screen regardless: env files are never opened
or printed, and Vercel env values are set through the CLI from the file.

## Already provisioned

- GitHub repo, empty, `origin` set.
- Vercel project `pdf-rag-chat`, linked locally.
- Neon database `pdf-rag-chat-db` (free plan, iad1), connected to the
  project. pgvector not yet enabled; no schema yet.
- Public Blob store `pdf-rag-chat-files` (iad1), connected.
- `.env` holds `OPEN_AI_KEY`; `.env.local` holds `DATABASE_URL`,
  `DATABASE_URL_UNPOOLED`, `BLOB_READ_WRITE_TOKEN`. Both git-ignored.
- `OPEN_AI_KEY` is not yet set on Vercel. It gets added at deploy time.

## Stack

| Piece | Choice |
|---|---|
| Framework | Next.js 16.5 App Router, TypeScript, Tailwind |
| Upload | `@vercel/blob` client upload, public store, random suffix |
| Extraction | `unpdf` 2.2.x (`extractTextItems`, `inspectPages`) |
| Database | Neon Postgres, pgvector, `@neondatabase/serverless`, raw SQL |
| Embeddings | `text-embedding-3-small`, 1536 dims |
| Chat | AI SDK v7 (`ai`, `@ai-sdk/openai`, `@ai-sdk/react`), `gpt-4.1-mini` |
| Viewer | `react-pdf`, one page at a time |
| Tests | vitest (offline) plus a golden-question script |

These libraries changed recently. Build against current docs, not memory:
AI SDK v7 renamed `system` to `instructions`, `useChat` uses `sendMessage`
and a transport, and the response helper is `createUIMessageStreamResponse`.

## Data model

```sql
create extension if not exists vector;

create table documents (
  id uuid primary key default gen_random_uuid(),
  filename text not null,
  blob_url text not null,
  page_count int,
  status text not null default 'processing',  -- processing | ready | failed
  error text,
  created_at timestamptz not null default now()
);

create table chunks (
  id bigserial primary key,
  document_id uuid not null references documents on delete cascade,
  page int not null,            -- 1-based physical page index
  chunk_index int not null,
  heading text,                 -- nearest markdown heading, if any
  content text not null,
  embedding vector(1536) not null
);
create index on chunks (document_id);
```

No vector index. Exact scan has perfect recall and takes milliseconds at this
size; the README says where HNSW would come in.

## Routes

- `POST /api/upload`: Blob token exchange only. PDF content type, size cap
  (25 MB), random suffix.
- `POST /api/ingest`: body `{ url, filename }`. Only accepts URLs on our own
  Blob store host. `maxDuration = 300`. Returns
  `{ documentId, pages, chunks }` or a 4xx with a readable message.
- `GET /api/documents`: list. `DELETE /api/documents/[id]`: remove the rows
  and the blob.
- `POST /api/chat`: retrieval plus streamed answer.

## Ingest pipeline

1. Insert a `documents` row with status `processing`.
2. Fetch the bytes. Open with `getDocumentProxy`. Encrypted or corrupt files
   fail here: mark the row `failed`, return 422.
3. Reject over 300 pages.
4. `inspectPages` to spot scanned pages (visible text under 20 chars and
   image coverage over 0.8). If no page has usable text, fail with "this PDF
   has no selectable text; OCR isn't supported". Otherwise skip the empty
   pages and report "indexed X of Y pages".
5. `extractTextItems`, then **page to markdown** (pure function, unit
   tested):
   - Group items into lines by `y`, order by `x`, join.
   - Body font size is the most common size on the page, weighted by
     characters.
   - A short line clearly larger than body size becomes a heading: `#` for
     the largest tier, `##` for the next.
   - Lines close together merge into a paragraph; a larger gap is a blank
     line. A line starting with a bullet glyph or `1.` becomes a list item.
   - Tables are not reconstructed; cells come out as lines of text.
6. **Chunk within each page** (pure function, unit tested). Target about
   2,000 characters with about 300 overlap, split on blank lines first, then
   sentences. No chunk crosses a page, so each has exactly one page number.
   Each chunk records the nearest heading above it, carried over from earlier
   pages when the page has none. The text that gets embedded is
   `filename > heading` on one line, then the chunk.
7. Embed in batches of 100 with `embedMany`. Insert each batch with
   `sql.query` and generated placeholders, embedding passed as a
   `JSON.stringify` string cast to `::vector`.
8. Mark `ready`. On any failure, delete the document's chunks and mark it
   `failed` with the message, so a retry starts clean.

## Chat pipeline

Retrieve-then-generate, one model call per turn.

1. Query text is the latest user message. If there's an earlier user
   message, prepend it, so follow-ups like "and for children?" retrieve
   sensibly without an extra model call.
2. Embed it and take the top 8 chunks by cosine distance across all `ready`
   documents.
3. If there are no chunks at all (no documents), return the not-found
   sentence without calling the model.
4. Build numbered sources: `[1] (report.pdf, p. 4)` followed by the text.
5. Instructions to the model, in outline: answer only from the numbered
   sources; put `[n]` after each claim; copy numbers, doses and units exactly
   as written; if the sources don't contain the answer, reply with exactly
   `I couldn't find that in the uploaded documents.` and nothing else; a
   source on the same topic that doesn't answer the question counts as not
   found.
6. Stream with `createUIMessageStream`: write one persistent `data-sources`
   part (`[{ n, documentId, filename, page, url, snippet }]`), then merge
   the `streamText` output.

No similarity threshold at first. The numbers for one are anecdotal and it
fails on near-miss questions anyway. Add one only if the confirmation run
shows the model answering off-topic questions.

## Interface

```
┌─────────────────┬──────────────────────────────┬────────────────────┐
│ Documents       │ Chat                         │ report.pdf  p. 4   │
│ [ Upload PDFs ] │                              │ ┌────────────────┐ │
│                 │  Q: What dose is recommended?│ │                │ │
│ ● report.pdf    │                              │ │   page image   │ │
│   18 pages      │  A: 500 mg IM once [1].      │ │                │ │
│ ◌ guide.pdf     │     [report.pdf p. 4]        │ └────────────────┘ │
│   processing…   │                              │  ‹ 4 / 18 ›        │
│ ✕ scan.pdf      │ ┌──────────────────────────┐ │  Open original     │
│   no text layer │ │ Ask about your documents │ │                    │
└─────────────────┴─┴──────────────────────────┴─┴────────────────────┘
```

- Left: upload (multiple files, drag and drop), per-file status and error,
  delete.
- Middle: chat. `[n]` in the answer becomes a chip reading "filename p. N".
  Only numbers that exist in the sources become chips. On the not-found
  sentence, no sources are shown.
- Right: appears when a chip is clicked. One page rendered with prev/next,
  and an "Open original" link (`url#page=N`) that is always visible, since
  the default pdf.js build doesn't cover older Safari.
- Empty states: no documents yet; documents still processing.
- On narrow screens the viewer opens as a full-screen sheet.

## Testing

- **Unit, offline (`npm test`)**: page-to-markdown (headings, paragraphs,
  empty page), chunker (one page per chunk, size and overlap bounds, heading
  carried, blank pages give nothing, deterministic), citation parser (maps
  `[n]`, drops unknown numbers, hides sources on the not-found sentence).
- **Golden questions (`npm run eval`)**: 6–8 rows over the sample PDFs,
  shaped `{ question, expectFile, expectPages, mustInclude, answerable }`,
  with expected pages as an any-of set. Prints retrieval hit rate, answer
  checks and refusal accuracy. Includes two unanswerable questions and one
  near-miss (on topic, not answered). Calls the real API, so it's separate
  from `npm test`. Output goes in the README.
- **Prompt iteration**: done with `codex exec` over saved retrieval output,
  so it costs nothing on the API key. Final wording confirmed with one eval
  run on `gpt-4.1-mini`.
- **Deployed check**: upload a file over 4.5 MB on the live URL, ask an
  answerable and an unanswerable question, click a citation.

## Sample PDFs

Committed under `samples/` with a `SOURCES.md` listing URL and licence:

- CDC, "Update to CDC's Treatment Guidelines for Gonococcal Infection, 2020"
  (public domain, about 6 pages). Must be downloaded in a browser; cdc.gov
  blocks scripted downloads.
- PLOS Medicine, COVIT-TRIAL vitamin D paper (CC BY, 18 pages).

Expected pages in the golden set are checked by hand against the PDFs
before they're trusted.

## Build order

1. Scaffold, schema, then upload → extract → `next build` passing, and a
   first deploy. This is where the untested library risk is.
2. Markdown and chunking with unit tests; embed and insert.
3. Chat route.
4. Interface: document list, chat, chips, viewer.
5. Error cases.
6. Samples, golden script, prompt tuning, confirmation run.
7. Final deploy and deployed check; README and write-up.

First to cut if time runs short: heading tiers in markdown (fall back to
paragraphs only), the mobile sheet, document delete.

## Left to the builder

- Exact markdown thresholds (how much larger than body counts as a heading),
  tuned on the two sample PDFs.
- Visual design within the layout above.
- Final prompt wording, found through the Codex iteration.
- Whether `unpdf` needs `serverExternalPackages` in `next.config`.

## Known limits (for the README)

- PDF URLs are public but unguessable. With no login, a private store would
  add a route without adding protection.
- Upload and ingest routes are unauthenticated; limited by content type,
  size and page caps only.
- One shared library: every visitor sees every uploaded document.
- Page numbers are physical page indexes, not printed page labels.

## Changes after approval (2026-12-05, requested by the owner during the build)

These replace the matching parts above.

- **Sessions, not one shared library.** No auth. A random id in an httpOnly
  cookie scopes uploads to the browser that made them. The two samples have
  no session and are visible to everyone; only your own uploads can be
  removed. This is separation, not security.
- **OCR is in.** Images at least 200 px on each side (bigger than a logo) are
  sent to a GPT-4 vision model (`OCR_MODEL`, default `gpt-4.1-mini`) and the
  text is added to that page. Identical images are sent once. At most 20 per
  document. An OCR failure never fails the upload.
- **Duplicates.** The browser hashes the file (SHA-256) and asks the server
  before uploading. The server stores the hash it computes from the bytes it
  receives, and a repeat is not embedded again. Scope: this browser's uploads
  plus the samples.
- **Coverage check.** `npm run coverage` confirms every page with text has
  chunks and that questions aimed at the start, middle, end, tables and back
  matter of each sample retrieve the right page.
- **Sentence highlighting.** Clicking a citation opens the page with the
  supporting sentence highlighted. Highlights are drawn from positions saved
  at ingest (rectangles per sentence, per chunk), not by searching the page
  for the words, so a sentence that occurs twice highlights the cited
  occurrence. The sentence is chosen from inside the cited chunk only.
- **Multiple conversations.** A list of chats kept in the browser. Each
  request carries the conversation so far, so follow-ups work. After 10
  messages the chat says it is getting long and more expensive, and offers a
  new chat.
- **Instant starter questions.** Answers to the starter questions about the
  samples are generated once, stored, and fetched ahead of the click.
- **Tests.** Playwright end-to-end tests at desktop and phone sizes, next to
  the vitest unit tests.
