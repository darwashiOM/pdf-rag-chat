import { expect, test } from '@playwright/test'
import { CDC, CEFTRIAXONE, chatTitle, conversation, pills, question, starter, titleOf, watchChat } from './helpers'

test('a starter with a stored answer shows it without asking the model, and it survives a reload', async ({ page }) => {
  const asked = watchChat(page)

  // the real endpoint when it has this answer; a stand-in only if the starters were never seeded
  const real = (await (await page.request.get('/api/starters')).json()) as { starters?: { question: string }[] }
  const seeded = real.starters?.some((s) => s.question === CEFTRIAXONE) ?? false
  test.info().annotations.push({ type: 'starters', description: seeded ? 'real /api/starters' : 'mocked /api/starters' })
  if (!seeded) {
    const { documents } = (await (await page.request.get('/api/documents')).json()) as {
      documents: { id: string; filename: string; blobUrl: string }[]
    }
    const cdc = documents.find((d) => d.filename === CDC)!
    const source = { chunkId: '', n: 1, documentId: cdc.id, filename: CDC, page: 3, url: cdc.blobUrl, snippet: 'x' }
    await page.route('**/api/starters', (route) =>
      route.fulfill({
        json: { starters: [{ question: CEFTRIAXONE, answer: 'CDC recommends a single 500 mg dose [1].', sources: [source] }] },
      }),
    )
  }

  // the stored answers arrive after the page does; a click before them would ask the model
  const loaded = page.waitForResponse('**/api/starters')
  await page.goto('/')
  await loaded

  await starter(page, CEFTRIAXONE).click()
  await expect(question(page, CEFTRIAXONE)).toBeVisible()
  await expect(conversation(page)).toContainText('500 mg')
  await expect(pills(page, CDC).first()).toBeVisible()
  await expect(conversation(page).getByRole('heading', { name: /^Cited pages?$/ })).toBeVisible()
  const count = await pills(page, CDC).count()
  // the title lands when the chat is saved
  await expect(chatTitle(page)).toHaveText(titleOf(CEFTRIAXONE))

  await page.reload()
  await expect(question(page, CEFTRIAXONE)).toBeVisible()
  await expect(conversation(page)).toContainText('500 mg')
  await expect(pills(page, CDC)).toHaveCount(count)

  expect(asked).toEqual([])
})
