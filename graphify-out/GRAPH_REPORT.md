# Graph Report - name-project-trana-ai-849e6358  (2026-12-05)

## Corpus Check
- 97 files · ~47,462 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 21 file(s) not represented in the graph (top: .xml 10, (none) 5, .properties 2)

## Summary
- 772 nodes · 1733 edges · 53 communities (33 shown, 20 thin omitted)
- Extraction: 100% EXTRACTED · 0% INFERRED · 0% AMBIGUOUS · INFERRED: 4 edges (avg confidence: 0.88)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `60985db1`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- actions.ts
- utils.ts
- Header.tsx
- Inspector.tsx
- Companion.tsx
- store.ts
- companion.ts
- types.ts
- components.json
- mcp.ts
- compilerOptions
- dependencies
- Trana AI — MVP Spec
- Trana AI
- compute
- devDependencies
- package.json
- Machine3D.tsx
- engine.ts
- buildSeed
- tooltip.tsx
- util.ts
- eslint.config.mjs
- amber/route.ts
- scripts
- terms
- AGENTS.md
- vercel.json
- platform.native.ts
- client.ts
- react
- DocsPage.tsx
- ExampleInstrumentedTest.java
- select.tsx
- vite.config.ts
- CapturePage.tsx
- MainActivity.java
- @capacitor/local-notifications
- @capacitor/preferences@^8.0.1
- cn
- @fontsource-variable/plus-jakarta-sans
- @supabase/supabase-js
- @types/qrcode@^1.5.5
- @types/three@^0.182.0

## God Nodes (most connected - your core abstractions)
1. `react` - 32 edges
2. `getStore()` - 28 edges
3. `compute()` - 25 edges
4. `Inspector()` - 24 edges
5. `inr()` - 24 edges
6. `Companion()` - 23 edges
7. `fmtDateTime()` - 23 edges
8. `executeRun()` - 21 edges
9. `fmtDate()` - 20 edges
10. `Snapshot` - 19 edges

## Surprising Connections (you probably didn't know these)
- `2. Hard constraints (from the challenge rules)` --references--> `Decision`  [INFERRED]
  .plans/trana-ai-mvp-spec.md → src/lib/engine.ts
- `hoursOn()` --calls--> `simHoursOn()`  [EXTRACTED]
  src/lib/engine.ts → src/lib/sim.ts
- `leftSite()` --calls--> `ms()`  [EXTRACTED]
  src/lib/engine.ts → src/lib/util.ts
- `MachineCard()` --calls--> `inr()`  [EXTRACTED]
  src/components/companion/Companion.tsx → src/lib/util.ts
- `Page()` --calls--> `Companion()`  [EXTRACTED]
  src/app/app/page.tsx → src/components/companion/Companion.tsx

## Import Cycles
- None detected.

## Communities (53 total, 20 thin omitted)

### Community 0 - "actions.ts"
Cohesion: 0.06
Nodes (70): nextConfig, next, maxDuration, POST(), maxDuration, POST(), maxDuration, POST() (+62 more)

### Community 1 - "utils.ts"
Cohesion: 0.14
Nodes (8): class-variance-authority, radix-ui, Badge(), badgeVariants, ScrollArea(), ScrollBar(), TabsList(), tabsListVariants

### Community 2 - "Header.tsx"
Cohesion: 0.24
Nodes (14): setPin(), NAV, PinButton(), submit(), Button(), buttonVariants, Dialog(), DialogContent() (+6 more)

### Community 3 - "Inspector.tsx"
Cohesion: 0.08
Nodes (50): lucide-react, metadata, Page(), Page(), AuditPanel(), EmailDetail(), InvoiceDetail(), MAIL_STATUS (+42 more)

### Community 4 - "Companion.tsx"
Cohesion: 0.05
Nodes (49): metadata, Page(), viewport, Companion(), update(), DEFAULTS, Frame(), Lang (+41 more)

