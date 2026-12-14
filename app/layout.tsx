import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "GAYNly Admin",
  description: "Admin Control Panel for GAYNly",
};

export default function RootLayout({
  children,
}: Readonly < {
  children: React.ReactNode;
} > ) {
  return (
    <html lang="en">
      <body className="bg-white text-slate-900 antialiased min-h-screen flex flex-col">
        {children}
      </body>
    </html>
  );
}