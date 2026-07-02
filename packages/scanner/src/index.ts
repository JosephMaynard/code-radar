import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import type { RadarFile, RadarFolder, RadarPackage, RadarReport, SignalKind } from "../../shared/src/index.js";
import { collectGitMetadata } from "./git.js";
import { externalPackageName, parseImports } from "./imports.js";
import { parseLcov } from "./lcov.js";
import { languageForExtension, rolesForPath } from "./roles.js";

export interface ScanOptions {
  target: string;
  git?: boolean;
  coveragePath?: string;
}

const INCLUDE_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".json", ".css", ".scss", ".sass", ".less", ".md", ".mdx"]);
const SOURCE_EXTENSIONS = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".json"];
const IGNORE_DIRS = new Set(["node_modules", ".git", ".next", "dist", "build", "coverage", ".turbo", ".vercel", ".code-radar", "storybook-static", ".pnpm-store", ".yarn", ".cache"]);

export async function scanProject(options: ScanOptions): Promise<RadarReport> {
  const target = path.resolve(options.target);
  const warnings: string[] = [];
  const packageManagerFiles = await detectPackageManagerFiles(target);
  const workspace = await detectWorkspaces(target, packageManagerFiles);
  const files = await walk(target);
  const packages = await collectPackages(target, workspace.workspacePackages);
  const coveragePath = options.coveragePath ? path.resolve(target, options.coveragePath) : await autoDetectCoverage(target);
  const coverage = coveragePath ? parseLcov(await readTextSafe(coveragePath), target) : new Map();
  const importSpecs = new Map<string, string[]>();
  const byPath = new Map<string, RadarFile>();

  for (const filePath of files) {
    const absolute = path.join(target, filePath);
    const stat = await fs.stat(absolute);
    const text = await readTextSafe(absolute);
    const extension = path.extname(filePath);
    const roles = rolesForPath(filePath);
    const radarFile: RadarFile = {
      path: filePath,
      extension,
      language: languageForExtension(extension),
      roles,
      bytes: stat.size,
      lines: countLines(text),
      folder: path.dirname(filePath) === "." ? "" : path.dirname(filePath).split(path.sep).join("/"),
      imports: [],
      importedBy: [],
      externalPackages: [],
      unresolvedImports: [],
      fanIn: 0,
      fanOut: 0,
      nearbyTests: [],
      nearbyStories: [],
      coverage: coverage.get(filePath),
      signals: []
    };
    byPath.set(filePath, radarFile);
    if (SOURCE_EXTENSIONS.includes(extension)) {
      importSpecs.set(filePath, parseImports(text).map((item) => item.specifier));
    }
  }

  for (const [filePath, specs] of importSpecs) {
    const file = byPath.get(filePath);
    if (!file) continue;
    for (const spec of specs) {
      if (spec.startsWith(".")) {
        const resolved = resolveRelativeImport(target, filePath, spec);
        if (resolved && byPath.has(resolved)) {
          file.imports.push(resolved);
          byPath.get(resolved)?.importedBy.push(filePath);
        } else {
          file.unresolvedImports.push(spec);
        }
      } else {
        const external = externalPackageName(spec);
        if (external) file.externalPackages.push(external);
      }
    }
    file.imports = unique(file.imports);
    file.externalPackages = unique(file.externalPackages);
    file.unresolvedImports = unique(file.unresolvedImports);
  }

  for (const file of byPath.values()) {
    file.importedBy = unique(file.importedBy);
    file.fanIn = file.importedBy.length;
    file.fanOut = file.imports.length + file.externalPackages.length;
  }

  attachNearbyHints([...byPath.values()], byPath);

  if (options.git !== false) {
    const git = await collectGitMetadata(target, [...byPath.keys()]);
    if (git.warning) warnings.push(git.warning);
    for (const [file, metadata] of git.metadata) {
      const item = byPath.get(file);
      if (item) item.git = metadata;
    }
  }

  for (const file of byPath.values()) {
    file.signals = signalsForFile(file, coverage.size > 0);
  }

  const folders = collectFolders([...byPath.values()]);
  const projectName = await readProjectName(target);
  const report: RadarReport = {
    metadata: { generatedAt: new Date().toISOString(), version: "0.1.0", targetPath: target },
    project: {
      name: projectName,
      root: target,
      workspace: { packageManagerFiles, ...workspace },
      summary: summarize([...byPath.values()], packages, workspace.workspacePackages.length, coverage.size > 0)
    },
    files: [...byPath.values()].sort((a, b) => a.path.localeCompare(b.path)),
    folders,
    graph: {
      nodes: [
        ...[...byPath.values()].map((file) => ({ id: file.path, type: "file" as const, label: path.basename(file.path) })),
        ...folders.map((folder) => ({ id: `folder:${folder.path}`, type: "folder" as const, label: folder.path || "." })),
        ...unique([...byPath.values()].flatMap((file) => file.externalPackages)).map((pkg) => ({ id: `pkg:${pkg}`, type: "package" as const, label: pkg }))
      ],
      edges: [
        ...[...byPath.values()].flatMap((file) => file.imports.map((targetFile) => ({ source: file.path, target: targetFile, type: "imports" as const }))),
        ...[...byPath.values()].flatMap((file) => file.externalPackages.map((pkg) => ({ source: file.path, target: `pkg:${pkg}`, type: "external" as const })))
      ]
    },
    packages,
    coverage: coveragePath ? { source: path.relative(target, coveragePath), filesWithCoverage: coverage.size } : undefined,
    toolRuns: [
      { name: "scanner", status: "ok" },
      { name: "git", status: options.git === false ? "skipped" : warnings.some((warning) => warning.includes("Git")) ? "warning" : "ok" },
      { name: "coverage", status: coveragePath ? "ok" : "skipped" }
    ],
    warnings
  };
  return report;
}

