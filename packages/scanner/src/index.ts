import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { SCHEMA_VERSION } from "@code-radar/shared";
import type {
  PackageDeclarationKind,
  RadarEdge,
  RadarFile,
  RadarPackage,
  RadarReport,
  WorkspaceInfo
} from "@code-radar/shared";
import { findCycles } from "./cycles.js";
import { collectGitMetadata } from "./git.js";
import { externalPackageName, isNodeBuiltin, parseImportBindings, parseImports, stripComments } from "./imports.js";
import { parseLcov } from "./lcov.js";
import { buildPackageTree } from "./packageTree.js";
import { extractHooks, extractRenderedComponents } from "./react.js";
import { rolesForPath } from "./roles.js";
import { aliasCandidates, loadTsconfigAliases, type TsconfigAliases } from "./tsconfig.js";

export interface ScanOptions {
  target: string;
  git?: boolean;
  coveragePath?: string;
}

export const GENERATOR = "code-radar@0.2.0";

const INCLUDE_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".json", ".css", ".scss", ".sass", ".less", ".md", ".mdx"]);
const SOURCE_EXTENSIONS = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"];
const RESOLVE_EXTENSIONS = [...SOURCE_EXTENSIONS, ".json"];
const IGNORE_DIRS = new Set(["node_modules", ".git", ".next", "dist", "build", "coverage", ".turbo", ".vercel", ".code-radar", "storybook-static", ".pnpm-store", ".yarn", ".cache", "out", ".output", ".svelte-kit"]);
const MAX_UNRESOLVED_PER_FILE = 12;

export async function scanProject(options: ScanOptions): Promise<RadarReport> {
  const target = path.resolve(options.target);
  const warnings: string[] = [];

  const filePaths = (await walk(target)).sort();
  const fileIndex = new Map<string, number>(filePaths.map((filePath, id) => [filePath, id]));
  const workspaces = await detectWorkspaces(target);
  const tsconfigs = await loadTsconfigAliases(
    target,
    filePaths.filter((filePath) => /(^|\/)tsconfig(\.[^/]+)?\.json$/.test(filePath))
  );

  const coveragePath = options.coveragePath ? path.resolve(target, options.coveragePath) : await autoDetectCoverage(target);
  const coverage = coveragePath ? parseLcov(await readTextSafe(coveragePath), target) : new Map();

  const resolver = new SpecifierResolver(target, fileIndex, tsconfigs, workspaces);
  const files: RadarFile[] = [];
  const importEdges = new Set<string>();
  const renderEdges = new Set<string>();
  const externalUse = new Set<string>();
  const packageRegistry = await collectDeclaredPackages(target, workspaces);

  for (const filePath of filePaths) {
    const id = fileIndex.get(filePath)!;
    const absolute = path.join(target, filePath);
    const stat = await fs.stat(absolute);
    const extension = path.extname(filePath).toLowerCase();
    const file: RadarFile = {
      path: filePath,
      bytes: stat.size,
      lines: 0,
      roles: rolesForPath(filePath)
    };
    const workspace = workspaceIndexFor(filePath, workspaces);
    if (workspace !== undefined) file.workspace = workspace;
    const text = await readTextSafe(absolute);
    file.lines = countLines(text);
    const summary = coverage.get(filePath);
    if (summary) file.coverage = summary;

    if (SOURCE_EXTENSIONS.includes(extension)) {
      const code = stripComments(text);
      const unresolved = new Set<string>();
      const specResolutions = new Map<string, Resolution>();
      for (const { specifier } of parseImports(code)) {
        if (!specResolutions.has(specifier)) specResolutions.set(specifier, resolver.resolve(specifier, filePath));
        const resolution = specResolutions.get(specifier)!;
        if (resolution.kind === "internal" && resolution.fileId !== id) {
          importEdges.add(`${id}:${resolution.fileId}`);
        } else if (resolution.kind === "external") {
          externalUse.add(`${id}:${resolution.name}`);
          if (!packageRegistry.has(resolution.name)) packageRegistry.set(resolution.name, { name: resolution.name });
        } else if (resolution.kind === "unresolved") {
          unresolved.add(specifier);
        }
      }
      if (unresolved.size > 0) file.unresolved = [...unresolved].slice(0, MAX_UNRESOLVED_PER_FILE);

      if (extension === ".tsx" || extension === ".jsx" || /<[A-Z]/.test(code)) {
        const bindings = parseImportBindings(code);
        for (const tag of extractRenderedComponents(code)) {
          const binding = bindings.find((item) => item.local === tag);
          if (!binding) continue;
          const resolution = specResolutions.get(binding.specifier) ?? resolver.resolve(binding.specifier, filePath);
          if (resolution.kind === "internal" && resolution.fileId !== id) {
            renderEdges.add(`${id}:${resolution.fileId}`);
          }
        }
        const hooks = extractHooks(code);
        if (hooks.length > 0) file.hooks = hooks;
      } else if (extension === ".ts" || extension === ".js" || extension === ".mjs") {
        const hooks = extractHooks(code);
        if (hooks.length > 0) file.hooks = hooks;
      }
    }

    files.push(file);
  }

  if (options.git !== false) {
    const git = await collectGitMetadata(target, filePaths);
    if (git.warning) warnings.push(git.warning);
    for (const [filePath, metadata] of git.metadata) {
      const id = fileIndex.get(filePath);
      if (id !== undefined && (metadata.commits ?? 0) > 0) files[id].git = metadata;
    }
  }

  const packages: RadarPackage[] = [...packageRegistry.values()].sort((a, b) => a.name.localeCompare(b.name));
  const packageIndex = new Map(packages.map((pkg, id) => [pkg.name, id]));
  const imports = decodeEdges(importEdges);
  const renders = decodeEdges(renderEdges);
  const external: RadarEdge[] = [...externalUse]
    .map((key) => {
      const [fileId, name] = splitOnce(key);
      return [Number(fileId), packageIndex.get(name)!] as RadarEdge;
    })
    .sort(compareEdges);
  const packageDeps = buildPackageTree(target, packages);

  return {
    schemaVersion: SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    generatedBy: GENERATOR,
    project: {
      name: await readProjectName(target),
      root: target,
      workspaces
    },
    files,
    packages,
    graph: {
      imports,
      external,
      packageDeps,
      renders,
      cycles: findCycles(files.length, imports)
    },
    coverage: coveragePath
      ? { source: path.relative(target, coveragePath).split(path.sep).join("/"), filesWithCoverage: coverage.size }
      : undefined,
    toolRuns: [
      { name: "scanner", status: "ok" },
      { name: "git", status: options.git === false ? "skipped" : warnings.some((warning) => warning.includes("Git")) ? "warning" : "ok" },
      { name: "coverage", status: coveragePath ? "ok" : "skipped" }
    ],
    warnings
  };
}

