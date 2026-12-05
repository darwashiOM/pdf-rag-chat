import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { expect, test } from '@playwright/test'
import { CDC, INGEST, VITD, docRow, fileInput, openDocs, sessionSettled, watchUploads } from './helpers'

test('lists both samples as ready and marked as samples', async ({ page }) => {
  await page.goto('/')
  await openDocs(page)

  for (const name of [CDC, VITD]) {
    const row = docRow(page, name)
    // only ready documents get an open button and a page count
    await expect(row.getByRole('button', { name, exact: true })).toBeVisible()
    await expect(row).toContainText(/\d+ pages?/)
    await expect(row.getByText('Sample', { exact: true })).toBeVisible()
  }
})

test('a removed sample leaves only this browser and can be restored', async ({ page, browser }) => {
  await page.goto('/')
  await openDocs(page)
  const restore = page.getByRole('button', { name: 'Restore sample documents' })
  await expect(docRow(page, VITD)).toBeVisible()
  await sessionSettled(page)
  await expect(restore).toHaveCount(0)

  await docRow(page, VITD).getByRole('button', { name: `Remove ${VITD}` }).click()
  await expect(docRow(page, VITD)).toContainText('You can restore it any time.')
  await docRow(page, VITD).getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(docRow(page, VITD)).toHaveCount(0)
  await expect(docRow(page, CDC)).toBeVisible()

  await test.step('still gone after a reload, still there for everyone else', async () => {
    await page.reload()
    await openDocs(page)
    await expect(docRow(page, CDC)).toBeVisible()
    await expect(docRow(page, VITD)).toHaveCount(0)

    const other = await browser.newContext()
    const { documents } = (await (await other.request.get('http://localhost:3000/api/documents')).json()) as {
      documents: { filename: string }[]
    }
    await other.close()
    expect(documents.map((d) => d.filename)).toContain(VITD)
  })

  await restore.click()
  await expect(docRow(page, VITD).getByText('Sample', { exact: true })).toBeVisible()
  await expect(restore).toHaveCount(0)
})

test('an unchanged sample is caught as a duplicate and never uploaded', async ({ page }) => {
  // hashing and asking the server "do I have this?" is fine; sending the file is not
  const uploads = watchUploads(page, { check: false })
  await page.goto('/')
  await openDocs(page)
  await expect(docRow(page, VITD)).toBeVisible()

  const original = await readFile(path.join(__dirname, '..', 'samples', VITD))
  await fileInput(page).setInputFiles({ name: VITD, mimeType: 'application/pdf', buffer: original })

  // the note lands on the existing row and the upload row goes away
  // .first(): for a moment the temporary row and the existing one both carry the note
  await expect(docRow(page, VITD).filter({ hasText: 'Already in your list.' }).first()).toBeVisible({ timeout: 30_000 })
  // the temporary row folds away with an animation, so give it time
  await expect(docRow(page, VITD)).toHaveCount(1, { timeout: 30_000 })
  expect(uploads).toEqual([])
})

test('uploads a PDF, lists it as removable, then removes it', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'one real upload per run is enough')
  test.setTimeout(240_000)

  const original = await readFile(path.join(__dirname, '..', 'samples', VITD))
  const name = 'e2e-vitamin-d.pdf'

  await page.goto('/')
  await openDocs(page)
  await sessionSettled(page)

  // a trailing comment changes the hash without changing the document
  const buffer = Buffer.concat([original, Buffer.from(`\n% e2e ${Date.now()}\n`)])
  await fileInput(page).setInputFiles({ name, mimeType: 'application/pdf', buffer })

  const row = docRow(page, name)
  const remove = row.getByRole('button', { name: `Remove ${name}` })
  try {
    await expect(remove).toBeVisible(INGEST)
    await expect(row.getByRole('button', { name, exact: true })).toBeVisible(INGEST)
    await expect(row).toContainText(/\d+ pages?, your upload/)
    await expect(row.getByText('Sample', { exact: true })).toHaveCount(0)
  } finally {
    // don't leave it behind if ingest failed halfway
    if (await remove.isVisible()) {
      await remove.click()
      await row.getByRole('button', { name: 'Remove', exact: true }).click()
    }
  }
  await expect(row).toHaveCount(0)

  await page.reload()
  await openDocs(page)
  await expect(docRow(page, CDC)).toBeVisible()
  await expect(docRow(page, name)).toHaveCount(0)
})

test('rejects a file that is not a PDF without uploading it', async ({ page }) => {
  const uploads = watchUploads(page)
  await page.goto('/')
  await openDocs(page)

  await fileInput(page).setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') })

  const row = docRow(page, 'notes.txt')
  await expect(row).toContainText('Not a PDF. Only PDF files can be uploaded.')
  await expect(row.getByRole('progressbar')).toHaveCount(0)
  expect(uploads).toEqual([])
})

test('rejects a PDF over 25 MB in the browser', async ({ page }) => {
  const uploads = watchUploads(page)
  await page.goto('/')
  await openDocs(page)

  await fileInput(page).setInputFiles({
    name: 'big.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.alloc(26 * 1024 * 1024, 1),
  })

  await expect(docRow(page, 'big.pdf')).toContainText(/Too large \(26(\.0)? MB\)\. The limit is 25 MB\./)
  expect(uploads).toEqual([])
})
