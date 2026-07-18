# Code Radar — Findings & Direction (July 2026)

An honest assessment after five rounds of building and evaluating the 3D
viewer, written to decide whether this project is worth continuing and in
what form. TL;DR: **the 3D whole-codebase overview is a dead end; the
scanner and the focused question-answering are the product.**

## What was built

- **Scanner** (`packages/scanner`): single-pass TS/JS analysis producing a
  compact JSON report (schema v3, `packages/shared`). Extracts imports
  (tsconfig paths, workspace resolution, NodeNext), JSX render edges,
  hook usage, file roles (component/hook/store/route/test/...), import
  cycles (Tarjan SCC), git churn/recency, coverage (LCOV), and the full
  external package dependency tree resolved from `node_modules`
  (npm/yarn/pnpm layouts). 32 tests. Verified on repos up to 14k files.
- **Viewer** (`apps/viewer`): R3F scene with four switchable layouts
  (react / terrain / flat / radar), five colour lenses, semantic zoom
  (module map above 400 files), search (⌘K), focus-mode selection with a
  detail panel, "Copy AI context", and the Blackwall separating project
  code from the external package tree.
- **CLI** (`apps/cli`): `code-radar --target <repo>` → scan → serve the
  viewer locally. Local-first; no source leaves the machine.

## The five rounds, and what each taught

1. **Codex PoC (force-directed 3D galaxy)** — "total shite". Position
   driven by simulation means position means nothing.
2. **Force plane + Z = import depth** — tidier, still "hard to see WTF is
   going on". Depth as a third axis added occlusion, not meaning.
3. **Package grid + dependency tree behind the wall** — the tree data is
   good; the overview still didn't answer anything. "Better but still not
   really useful."
4. **Terrain / flat / radar experiments** — terrain (treemap districts)
   genuinely reads as geography and is deterministic and stable, but
   knowing *where* things live turned out not to be the question being
   asked.
5. **React render-tree mode** — beautiful on this repo (62 files, one
   entry point). On a real Next.js app (215 files, 33 routes, 901
   packages) it degrades: routes make a *forest* of near-identical
   `page.tsx` roots, shared components are multi-parented so a spanning
   tree hides the sharing, labels collide, and the 901-node package
   constellation dwarfs the app.

**The pattern across all five:** every zoomed-out overview failed; every
focused interaction succeeded. The things that repeatedly landed were
selection moments — a store's fan of consumers, a package's transitive
subtree lighting up, the focus dossier panel. The whole-codebase picture
never once answered a real question.

## Why the overview fails (it's not execution)

"Understanding a codebase" is not a picture; it is a sequence of
questions ("what breaks if I change this?", "where does this state come
from?", "what should I read first?"). An overview answers none of them,
and at real scale the label problem alone is fatal — 200+ names cannot be
legible at once at any layout. The genre's history agrees: Sourcetrail
(task-driven, 2D, excellent) is abandoned; CodeCity has stayed an
academic demo for two decades. Layout was never the bottleneck.

## Verdict

- **Not worth saving:** the sci-fi whole-repo 3D map as a product goal.
  It was worth building to learn this honestly, and it makes great
  screenshots — let it be beautiful, not load-bearing.
- **Worth saving:**
  1. **The scanner.** Real, finished engineering that extracts, in one
     pass, a combination (render edges + state roles + package tree +
     churn + coverage + cycles) nothing mainstream produces.
  2. **The focused Q&A layer.** Click a thing → see its world → **Copy AI
     context**. In 2026, AI coding agents are blind in unfamiliar repos;
     `code-radar.json` is exactly the repo map an agent harness wants.
     This is the part with a live market.

## Recommended direction (refit, don't rescue)

One sentence of product: **"Point it at a repo and get the briefing —
for you or your AI agent."**

1. **`code-radar brief <file|route>`** — CLI command printing the
   AI-context markdown (imports, importers, render relationships, state
   wiring, nearby tests, churn, caution notes) straight to stdout. No
   browser required. The scanner already computes every ingredient. This
   is the smallest step with real users.
2. **Scoped views, never whole-anything.** If a visual survives, it is
   *pick one route → see its component tree + state wiring*. Per-route is
   tractable where per-app is a forest.
3. **Delete aggressively.** Four layouts × five lenses × map/files is a
   demo reel, not a tool. Ship one opinionated default.

### Kill test

Open an unfamiliar repo and ask five real questions. If Code Radar
answers them faster than grep, it lives. If not, shelve it and publish
the scanner standalone — that is salvage, not failure.

---
*Assessment by Claude (Fable 5) with Joseph Maynard, 2026-07-17/18.
Evidence: self-scan (62 files) vs dependency-radar-app scan (215 files,
33 routes, 901 packages, 2,444 package-dep edges).*
