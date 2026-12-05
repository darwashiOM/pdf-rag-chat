import { expect, test, type Page } from '@playwright/test'
import { VITD, chatTitle, conversation, openChats, pills, question, seed, seedChat, starter, watchChat } from './helpers'

const EMPTY_HEADING = 'What would you like to know?'
const VITD_STARTER = 'What two vitamin D doses did the COVIT-TRIAL compare?'

// its row in the chat list
const chatRow = (page: Page, title: string) => page.getByRole('button', { name: title, exact: true })

async function switchTo(page: Page, title: string) {
  await openChats(page)
  await chatRow(page, title).click()
  await expect(chatTitle(page)).toHaveText(title)
}

test('chats: a second one, titles, switching, reload and delete', async ({ page }) => {
  const first = 'Which page covers dosing?'
  await seed(page, [seedChat('seeded-a', [first])])

  await expect(chatTitle(page)).toHaveText(first)
  await expect(conversation(page)).toContainText('Seeded answer 1 for seeded-a.')

  await test.step('New chat opens an empty second chat', async () => {
    await openChats(page)
    await page.getByRole('button', { name: 'New chat', exact: true }).click()
    await expect(chatTitle(page)).toHaveText('New chat')
    await expect(page.getByRole('heading', { name: EMPTY_HEADING })).toBeVisible()
  })

  await test.step('it takes its title from its first question', async () => {
    // instant when its stored answer has loaded; otherwise this is one real question
    await starter(page, VITD_STARTER).click()
    await expect(conversation(page)).toContainText('400,000 IU', { timeout: 60_000 })
    await expect(chatTitle(page)).toHaveText(VITD_STARTER, { timeout: 60_000 })
    await openChats(page)
    await expect(chatRow(page, first)).toBeVisible()
    await expect(chatRow(page, VITD_STARTER)).toHaveAttribute('aria-current', 'true')
  })

  await test.step('switching brings each thread back', async () => {
    await switchTo(page, first)
    await expect(question(page, first)).toBeVisible()
    await expect(conversation(page)).toContainText('Seeded answer 1 for seeded-a.')
    await expect(conversation(page)).not.toContainText('400,000 IU')

    await switchTo(page, VITD_STARTER)
    await expect(question(page, VITD_STARTER)).toBeVisible()
    await expect(conversation(page)).toContainText('400,000 IU')
    await expect(pills(page, VITD).first()).toBeVisible()
  })

  await test.step('both survive a reload', async () => {
    await page.reload()
    await expect(chatTitle(page)).toHaveText(VITD_STARTER)
    await expect(conversation(page)).toContainText('400,000 IU')
    await openChats(page)
    await expect(chatRow(page, first)).toBeVisible()
    await expect(chatRow(page, VITD_STARTER)).toBeVisible()
  })

  await test.step('deleting one leaves the other', async () => {
    await chatRow(page, first).hover()
    await page.getByRole('button', { name: `Delete ${first}` }).click()
    await expect(page.getByText('Delete this chat?')).toBeVisible()
    await page.getByRole('button', { name: `Delete ${first}` }).click()

    await expect(chatRow(page, first)).toHaveCount(0)
    await expect(chatRow(page, VITD_STARTER)).toBeVisible()
    expect(await page.evaluate(() => localStorage.getItem('pdf-qa:conversation:v1:seeded-a'))).toBeNull()

    await page.reload()
    await expect(chatTitle(page)).toHaveText(VITD_STARTER)
    await openChats(page)
    await expect(chatRow(page, first)).toHaveCount(0)
    await expect(chatRow(page, VITD_STARTER)).toBeVisible()
  })
})

test('a chat with 10 questions suggests a new one; 9 does not', async ({ page }) => {
  const asked = watchChat(page)
  const numbered = (name: string, n: number) => Array.from({ length: n }, (_, i) => `${name} question ${i + 1}`)
  await seed(page, [seedChat('ten', numbered('Ten', 10)), seedChat('nine', numbered('Nine', 9))])

  const notice = conversation(page).getByText(/This conversation is getting long/)
  const startNew = conversation(page).getByRole('button', { name: 'Start a new chat' })

  await expect(conversation(page)).toContainText('Seeded answer 10 for ten.')
  await expect(notice).toBeVisible()
  await expect(startNew).toBeVisible()

  await switchTo(page, 'Nine question 1')
  await expect(conversation(page)).toContainText('Seeded answer 9 for nine.')
  await expect(notice).toHaveCount(0)
  await expect(startNew).toHaveCount(0)

  await switchTo(page, 'Ten question 1')
  await startNew.scrollIntoViewIfNeeded()
  await startNew.click()
  await expect(chatTitle(page)).toHaveText('New chat')
  await expect(page.getByRole('heading', { name: EMPTY_HEADING })).toBeVisible()
  await expect(conversation(page)).toHaveCount(0)
  expect(asked).toEqual([])
})
