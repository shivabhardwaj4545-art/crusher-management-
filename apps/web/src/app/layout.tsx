import type { Metadata } from "next";
import { Providers } from "@/components/Providers";
import "./globals.css";

export const metadata: Metadata = {
  title: "aiKODX Crusher — Stone Crusher, Civil & Electrical ERP",
  description:
    "Multi-tenant Stone Crusher, Civil Construction, and Electrical ERP & Motion System.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