### Community 5 - "store.ts"
Cohesion: 0.09
Nodes (10): ALL_TABLES, g, ListOpts, LIVE_TABLES, MemoryStore, Row, Store, SupabaseStore (+2 more)

### Community 6 - "companion.ts"
Cohesion: 0.12
Nodes (29): maxDuration, POST(), AgentTurn, CANCEL, Card, CONFIRM, days(), daysEn() (+21 more)

### Community 7 - "types.ts"
Cohesion: 0.11
Nodes (21): box(), SAMPLE_SCHEDULE_HEADER, sitePolygonAround(), Spec, SPECS, VENDORS, ActionRecord, AgentRun (+13 more)

### Community 8 - "components.json"
Cohesion: 0.09
Nodes (21): aliases, components, hooks, lib, ui, utils, iconLibrary, menuAccent (+13 more)

### Community 9 - "mcp.ts"
Cohesion: 0.13
Nodes (14): maxDuration, POST(), CONFIDENCE_THRESHOLD, callTool(), envelope(), handleOne(), handleRpc(), MCP_PROTOCOL (+6 more)

### Community 10 - "compilerOptions"
Cohesion: 0.11
Nodes (18): compilerOptions, allowJs, esModuleInterop, incremental, isolatedModules, jsx, lib, module (+10 more)

### Community 11 - "dependencies"
Cohesion: 0.08
Nodes (24): dependencies, @anthropic-ai/sdk@^1.17.0, @capacitor/app@^8.1.2, @capacitor-community/speech-recognition@^8.0.0, @capacitor-mlkit/barcode-scanning@^8.2.2, class-variance-authority@^0.7.1, lucide-react@^1.88.0, next@16.5.0 (+16 more)

### Community 12 - "Trana AI — MVP Spec"
Cohesion: 0.14
Nodes (13): 10. Memory & recovery, 11. Out of scope for the MVP, 12. Open items for the user, 13. Visual design (revised 5 Dec), 1. Problem & promise, 3. Stack & hosting, 4. Data sources & honesty, 5. Hardware interface (matches the hardware plan) (+5 more)

### Community 13 - "Trana AI"
Cohesion: 0.13
Nodes (14): 3D model credit, Architecture, Companion app (foreman / PM phone), Decision rules (`src/lib/engine.ts`), Demo flow (matches the 4-minute script), Deploy (free, always-on, no laptop needed), Hardware contract, Honesty rules (from the challenge rules) (+6 more)

### Community 14 - "compute"
Cohesion: 0.15
Nodes (8): compute(), actionOf(), hoursOn(), leftSite(), pushDecision(), cycleStartsIn(), nextCycleStart(), r2()

### Community 15 - "devDependencies"
Cohesion: 0.12
Nodes (16): config, devDependencies, @capacitor/cli@^8.3.8, tailwindcss@4.3.3, @tailwindcss/turbopack@4.3.3, @types/node@^20, @types/react@^19, @types/react-dom@^19 (+8 more)

### Community 16 - "package.json"
Cohesion: 0.11
Nodes (17): @capacitor/android@^8.3.8, @capacitor-community/text-to-speech@^8.0.2, @capacitor/core@^8.3.8, clsx@^2.1.1, qrcode@^1.5.4, recharts@^3.11.3, three@^0.182.0, name (+9 more)

### Community 17 - "Machine3D.tsx"
Cohesion: 0.24
Nodes (8): box(), buildGenerator(), buildScissorLift(), LIFT_MODEL, Machine3D(), Rig, shadowTexture(), STATUS_HEX

### Community 18 - "engine.ts"
Cohesion: 0.19
Nodes (15): 2. Hard constraints (from the challenge rules), LEGEND, AuditFinding, Decision, MachineView, Range, Snapshot, World (+7 more)

