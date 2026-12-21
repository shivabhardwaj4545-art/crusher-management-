import type { Metadata } from "next";
import { Providers } from "@/components/Providers";
import "./globals.css";

export const metadata: Metadata = {
  title: "JB Crusher ERP — Jadumoni Stone Crusher | Powered by aiKODX",
  description:
    "Jadumoni Stone Crusher Operations, Customer Ledger, GST & Dispatch ERP powered by aiKODX.",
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
