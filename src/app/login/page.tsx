import { Suspense } from "react";
import { LoginForm } from "@/components/trana/LoginForm";
import { BRAND_ART } from "@/lib/brand";

export const metadata = { title: "Sign in · Trana AI" };

export default function LoginPage() {
  const demo = process.env.NODE_ENV !== "production" || process.env.SHOW_DEMO_ACCOUNTS === "1";
  return (
    <main className="relative grid min-h-dvh place-items-center overflow-hidden px-4 py-8">
      <div className="absolute inset-0 -z-10 scale-110 bg-cover bg-bottom blur-[6px] brightness-90" style={{ backgroundImage: "url(/halftone-taj.jpg)" }} aria-hidden />
      <div className="absolute inset-0 -z-10 bg-black/15" aria-hidden />
      <div className="pop grid w-full max-w-[940px] overflow-hidden rounded-[30px] bg-[#f6f4ef] p-2.5 shadow-[0_40px_100px_-30px_rgba(0,0,0,0.55)] md:grid-cols-[1fr_1.05fr]">
        <div className="hidden min-h-[520px] rounded-[22px] bg-cover bg-center md:block" style={{ backgroundImage: `url(${BRAND_ART})` }} aria-hidden />
        <div className="flex flex-col px-6 py-8 sm:px-10">
          <p className="text-[15px] text-zinc-800">Login to</p>
          <h1 className="font-serif-head mt-1 text-[44px] leading-[1.05] text-zinc-900 sm:text-[50px]">Every Machine,<br />Every Rupee</h1>
          <Suspense><LoginForm demo={demo} /></Suspense>
          <div className="mt-auto flex items-center gap-3 pt-10">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo.png" alt="" className="size-10 rounded-xl" />
            <span className="text-[24px] font-semibold tracking-tight text-zinc-900">Trana AI</span>
            <span className="font-serif-head ml-1 max-w-[190px] text-[13px] leading-tight text-zinc-700">Rental intelligence for construction sites. Powered by Kaya AI.</span>
          </div>
        </div>
      </div>
    </main>
  );
}
