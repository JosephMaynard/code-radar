import fs from "node:fs";
import path from "node:path";
import type { RadarEdge, RadarPackage } from "@code-radar/shared";

const MAX_PACKAGES = 1500;
const MAX_DEPTH = 8;

/**
 * Walks installed package manifests under node_modules to build external
 * package -> package dependency edges, appending newly discovered packages to
 * `packages` and filling in resolved versions on entries that lack one.
 *
 * Resolution is manual (require.resolve is blocked by exports maps) and every
 * fs access is guarded so an incomplete install (yarn PnP, not-installed deps,
 * unreadable manifests) is skipped rather than fatal.
 */
export function buildPackageTree(target: string, packages: RadarPackage[]): RadarEdge[] {
  const targetRoot = path.resolve(target);
  // Walk up no further than the scan root's parent when resolving deps.
  const stopAt = path.dirname(targetRoot);
  const nameToId = new Map<string, number>();
  packages.forEach((pkg, id) => nameToId.set(pkg.name, id));

  const edgeKeys = new Set<string>();
  const edges: RadarEdge[] = [];

  interface QueueItem {
    name: string;
    dir: string;
    depth: number;
  }
  const queue: QueueItem[] = [];
  const visited = new Set<string>();

  // Root packages (used-by-files ∪ declared) resolve from the scan root itself.
  for (const name of [...nameToId.keys()]) {
    const dir = resolvePackageDir(name, targetRoot, stopAt, targetRoot);
    if (!dir) continue;
    const manifest = readManifest(dir);
    setResolvedVersion(packages[nameToId.get(name)!], manifest);
    if (!visited.has(dir)) {
      visited.add(dir);
      queue.push({ name, dir, depth: 0 });
    }
  }

  let head = 0;
  while (head < queue.length) {
    const item = queue[head++];
    if (item.depth >= MAX_DEPTH) continue;
    const manifest = readManifest(item.dir);
    const deps = manifest?.dependencies;
    if (!deps || typeof deps !== "object") continue;
    const fromId = nameToId.get(item.name)!;
    for (const depName of Object.keys(deps)) {
      const depDir = resolvePackageDir(depName, item.dir, stopAt, targetRoot);
      if (!depDir) continue;
      const depManifest = readManifest(depDir);
      let toId = nameToId.get(depName);
      if (toId === undefined) {
        if (packages.length >= MAX_PACKAGES) continue;
        toId = packages.length;
        const entry: RadarPackage = { name: depName };
        setResolvedVersion(entry, depManifest);
        packages.push(entry);
        nameToId.set(depName, toId);
      } else {
        setResolvedVersion(packages[toId], depManifest);
      }
      const key = `${fromId}:${toId}`;
      if (!edgeKeys.has(key)) {
        edgeKeys.add(key);
        edges.push([fromId, toId]);
      }
      if (!visited.has(depDir) && packages.length <= MAX_PACKAGES) {
        visited.add(depDir);
        queue.push({ name: depName, dir: depDir, depth: item.depth + 1 });
      }
    }
  }

  return edges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}

function resolvePackageDir(name: string, fromDir: string, stopAt: string, targetRoot: string): string | undefined {
  const checked = new Set<string>();
  let dir = fromDir;
  while (true) {
    if (path.basename(dir) !== "node_modules") {
      const candidate = path.join(dir, "node_modules", name);
      checked.add(candidate);
      if (hasManifest(candidate)) return realpathSafe(candidate);
    }
    if (dir === stopAt) break;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  // pnpm/hoisting corner cases: the scan root's own node_modules, checked last.
  const fallback = path.join(targetRoot, "node_modules", name);
  if (!checked.has(fallback) && hasManifest(fallback)) return realpathSafe(fallback);
  return undefined;
}

/** Only fills a concrete version when the entry has none; keeps declared ranges. */
function setResolvedVersion(entry: RadarPackage, manifest: Record<string, any> | undefined): void {
  if (entry.version === undefined && manifest && typeof manifest.version === "string") {
    entry.version = manifest.version;
  }
}

function readManifest(dir: string): Record<string, any> | undefined {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
  } catch {
    return undefined;
  }
}

function hasManifest(dir: string): boolean {
  try {
    return fs.statSync(path.join(dir, "package.json")).isFile();
  } catch {
    return false;
  }
}

// realpath makes pnpm's symlinked .pnpm layout resolve a package's own deps.
function realpathSafe(dir: string): string {
  try {
    return fs.realpathSync(dir);
  } catch {
    return dir;
  }
}
