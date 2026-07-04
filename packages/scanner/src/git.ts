import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { GitFileMetadata } from "@code-radar/shared";

const exec = promisify(execFile);
const COMMIT_PREFIX = "--CR--";
const RECENT_WINDOW = "90 days ago";

/**
 * Collects best-effort per-file Git activity. Logs the whole repo once and
 * filters to the scanned set (no per-file path args, so huge file lists
 * cannot overflow the command line). Never throws: missing git, non-repos,
 * and shallow clones degrade to a warning.
 */
export async function collectGitMetadata(
  root: string,
  files: string[]
): Promise<{ metadata: Map<string, GitFileMetadata>; warning?: string }> {
  const metadata = new Map<string, GitFileMetadata>();
  try {
    await exec("git", ["-C", root, "rev-parse", "--is-inside-work-tree"], { timeout: 5000 });
  } catch {
    return { metadata, warning: "Git metadata unavailable: target is not a Git repository or git is not installed." };
  }

  const wanted = new Set(files);
  const logArgs = ["-C", root, "log", "-M", "--numstat", "--date=iso-strict", `--format=${COMMIT_PREFIX}%H%x09%ad%x09%an`];
  try {
    const [{ stdout: allLog }, { stdout: recentLog }] = await Promise.all([
      exec("git", logArgs, { maxBuffer: 256 * 1024 * 1024 }),
      exec("git", [...logArgs.slice(0, 3), `--since=${RECENT_WINDOW}`, ...logArgs.slice(3)], { maxBuffer: 64 * 1024 * 1024 })
    ]);
    const all = accumulate(allLog, wanted);
    const recent = accumulate(recentLog, wanted);
    for (const [file, entry] of all) {
      const recentEntry = recent.get(file);
      const item: GitFileMetadata = {
        firstSeenAt: entry.first,
        lastTouchedAt: entry.last,
        commits: entry.commits.size,
        authors: entry.authors.size,
        churn: entry.churn
      };
      if (recentEntry) {
        item.recentCommits = recentEntry.commits.size;
        item.recentChurn = recentEntry.churn;
      }
      metadata.set(file, item);
    }
    return { metadata };
  } catch (error) {
    return { metadata, warning: `Git metadata partially unavailable: ${error instanceof Error ? error.message : String(error)}` };
  }
}

interface Accumulator {
  first?: string;
  last?: string;
  churn: number;
  commits: Set<string>;
  authors: Set<string>;
}

function accumulate(log: string, wanted: Set<string>): Map<string, Accumulator> {
  const entries = new Map<string, Accumulator>();
  let hash = "";
  let date = "";
  let author = "";
  for (const line of log.split("\n")) {
    if (line.startsWith(COMMIT_PREFIX)) {
      [hash, date, author] = line.slice(COMMIT_PREFIX.length).split("\t");
      continue;
    }
    const parts = line.split("\t");
    if (parts.length !== 3 || !hash) continue;
    const [adds, dels, rawPath] = parts;
    const file = normalizeNumstatPath(rawPath);
    if (!wanted.has(file)) continue;
    const entry = entries.get(file) ?? { churn: 0, commits: new Set(), authors: new Set() };
    // git log emits newest first, so the last block seen is the oldest.
    entry.first = date;
    entry.last = entry.last ?? date;
    entry.churn += toNumber(adds) + toNumber(dels);
    entry.commits.add(hash);
    if (author) entry.authors.add(author);
    entries.set(file, entry);
  }
  return entries;
}

/** Normalizes rename notation: `dir/{old => new}/f.ts` and `old.ts => new.ts` become the new path. */
export function normalizeNumstatPath(rawPath: string): string {
  if (!rawPath.includes("=>")) return rawPath;
  const braced = rawPath.replace(/\{([^{}]*) => ([^{}]*)\}/g, "$2");
  const collapsed = braced.includes("=>") ? braced.split("=>").pop()!.trim() : braced;
  return collapsed.replace(/\/{2,}/g, "/");
}

function toNumber(value: string): number {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}
