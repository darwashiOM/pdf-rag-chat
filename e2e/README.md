## e2e

Playwright drives the real app in Chromium at two sizes, a 1440x900 desktop and a Pixel 7.
It covers the sample documents, a cited answer whose chip opens the PDF on the cited page, the exact refusal sentence, chat history after a reload, upload and remove, client-side rejection of non-PDF and oversized files, mocked server failures with retry, and the phone layout.
Nothing is stubbed except the two failure tests, so a run makes four chat calls and ingests one 1 MB PDF against the real OpenAI, Neon and Blob accounts, roughly a few cents.
Run `npm run e2e`; it reuses a dev server on http://localhost:3000 or starts one, and needs the same `.env.local` as the app.
Each test gets a fresh browser context, so its own session cookie and uploads, and the upload test removes what it adds.
