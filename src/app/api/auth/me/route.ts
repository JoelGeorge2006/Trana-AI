import { connection } from "next/server";
import { sessionFrom } from "@/lib/session";
export async function GET(req: Request) {
  await connection();
  const s = sessionFrom(req);
  return s ? Response.json({ user: { id: s.uid, name: s.name, role: s.role, zone_id: s.zone_id } }) : Response.json({ user: null }, { status: 401 });
}