export { externalPackageName, parseImports, parseLcov, rolesForPath };

async function walk(root: string, dir = ""): Promise<string[]> {
  const absolute = path.join(root, dir);
  const entries = await fs.readdir(absolute, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (!IGNORE_DIRS.has(entry.name)) files.push(...(await walk(root, path.join(dir, entry.name))));
      continue;
    }
    if (!entry.isFile()) continue;
    const relative = path.join(dir, entry.name).split(path.sep).join("/");
    if (INCLUDE_EXTENSIONS.has(path.extname(entry.name)) || isConfigFile(entry.name)) files.push(relative);
  }
  return files;
}

function isConfigFile(name: string): boolean {
  return /(^|\.)(config|rc)\.[cm]?[jt]s$/.test(name) || ["Dockerfile", ".env.example"].includes(name);
}

function resolveRelativeImport(root: string, importer: string, spec: string): string | undefined {
  const base = path.resolve(root, path.dirname(importer), spec);
  const candidates = [base, ...SOURCE_EXTENSIONS.map((ext) => `${base}${ext}`), ...SOURCE_EXTENSIONS.map((ext) => path.join(base, `index${ext}`))];
  return candidates.map((candidate) => path.relative(root, candidate).split(path.sep).join("/")).find((relative) => fileExists(path.join(root, relative)));
}

function fileExists(filePath: string): boolean {
  return existsSync(filePath);
}

async function detectPackageManagerFiles(root: string): Promise<string[]> {
  const names = ["package.json", "pnpm-workspace.yaml", "pnpm-lock.yaml", "package-lock.json", "yarn.lock", "bun.lock", "bun.lockb"];
  const found: string[] = [];
  for (const name of names) {
    try {
      await fs.access(path.join(root, name));
      found.push(name);
    } catch {
      // absent is expected
    }
  }
  return found;
}

async function detectWorkspaces(root: string, packageManagerFiles: string[]) {
  const patterns: string[] = [];
  if (packageManagerFiles.includes("pnpm-workspace.yaml")) {
    const text = await readTextSafe(path.join(root, "pnpm-workspace.yaml"));
    for (const line of text.split("\n")) {
      const match = line.match(/^\s*-\s*["']?([^"']+)["']?\s*$/);
      if (match) patterns.push(match[1]);
    }
  }
  const packageJson = await readJsonSafe(path.join(root, "package.json"));
  if (Array.isArray(packageJson?.workspaces)) patterns.push(...packageJson.workspaces);
  if (Array.isArray(packageJson?.workspaces?.packages)) patterns.push(...packageJson.workspaces.packages);
  const workspacePackages: string[] = [];
  for (const pattern of unique(patterns)) {
    const base = pattern.replace(/\/\*.*$/, "");
    try {
      const entries = await fs.readdir(path.join(root, base), { withFileTypes: true });
      for (const entry of entries) {
        if (entry.isDirectory()) {
          const packagePath = path.join(base, entry.name, "package.json");
          try {
            await fs.access(path.join(root, packagePath));
            workspacePackages.push(path.join(base, entry.name).split(path.sep).join("/"));
          } catch {
            // skip folders without package.json
          }
        }
      }
    } catch {
      // pattern base may not exist yet
    }
  }
  return { workspacePatterns: unique(patterns), workspacePackages: unique(workspacePackages) };
}