export { externalPackageName, parseImports, parseImportBindings, parseLcov, rolesForPath, stripComments };
export { buildPackageTree } from "./packageTree.js";
export { extractHooks, extractRenderedComponents, REACT_BUILTIN_HOOKS } from "./react.js";
export { findCycles } from "./cycles.js";
export { stripJsonc } from "./tsconfig.js";
export { normalizeNumstatPath } from "./git.js";

type Resolution =
  | { kind: "internal"; fileId: number }
  | { kind: "external"; name: string }
  | { kind: "unresolved" }
  | { kind: "skip" };

class SpecifierResolver {
  constructor(
    private readonly root: string,
    private readonly fileIndex: Map<string, number>,
    private readonly tsconfigs: TsconfigAliases[],
    private readonly workspaces: WorkspaceInfo[]
  ) {}

  resolve(specifier: string, importerPath: string): Resolution {
    if (specifier.startsWith(".")) {
      const base = normalizeRelative(path.join(path.dirname(importerPath), specifier));
      const fileId = this.tryFile(base);
      if (fileId !== undefined) return { kind: "internal", fileId };
      // Real files outside the scanned set (assets, ignored extensions) are not failures.
      if (existsSync(path.join(this.root, base))) return { kind: "skip" };
      return { kind: "unresolved" };
    }
    if (specifier.startsWith("/") || specifier.startsWith("#")) return { kind: "skip" };
    if (isNodeBuiltin(specifier)) return { kind: "skip" };

    let aliasMatched = false;
    for (const config of this.tsconfigs) {
      if (config.dir && !importerPath.startsWith(`${config.dir}/`)) continue;
      const candidates = aliasCandidates(config, specifier);
      if (!candidates) continue;
      aliasMatched = true;
      for (const candidate of candidates) {
        const fileId = this.tryFile(candidate);
        if (fileId !== undefined) return { kind: "internal", fileId };
      }
    }

    const workspace = this.workspaces.find(
      (item) => specifier === item.name || specifier.startsWith(`${item.name}/`)
    );
    if (workspace) {
      const subpath = specifier === workspace.name ? "" : specifier.slice(workspace.name.length + 1);
      for (const candidate of workspaceEntryCandidates(workspace, subpath)) {
        const fileId = this.tryFile(candidate);
        if (fileId !== undefined) return { kind: "internal", fileId };
      }
      return { kind: "unresolved" };
    }

    if (aliasMatched) return { kind: "unresolved" };
    const name = externalPackageName(specifier);
    return name ? { kind: "external", name } : { kind: "skip" };
  }

