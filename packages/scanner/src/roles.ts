import path from "node:path";
import type { FileRole } from "@code-radar/shared";

export function languageForExtension(extension: string): string {
  const ext = extension.toLowerCase();
  if ([".ts", ".tsx"].includes(ext)) return "typescript";
  if ([".js", ".jsx", ".mjs", ".cjs"].includes(ext)) return "javascript";
  if ([".css", ".scss", ".sass", ".less"].includes(ext)) return "style";
  if ([".md", ".mdx"].includes(ext)) return "markdown";
  if (ext === ".json") return "json";
  return ext.replace(".", "") || "unknown";
}

export function rolesForPath(filePath: string): FileRole[] {
  const normalized = filePath.split(path.sep).join("/");
  const lower = normalized.toLowerCase();
  const base = path.basename(lower);
  const roles = new Set<FileRole>();

  if (/\.(test|spec)\.[cm]?[jt]sx?$/.test(base) || lower.includes("/__tests__/")) roles.add("test");
  if (/\.(stories|story)\.[cm]?[jt]sx?$/.test(base) || base.endsWith(".stories.mdx")) roles.add("story");
  if (/\.(css|scss|sass|less)$/.test(base)) roles.add("style");
  if (/\.(md|mdx)$/.test(base)) roles.add("markdown");
  // Route = actual entry files (Next.js conventions) or classic pages/routes
  // dirs where every file is a route — NOT everything under app/.
  if (
    /(^|\/)(page|layout|template|loading|error|not-found|default|route)\.[cm]?[jt]sx?$/.test(lower) ||
    /(^|\/)(pages|routes)\//.test(lower)
  ) {
    roles.add("route");
  }
  if ((/^[A-Z]/.test(path.basename(normalized)) && /\.[cm]?[jt]sx?$/.test(base)) || /\.(component|view)\.[jt]sx?$/.test(base)) {
    roles.add("component");
  }
  if (/^use[A-Z]/.test(path.basename(normalized)) || /^use[-_.]/.test(base)) roles.add("hook");
  if (/(store|state|reducer|slice)\.[jt]sx?$/.test(base)) roles.add("store");
  if (/(^|\.)(config|rc)\./.test(base) || ["package.json", "tsconfig.json", "vite.config.ts"].includes(base)) roles.add("config");
  if (/generated|\.gen\.|\.d\.ts$/.test(lower)) roles.add("generated");
  if (!roles.has("test") && !roles.has("story") && !roles.has("style") && !roles.has("markdown") && !roles.has("config")) roles.add("source");

  return [...roles];
}
