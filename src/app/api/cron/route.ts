import { connection } from "next/server";
import { resumeRuns } from "@/lib/actions";

export const maxDuration = 120;

/** Vercel Cron: resume agent runs left pending/failed by a restart or API outage. */
export async function GET(req: Request) {
  await connection();
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) return new Response("Unauthorized", { status: 401 });
  return Response.json({ resumed: await resumeRuns(10) });
}
