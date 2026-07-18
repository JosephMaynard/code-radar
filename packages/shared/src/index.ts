export const SCHEMA_VERSION = 3;

export type FileRole =
  | "source"
  | "test"
  | "story"
  | "route"
  | "component"
  | "hook"
  | "store"
  | "config"
  | "style"
  | "markdown"
  | "generated";

export interface GitFileMetadata {
  firstSeenAt?: string;
  lastTouchedAt?: string;
  commits?: number;
  recentCommits?: number;
  authors?: number;
  churn?: number;
  recentChurn?: number;
}

export interface CoverageSummary {
  lines?: number;
  functions?: number;
  branches?: number;
  statements?: number;
}

/**
 * A scanned file. Its id is its index in `RadarReport.files`.
 *
 * Anything derivable from the graph (fan-in/out, importers, signals,
 * nearby tests) is intentionally absent: viewers recompute it so the
 * JSON stays small enough to store, share, and drag into a browser.
 */
export interface RadarFile {
  path: string;
  bytes: number;
  lines: number;
  roles: FileRole[];
  /** Index into `project.workspaces`, absent for the root workspace. */
  workspace?: number;
  /** Distinct hook names this file calls (useX(...)), when JS/TS. */
  hooks?: string[];
  /** Import specifiers that could not be resolved internally or externally. */
  unresolved?: string[];
  git?: GitFileMetadata;
  coverage?: CoverageSummary;
}

export type PackageDeclarationKind = "dependency" | "devDependency" | "peerDependency";

/** An external package. Its id is its index in `RadarReport.packages`. */
export interface RadarPackage {
  name: string;
  /** Declared version range, when found in a scanned package.json. */
  version?: string;
  /** How the package is declared across scanned manifests, if at all. */
  declaredAs?: PackageDeclarationKind[];
}

export interface WorkspaceInfo {
  name: string;
  /** Directory relative to the project root; "" for the root package. */
  dir: string;
}

/** [from, to] pairs of ids. Direction is "from depends on to". */
export type RadarEdge = [number, number];

export interface RadarGraph {
  /** Internal file -> file import edges (file ids). */
  imports: RadarEdge[];
  /** File -> external package edges ([file id, package id]). */
  external: RadarEdge[];
  /** External package -> external package dependency edges ([pkg id, pkg id]). */
  packageDeps: RadarEdge[];
  /** React render edges: component file -> component file it renders (JSX). */
  renders: RadarEdge[];
  /** Circular import groups (strongly connected components), as file ids. */
  cycles: number[][];
}

export interface ToolRun {
  name: string;
  status: "ok" | "skipped" | "warning";
  message?: string;
}

export interface RadarReport {
  schemaVersion: number;
  generatedAt: string;
  generatedBy: string;
  project: {
    name: string;
    root: string;
    workspaces: WorkspaceInfo[];
  };
  files: RadarFile[];
  packages: RadarPackage[];
  graph: RadarGraph;
  coverage?: {
    source: string;
    filesWithCoverage: number;
  };
  toolRuns: ToolRun[];
  warnings: string[];
}
