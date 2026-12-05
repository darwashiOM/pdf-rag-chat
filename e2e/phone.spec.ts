import { expect, test } from '@playwright/test'
import { CDC, docRow, viewer } from './helpers'

test('phone layout: no sideways scroll, documents sheet, full-screen viewer', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'phone only')

  const overflow = () =>
    page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

  await page.goto('/')
  const docsButton = page.getByRole('button', { name: /^Documents, 2 in the list, 2 ready$/ })
  await expect(docsButton).toBeVisible()
  expect(await overflow()).toBeLessThanOrEqual(0)

  await docsButton.click()
  const sheet = page.getByRole('dialog', { name: 'Documents' })
  await expect(sheet).toBeVisible()
  expect(await overflow()).toBeLessThanOrEqual(0)

  await docRow(page, CDC).getByRole('button', { name: CDC }).click()
  const pdf = viewer(page)
  await expect(pdf).toHaveRole('dialog')
  await expect(pdf.locator('canvas')).toBeVisible({ timeout: 30_000 })
  expect(await pdf.boundingBox()).toEqual({ x: 0, y: 0, ...page.viewportSize()! })
  expect(await overflow()).toBeLessThanOrEqual(0)

  await pdf.getByRole('button', { name: 'Close' }).click()
  await expect(pdf).toHaveCount(0)
  await expect(sheet).toBeHidden()
})
