import { Suspense } from "react";
import { LoginForm } from "@/components/trana/LoginForm";
import { BRAND_ART } from "@/lib/brand";

export const metadata = { title: "Sign in · Trana AI" };

export default function LoginPage() {
  return (
    <main className="relative grid min-h-dvh place-items-center overflow-hidden px-4 py-8">
      <div className="absolute inset-0 -z-10 scale-110 bg-cover bg-bottom blur-[6px] brightness-90" style={{ backgroundImage: "url(/halftone-taj.jpg)" }} aria-hidden />
      <div className="absolute inset-0 -z-10 bg-black/15" aria-hidden />
      <div className="pop grid w-full max-w-[940px] overflow-hidden rounded-[30px] bg-[#f6f4ef] p-2.5 shadow-[0_40px_100px_-30px_rgba(0,0,0,0.55)] md:grid-cols-[1fr_1.05fr]">
        <div className="hidden min-h-[520px] rounded-[22px] bg-cover bg-center md:block" style={{ backgroundImage: `url(${BRAND_ART})` }} aria-hidden />
        <div className="flex flex-col px-6 py-8 sm:px-10">
          <div className="mb-6 flex items-center gap-2 text-[12px] text-zinc-600">
            <span>MCP agent for</span>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/kaya-ai.png" alt="Kaya AI" className="mix-blend-multiply h-[18px] w-auto" />
            <span>Amber</span>
          </div>
          <p className="text-[15px] text-zinc-800">Login to</p>
          <h1 className="font-serif-head mt-1 text-[44px] leading-[1.05] text-zinc-900 sm:text-[50px]">Every Machine,<br />Every Rupee</h1>
          <Suspense><LoginForm /></Suspense>
          <div className="mt-auto flex items-center gap-3 pt-10">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo.png" alt="" className="size-10 rounded-xl" />
            <span className="text-[24px] font-semibold tracking-tight text-zinc-900">Trana AI</span>
            <span className="ml-auto flex flex-col items-end gap-1 text-[11px] text-zinc-500">
              Powered by
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/brand/kaya-ai.png" alt="Kaya AI" className="mix-blend-multiply h-6 w-auto" />
            </span>
          </div>
        </div>
      </div>
    </main>
  );
}
