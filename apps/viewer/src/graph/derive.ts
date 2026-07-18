import type { FileRole, RadarReport } from "@code-radar/shared";
import { ROLE_PRIORITY } from "../palette";

export type Signal =
  | "large-file"
  | "high-fan-in"
  | "high-fan-out"
  | "orphan-candidate"
  | "unresolved-imports"
  | "recently-changed"
  | "high-churn"
  | "no-nearby-test"
  | "low-coverage"
  | "in-cycle";

/**
 * Everything recomputable from the compact report JSON. The scanner keeps
 * the artefact small; this is where fan-in/out, signals, clusters, and
 * activity scores come back to life on load.
 */
export interface DerivedGraph {
  outgoing: number[][];
  incoming: number[][];
  fanIn: number[];
  fanOut: number[];
  packagesOf: number[][];
  usersOfPackage: number[][];
  /** Package -> packages it depends on (external dependency tree). */
  packageDepsOut: number[][];
  /** Package -> packages that depend on it. */
  packageDepsIn: number[][];
  /** Dependency spanning tree parent per package; -1 = directly imported/declared root. */
  packageParent: Int32Array;
  /** Hops from a root package along the spanning tree (0 = direct dependency). */
  packageDepth: Int32Array;
  rendersOut: number[][];
  rendersIn: number[][];
  cycleOf: Int32Array;
  cycleEdgeIndices: Set<number>;
  primaryRole: FileRole[];
  clusterOf: Int32Array;
  clusterNames: string[];
  /** Files per cluster. */
  clusterMembers: number[][];
  /** Aggregated cluster-to-cluster imports: [fromCluster, toCluster, edgeCount]. */
  clusterEdges: Array<[number, number, number]>;
  /** Most common primary role per cluster (drives map-mode color). */
  clusterDominantRole: FileRole[];
  nearbyTests: number[][];
  signals: Signal[][];
  /** 0..1 recency+churn score per file. */
  activity: Float32Array;
  radius: Float32Array;
}

const RECENCY_HALF_LIFE_DAYS = 45;

