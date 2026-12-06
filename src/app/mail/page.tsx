import { Suspense } from "react";
import { MailPage } from "@/components/trana/MailPage";
export const metadata = { title: "Mail · Trana AI" };
export default function Page() { return <Suspense><MailPage /></Suspense>; }
