import type { Metadata, Viewport } from "next";
import { Figtree } from "next/font/google";
import "./globals.css";

const figtree = Figtree({
  variable: "--font-figtree",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "PDF Q&A with citations",
  description:
    "Upload PDFs and ask questions about them. Every answer cites the file and page it came from, and says so when the documents don't cover it.",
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
