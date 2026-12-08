import Link from "next/link";
import { REPO_URL, RULES, SUBMISSION } from "@/lib/submission";

/** Project footer on the halftone illustration. Short facts, links to the full notes. */
export function SiteFooter() {
  return (
    <footer className="relative mt-6 overflow-hidden rounded-[26px] text-white shadow-[var(--shadow-card)]">
      <div className="absolute inset-0 bg-[url('/halftone-taj.jpg')] bg-cover bg-bottom" aria-hidden />
      <div className="absolute inset-0 bg-[linear-gradient(180deg,oklch(0.18_0.03_40/0.72),oklch(0.14_0.03_40/0.88))]" aria-hidden />
      <div className="relative grid gap-8 p-6 sm:p-8 lg:grid-cols-[1fr_1.4fr]">
        <div>
          <p className="text-[18px] font-semibold tracking-tight">Trana AI</p>
          <p className="mt-1 text-[13px] text-white/70">MCP agent for Kaya&rsquo;s Amber · Kaya AI Grand Challenge submission.</p>
          <ul className="mt-5 space-y-2.5 text-[13px]">
            {SUBMISSION.map((s) => (
              <li key={s.label} className="grid grid-cols-[92px_1fr] gap-3">
                <span className="text-white/55">{s.label}</span>
                {s.href ? (
                  <a href={s.href} target="_blank" rel="noreferrer" className="underline decoration-white/30 underline-offset-4 hover:decoration-white">{s.value}</a>
                ) : (
                  <span className={s.pending ? "text-white/60 italic" : ""}>{s.value}</span>
                )}
              </li>
            ))}
          </ul>
          <div className="mt-6 flex flex-wrap gap-2 text-[13px]">
            <Link href="/about" className="press rounded-full bg-white px-4 py-2 font-medium text-ink">Full submission notes</Link>
            <a href={REPO_URL} target="_blank" rel="noreferrer" className="press rounded-full px-4 py-2 font-medium ring-1 ring-white/40 hover:ring-white">Code repository</a>
          </div>
        </div>
        <div>
          <p className="text-[13px] font-semibold">How Trana AI meets the rules</p>
          <ul className="mt-3 grid gap-x-6 gap-y-3 text-[12.5px] sm:grid-cols-2">
            {RULES.map((r) => (
              <li key={r.rule}>
                <p className="font-medium">{r.rule}</p>
                <p className="mt-0.5 leading-snug text-white/70">{r.how.join(" ")}</p>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <p className="relative border-t border-white/10 px-6 py-3 text-[11px] text-white/50 sm:px-8">Built as an MCP agent for Kaya’s Amber · endpoint /api/mcp. Trana AI tracks machines, never people.</p>
    </footer>
  );
}
