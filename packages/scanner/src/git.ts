import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { GitFileMetadata } from "../../shared/src/index.js";

const exec = promisify(execFile);

export async function collectGitMetadata(root: string, files: string[]): Promise<{ metadata: Map<string, GitFileMetadata>; warning?: string }> {
  const metadata = new Map<string, GitFileMetadata>();
  try {
    await exec("git", ["-C", root, "rev-parse", "--is-inside-work-tree"], { timeout: 5000 });
  } catch {
    return { metadata, warning: "Git metadata unavailable: target is not a Git repository or git is not installed." };
  }

  try {
    const [{ stdout: allLog }, { stdout: recentLog }] = await Promise.all([
      exec("git", ["-C", root, "log", "--numstat", "--date=iso-strict", "--format=--CR--%H%x09%ad%x09%an", "--", ...files], { maxBuffer: 40 * 1024 * 1024 }),
      exec("git", ["-C", root, "log", "--since=90 days ago", "--numstat", "--date=iso-strict", "--format=--CR--%H%x09%ad%x09%an", "--", ...files], { maxBuffer: 20 * 1024 * 1024 })
    ]);
    applyLog(allLog, metadata, false);
    applyLog(recentLog, metadata, true);
  } catch (error) {
    return { metadata, warning: `Git metadata partially unavailable: ${error instanceof Error ? error.message : String(error)}` };
  }

  for (const file of files) {
    metadata.set(file, { available: true, commitCount: 0, recentCommitCount: 0, authorCount: 0, churn: 0, recentChurn: 0, ...metadata.get(file) });
  }
  return { metadata };
}

function applyLog(log: string, metadata: Map<string, GitFileMetadata>, recent: boolean) {
  let date = "";
  let author = "";
  const authors = new Map<string, Set<string>>();
  const commits = new Map<string, Set<string>>();
  const recentCommits = new Map<string, Set<string>>();
  for (const line of log.split("\n")) {
    if (line.startsWith("--CR--")) {
      const [hash, commitDate, commitAuthor] = line.slice(6).split("\t");
      date = commitDate;
      author = commitAuthor;
      for (const set of [authors, commits, recentCommits]) {
        void set;
      }
      (applyLog as unknown as { hash?: string }).hash = hash;
      continue;
    }
    const parts = line.split("\t");
    if (parts.length !== 3 || !date) continue;
    const [adds, dels, file] = parts;
    const hash = (applyLog as unknown as { hash?: string }).hash ?? `${date}:${author}`;
    const churn = toNumber(adds) + toNumber(dels);
    const current = metadata.get(file) ?? { available: true };
    current.firstSeenAt = current.firstSeenAt && current.firstSeenAt < date ? current.firstSeenAt : date;
    current.lastTouchedAt = current.lastTouchedAt && current.lastTouchedAt > date ? current.lastTouchedAt : date;
    current.churn = (current.churn ?? 0) + (recent ? 0 : churn);
    current.recentChurn = (current.recentChurn ?? 0) + (recent ? churn : 0);
    if (!authors.has(file)) authors.set(file, new Set());
    if (!commits.has(file)) commits.set(file, new Set());
    if (!recentCommits.has(file)) recentCommits.set(file, new Set());
    authors.get(file)?.add(author);
    if (recent) recentCommits.get(file)?.add(hash);
    else commits.get(file)?.add(hash);
    current.authorCount = Math.max(current.authorCount ?? 0, authors.get(file)?.size ?? 0);
    current.commitCount = (current.commitCount ?? 0) + (recent ? 0 : 1);
    current.recentCommitCount = (current.recentCommitCount ?? 0) + (recent ? 1 : 0);
    metadata.set(file, current);
  }
}

function toNumber(value: string): number {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}
