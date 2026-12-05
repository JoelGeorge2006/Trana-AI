/** Submission facts for the Kaya AI Grand Challenge. Placeholders are marked; never invent them. */
export const REPO_URL = "https://github.com/JoelGeorge2006/Trana-AI/tree/trana-ai-fleet-mvp-849e6358";

export const SUBMISSION: { label: string; value: string; href?: string; pending?: boolean }[] = [
  { label: "Track", value: "Track 02 · Contextual Intelligence." },
  { label: "Challenge", value: "Sites pay rent for idle machines. Trana AI decides when to off-hire, move or keep each one." },
  { label: "Division", value: "Student." },
  { label: "Code", value: "GitHub repository. The README explains setup and how to run the agent.", href: REPO_URL },
  { label: "Demo video", value: "To be added. Up to 5 minutes, one realistic case from start to finish.", pending: true },
  { label: "Pitch deck", value: "To be added. 8 to 10 slides.", pending: true },
  { label: "Team", value: "To be added. Names and college of each member.", pending: true },
];

export const RULES: { rule: string; how: string[] }[] = [
  { rule: "Structured output", how: ["Every answer is JSON.", "It holds data, confidence, citations and needs_review."] },
  { rule: "Callable by another agent", how: ["Trana AI runs an MCP server at /api/mcp.", "Amber calls four tools: get_actions, get_machine, audit_invoice, find_idle_equipment."] },
  { rule: "Shows its sources", how: ["Each answer cites its evidence.", "Evidence is a contract clause, schedule row, sensor packet, photo or invoice line."] },
  { rule: "Confidence and handoff", how: ["Each answer has a score from 0 to 1.", "Below 0.80, a person decides. Trana AI does not act."] },
  { rule: "Never makes things up", how: ["Rupee figures come from fixed rules, not a model.", "Sample vendors use placeholder names and show “sample”.", "Live data comes only from the tags."] },
  { rule: "Easy to run", how: ["The README lists the setup steps.", "Run npm install, then npm run dev."] },
  { rule: "Names the AI models", how: ["Claude Sonnet 5.5 reads contracts, invoices and schedules.", "Claude Haiku 5.5 reads hour-meter photos and translates speech.", "Admin shows the cost and time of each call."] },
];
