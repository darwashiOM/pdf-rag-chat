## e2e

Playwright drives the real app in Chromium at two sizes, a 1440x900 desktop and a Pixel 7.
Run `npm run e2e`; it reuses a dev server on http://localhost:3000 or starts one, and needs the same `.env.local` as the app.

What it covers, by file:

- `chat.spec.ts`: a cited answer whose pill opens the PDF on the cited page with the sentence highlighted from `/api/highlight` (the page's text layer is hidden first, so a text search couldn't have drawn it), history after a reload, the exact refusal sentence, and a prompt-injection question that must get the same refusal.
- `highlight.spec.ts`: `/api/highlight` is mocked with known boxes, which must land at exactly those fractions of the page at 1x and after zooming in.
- `conversations.spec.ts`: a second chat, titles from first questions, switching, reload, delete, and the "getting long" notice at 10 questions but not 9.
- `starters.spec.ts`: a starter with a stored answer shows it with no request to `/api/chat`, and it survives a reload.
- `dragdrop.spec.ts`: a dragged PDF wakes the drop zone, a non-PDF is turned away, leaving or Escape resets it. Desktop only.
- `documents.spec.ts`: the samples, removing and restoring a sample, duplicate detection without an upload, a real upload and remove (desktop only), and client-side rejection of non-PDF and oversized files.
- `errors.spec.ts`: mocked failures of `/api/chat` and `/api/documents`, with retry.
- `phone.spec.ts`: no sideways scroll, the chats and documents sheets, the full-screen viewer.

Cost: a run asks the model five questions (the cited answer and the refusal at both sizes, the injection once) and ingests one 1 MB PDF against the real OpenAI, Neon and Blob accounts, roughly a few cents.
Saved chats are seeded straight into localStorage in the store's format, and the starter test uses the stored answers from `npm run seed` (it mocks `/api/starters` only if none are stored), so nothing else reaches the model.

Each test gets a fresh browser context, so its own session cookie, chats and uploads; the upload test removes what it adds.
`[data-highlight]` on the highlight boxes in `components/viewer/HighlightLayer.tsx` is there for these tests.
