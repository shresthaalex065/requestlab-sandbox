import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "RequestLab Sandbox — Same-Origin HTTP Client",
  description:
    "Compose GET, POST, PUT, PATCH, and DELETE requests against a safe same-origin echo endpoint.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[#07090f] text-[#f4f4f6] antialiased">
        {children}
      </body>
    </html>
  );
}
