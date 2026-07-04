#!/usr/bin/env node
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Command } from "commander";
import { serveReport } from "@code-radar/report-server";
import { scanProject } from "@code-radar/scanner";

const program = new Command();

program
  .name("code-radar")
  .description("Generate a local Code Radar report for a JavaScript/TypeScript project.")
  .option("--target <path>", "project to scan", process.cwd())
  .option("--out <path>", "output directory")
  .option("--open", "open the local report URL in the browser")
  .option("--port <number>", "preferred local server port", parsePort)
  .option("--no-git", "skip Git metadata")
  .option("--coverage <path>", "path to lcov.info")
  .option("--json-only", "write scan JSON but do not build or serve report")
  .parse();

const options = program.opts<{
  target: string;
  out?: string;
  open?: boolean;
  port?: number;
  git?: boolean;
  coverage?: string;
  jsonOnly?: boolean;
}>();

const invocationCwd = process.env.INIT_CWD ?? process.cwd();
const target = path.resolve(invocationCwd, options.target);
const outDir = options.out ? path.resolve(invocationCwd, options.out) : path.join(target, ".code-radar");
const dataDir = path.join(outDir, "data");
const reportDir = path.join(outDir, "report");

await fs.mkdir(dataDir, { recursive: true });
const report = await scanProject({ target, git: options.git, coveragePath: options.coverage });
await fs.writeFile(path.join(dataDir, "code-radar.json"), `${JSON.stringify(report, null, 2)}\n`);
console.log(`Wrote ${path.join(dataDir, "code-radar.json")}`);

if (options.jsonOnly) {
  process.exit(0);
}

await copyReportApp(reportDir);
const { url } = await serveReport({ outDir, port: options.port });
console.log(`Code Radar report: ${url}`);
if (options.open) openBrowser(url);

function parsePort(value: string): number {
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`Invalid port: ${value}`);
  return port;
}

async function copyReportApp(destination: string) {
  const source = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../viewer/dist");
  try {
    await fs.access(path.join(source, "index.html"));
  } catch {
    throw new Error("Viewer app is not built. Run `pnpm build` before running the CLI.");
  }
  await fs.rm(destination, { recursive: true, force: true });
  await fs.cp(source, destination, { recursive: true });
}

function openBrowser(url: string) {
  const command = process.platform === "darwin" ? "open" : process.platform === "win32" ? "cmd" : "xdg-open";
  const args = process.platform === "win32" ? ["/c", "start", url] : [url];
  const child = spawn(command, args, { detached: true, stdio: "ignore" });
  child.unref();
}
