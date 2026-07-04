# Code Radar

**See the shape of your codebase.**

Code Radar is a local-first JavaScript/TypeScript codebase explorer. It scans a project, writes a compact `code-radar.json`, and renders it as an interactive 3D map: files are nodes clustered by workspace and folder, imports are animated edges, and external packages live behind a translucent wall at the edge of the system. Click any file for its fan-in/fan-out, Git activity, coverage, signals — and a **Copy AI context** button that produces paste-ready context for a coding agent.

Nothing leaves your machine. The scan runs locally, the report is a JSON file, and the viewer renders it client-side.

## Install & build

```bash
pnpm install
pnpm build
```

## Scan a project

```bash
# this repo
pnpm code-radar --target . --open

# another repo
pnpm code-radar --target /path/to/project --open

# with coverage (auto-detects coverage/lcov.info too)
pnpm code-radar --target /path/to/project --coverage coverage/lcov.info --open
```

The CLI writes `.code-radar/data/code-radar.json` and `.code-radar/report/`, then serves the viewer over a tiny local HTTP server and prints the URL.

You can also open the viewer with no report and drag any `code-radar.json` into the window — it is parsed in the browser only, nothing is uploaded, nothing persists.

## CLI flags

- `--target <path>` — project to scan (default: cwd)
- `--out <path>` — output folder (default: `<target>/.code-radar`)
- `--open` — open the viewer in your browser
- `--port <number>` — preferred local server port
- `--no-git` — skip Git metadata
- `--coverage <path>` — path to an `lcov.info`
- `--json-only` — write the JSON, skip the viewer

## The viewer

- **The map** — files sit on a force-laid plane (clusters = workspaces/folders); depth is import depth: entry points at the front, every file behind its importers, curved edges flowing back towards the Blackwall and the tidy package grid beyond it.
- **Semantic zoom** — repos over ~400 files open as a **module map**: one node per folder-group (size = files, color = dominant role) joined by cables weighted by import volume. Click a module for its dossier, double-click to drill into its files, Esc to come back. Toggle Map/Files any time.
- **Lenses** — Structure (roles), Activity (Git recency + churn), Coverage (LCOV), Cycles (circular imports), React (components / hooks / stores, render edges).
- **Focus** — click a file to dim everything except its import neighbourhood; click through its importers/imports in the detail panel.
- **The Blackwall** — external packages sit behind a translucent wall; import edges pierce it. Toggle with `X`.
- **Search** — `⌘K` or `/`, then Enter to fly to the file.
- **Camera** — drag to orbit, scroll to zoom, `WASD`+`QE` to move (Shift boosts), `F` for pointer-lock flight mode, `R` to reset. If you get lost, a toast offers the way home.
- **Filters** — hide roles, imports, labels, or the Blackwall.
- **Copy AI context** — one click produces a summary of the selected file (role, importers, imports, packages, tests, coverage, Git activity, related files, cautions) for ChatGPT/Claude/Cursor/Codex.

## The report format (schema v2)

`code-radar.json` is deliberately compact so it stays portable and shareable:

- `files[]` — path, size, roles, workspace, hooks, git, coverage. A file's id is its array index.
- `packages[]` — external packages (declared and/or imported).
- `graph.imports / external / renders` — edges as `[fromId, toId]` pairs.
- `graph.cycles` — circular import groups as id arrays.

Everything derivable (fan-in/out, importers, signals, layout) is recomputed by the viewer on load, in a web worker.

## What the scanner understands

- pnpm/yarn/npm workspaces — cross-package imports resolve to real files.
- `tsconfig.json` path aliases (`@/*` etc.), including `extends` chains and JSONC.
- Static imports, re-exports, `require()`, dynamic `import()`.
- React: JSX render edges (which component renders which) and hook usage — regex-pragmatic, not a type checker.
- Git activity (best-effort, whole-repo batched; renames normalised; never fails the scan).
- LCOV coverage import. Tests are never run.

## Known limitations

- Import parsing is regex-based, not a full TypeScript parser.
- `exports` maps in package.json are not consulted; workspace entries resolve source-first (`src/index.*`).
- Git churn for binary files and complex rename chains is approximate.
- The viewer needs WebGL2 and is served over HTTP (no `file://`).
