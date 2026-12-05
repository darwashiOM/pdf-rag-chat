import { expect, test, type Page } from '@playwright/test'
import { watchUploads } from './helpers'

// a file drag as the browser reports it: only the type is readable until the drop
const drag = (page: Page, event: 'dragenter' | 'dragover' | 'dragleave', type = 'application/pdf') =>
  page.evaluate(
    ([event, type]) => {
      const data = new DataTransfer()
      data.items.add(new File(['%PDF-1.4'], type === 'application/pdf' ? 'paper.pdf' : 'notes.txt', { type }))
      document.body.dispatchEvent(new DragEvent(event, { dataTransfer: data, bubbles: true, cancelable: true }))
    },
    [event, type],
  )

test('dragging a file over the window wakes the drop zone, and leaving resets it', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'no drag and drop on a phone')
  const uploads = watchUploads(page)

  await page.goto('/')
  const idle = page.getByText('or drop them anywhere on this page')
  const over = page.getByText('Drop to upload')
  const invite = page.getByText('Drop your PDFs here')
  const reject = page.getByText('Only PDFs can be uploaded')
  await expect(idle).toBeVisible()
  await expect(over).toHaveCount(0)

  await test.step('a PDF is invited in', async () => {
    await drag(page, 'dragenter')
    await drag(page, 'dragover')
    await expect(over).toBeVisible()
    await expect(invite).toBeVisible()
    await expect(idle).toHaveCount(0)
    // crossing onto a child element fires another enter and a leave; that mustn't flicker it off
    await drag(page, 'dragenter')
    await drag(page, 'dragleave')
    await expect(over).toBeVisible()
  })

  await test.step('leaving the window resets it', async () => {
    await drag(page, 'dragleave')
    await expect(idle).toBeVisible()
    await expect(over).toHaveCount(0)
    await expect(invite).toHaveCount(0)
  })

  await test.step('something that is not a PDF is turned away', async () => {
    await drag(page, 'dragenter', 'text/plain')
    await drag(page, 'dragover', 'text/plain')
    await expect(reject).toBeVisible()
    await expect(page.getByText("That's not a PDF")).toBeVisible()
    await expect(over).toHaveCount(0)
  })

  await test.step('Escape resets it too', async () => {
    await page.keyboard.press('Escape')
    await expect(idle).toBeVisible()
    await expect(reject).toHaveCount(0)
  })

  expect(uploads).toEqual([])
})
