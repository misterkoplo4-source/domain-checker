import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Domain & Link Integrity Checker — Tim Soloituasik",
  description:
    "Alat pengecek status domain, redirect, dan normalisasi tautan secara real-time.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="id">
      <body className="antialiased bg-slate-950 text-slate-100">{children}</body>
    </html>
  );
      }
