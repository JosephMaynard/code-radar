import fs from "node:fs/promises";
import path from "node:path";

/** Path-alias resolution info extracted from one tsconfig file. */
export interface TsconfigAliases {
  /** Project-relative dir of the tsconfig, "" for root. Deepest dir wins for a given importer. */
  dir: string;
  /** Pattern -> substitution targets, e.g. "@/*" -> ["./src/*"]. */
  paths: Record<string, string[]>;
  /** Project-relative dir substitutions resolve against (baseUrl if set, else the defining tsconfig's dir). */
  pathsBase: string;
}

const MAX_EXTENDS_DEPTH = 5;

/**
 * Loads alias info from the given tsconfig files (project-relative paths),
 * following relative `extends` chains. Bare-specifier extends (npm presets)
 * are skipped — they rarely carry `paths`.
 */
export async function loadTsconfigAliases(root: string, tsconfigPaths: string[]): Promise<TsconfigAliases[]> {
  const aliases: TsconfigAliases[] = [];
  for (const relative of tsconfigPaths) {
    const resolved = await resolveChain(root, relative, MAX_EXTENDS_DEPTH);
    if (!resolved || !resolved.paths || Object.keys(resolved.paths).length === 0) continue;
    const dir = path.dirname(relative) === "." ? "" : path.dirname(relative).split(path.sep).join("/");
    const definingDir = path.dirname(resolved.definedIn) === "." ? "" : path.dirname(resolved.definedIn).split(path.sep).join("/");
    const pathsBase = resolved.baseUrl
      ? normalize(path.join(resolved.baseUrlDefinedInDir, resolved.baseUrl))
      : definingDir;
    aliases.push({ dir, paths: resolved.paths, pathsBase });
  }
  // Deepest config first so the nearest tsconfig wins for any importer.
  return aliases.sort((a, b) => b.dir.length - a.dir.length);
}

/**
 * Matches a specifier against a config's path patterns. Returns candidate
 * project-relative paths (without extension trials), or undefined when no
 * pattern matches.
 */
export function aliasCandidates(config: TsconfigAliases, specifier: string): string[] | undefined {
  let matched: string[] | undefined;
  let bestPrefixLength = -1;
  for (const [pattern, targets] of Object.entries(config.paths)) {
    const star = pattern.indexOf("*");
    if (star === -1) {
      if (specifier === pattern && bestPrefixLength < pattern.length) {
        bestPrefixLength = pattern.length;
        matched = targets.map((target) => normalize(path.join(config.pathsBase, target)));
      }
      continue;
    }
    const prefix = pattern.slice(0, star);
    const suffix = pattern.slice(star + 1);
    if (!specifier.startsWith(prefix) || !specifier.endsWith(suffix)) continue;
    if (specifier.length < prefix.length + suffix.length) continue;
    if (prefix.length <= bestPrefixLength) continue;
    bestPrefixLength = prefix.length;
    const middle = specifier.slice(prefix.length, specifier.length - suffix.length);
    matched = targets.map((target) => normalize(path.join(config.pathsBase, target.replace("*", middle))));
  }
  return matched;
}

interface ResolvedChain {
  paths?: Record<string, string[]>;
  definedIn: string;
  baseUrl?: string;
  baseUrlDefinedInDir: string;
}

async function resolveChain(root: string, relative: string, depth: number): Promise<ResolvedChain | undefined> {
  if (depth <= 0) return undefined;
  const json = await readJsonc(path.join(root, relative));
  if (!json) return undefined;
  const options = json.compilerOptions ?? {};
  const dir = path.dirname(relative);
  let result: ResolvedChain = { definedIn: relative, baseUrlDefinedInDir: dir === "." ? "" : dir };

  const extendsValue = typeof json.extends === "string" ? [json.extends] : Array.isArray(json.extends) ? json.extends : [];
  for (const parentSpec of extendsValue) {
    if (!parentSpec.startsWith(".")) continue;
    const parentRelative = normalize(path.join(dir, parentSpec.endsWith(".json") ? parentSpec : `${parentSpec}.json`));
    const parent = await resolveChain(root, parentRelative, depth - 1);
    if (parent) {
      result = {
        paths: parent.paths ?? result.paths,
        definedIn: parent.paths ? parent.definedIn : result.definedIn,
        baseUrl: parent.baseUrl ?? result.baseUrl,
        baseUrlDefinedInDir: parent.baseUrl !== undefined ? parent.baseUrlDefinedInDir : result.baseUrlDefinedInDir
      };
    }
  }

  if (options.paths && typeof options.paths === "object") {
    result.paths = options.paths;
    result.definedIn = relative;
  }
  if (typeof options.baseUrl === "string") {
    result.baseUrl = options.baseUrl;
    result.baseUrlDefinedInDir = dir === "." ? "" : dir;
  }
  return result;
}

async function readJsonc(filePath: string): Promise<Record<string, any> | undefined> {
  try {
    const text = await fs.readFile(filePath, "utf8");
    return JSON.parse(stripJsonc(text));
  } catch {
    return undefined;
  }
}

/** Strips // and block comments plus trailing commas, respecting string literals. */
export function stripJsonc(text: string): string {
  let out = "";
  let inString = false;
  let inLine = false;
  let inBlock = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    const next = text[i + 1];
    if (inLine) {
      if (char === "\n") {
        inLine = false;
        out += char;
      }
      continue;
    }
    if (inBlock) {
      if (char === "*" && next === "/") {
        inBlock = false;
        i += 1;
      }
      continue;
    }
    if (inString) {
      out += char;
      if (char === "\\") {
        out += next ?? "";
        i += 1;
      } else if (char === '"') {
        inString = false;
      }
      continue;
    }
    if (char === '"') {
      inString = true;
      out += char;
      continue;
    }
    if (char === "/" && next === "/") {
      inLine = true;
      i += 1;
      continue;
    }
    if (char === "/" && next === "*") {
      inBlock = true;
      i += 1;
      continue;
    }
    out += char;
  }
  return out.replace(/,(\s*[}\]])/g, "$1");
}

function normalize(value: string): string {
  return path.normalize(value).split(path.sep).join("/").replace(/^\.\//, "");
}
