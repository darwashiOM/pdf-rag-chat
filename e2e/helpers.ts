import { expect, type Locator, type Page } from '@playwright/test'

export const CDC = 'cdc-gonorrhea-treatment-2020.pdf'
export const VITD = 'vitamin-d-covid-trial.pdf'

// how long we'll wait on the model or on ingest
export const ANSWER = { timeout: 60_000 }
export const INGEST = { timeout: 180_000 }

export const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 768

// the list is a sidebar on desktop and a full-screen sheet on a phone
export async function openDocs(page: Page) {
  if (isPhone(page)) await page.getByRole('button', { name: /^Documents/ }).click()
  await expect(page.getByRole('heading', { name: 'Documents' })).toBeVisible()
}

export const docRow = (page: Page, filename: string): Locator =>
  page.getByRole('list', { name: 'Documents' }).getByRole('listitem').filter({ hasText: filename })

export const fileInput = (page: Page) => page.locator('input[type="file"]')

export async function ask(page: Page, question: string) {
  await page.getByLabel('Ask a question about your documents').fill(question)
  await page.getByRole('button', { name: 'Ask', exact: true }).click()
}

export const conversation = (page: Page) => page.getByRole('region', { name: 'Conversation' })

// inline chips are labelled "Open <file>, page N"
export const chips = (page: Page, filename?: string) =>
  conversation(page).getByRole('button', {
    name: filename ? new RegExp(`^Open ${filename.replaceAll('.', '\\.')}, page \\d+$`) : /^Open .+, page \d+$/,
  })

export const viewer = (page: Page) => page.locator('aside[aria-label*=", page "]')

// anything that would mean a file actually left the browser
export function watchUploads(page: Page): string[] {
  const seen: string[] = []
  page.on('request', (req) => {
    const url = req.url()
    if (req.method() === 'GET') return
    if (/\/api\/(upload|ingest|documents\/check)|blob\.vercel-storage\.com/.test(url)) seen.push(url)
  })
  return seen
}
