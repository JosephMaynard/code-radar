# Code Radar

Code Radar is a proof-of-concept local JavaScript/TypeScript codebase explorer. It scans a project, builds a file/folder/import graph, collects best-effort Git metadata and coverage hints, then writes a local report into `.code-radar`.

The report is served through a tiny local HTTP server instead of being opened from `file://`, because the Three.js graph view and JSON loading are browser-server based.

## Install

```bash
pnpm install
pnpm build
```

## Run Against This Repo

```bash
pnpm code-radar --target . --open
```

The CLI writes:

```text
.code-radar/data/code-radar.json
.code-radar/report/
```

Then it serves the report locally and prints the URL.

## Run Against Another Repo

```bash
pnpm code-radar --target /path/to/project --open
```

## Run With Coverage

```bash
pnpm code-radar --target /path/to/project --coverage coverage/lcov.info --open
```

If no coverage path is supplied, Code Radar auto-detects `coverage/lcov.info` when present.

## JSON Only

```bash
pnpm code-radar --target . --json-only
```

## CLI Flags

- `--target <path>`: project to scan, defaults to the current working directory.
- `--out <path>`: output folder, defaults to `<target>/.code-radar`.
- `--open`: open the local report URL in the browser.
- `--port <number>`: preferred local server port.
- `--no-git`: skip Git metadata.
- `--coverage <path>`: optional path to `lcov.info`.
- `--json-only`: write scan JSON but do not build/copy or serve the report.

## PoC Scope

This version intentionally avoids external analysis tools and does not upload source code anywhere. It includes:

- PNPM workspace support.
- File walking with default ignores for build output, package caches, VCS data, and generated report output.
- Pragmatic JS/TS import parsing for static imports, re-exports, `require`, and dynamic imports.
- Relative import resolution for common JS/TS extensions and index files.
- External package name extraction.
- Nearby test/story hints.
- Best-effort Git activity metadata that does not fail the scan if Git is missing or the target is not a Git repository.
- Optional LCOV parsing.
- A Vite + React + Three.js local report.

## Known Limitations

- Import parsing is regex-based and not a full TypeScript parser.
- Path aliases, tsconfig paths, package exports, and monorepo package resolution are not semantically resolved yet.
- Git metadata is batched and best-effort, but still approximate for renamed files and binary churn.
- The graph layout is deterministic and simple rather than a full force simulation.
- The report must be served over HTTP by the included local server; direct `file://` use is unsupported.