  private tryFile(base: string): number | undefined {
    const candidates = [
      base,
      ...RESOLVE_EXTENSIONS.map((ext) => `${base}${ext}`),
      `${base}.d.ts`,
      ...RESOLVE_EXTENSIONS.map((ext) => `${base}/index${ext}`),
      `${base}/index.d.ts`
    ];
    // NodeNext-style specifiers point at emitted .js; try the TS twins.
    const emitted = base.match(/^(.*)\.(js|jsx|mjs|cjs)$/);
    if (emitted) {
      const stem = emitted[1];
      const twins: Record<string, string[]> = {
        js: [".ts", ".tsx", ".d.ts"],
        jsx: [".tsx"],
        mjs: [".mts", ".ts"],
        cjs: [".cts", ".ts"]
      };
      candidates.push(...twins[emitted[2]].map((ext) => `${stem}${ext}`));
    }
    for (const candidate of candidates) {
      const id = this.fileIndex.get(candidate);
      if (id !== undefined) return id;
    }
    return undefined;
  }
}

function workspaceEntryCandidates(workspace: WorkspaceInfo, subpath: string): string[] {
  const dir = workspace.dir;
  if (subpath) {
    return [joinPath(dir, subpath), joinPath(dir, "src", subpath)];
  }
  return [joinPath(dir, "src/index"), joinPath(dir, "src/main"), joinPath(dir, "index")];
}

async function walk(root: string, dir = ""): Promise<string[]> {
  const absolute = path.join(root, dir);
  const entries = await fs.readdir(absolute, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (!IGNORE_DIRS.has(entry.name) && !entry.name.startsWith(".")) {
        files.push(...(await walk(root, path.join(dir, entry.name))));
      } else if (entry.name === ".storybook" || entry.name === ".github") {
        files.push(...(await walk(root, path.join(dir, entry.name))));
      }
      continue;
    }
    if (!entry.isFile()) continue;
    const relative = path.join(dir, entry.name).split(path.sep).join("/");
    if (INCLUDE_EXTENSIONS.has(path.extname(entry.name).toLowerCase()) || isConfigFile(entry.name)) {
      files.push(relative);
    }
  }
  return files;
}

function isConfigFile(name: string): boolean {
  return /(^|\.)(config|rc)\.[cm]?[jt]s$/.test(name) || ["Dockerfile", ".env.example"].includes(name);
}

async function detectWorkspaces(root: string): Promise<WorkspaceInfo[]> {
  const patterns: string[] = [];
  const workspaceYaml = await readTextSafe(path.join(root, "pnpm-workspace.yaml"));
  for (const line of workspaceYaml.split("\n")) {
    const match = line.match(/^\s*-\s*["']?([^"'#]+?)["']?\s*$/);
    if (match && !match[1].startsWith("!")) patterns.push(match[1].trim());
  }
  const packageJson = await readJsonSafe(path.join(root, "package.json"));
  const declared = Array.isArray(packageJson?.workspaces)
    ? packageJson.workspaces
    : Array.isArray(packageJson?.workspaces?.packages)
      ? packageJson.workspaces.packages
      : [];
  patterns.push(...declared.filter((pattern: unknown): pattern is string => typeof pattern === "string" && !pattern.startsWith("!")));

  const workspaces: WorkspaceInfo[] = [];
  const seen = new Set<string>();
  for (const pattern of unique(patterns)) {
    const base = pattern.replace(/\/\*.*$/, "");
    const isGlob = pattern.includes("*");
    const candidateDirs: string[] = [];
    if (isGlob) {
      try {
        const entries = await fs.readdir(path.join(root, base), { withFileTypes: true });
        for (const entry of entries) {
          if (entry.isDirectory()) candidateDirs.push(joinPath(base, entry.name));
        }
      } catch {
        // pattern base may not exist
      }
    } else {
      candidateDirs.push(base);
    }
    for (const dir of candidateDirs) {
      if (seen.has(dir)) continue;
      const manifest = await readJsonSafe(path.join(root, dir, "package.json"));
      if (!manifest) continue;
      seen.add(dir);
      workspaces.push({ name: typeof manifest.name === "string" ? manifest.name : dir, dir });
    }
  }
  return workspaces.sort((a, b) => a.dir.localeCompare(b.dir));
}