export function deriveGraph(report: RadarReport): DerivedGraph {
  const count = report.files.length;
  const outgoing: number[][] = Array.from({ length: count }, () => []);
  const incoming: number[][] = Array.from({ length: count }, () => []);
  for (const [from, to] of report.graph.imports) {
    outgoing[from].push(to);
    incoming[to].push(from);
  }
  const packagesOf: number[][] = Array.from({ length: count }, () => []);
  const usersOfPackage: number[][] = Array.from({ length: report.packages.length }, () => []);
  for (const [file, pkg] of report.graph.external) {
    packagesOf[file].push(pkg);
    usersOfPackage[pkg].push(file);
  }
  const packageDepsOut: number[][] = Array.from({ length: report.packages.length }, () => []);
  const packageDepsIn: number[][] = Array.from({ length: report.packages.length }, () => []);
  for (const [from, to] of report.graph.packageDeps ?? []) {
    packageDepsOut[from].push(to);
    packageDepsIn[to].push(from);
  }
  const { packageParent, packageDepth } = packageSpanningTree(report, usersOfPackage, packageDepsOut);

  const rendersOut: number[][] = Array.from({ length: count }, () => []);
  const rendersIn: number[][] = Array.from({ length: count }, () => []);
  for (const [from, to] of report.graph.renders) {
    rendersOut[from].push(to);
    rendersIn[to].push(from);
  }

  const cycleOf = new Int32Array(count).fill(-1);
  report.graph.cycles.forEach((cycle, index) => {
    for (const member of cycle) cycleOf[member] = index;
  });
  const cycleEdgeIndices = new Set<number>();
  report.graph.imports.forEach(([from, to], index) => {
    if (cycleOf[from] !== -1 && cycleOf[from] === cycleOf[to]) cycleEdgeIndices.add(index);
  });

  const primaryRole = report.files.map(
    (file) => ROLE_PRIORITY.find((role) => file.roles.includes(role)) ?? "source"
  );

  const { clusterOf, clusterNames } = assignClusters(report);
  const clusterMembers: number[][] = Array.from({ length: clusterNames.length }, () => []);
  for (let id = 0; id < count; id += 1) clusterMembers[clusterOf[id]].push(id);
  const clusterEdgeCounts = new Map<number, number>();
  for (const [from, to] of report.graph.imports) {
    const fromCluster = clusterOf[from];
    const toCluster = clusterOf[to];
    if (fromCluster === toCluster) continue;
    const key = fromCluster * clusterNames.length + toCluster;
    clusterEdgeCounts.set(key, (clusterEdgeCounts.get(key) ?? 0) + 1);
  }
  const clusterEdges: Array<[number, number, number]> = [...clusterEdgeCounts.entries()]
    .map(([key, edgeCount]) => [Math.floor(key / clusterNames.length), key % clusterNames.length, edgeCount] as [number, number, number])
    .sort((a, b) => b[2] - a[2]);
  const clusterDominantRole = clusterMembers.map((members) => {
    const tally = new Map<FileRole, number>();
    for (const id of members) tally.set(primaryRole[id], (tally.get(primaryRole[id]) ?? 0) + 1);
    let best: FileRole = "source";
    let bestCount = -1;
    for (const [role, roleCount] of tally) {
      if (roleCount > bestCount) {
        best = role;
        bestCount = roleCount;
      }
    }
    return best;
  });

  const nearbyTests = findNearbyTests(report, primaryRole, incoming);
  const activity = scoreActivity(report);
  const fanIn = incoming.map((list) => list.length);
  const fanOut = outgoing.map((list) => list.length);
  const signals = report.files.map((file, id) => {
    const list: Signal[] = [];
    if (file.lines > 300 || file.bytes > 25000) list.push("large-file");
    if (fanIn[id] >= 5) list.push("high-fan-in");
    if (fanOut[id] >= 10) list.push("high-fan-out");
    if (fanIn[id] === 0 && primaryRole[id] === "source") list.push("orphan-candidate");
    if (file.unresolved?.length) list.push("unresolved-imports");
    if ((file.git?.recentCommits ?? 0) > 0) list.push("recently-changed");
    if ((file.git?.recentChurn ?? 0) > 150 || (file.git?.churn ?? 0) > 800) list.push("high-churn");
    if (isRuntimeSource(primaryRole[id]) && nearbyTests[id].length === 0) list.push("no-nearby-test");
    if (file.coverage?.lines !== undefined && file.coverage.lines < 50) list.push("low-coverage");
    if (cycleOf[id] !== -1) list.push("in-cycle");
    return list;
  });

  const radius = new Float32Array(count);
  for (let id = 0; id < count; id += 1) {
    radius[id] = Math.min(3.2, 0.7 + Math.log2(report.files[id].lines + 1) * 0.28);
  }

  return {
    outgoing,
    incoming,
    fanIn,
    fanOut,
    packagesOf,
    usersOfPackage,
    packageDepsOut,
    packageDepsIn,
    packageParent,
    packageDepth,
    rendersOut,
    rendersIn,
    cycleOf,
    cycleEdgeIndices,
    primaryRole,
    clusterOf,
    clusterNames,
    clusterMembers,
    clusterEdges,
    clusterDominantRole,
    nearbyTests,
    signals,
    activity,
    radius
  };
}

/**
 * Spanning tree over the package dependency graph: packages the project
 * imports (or declares) are roots; every sub-dependency hangs off the
 * dependent that reaches it first, with the most-used packages claiming
 * their subtrees first. Cycles cannot trap the BFS: a visited package is
 * never re-parented.
 */
function packageSpanningTree(
  report: RadarReport,
  usersOfPackage: number[][],
  packageDepsOut: number[][]
): { packageParent: Int32Array; packageDepth: Int32Array } {
  const count = report.packages.length;
  const parent = new Int32Array(count).fill(-2);
  const depth = new Int32Array(count);
  const roots: number[] = [];
  for (let id = 0; id < count; id += 1) {
    if (usersOfPackage[id].length > 0 || report.packages[id].declaredAs?.length) {
      parent[id] = -1;
      roots.push(id);
    }
  }
  roots.sort((a, b) => usersOfPackage[b].length - usersOfPackage[a].length || a - b);
  const queue = [...roots];
  for (let head = 0; head < queue.length; head += 1) {
    const pkg = queue[head];
    for (const dep of packageDepsOut[pkg]) {
      if (parent[dep] !== -2) continue;
      parent[dep] = pkg;
      depth[dep] = depth[pkg] + 1;
      queue.push(dep);
    }
  }
  // Anything unreachable from a root becomes its own root.
  for (let id = 0; id < count; id += 1) {
    if (parent[id] === -2) parent[id] = -1;
  }
  return { packageParent: parent, packageDepth: depth };
}

