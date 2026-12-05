import type { MetadataRoute } from 'next'

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'PDF Q&A with citations',
    short_name: 'PDF Q&A',
    description: 'Ask questions about your PDFs. Every answer cites the file and page it came from.',
    start_url: '/',
    display: 'standalone',
    background_color: '#eaf0e6',
    theme_color: '#eaf0e6',
    icons: [
      { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' },
      { src: '/apple-icon.png', sizes: '180x180', type: 'image/png' },
    ],
  }
}