async function collectPackages(root: string, workspacePackages: string[]): Promise<RadarPackage[]> {
  const packageJsonPaths = ["", ...workspacePackages].map((folder) => path.join(root, folder, "package.json"));
  const packages: RadarPackage[] = [];
  for (const packageJsonPath of packageJsonPaths) {
    const json = await readJsonSafe(packageJsonPath);
    const kinds = {
      dependencies: "dependency",
      devDependencies: "devDependency",
      peerDependencies: "peerDependency"
    } as const;
    for (const [kind, reportKind] of Object.entries(kinds)) {
      for (const [name, version] of Object.entries(json?.[kind] ?? {})) {
        packages.push({ name, version: String(version), kind: reportKind });
      }
    }
    if (json?.name) packages.push({ name: json.name, version: json.version, kind: "workspace" });
  }
  return packages;
}

function attachNearbyHints(files: RadarFile[], byPath: Map<string, RadarFile>) {
  const tests = files.filter((file) => file.roles.includes("test"));
  const stories = files.filter((file) => file.roles.includes("story"));
  for (const file of files) {
    if (file.roles.includes("test") || file.roles.includes("story")) continue;
    const stem = file.path.replace(/\.[^.]+$/, "");
    file.nearbyTests = unique([
      ...tests.filter((test) => test.path.startsWith(stem) || test.imports.includes(file.path) || test.path.includes("/__tests__/")).map((test) => test.path)
    ]);
    file.nearbyStories = unique(stories.filter((story) => story.path.startsWith(stem)).map((story) => story.path));
    byPath.set(file.path, file);
  }
}

function signalsForFile(file: RadarFile, hasCoverage: boolean): SignalKind[] {
  const signals = new Set<SignalKind>();
  if (file.lines > 300 || file.bytes > 25000) signals.add("large-file");
  if (file.fanIn >= 3) signals.add("high-fan-in");
  if (file.fanOut >= 8) signals.add("high-fan-out");
  if (file.fanIn === 0 && file.roles.includes("source")) signals.add("orphan-candidate");
  if (file.unresolvedImports.length) signals.add("unresolved-imports");
  if ((file.git?.recentCommitCount ?? 0) > 0) signals.add("recently-changed");
  if ((file.git?.recentChurn ?? 0) > 150 || (file.git?.churn ?? 0) > 800) signals.add("high-churn");
  if (file.roles.includes("source") && !file.nearbyTests.length) signals.add("no-nearby-test");
  if (hasCoverage && (file.coverage?.lines ?? 0) < 50 && file.roles.includes("source")) signals.add("low-coverage");
  if (file.roles.includes("component")) signals.add("component");
  if (file.roles.includes("route")) signals.add("route");
  if (file.roles.includes("config")) signals.add("config");
  return [...signals];
}

function collectFolders(files: RadarFile[]): RadarFolder[] {
  const folders = new Map<string, RadarFolder>();
  for (const file of files) {
    const folder = folders.get(file.folder) ?? { path: file.folder, fileCount: 0, totalBytes: 0, totalLines: 0 };
    folder.fileCount += 1;
    folder.totalBytes += file.bytes;
    folder.totalLines += file.lines;
    folders.set(file.folder, folder);
  }
  return [...folders.values()].sort((a, b) => a.path.localeCompare(b.path));
}

function summarize(files: RadarFile[], packages: RadarPackage[], workspaceCount: number, hasCoverage: boolean) {
  const byLines = [...files].sort((a, b) => b.lines - a.lines);
  const byFanIn = [...files].sort((a, b) => b.fanIn - a.fanIn);
  const byFanOut = [...files].sort((a, b) => b.fanOut - a.fanOut);
  return {
    totalFiles: files.length,
    sourceFiles: files.filter((file) => file.roles.includes("source")).length,
    testFiles: files.filter((file) => file.roles.includes("test")).length,
    storyFiles: files.filter((file) => file.roles.includes("story")).length,
    packageCount: unique(packages.filter((pkg) => pkg.kind !== "workspace").map((pkg) => pkg.name)).length,
    workspaceCount,
    largestFiles: byLines.slice(0, 8).map((file) => file.path),
    mostImportedFiles: byFanIn.filter((file) => file.fanIn > 0).slice(0, 8).map((file) => file.path),
    highestFanOutFiles: byFanOut.filter((file) => file.fanOut > 0).slice(0, 8).map((file) => file.path),
    orphanCandidates: files.filter((file) => file.signals.includes("orphan-candidate")).slice(0, 12).map((file) => file.path),
    lowCoverageFiles: hasCoverage ? files.filter((file) => file.signals.includes("low-coverage")).slice(0, 12).map((file) => file.path) : [],
    recentlyChangedFiles: files.filter((file) => file.signals.includes("recently-changed")).slice(0, 12).map((file) => file.path)
  };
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