function isRuntimeSource(role: FileRole): boolean {
  return role === "source" || role === "component" || role === "hook" || role === "store" || role === "route";
}

/**
 * Clusters into logical groups: start from the workspace (or top folder)
 * and keep splitting any oversized cluster one directory deeper, so a
 * monolithic `app/` becomes feature groups like `app/[reportId]` and a
 * workspace becomes `apps/viewer/src/scene`-level regions.
 */
function assignClusters(report: RadarReport): { clusterOf: Int32Array; clusterNames: string[] } {
  const count = report.files.length;
  const maxSize = Math.max(18, Math.round(count * 0.14));

  // Per file: the cluster path prefix (workspace dir or "") plus the
  // directory segments below it that are available for splitting.
  const parts = report.files.map((file) => {
    const workspaceDir = file.workspace !== undefined ? report.project.workspaces[file.workspace].dir : "";
    const relative = workspaceDir ? file.path.slice(workspaceDir.length + 1) : file.path;
    const dirs = relative.split("/").slice(0, -1);
    return { workspaceDir, dirs };
  });
  const keyFor = (id: number, depth: number): string => {
    const { workspaceDir, dirs } = parts[id];
    const suffix = dirs.slice(0, depth).join("/");
    if (workspaceDir) return suffix ? `${workspaceDir}/${suffix}` : workspaceDir;
    return suffix || "(root)";
  };

  const depthOf = new Int32Array(count).fill(parts.some((part) => part.workspaceDir) ? 0 : 1);
  for (let round = 0; round < 8; round += 1) {
    const groups = new Map<string, number[]>();
    for (let id = 0; id < count; id += 1) {
      const key = keyFor(id, depthOf[id]);
      const list = groups.get(key) ?? [];
      list.push(id);
      groups.set(key, list);
    }
    let split = false;
    for (const ids of groups.values()) {
      if (ids.length <= maxSize) continue;
      for (const id of ids) {
        if (parts[id].dirs.length > depthOf[id]) {
          depthOf[id] += 1;
          split = true;
        }
      }
    }
    if (!split) break;
  }

  const keys = report.files.map((_, id) => keyFor(id, depthOf[id]));
  const clusterNames = [...new Set(keys)].sort();
  const indexOf = new Map(clusterNames.map((name, index) => [name, index]));
  const clusterOf = new Int32Array(count);
  keys.forEach((key, id) => {
    clusterOf[id] = indexOf.get(key)!;
  });
  return { clusterOf, clusterNames };
}

function findNearbyTests(report: RadarReport, primaryRole: FileRole[], incoming: number[][]): number[][] {
  const stems = report.files.map((file) => file.path.replace(/\.[^.]+$/, "").replace(/\.(test|spec)$/, ""));
  const testIds = report.files.map((_, id) => id).filter((id) => primaryRole[id] === "test");
  const byStem = new Map<string, number[]>();
  for (const id of testIds) {
    const list = byStem.get(stems[id]) ?? [];
    list.push(id);
    byStem.set(stems[id], list);
  }
  return report.files.map((_, id) => {
    if (primaryRole[id] === "test") return [];
    const nearby = new Set<number>(byStem.get(stems[id]) ?? []);
    for (const importer of incoming[id]) {
      if (primaryRole[importer] === "test") nearby.add(importer);
    }
    return [...nearby];
  });
}

function scoreActivity(report: RadarReport): Float32Array {
  const now = Date.parse(report.generatedAt) || Date.now();
  const scores = new Float32Array(report.files.length);
  let maxChurn = 0;
  for (const file of report.files) {
    maxChurn = Math.max(maxChurn, file.git?.recentChurn ?? 0);
  }
  report.files.forEach((file, id) => {
    if (!file.git) return;
    let recency = 0;
    if (file.git.lastTouchedAt) {
      const days = Math.max(0, (now - Date.parse(file.git.lastTouchedAt)) / 86_400_000);
      recency = Math.pow(0.5, days / RECENCY_HALF_LIFE_DAYS);
    }
    const churn = maxChurn > 0 ? Math.sqrt((file.git.recentChurn ?? 0) / maxChurn) : 0;
    scores[id] = Math.min(1, recency * 0.65 + churn * 0.45);
  });
  return scores;
}
