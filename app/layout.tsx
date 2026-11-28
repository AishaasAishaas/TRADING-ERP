import type { Metadata } from "next";
import "./globals.css";
import { SidebarShell } from "../components/dashboard";

export const metadata: Metadata = {
  title: "TradeFlow ERP - Local Trading System",
  description: "Offline Trading ERP & Inventory Management",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="antialiased">
        <SidebarShell>{children}</SidebarShell>
      </body>
    </html>
  );
}