function workspaceIndexFor(filePath: string, workspaces: WorkspaceInfo[]): number | undefined {
  let best: number | undefined;
  let bestLength = -1;
  for (let index = 0; index < workspaces.length; index += 1) {
    const dir = workspaces[index].dir;
    if (filePath.startsWith(`${dir}/`) && dir.length > bestLength) {
      best = index;
      bestLength = dir.length;
    }
  }
  return best;
}

async function collectDeclaredPackages(root: string, workspaces: WorkspaceInfo[]): Promise<Map<string, RadarPackage>> {
  const registry = new Map<string, RadarPackage>();
  const workspaceNames = new Set(workspaces.map((workspace) => workspace.name));
  const manifestPaths = ["", ...workspaces.map((workspace) => workspace.dir)].map((dir) => path.join(root, dir, "package.json"));
  const kinds: Array<[string, PackageDeclarationKind]> = [
    ["dependencies", "dependency"],
    ["devDependencies", "devDependency"],
    ["peerDependencies", "peerDependency"]
  ];
  for (const manifestPath of manifestPaths) {
    const manifest = await readJsonSafe(manifestPath);
    if (!manifest) continue;
    for (const [field, kind] of kinds) {
      for (const [name, version] of Object.entries(manifest[field] ?? {})) {
        if (workspaceNames.has(name)) continue;
        const entry = registry.get(name) ?? { name };
        if (entry.version === undefined && typeof version === "string" && !version.startsWith("workspace:")) {
          entry.version = version;
        }
        const declaredAs = new Set(entry.declaredAs ?? []);
        declaredAs.add(kind);
        entry.declaredAs = [...declaredAs];
        registry.set(name, entry);
      }
    }
  }
  return registry;
}

function decodeEdges(edges: Set<string>): RadarEdge[] {
  return [...edges]
    .map((key) => {
      const [from, to] = key.split(":");
      return [Number(from), Number(to)] as RadarEdge;
    })
    .sort(compareEdges);
}

function compareEdges(a: RadarEdge, b: RadarEdge): number {
  return a[0] - b[0] || a[1] - b[1];
}

function splitOnce(key: string): [string, string] {
  const index = key.indexOf(":");
  return [key.slice(0, index), key.slice(index + 1)];
}

function normalizeRelative(value: string): string {
  return path.normalize(value).split(path.sep).join("/");
}

function joinPath(...parts: string[]): string {
  return path.join(...parts).split(path.sep).join("/");
}

async function autoDetectCoverage(root: string): Promise<string | undefined> {
  const candidate = path.join(root, "coverage", "lcov.info");
  try {
    await fs.access(candidate);
    return candidate;
  } catch {
    return undefined;
  }
}

async function readProjectName(root: string): Promise<string> {
  const json = await readJsonSafe(path.join(root, "package.json"));
  return json?.name ?? path.basename(root);
}

async function readTextSafe(filePath: string): Promise<string> {
  try {
    return await fs.readFile(filePath, "utf8");
  } catch {
    return "";
  }
}

async function readJsonSafe(filePath: string): Promise<Record<string, any> | undefined> {
  try {
    return JSON.parse(await fs.readFile(filePath, "utf8"));
  } catch {
    return undefined;
  }
}

function countLines(text: string): number {
  if (!text) return 0;
  return text.split(/\r?\n/).length;
}

function unique<T>(items: T[]): T[] {
  return [...new Set(items)];
}