### Community 19 - "buildSeed"
Cohesion: 0.27
Nodes (10): buildSeed(), A(), act(), invText(), line(), rateOf(), contractFor(), n() (+2 more)

### Community 20 - "tooltip.tsx"
Cohesion: 0.33
Nodes (5): jakarta, metadata, mono, RootLayout(), TooltipProvider()

### Community 21 - "util.ts"
Cohesion: 0.55
Nodes (9): hoursBetween(), simHoursBetween(), simHoursOn(), DAY, hash(), istDate(), istMidnight(), ms() (+1 more)

### Community 23 - "eslint.config.mjs"
Cohesion: 0.33
Nodes (5): eslintConfig, eslint@^10, eslint-config-next@16.5.0, eslint, eslint-config-next

### Community 24 - "amber/route.ts"
Cohesion: 0.33
Nodes (4): @modelcontextprotocol/sdk@^1.32.2, @modelcontextprotocol/sdk, maxDuration, SCRIPT

### Community 25 - "scripts"
Cohesion: 0.29
Nodes (7): scripts, build, dev, lint, mobile:build, mobile:install, start

### Community 26 - "terms"
Cohesion: 0.83
Nodes (4): terms(), cite(), get(), v()

### Community 30 - "platform.native.ts"
Cohesion: 0.05
Nodes (22): api(), createRecognizer(), cleanup(), finish(), getServer(), platform, RecHandlers, Recognizer (+14 more)

### Community 31 - "client.ts"
Cohesion: 0.16
Nodes (13): act(), go(), upload(), send(), api(), ApiError, getPin(), LIVE_TABLES (+5 more)

### Community 32 - "react"
Cohesion: 0.27
Nodes (10): react, metadata, Page(), AdminPage(), devsim(), op(), Card(), CardHead() (+2 more)

### Community 33 - "DocsPage.tsx"
Cohesion: 0.24
Nodes (9): metadata, Page(), useSnapshot(), DocsPage(), submit(), readFile(), Jump(), Shell() (+1 more)

### Community 35 - "select.tsx"
Cohesion: 0.22
Nodes (3): SelectContent(), SelectScrollDownButton(), SelectScrollUpButton()

### Community 36 - "vite.config.ts"
Cohesion: 0.20
Nodes (7): here, @tailwindcss/vite@^4.3.3, vite@^8.4.1, @vitejs/plugin-react@^6.3.1, @tailwindcss/vite, vite, @vitejs/plugin-react

### Community 37 - "CapturePage.tsx"
Cohesion: 0.38
Nodes (6): metadata, Page(), CapturePage(), fileToDataUrl(), syntheticMeter(), Input()

## Knowledge Gaps
- **20 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `react` connect `react` to `DocsPage.tsx`, `Header.tsx`, `Inspector.tsx`, `Companion.tsx`, `CapturePage.tsx`, `utils.ts`, `select.tsx`, `dependencies`, `package.json`, `Machine3D.tsx`, `card.tsx`, `client.ts`?**
  _High betweenness centrality (0.136) - this node is a cross-community bridge._
- **Should `actions.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.063585291113381 - nodes in this community are weakly interconnected._
- **Why does `next` connect `actions.ts` to `Header.tsx`, `Inspector.tsx`, `Companion.tsx`, `dependencies`, `package.json`, `tooltip.tsx`?**
  _High betweenness centrality (0.071) - this node is a cross-community bridge._
- **Should `utils.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.14285714285714285 - nodes in this community are weakly interconnected._
- **Why does `lucide-react` connect `Inspector.tsx` to `react`, `Header.tsx`, `select.tsx`, `Companion.tsx`, `CapturePage.tsx`, `dependencies`, `package.json`, `engine.ts`?**
  _High betweenness centrality (0.058) - this node is a cross-community bridge._
- **Should `Inspector.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.07989464442493416 - nodes in this community are weakly interconnected._
- **Should `Companion.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.05179982440737489 - nodes in this community are weakly interconnected._