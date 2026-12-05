"use client";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { api, setPin, usePin, type Snapshot } from "./client";
import { cn } from "@/lib/utils";

export function PinButton() {
  const pin = usePin();
  const [open, setOpen] = useState(false);
  const [val, setVal] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const submit = async () => {
    setPin(val);
    try { await api("/api/admin", { op: "verify" }); setOpen(false); setErr(null); }
    catch (e) { setPin(""); setErr((e as Error).message); }
  };
  return (
    <>
      <button onClick={() => (pin ? setPin("") : setOpen(true))} className={cn("press rounded-full px-3 py-1.5 text-[13px] font-medium", pin ? "bg-ink text-white" : "bg-white text-zinc-700 shadow-[var(--shadow-border)] hover:text-ink")}>
        {pin ? "Unlocked" : "Unlock"}
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Unlock actions</DialogTitle>
            <DialogDescription>Anyone can view this site. Off-hire, dispute and the demo controls need the site PIN.</DialogDescription>
          </DialogHeader>
          <Input autoFocus type="password" inputMode="numeric" placeholder="PIN" value={val} onChange={(e) => setVal(e.target.value)} onKeyDown={(e) => e.key === "Enter" && submit()} />
          {err && <p className="text-sm text-red-600">{err}</p>}
          <DialogFooter><Button onClick={submit}>Unlock</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

const NAV = [
  { href: "/", label: "Overview" },
  { href: "/invoices", label: "Invoices" },
  { href: "/docs", label: "Documents" },
  { href: "/admin", label: "Admin" },
  { href: "/about", label: "About" },
];

export function Shell({ snap, children }: { snap?: Snapshot | null; children: React.ReactNode }) {
  const path = usePathname();
  const offsetDays = snap ? snap.time_offset_ms / 86_400_000 : 0;
  return (
    <div className="px-2 py-2 sm:px-4 sm:py-4 lg:px-6 lg:py-6">
      <div className="app-frame mx-auto w-full max-w-[1440px] rounded-[28px] p-3 sm:rounded-[34px] sm:p-5">
        <header className="mb-5 flex flex-wrap items-center gap-x-5 gap-y-2">
          <Link href="/" className="flex items-center gap-2.5">
            <Image src="/logo.jpg" alt="" width={32} height={32} className="rounded-[10px]" priority />
            <span className="text-[16px] font-semibold tracking-tight">Trana AI</span>
          </Link>
          <span className="text-[12px] text-zinc-500">Powered by <span className="font-medium text-zinc-700">Kaya AI</span> · Amber MCP Agent</span>
          <nav className="order-last -mx-1 flex w-full items-center gap-1 overflow-x-auto sm:order-none sm:mx-0 sm:ml-auto sm:w-auto" aria-label="Main">
            {NAV.map((n) => (
              <Link key={n.href} href={n.href} aria-current={path === n.href ? "page" : undefined}
                className={cn("rounded-full px-3 py-1.5 text-[13px]", path === n.href ? "font-semibold text-ink" : "text-zinc-500 hover:text-ink")}>
                {n.label}
              </Link>
            ))}
            <PinButton />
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
