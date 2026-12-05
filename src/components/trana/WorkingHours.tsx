"use client";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { fmtDate, inr } from "@/lib/util";
import type { MachineView } from "./client";

export function WorkingHours({ m }: { m: MachineView }) {
  const total = m.daily.reduce((s, d) => s + d.hours, 0);
  const pill = m.status === "working" ? "Working now" : m.status === "no_signal" ? "No tag data yet" : m.status === "offhired" ? "Off-hired" : `Idle ${m.idle_days} days`;
  const boxes: [string, string][] = [
    ["Hours, 14 days", `${total.toFixed(1)} h`],
    ["Rent per day", inr(m.day_rate)],
    ["Break-even", `${m.break_even_days} d`],
    ["Needed next", m.next_need ? fmtDate(m.next_need.p10) : "—"],
  ];
  return (
    <section className="card lift flex flex-col rounded-[22px] p-4">
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <h2 className="text-[15px] font-semibold tracking-tight">{m.id} working hours</h2>
        <span className="rounded-full bg-[#fdf0e1] px-2.5 py-0.5 text-[11px] font-medium text-[#b45309]">{pill}</span>
      </div>
      <div className="dots h-36 rounded-xl">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart key={m.id} data={m.daily} margin={{ top: 12, right: 12, left: -24, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="transparent" />
            <XAxis dataKey="date" tickFormatter={(d: string) => d.slice(8)} tick={{ fontSize: 10, fill: "#71717a" }} tickLine={false} axisLine={false} interval={1} />
            <YAxis tick={{ fontSize: 10, fill: "#a1a1aa" }} tickLine={false} axisLine={false} allowDecimals={false} width={40} />
            <Tooltip formatter={(v) => [`${v} h`, "Working"]} labelFormatter={(d) => fmtDate(String(d))} contentStyle={{ fontSize: 12, borderRadius: 12, border: "none", boxShadow: "var(--shadow-float)" }} />
            <Line type="monotone" dataKey="hours" stroke="#f2780c" strokeWidth={2.5} animationDuration={700} animationEasing="ease-out"
              dot={{ r: 3.5, fill: "#141414", stroke: "#fff", strokeWidth: 1.5 }} activeDot={{ r: 5, fill: "#f2780c", stroke: "#fff", strokeWidth: 2 }} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {boxes.map(([k, v]) => (
          <div key={k} className="rounded-xl bg-zinc-50 px-3 py-2 shadow-[0_0_0_1px_oklch(0_0_0/0.04)]">
            <div className="text-[10.5px] text-zinc-500">{k}</div>
            <div className="num text-[14px] font-semibold tracking-tight">{v}</div>
          </div>
        ))}
      </div>
      <p className="mt-2 text-[11px] text-zinc-500">{m.source === "live_tag" ? `Measured by vibration on tag ${m.tag_id}.` : "Sample data, not from hardware."}</p>
    </section>
  );
}
