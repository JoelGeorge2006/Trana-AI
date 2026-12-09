import { describe, expect, it } from "vitest";
import { handleRpc, TOOLS } from "@/lib/mcp";

type Res = { result?: { structuredContent?: Record<string, unknown>; isError?: boolean; tools?: { name: string }[]; protocolVersion?: string }; error?: { code: number; message: string } };
const call = async (name: string, args: Record<string, unknown> = {}, ctx = { canWrite: false, writeConfigured: false }) =>
  (await handleRpc({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }, "vitest", undefined, ctx)) as Res;

describe("MCP server", () => {
  it("initializes with a supported protocol version", async () => {
    const r = (await handleRpc({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }, "vitest")) as Res;
    expect(r.result?.protocolVersion).toBe("2025-06-18");
  });

  it("lists eight tools, and only approve_action writes", async () => {
    const r = (await handleRpc({ jsonrpc: "2.0", id: 1, method: "tools/list" }, "vitest")) as Res;
    const names = r.result!.tools!.map((t) => t.name);
    expect(names).toEqual(TOOLS.map((t) => t.name));
    expect(names).toHaveLength(8);
    expect(names).toContain("explain");
    expect(names.filter((n) => /approve|apply|write/.test(n))).toEqual(["approve_action"]);
  });

  it("returns the same envelope from every read tool", async () => {
    const r = await call("get_actions");
    const env = r.result!.structuredContent!;
    for (const k of ["data", "confidence", "needs_review", "citations", "generated_at"]) expect(env).toHaveProperty(k);
    expect(r.result!.isError).toBe(false);
  });

  it("explains a decision with its confidence breakdown and the rule that combined it", async () => {
    const actions = ((await call("get_actions")).result!.structuredContent!.data as { actions: { key: string }[] }).actions;
    expect(actions.length).toBeGreaterThan(0);
    const r = await call("explain", { key: actions[0].key });
    const data = r.result!.structuredContent!.data as { confidence: { final: number; threshold: number }; rupee_math: { computed_by: string } };
    expect(data.confidence.threshold).toBe(0.8);
    expect(data.rupee_math.computed_by).toMatch(/no model/);
  });

  it("refuses approve_action when the server has no write token", async () => {
    const r = await call("approve_action", { key: "x", approver_role: "PM-01" });
    expect(r.result!.isError).toBe(true);
    expect(JSON.stringify(r.result!.structuredContent)).toMatch(/WRITE_DISABLED/);
  });

  it("refuses approve_action with a wrong token", async () => {
    const r = await call("approve_action", { key: "x", approver_role: "PM-01" }, { canWrite: false, writeConfigured: true });
    expect(JSON.stringify(r.result!.structuredContent)).toMatch(/WRITE_DENIED/);
  });

  it("refuses a person's name in place of a role id", async () => {
    const r = await call("approve_action", { key: "x", approver_role: "Ramesh Kumar" }, { canWrite: true, writeConfigured: true });
    expect(JSON.stringify(r.result!.structuredContent)).toMatch(/BAD_ROLE/);
  });

  it("records an approval with a role id, then refuses to approve it twice", async () => {
    const actions = ((await call("get_actions")).result!.structuredContent!.data as { actions: { key: string }[] }).actions;
    const key = actions[0].key;
    const ok = await call("approve_action", { key, approver_role: "PM-01", note: "vitest" }, { canWrite: true, writeConfigured: true });
    expect(ok.result!.isError).toBe(false);
    expect((ok.result!.structuredContent!.data as { status: string }).status).toBe("approved");
    const again = await call("approve_action", { key, approver_role: "PM-01" }, { canWrite: true, writeConfigured: true });
    expect(JSON.stringify(again.result!.structuredContent)).toMatch(/NOT_OPEN|NOT_FOUND/);
  });

  it("rejects an unknown tool with JSON-RPC error -32602", async () => {
    const r = await call("delete_everything");
    expect(r.error?.code).toBe(-32602);
  });
});
