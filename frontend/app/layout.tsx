import type { Metadata } from "next";
import AppSideNav from "./AppSideNav";
import "./globals.css";

export const metadata: Metadata = {
  title: "Django login app",
  description: "Sign in, register, and view login attempts.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body suppressHydrationWarning>
        <div className="app-shell">
          <AppSideNav />
          <div className="app-shell-content">{children}</div>
        </div>
      </body>
    </html>
  );
}
