import { expect, type Locator, type Page } from '@playwright/test'
import type { Source } from '../lib/types'

export const CDC = 'cdc-gonorrhea-treatment-2020.pdf'
export const VITD = 'vitamin-d-covid-trial.pdf'
export const CEFTRIAXONE = 'What ceftriaxone dose does CDC recommend for uncomplicated gonorrhea?'

// how long we'll wait on the model or on ingest
export const ANSWER = { timeout: 60_000 }
export const INGEST = { timeout: 180_000 }

export const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 768

// a sidebar on desktop; on a phone a bottom sheet with a chats half and a documents half
export async function openDocs(page: Page) {
  if (isPhone(page)) await page.getByRole('button', { name: /^Documents/ }).click()
  await expect(page.getByRole('heading', { name: 'Documents' })).toBeVisible()
}

export async function openChats(page: Page) {
  if (!isPhone(page)) return
  const sheet = page.getByRole('dialog', { name: 'Chats' })
  if (!(await sheet.isVisible())) await page.getByRole('button', { name: 'Chats', exact: true }).click()
  await expect(sheet).toBeVisible()
}

export const docRow = (page: Page, filename: string): Locator =>
  page.getByRole('list', { name: 'Documents' }).getByRole('listitem').filter({ hasText: filename })

export const fileInput = (page: Page) => page.locator('input[type="file"]')

export const sendButton = (page: Page) => page.getByRole('button', { name: 'Send question' })

export async function ask(page: Page, question: string) {
  await page.getByLabel('Ask a question about your documents').fill(question)
  await sendButton(page).click()
}

export const conversation = (page: Page) => page.getByRole('region', { name: 'Conversation' })

// the open chat's name, which is its first question
export const chatTitle = (page: Page) => page.getByRole('heading', { level: 1 })

// long questions are cut to 60 characters for the title, as in components/conversations.ts
export const titleOf = (q: string) => (q.length > 60 ? `${q.slice(0, 59).trimEnd()}…` : q)

export const question = (page: Page, text: string) => conversation(page).getByRole('heading', { name: `Question: ${text}` })

// inline pills are labelled "Citation N: <file>, page P". N counts up in reading order, it isn't the source's own n
export const PILL = /^Citation (\d+): .+, page (\d+)$/
export const pills = (page: Page, filename?: string) =>
  conversation(page).getByRole('button', {
    name: new RegExp(`^Citation \\d+: ${filename ? filename.replaceAll('.', '\\.') : '.+'}, page \\d+$`),
  })

export const viewer = (page: Page) => page.locator('aside[aria-label*=", page "]')

export const starter = (page: Page, text: string) => page.getByRole('button', { name: text, exact: true })

// stays empty for as long as nothing asks the model
export function watchChat(page: Page): string[] {
  const seen: string[] = []
  page.on('request', (req) => {
    if (new URL(req.url()).pathname === '/api/chat') seen.push(req.url())
  })
  return seen
}

// anything that would mean a file actually left the browser
export function watchUploads(page: Page, { check = true } = {}): string[] {
  const seen: string[] = []
  const sent = check
    ? /\/api\/(upload|ingest|documents\/check)|blob\.vercel-storage\.com/
    : /\/api\/(upload|ingest)|blob\.vercel-storage\.com/
  page.on('request', (req) => {
    if (req.method() !== 'GET' && sent.test(req.url())) seen.push(req.url())
  })
  return seen
}

// same keys and shapes as components/conversations.ts
const INDEX_KEY = 'pdf-qa:conversations:v1'
const MESSAGES_KEY = 'pdf-qa:conversation:v1:'

type StoredMessage = { id: string; role: 'user' | 'assistant'; text: string; sources?: Source[] }
export type Seed = { id: string; title: string; messages: StoredMessage[] }

// n questions with a plain answer each
export function seedChat(id: string, questions: string[]): Seed {
  return {
    id,
    title: questions[0],
    messages: questions.flatMap((q, i) => [
      { id: `${id}-q${i}`, role: 'user' as const, text: q },
      { id: `${id}-a${i}`, role: 'assistant' as const, text: `Seeded answer ${i + 1} for ${id}.`, sources: [] },
    ]),
  }
}

// puts saved chats in this browser and reloads; the first one is the open one
export async function seed(page: Page, chats: Seed[]) {
  await page.goto('/')
  await page.evaluate(
    ({ chats, INDEX_KEY, MESSAGES_KEY }) => {
      localStorage.clear()
      const now = Date.now()
      const list = chats.map((c, i) => ({ id: c.id, title: c.title, updatedAt: now - i * 1000, messageCount: c.messages.length }))
      localStorage.setItem(INDEX_KEY, JSON.stringify({ list, activeId: chats[0].id }))
      for (const c of chats) localStorage.setItem(MESSAGES_KEY + c.id, JSON.stringify(c.messages))
    },
    { chats, INDEX_KEY, MESSAGES_KEY },
  )
  await page.reload()
}

// what the store has saved for the open chat
export const storedMessages = (page: Page): Promise<StoredMessage[]> =>
  page.evaluate(
    ({ INDEX_KEY, MESSAGES_KEY }) => {
      const { activeId } = JSON.parse(localStorage.getItem(INDEX_KEY) ?? '{}')
      return JSON.parse(localStorage.getItem(MESSAGES_KEY + activeId) ?? '[]')
    },
    { INDEX_KEY, MESSAGES_KEY },
  )

// the page canvas and the highlight boxes, measured in one go: the viewer smooth-scrolls to the mark,
// so two separate reads can land on different frames
export const measureMarks = (pdf: Locator) =>
  pdf.evaluate((el) => {
    const box = (node: Element) => {
      const { x, y, width, height } = node.getBoundingClientRect()
      return { x, y, width, height }
    }
    return {
      sheet: box(el.querySelector('canvas')!),
      marks: Array.from(el.querySelectorAll<HTMLElement>('[data-highlight]'), (m) => ({
        ...box(m),
        style: [m.style.left, m.style.top, m.style.width, m.style.height],
      })),
    }
  })

// A first visit fires a few requests at once and each one is handed a different session cookie; the
// last to land wins. Wait them out before doing anything that is saved against the session.
export const sessionSettled = (page: Page) => page.waitForLoadState('networkidle')
