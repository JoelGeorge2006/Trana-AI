import { Suspense } from "react";
import { InvoicesPage } from "@/components/trana/InvoicesPage";
export const metadata = { title: "Invoices · Trana AI" };
export default function Page() {
  return <Suspense><InvoicesPage /></Suspense>;
}
