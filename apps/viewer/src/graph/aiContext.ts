import type { RadarReport } from "@code-radar/shared";
import type { DerivedGraph } from "./derive";

/** Builds paste-ready context for an AI coding agent about one file. */
export function buildAiContext(report: RadarReport, derived: DerivedGraph, id: number): string {
  const file = report.files[id];
  const pathOf = (fileId: number) => report.files[fileId].path;
  const lines: string[] = [];

  lines.push(`I am working on ${file.path}.`);
  lines.push("");
  lines.push("Code Radar context:");
  lines.push(`- Role: ${file.roles.join(", ")}.`);
  lines.push(`- Size: ${file.lines} lines (${formatBytes(file.bytes)}).`);
  if (file.workspace !== undefined) {
    lines.push(`- Workspace: ${report.project.workspaces[file.workspace].name} (${report.project.workspaces[file.workspace].dir}).`);
  }
  lines.push(`- Imported by ${derived.fanIn[id]} file(s): ${listPaths(derived.incoming[id], pathOf)}.`);
  lines.push(`- Imports ${derived.fanOut[id]} internal file(s): ${listPaths(derived.outgoing[id], pathOf)}.`);
  if (derived.packagesOf[id].length > 0) {
    lines.push(`- External packages: ${derived.packagesOf[id].map((pkg) => report.packages[pkg].name).join(", ")}.`);
  }
  if (derived.rendersOut[id].length > 0) {
    lines.push(`- Renders components from: ${listPaths(derived.rendersOut[id], pathOf)}.`);
  }
  if (derived.rendersIn[id].length > 0) {
    lines.push(`- Rendered by: ${listPaths(derived.rendersIn[id], pathOf)}.`);
  }
  if (file.hooks?.length) {
    lines.push(`- Hooks used: ${file.hooks.join(", ")}.`);
  }
  lines.push(
    derived.nearbyTests[id].length > 0
      ? `- Nearby tests: ${listPaths(derived.nearbyTests[id], pathOf)}.`
      : "- Nearby tests: none found."
  );
  if (file.coverage?.lines !== undefined) {
    const parts = [`${file.coverage.lines}% lines`];
    if (file.coverage.branches !== undefined) parts.push(`${file.coverage.branches}% branches`);
    if (file.coverage.functions !== undefined) parts.push(`${file.coverage.functions}% functions`);
    lines.push(`- Coverage: ${parts.join(", ")}.`);
  }
  if (file.git) {
    const bits = [`${file.git.commits ?? 0} commits`];
    if (file.git.recentCommits) bits.push(`${file.git.recentCommits} in the last 90 days`);
    if (file.git.authors) bits.push(`${file.git.authors} author(s)`);
    if (file.git.lastTouchedAt) bits.push(`last touched ${file.git.lastTouchedAt.slice(0, 10)}`);
    lines.push(`- Git activity: ${bits.join(", ")}.`);
  }
  if (derived.signals[id].length > 0) {
    lines.push(`- Signals: ${derived.signals[id].join(", ")}.`);
  }
  if (file.unresolved?.length) {
    lines.push(`- Unresolved imports (scanner could not map these): ${file.unresolved.join(", ")}.`);
  }

  const related = rankRelated(derived, id);
  if (related.length > 0) {
    lines.push("- Related files to inspect first:");
    related.forEach((fileId, index) => lines.push(`  ${index + 1}. ${pathOf(fileId)}`));
  }

  const cautions: string[] = [];
  if (derived.cycleOf[id] !== -1) {
    const cycle = report.graph.cycles[derived.cycleOf[id]];
    cautions.push(`this file is part of a circular import group of ${cycle.length} files — changes can feed back on themselves`);
  }
  if (derived.fanIn[id] >= 5) cautions.push(`high fan-in (${derived.fanIn[id]} importers) — changes ripple widely`);
  if (derived.signals[id].includes("no-nearby-test")) cautions.push("no nearby tests were detected");
  if (derived.signals[id].includes("low-coverage")) cautions.push("test coverage is low");
  if (cautions.length > 0) {
    lines.push(`- Caution: ${cautions.join("; ")}.`);
  }

  return lines.join("\n");
}

function rankRelated(derived: DerivedGraph, id: number): number[] {
  const seen = new Set<number>([id]);
  const ranked: number[] = [];
  const push = (fileId: number) => {
    if (!seen.has(fileId)) {
      seen.add(fileId);
      ranked.push(fileId);
    }
  };
  // Direct dependencies first (what this file is built on), then dependents, then tests.
  [...derived.outgoing[id]].sort((a, b) => derived.fanIn[b] - derived.fanIn[a]).forEach(push);
  [...derived.incoming[id]].sort((a, b) => derived.fanIn[b] - derived.fanIn[a]).forEach(push);
  derived.nearbyTests[id].forEach(push);
  return ranked.slice(0, 8);
}

function listPaths(ids: number[], pathOf: (id: number) => string): string {
  if (ids.length === 0) return "none";
  const shown = ids.slice(0, 8).map(pathOf).join(", ");
  return ids.length > 8 ? `${shown} (+${ids.length - 8} more)` : shown;
}

function formatBytes(bytes: number): string {
  if (bytes > 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  if (bytes > 1024) return `${(bytes / 1024).toFixed(1)} kB`;
  return `${bytes} B`;
}
