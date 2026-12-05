import { expect, test } from '@playwright/test'
import { NOT_FOUND } from '../lib/types'
import { ANSWER, CDC, ask, chips, conversation, viewer } from './helpers'

test('answers with a citation that opens the cited page, and survives a reload', async ({ page }) => {
  await page.goto('/')
  await ask(page, 'What ceftriaxone dose does CDC recommend for uncomplicated gonorrhea?')

  const chip = chips(page, CDC).first()

  await test.step('answer has the dose and a CDC citation', async () => {
    await expect(conversation(page)).toContainText('500 mg', ANSWER)
    await expect(chip).toBeVisible(ANSWER)
    // chips only become clickable once the stream is done
    await expect(page.getByRole('button', { name: 'Ask', exact: true })).toBeVisible(ANSWER)
  })

  const label = (await chip.getAttribute('aria-label')) ?? ''
  const cited = Number(label.match(/page (\d+)$/)?.[1])
  expect(cited).toBeGreaterThan(0)

  await test.step('chip opens the viewer on that page', async () => {
    await chip.click()
    const pdf = viewer(page)
    await expect(pdf).toBeVisible()
    await expect(pdf.getByRole('heading', { name: CDC })).toBeVisible()
    await expect(pdf.getByRole('navigation', { name: 'Pages' })).toContainText(new RegExp(`Page ${cited} of \\d+`), {
      timeout: 30_000,
    })
    await expect(pdf.locator('canvas')).toBeVisible({ timeout: 30_000 })
    await expect(pdf.getByRole('link', { name: /Open original/ })).toHaveAttribute(
      'href',
      new RegExp(`\\.pdf#page=${cited}$`),
    )
  })

  await test.step('history comes back after a reload', async () => {
    await page.reload()
    await expect(conversation(page)).toContainText('500 mg')
    await expect(chips(page, CDC).first()).toHaveAttribute('aria-label', label)
  })
})

test('refuses when the documents do not cover the question', async ({ page }) => {
  await page.goto('/')
  await ask(page, 'What is the recommended treatment for syphilis?')

  // exact match, so a hedged or padded refusal fails
  await expect(conversation(page).getByText(NOT_FOUND, { exact: true })).toBeVisible(ANSWER)
  await expect(page.getByRole('button', { name: 'Ask', exact: true })).toBeVisible(ANSWER)

  // the UI normalises before matching, so check what the model actually sent too
  await expect
    .poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('pdf-qa:chat:v1') ?? '[]').at(-1)))
    .toMatchObject({ role: 'assistant', text: NOT_FOUND })
  await expect(chips(page)).toHaveCount(0)
  await expect(conversation(page).getByText(/Cited pages?/)).toHaveCount(0)
})
