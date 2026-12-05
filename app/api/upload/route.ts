import { handleUpload } from '@vercel/blob/client'
import { z } from 'zod'
import { MAX_PDF_BYTES } from '@/lib/blob-url'

// only the token exchange; we don't use the upload-completed callback
const bodySchema = z.object({
  type: z.literal('blob.generate-client-token'),
  payload: z.object({
    pathname: z.string().min(1).max(300),
    multipart: z.boolean(),
    clientPayload: z.string().nullable(),
  }),
})

export async function POST(request: Request) {
  let json: unknown
  try {
    json = await request.json()
  } catch {
    return Response.json({ error: 'Invalid request.' }, { status: 400 })
  }

  const parsed = bodySchema.safeParse(json)
  if (!parsed.success) {
    return Response.json({ error: 'Invalid upload request.' }, { status: 400 })
  }
  if (!parsed.data.payload.pathname.toLowerCase().endsWith('.pdf')) {
    return Response.json({ error: 'Only PDF files can be uploaded.' }, { status: 400 })
  }

  try {
    const result = await handleUpload({
      request,
      body: parsed.data,
      onBeforeGenerateToken: async () => ({
        allowedContentTypes: ['application/pdf'],
        maximumSizeInBytes: MAX_PDF_BYTES,
        addRandomSuffix: true,
      }),
    })
    return Response.json(result)
  } catch (err) {
    console.error('upload token failed', err)
    return Response.json(
      { error: "Couldn't start the upload. Please try again." },
      { status: 500 },
    )
  }
}
