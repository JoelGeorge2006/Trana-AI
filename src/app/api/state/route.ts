import { connection } from "next/server";
import { snapshot } from "@/lib/actions";

export async function GET() {
  await connection();
  try {
    return Response.json(await snapshot(), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
