import { expect, test } from '@playwright/test'
import { CDC, ask, conversation, docRow, isPhone, question } from './helpers'

test('a failed answer shows an inline error with a retry', async ({ page }) => {
  let calls = 0
  await page.route('**/api/chat', (route) => {
    calls++
    return route.fulfill({ status: 500, contentType: 'text/html', body: '<h1>Internal Server Error</h1>' })
  })

  await page.goto('/')
  await ask(page, 'What does CDC recommend?')

  const alert = conversation(page).getByRole('alert')
  await expect(alert).toContainText("Couldn't get an answer just now. Try again.")
  // the raw response never reaches the page
  await expect(alert).not.toContainText('Internal Server Error')
  // the question stays put so it can be retried
  await expect(question(page, 'What does CDC recommend?')).toBeVisible()

  await alert.getByRole('button', { name: 'Retry' }).click()
  await expect.poll(() => calls).toBe(2)
  await expect(alert.getByRole('button', { name: 'Retry' })).toBeVisible()
})

test('a failed document list shows an error and recovers on retry', async ({ page }) => {
  let fail = true
  await page.route('**/api/documents', (route) =>
    fail && route.request().method() === 'GET'
      ? route.fulfill({ status: 500, contentType: 'application/json', body: '{}' })
      : route.continue(),
  )

  await page.goto('/')
  // the chat pane says so too, with its own way to retry
  await expect(page.getByRole('heading', { name: "Couldn't load your documents" })).toBeVisible()

  if (isPhone(page)) await page.getByRole('button', { name: /^Documents/ }).click()
  const panel = isPhone(page)
    ? page.getByRole('dialog', { name: 'Documents' })
    : page.getByRole('complementary', { name: 'Chats and documents' })

  const alert = panel.getByRole('alert').filter({ hasText: "Couldn't load the document list." })
  await expect(alert).toBeVisible()

  fail = false
  await alert.getByRole('button', { name: 'Try again' }).click()
  await expect(docRow(page, CDC)).toBeVisible()
  await expect(alert).toHaveCount(0)
  await expect(page.getByRole('heading', { name: "Couldn't load your documents" })).toHaveCount(0)
})
