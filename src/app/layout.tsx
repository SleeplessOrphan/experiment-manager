import type { ReactNode } from "react";
import "./globals.css";

export const metadata = {
  title: "Experiment manager",
  description: "Champion and challenger experiments with a locked reward",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header className="top">
          <a href="/">Experiment manager</a>
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}
