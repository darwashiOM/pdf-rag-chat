import { expect, test } from '@playwright/test'
import { CDC, docRow, viewer } from './helpers'

test('phone layout: no sideways scroll, chats and documents sheets, full-screen viewer', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'phone only')

  const overflow = () =>
    page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

  await page.goto('/')
  const docsButton = page.getByRole('button', { name: /^Documents, 2 in the list, 2 ready$/ })
  await expect(docsButton).toBeVisible()
  expect(await overflow()).toBeLessThanOrEqual(0)

  await test.step('chats sheet opens and closes', async () => {
    await page.getByRole('button', { name: 'Chats', exact: true }).click()
    const chats = page.getByRole('dialog', { name: 'Chats' })
    await expect(chats).toBeVisible()
    // the button, then the blank chat's own row under it
    await expect(chats.getByRole('button', { name: 'New chat', exact: true })).toHaveCount(2)
    await expect(chats.getByRole('button', { name: 'New chat', exact: true }).first()).toBeVisible()
    // one half at a time
    await expect(page.getByRole('list', { name: 'Documents' })).toBeHidden()
    expect(await overflow()).toBeLessThanOrEqual(0)
    await chats.getByRole('button', { name: 'Close chats' }).click()
    await expect(chats).toBeHidden()
  })

  await docsButton.click()
  const sheet = page.getByRole('dialog', { name: 'Documents' })
  await expect(sheet).toBeVisible()
  // upload button only: nothing to drag on a phone
  await expect(sheet.getByRole('button', { name: 'Upload PDFs' })).toBeVisible()
  await expect(sheet.getByText('or drop them anywhere on this page')).toBeHidden()
  expect(await overflow()).toBeLessThanOrEqual(0)

  await docRow(page, CDC).getByRole('button', { name: CDC, exact: true }).click()
  const pdf = viewer(page)
  await expect(pdf).toHaveRole('dialog')
  await expect(pdf.locator('canvas')).toBeVisible({ timeout: 30_000 })
  expect(await pdf.boundingBox()).toEqual({ x: 0, y: 0, ...page.viewportSize()! })
  expect(await overflow()).toBeLessThanOrEqual(0)

  await pdf.getByRole('button', { name: 'Close viewer' }).click()
  await expect(pdf).toHaveCount(0)
  await expect(sheet).toBeHidden()
})
