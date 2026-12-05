import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { expect, test } from '@playwright/test'
import { CDC, INGEST, VITD, docRow, fileInput, openDocs, watchUploads } from './helpers'

test('lists both samples as ready, marked as samples, with no remove control', async ({ page }) => {
  await page.goto('/')
  await openDocs(page)

  for (const name of [CDC, VITD]) {
    const row = docRow(page, name)
    // only ready documents get an open button and a page count
    await expect(row.getByRole('button', { name })).toBeVisible()
    await expect(row).toContainText(/\d+ pages?/)
    await expect(row.getByText('Sample', { exact: true })).toBeVisible()
    await expect(row.getByRole('button', { name: /Remove/ })).toHaveCount(0)
  }
})

test('uploads a PDF, lists it as removable, then removes it', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'one real upload per run is enough')
  test.setTimeout(240_000)

  const original = await readFile(path.join(__dirname, '..', 'samples', VITD))
  const name = 'e2e-vitamin-d.pdf'

  await page.goto('/')
  await openDocs(page)

  await test.step('the untouched sample is caught as a duplicate', async () => {
    await fileInput(page).setInputFiles({ name: VITD, mimeType: 'application/pdf', buffer: original })
    // the note lands on the existing row and the upload row goes away
    await expect(docRow(page, VITD).filter({ hasText: 'Already in your list.' })).toBeVisible({ timeout: 30_000 })
    await expect(docRow(page, VITD)).toHaveCount(1)
  })

  // a trailing comment changes the hash without changing the document
  const buffer = Buffer.concat([original, Buffer.from(`\n% e2e ${Date.now()}\n`)])
  await fileInput(page).setInputFiles({ name, mimeType: 'application/pdf', buffer })

  const row = docRow(page, name)
  const remove = row.getByRole('button', { name: `Remove ${name}` })
  try {
    await expect(remove).toBeVisible(INGEST)
    await expect(row.getByRole('button', { name, exact: true })).toBeVisible(INGEST)
    await expect(row).toContainText(/\d+ pages?/)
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
