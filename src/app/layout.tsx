import type { Metadata } from "next";
import { Plus_Jakarta_Sans, EB_Garamond, Geist_Mono } from "next/font/google";
import { Agentation } from "agentation";
import { TooltipProvider } from "@/components/ui/tooltip";
import "./globals.css";

const jakarta = Plus_Jakarta_Sans({ variable: "--font-jakarta", subsets: ["latin"] });
const serif = EB_Garamond({ variable: "--font-garamond", subsets: ["latin"], display: "swap" });
const mono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Trana AI · MCP agent for Kaya's Amber",
  description: "Trana AI is an MCP agent for Kaya's Amber. It tells construction sites when to off-hire, move or keep each rented machine, and which invoice lines to dispute.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${jakarta.variable} ${serif.variable} ${mono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <TooltipProvider>{children}</TooltipProvider>
        {process.env.NODE_ENV === "development" && <Agentation endpoint="http://localhost:4747" />}
      </body>
    </html>
  );
}
