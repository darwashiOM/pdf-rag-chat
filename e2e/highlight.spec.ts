import { expect, test } from '@playwright/test'
import { CDC, measureMarks, pills, seed, viewer, type Seed } from './helpers'

// binary-friendly fractions, so x * 100 is exact
const RECTS = [
  { x: 0.125, y: 0.25, w: 0.5, h: 0.03125 },
  { x: 0.125, y: 0.3125, w: 0.375, h: 0.03125 },
]
const SENTENCE = 'A sentence the test made up.'

test('highlight boxes sit at the returned fractions of the page, at 1x and zoomed in', async ({ page }) => {
  const lookups: unknown[] = []
  await page.route('**/api/highlight', (route) => {
    lookups.push(route.request().postDataJSON())
    return route.fulfill({ json: { page: 2, rects: RECTS, sentence: SENTENCE, confidence: 'high', fallback: false } })
  })

  // a saved chat citing the real sample, so no question has to be asked
  const { documents } = (await (await page.request.get('/api/documents')).json()) as {
    documents: { id: string; filename: string; blobUrl: string }[]
  }
  const cdc = documents.find((d) => d.filename === CDC)!
  const chat: Seed = {
    id: 'mocked-highlight',
    title: 'Where is it?',
    messages: [
      { id: 'q', role: 'user', text: 'Where is it?' },
      {
        id: 'a',
        role: 'assistant',
        text: 'It is on the second page [1].',
        // sits on page 1 on purpose: the saved position knows the page better
        sources: [{ chunkId: '424242', n: 1, documentId: cdc.id, filename: CDC, page: 1, url: cdc.blobUrl, snippet: 'x' }],
      },
    ],
  }
  await seed(page, [chat])

  await pills(page, CDC).first().click()
  const pdf = viewer(page)
  await expect(pdf.getByRole('navigation', { name: 'Pages' })).toContainText(/Page 2 of \d+/, { timeout: 30_000 })
  await expect(pdf.getByText(`Cited passage: “${SENTENCE}”`)).toBeVisible()
  expect(lookups).toContainEqual(expect.objectContaining({ chunkId: '424242' }))

  const canvas = pdf.locator('canvas')
  const marks = pdf.locator('[data-highlight]')

  const expectInPlace = async () => {
    await expect(marks).toHaveCount(RECTS.length)
    const { sheet, marks: boxes } = await measureMarks(pdf)
    for (const [i, r] of RECTS.entries()) {
      expect(boxes[i].style).toEqual([r.x, r.y, r.w, r.h].map((v) => `${v * 100}%`))
      // and where that puts them on the rendered page, to under half a pixel
      expect(Math.abs(boxes[i].x - sheet.x - r.x * sheet.width)).toBeLessThan(0.5)
      expect(Math.abs(boxes[i].y - sheet.y - r.y * sheet.height)).toBeLessThan(0.5)
      expect(Math.abs(boxes[i].width - r.w * sheet.width)).toBeLessThan(0.5)
      expect(Math.abs(boxes[i].height - r.h * sheet.height)).toBeLessThan(0.5)
    }
    return sheet
  }

  await expect(canvas).toBeVisible({ timeout: 30_000 })
  const before = await expectInPlace()

  await pdf.getByRole('button', { name: 'Zoom in' }).click()
  await expect.poll(async () => (await canvas.boundingBox())?.width ?? 0).toBeCloseTo(before.width * 1.5, 0)
  await expectInPlace()
})
