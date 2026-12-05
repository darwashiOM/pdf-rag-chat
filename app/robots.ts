import type { MetadataRoute } from 'next'

// public demo, so pages are indexable; the api isn't worth crawling
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: '*', allow: '/', disallow: '/api/' } }
}
