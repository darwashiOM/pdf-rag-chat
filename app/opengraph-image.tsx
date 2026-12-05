import { ImageResponse } from 'next/og'

export const alt = 'PDF Q&A: answers from your PDFs, cited to the exact sentence.'
export const size = { width: 1200, height: 630 }
export const contentType = 'image/png'

// no fonts passed on purpose: next/og's built-in one means no network fetch at build
export default function Image() {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          padding: 44,
          background: '#eaf0e6',
        }}
      >
        <div
          style={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            padding: '64px 72px',
            borderRadius: 44,
            background: '#fefefb',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center' }}>
            {/* app/icon.svg, inlined */}
            <svg width="104" height="104" viewBox="0 0 64 64">
              <rect width="64" height="64" rx="16" fill="#24503F" />
              <path d="M20 13h17l9 9v25a4 4 0 0 1-4 4H20a4 4 0 0 1-4-4V17a4 4 0 0 1 4-4z" fill="#FEFEFB" />
              <path d="M37 13v6a3 3 0 0 0 3 3h6z" fill="#D3E4D6" />
              <rect x="22" y="29" width="18" height="6" rx="3" fill="#EC7C68" />
              <rect x="22" y="39" width="12" height="3" rx="1.5" fill="#C3D5C5" />
            </svg>
            <div style={{ marginLeft: 28, fontSize: 46, fontWeight: 700, color: '#24503f' }}>PDF Q&amp;A</div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <div
              style={{
                fontSize: 76,
                fontWeight: 700,
                lineHeight: 1.1,
                letterSpacing: '-0.02em',
                color: '#1c2a25',
              }}
            >
              Answers from your PDFs, cited to the exact sentence.
            </div>
            <div style={{ display: 'flex', alignItems: 'center', marginTop: 40 }}>
              <div style={{ width: 150, height: 22, borderRadius: 11, background: '#ec7c68' }} />
              <div style={{ width: 90, height: 22, borderRadius: 11, marginLeft: 14, background: '#d3e4d6' }} />
            </div>
          </div>
        </div>
      </div>
    ),
    size,
  )
}
