import type { Metadata, Viewport } from "next";
import { Companion } from "@/components/companion/Companion";

export const metadata: Metadata = {
  title: "Trana",
  description: "Ask about any rented machine by voice, in Hindi or English.",
  appleWebApp: { capable: true, title: "Trana", statusBarStyle: "default" },
  icons: { apple: "/icons/apple-touch-icon.png" },
};
export const viewport: Viewport = { themeColor: "#f7f3ea", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function Page() {
  return <Companion />;
}
