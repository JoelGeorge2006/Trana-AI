/** Submission facts for the Kaya AI Grand Challenge. Placeholders are marked; never invent them. */
export const REPO_URL = "https://github.com/JoelGeorge2006/Trana-AI";

export const SUBMISSION: { label: string; value: string; href?: string; pending?: boolean }[] = [
  { label: "What it is", value: "An MCP agent for Kaya's Amber. Amber calls eight Trana AI tools at /api/mcp; only approve_action writes, and it needs a token and a role id." },
  { label: "Track", value: "Track 02 · Contextual Intelligence." },
  { label: "Challenge", value: "Sites pay rent for idle machines. Trana AI decides when to off-hire, move or keep each one." },
  { label: "Division", value: "Student." },
  { label: "Live app", value: "trana-ai-beige.vercel.app (sign in as admin@trana.site / trana-admin).", href: "https://trana-ai-beige.vercel.app" },
  { label: "Code", value: "GitHub repository. The README explains setup and how to run the agent.", href: REPO_URL },
  { label: "Demo video", value: "Watch the Trana AI demo on YouTube.", href: "https://www.youtube.com/watch?v=85c-nLI1NVI" },
  { label: "Pitch deck", value: "Trana AI pitch deck (PDF).", href: "/trana-pitch-deck.pdf" },
  { label: "Team", value: "Southside Devs: Joel George, Aaron Gladly Joseph, Sidharth P Nair, Rithu Reji." },
  { label: "College", value: "Vellore Institute of Technology, Vellore." },
];

export const RULES: { rule: string; how: string[] }[] = [
  { rule: "Structured output", how: ["Every answer is JSON.", "It holds data, confidence, citations and needs_review."] },
  { rule: "Callable by another agent", how: ["Trana AI runs an MCP server at /api/mcp.", "Amber calls eight tools: get_foreman_recommendations, get_actions, get_machine, audit_invoice, find_idle_equipment, search_clauses, explain, approve_action."] },
  { rule: "Shows its sources", how: ["Each answer cites its evidence.", "Evidence is a contract clause, foreman report, scanned form, photo or invoice line."] },
  { rule: "Confidence and handoff", how: ["Each answer has a score from 0 to 1.", "Below 0.80, a person decides. Trana AI does not act."] },
  { rule: "Never makes things up", how: ["Rupee figures come from fixed rules, not a model.", "Sample vendors use placeholder names and show “sample”.", "Live data comes only from signed-in foremen, by app or LoRa."] },
  { rule: "Easy to run", how: ["The README lists the setup steps.", "Run npm install, then npm run dev."] },
  { rule: "Names the AI models", how: ["Google gemini-3.8-flash reads documents, compares foreman reports with clauses and runs the chat agent.", "Google gemini-3.5-flash-lite transcribes, translates and is the fallback model.", "Admin shows the cost and time of each call."] },
];
