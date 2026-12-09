"use client";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { type Snapshot } from "./client";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/", label: "Overview" },
  { href: "/chat", label: "Chat" },
  { href: "/analytics", label: "Analytics" },
  { href: "/mail", label: "Mail" },
  { href: "/documents", label: "Documents" },
];

/** Clears the session cookie, then goes to the sign-in page (full reload so no cached data stays on screen). */
async function logout() {
  try { await fetch("/api/auth/logout", { method: "POST" }); } finally { window.location.href = "/login"; }
}

export function Shell({ snap, children }: { snap?: Snapshot | null; children: React.ReactNode }) {
  const path = usePathname();
  const offsetDays = snap ? snap.time_offset_ms / 86_400_000 : 0;
  const openIssues = snap?.issues.filter((i) => i.status === "open").length ?? 0;
  const draftCount = snap?.emails.filter((e) => e.status === "draft").length ?? 0;
  return (
    <div className="px-2 py-2 sm:px-4 sm:py-4 lg:px-6 lg:py-6">
      <div className="app-frame mx-auto w-full max-w-[1440px] rounded-[28px] p-3 sm:rounded-[34px] sm:p-5">
        <header className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-2">
          <Link href="/" className="flex items-center gap-2.5">
            <Image src="/logo.png" alt="" width={32} height={32} className="rounded-[10px]" priority />
            <span className="text-[16px] font-semibold tracking-tight">Trana AI</span>
          </Link>
          <span className="rounded-full bg-ink/[0.04] px-2.5 py-1 text-[12px] text-zinc-600 shadow-[0_0_0_1px_oklch(0_0_0/0.06)]">MCP agent for <span className="font-semibold text-ink">Kaya&rsquo;s Amber</span></span>
          <nav className="order-last -mx-1 flex w-full items-center gap-1.5 overflow-x-auto px-1 py-1 sm:order-none sm:mx-0 sm:ml-auto sm:w-auto" aria-label="Main">
            {NAV.map((n) => {
              const active = n.href === "/" ? path === "/" : path.startsWith(n.href);
              const badge = n.href === "/" ? openIssues : n.href === "/mail" ? draftCount : 0;
              return (
                <Link
                  key={n.href}
                  href={n.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "press relative rounded-full px-3.5 py-1.5 text-[13px] whitespace-nowrap",
                    active ? "bg-brand font-semibold text-ink shadow-[var(--shadow-border)]" : "bg-white/75 text-zinc-600 shadow-[var(--shadow-border)] hover:bg-white hover:text-ink",
                  )}
                >
                  {n.label}
                  {badge > 0 && (
                    <span className="num ml-1.5 inline-flex size-4 items-center justify-center rounded-full bg-red-600 text-[10px] font-bold text-white">{badge}</span>
                  )}
                </Link>
              );
            })}
            <Link href="/admin" aria-current={path === "/admin" ? "page" : undefined}
              className={cn("rounded-full px-3 py-1.5 text-[13px]", path === "/admin" ? "font-semibold text-ink" : "text-zinc-500 hover:text-ink")}>
              Admin
            </Link>
            <button type="button" onClick={logout}
              className="rounded-full px-3 py-1.5 text-[13px] text-zinc-500 hover:text-ink">
              Log out
            </button>
          </nav>
        </header>
        {offsetDays !== 0 && (
          <p className="mb-4 text-[12px] text-zinc-600">
            Demo clock: the site is {offsetDays > 0 ? "+" : ""}{offsetDays.toFixed(1)} days ahead of real time.
          </p>
        )}
        {children}
      </div>
    </div>
  );
}
