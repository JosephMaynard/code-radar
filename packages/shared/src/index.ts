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

export type SignalKind =
  | "large-file"
  | "high-fan-in"
  | "high-fan-out"
  | "orphan-candidate"
  | "unresolved-imports"
  | "recently-changed"
  | "high-churn"
  | "no-nearby-test"
  | "low-coverage"
  | "component"
  | "route"
  | "config";

export interface GitFileMetadata {
  firstSeenAt?: string;
  lastTouchedAt?: string;
  commitCount?: number;
  recentCommitCount?: number;
  authorCount?: number;
  churn?: number;
  recentChurn?: number;
  available: boolean;
}

export interface CoverageSummary {
  lines?: number;
  functions?: number;
  branches?: number;
  statements?: number;
}

export interface RadarFile {
  path: string;
  extension: string;
  language: string;
  roles: FileRole[];
  bytes: number;
  lines: number;
  folder: string;
  imports: string[];
  importedBy: string[];
  externalPackages: string[];
  unresolvedImports: string[];
  fanIn: number;
  fanOut: number;
  nearbyTests: string[];
  nearbyStories: string[];
  git?: GitFileMetadata;
  coverage?: CoverageSummary;
  signals: SignalKind[];
}

export interface RadarFolder {
  path: string;
  fileCount: number;
  totalBytes: number;
  totalLines: number;
}

export interface RadarGraphNode {
  id: string;
  type: "file" | "folder" | "package";
  label: string;
}

export interface RadarGraphEdge {
  source: string;
  target: string;
  type: "imports" | "contains" | "external";
}

export interface RadarPackage {
  name: string;
  version?: string;
  kind: "dependency" | "devDependency" | "peerDependency" | "workspace";
}

export interface WorkspaceInfo {
  packageManagerFiles: string[];
  workspacePatterns: string[];
  workspacePackages: string[];
}

export interface ProjectSummary {
  totalFiles: number;
  sourceFiles: number;
  testFiles: number;
  storyFiles: number;
  packageCount: number;
  workspaceCount: number;
  largestFiles: string[];
  mostImportedFiles: string[];
  highestFanOutFiles: string[];
  orphanCandidates: string[];
  lowCoverageFiles: string[];
  recentlyChangedFiles: string[];
}

export interface RadarReport {
  metadata: {
    generatedAt: string;
    version: string;
    targetPath: string;
  };
  project: {
    name: string;
    root: string;
    workspace: WorkspaceInfo;
    summary: ProjectSummary;
  };
  files: RadarFile[];
  folders: RadarFolder[];
  graph: {
    nodes: RadarGraphNode[];
    edges: RadarGraphEdge[];
  };
  packages: RadarPackage[];
  coverage?: {
    source?: string;
    filesWithCoverage: number;
  };
  toolRuns: Array<{
    name: string;
    status: "ok" | "skipped" | "warning";
    message?: string;
  }>;
  warnings: string[];
}
