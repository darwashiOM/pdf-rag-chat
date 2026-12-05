import type { Metadata, Viewport } from "next";
import { Figtree } from "next/font/google";
import "./globals.css";

const figtree = Figtree({
  variable: "--font-figtree",
  subsets: ["latin"],
});

// vercel gives these without the protocol
const host = process.env.VERCEL_PROJECT_PRODUCTION_URL ?? process.env.VERCEL_URL;
const siteUrl = host ? `https://${host}` : `http://localhost:${process.env.PORT ?? 3000}`;

const title = "PDF Q&A with citations";
const description =
  "Upload PDFs and ask questions about them. Every answer cites the file and page it came from, and says so when the documents don't cover it.";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: { default: title, template: "%s · PDF Q&A" },
  description,
  applicationName: "PDF Q&A",
  // og:image and twitter:image come from app/opengraph-image.tsx
  openGraph: { type: "website", siteName: "PDF Q&A", title, description, url: "/", locale: "en_US" },
  twitter: { card: "summary_large_image", title, description },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  // Android shrinks the layout for the keyboard; iOS is handled in page.tsx
  interactiveWidget: "resizes-content",
  themeColor: "#eaf0e6",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${figtree.variable} h-full antialiased`}>
      <body className="h-full">{children}</body>
    </html>
  );
}
