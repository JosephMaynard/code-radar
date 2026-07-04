export interface ParsedImport {
  specifier: string;
  kind: "static" | "export" | "require" | "dynamic";
}

/** A local name introduced by an import declaration, e.g. `Button` in `import Button from "./Button"`. */
export interface ImportBinding {
  local: string;
  specifier: string;
}

const IMPORT_RE = /\bimport\s+(?:type\s+)?(?:[^'"]*?\s+from\s+)?["']([^"']+)["']/g;
const EXPORT_RE = /\bexport\s+(?:type\s+)?(?:[^'"]*?\s+from\s+)["']([^"']+)["']/g;
const REQUIRE_RE = /\brequire\s*\(\s*["']([^"']+)["']\s*\)/g;
const DYNAMIC_RE = /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g;
const BINDING_RE = /\bimport\s+(?!type[\s{])([A-Za-z_$][\w$]*(?:\s*,\s*(?:\{[^}]*\}|\*\s+as\s+[A-Za-z_$][\w$]*))?|\{[^}]*\}|\*\s+as\s+[A-Za-z_$][\w$]*)\s+from\s*["']([^"']+)["']/g;

export const NODE_BUILTINS = new Set([
  "assert", "async_hooks", "buffer", "child_process", "cluster", "console", "constants", "crypto",
  "dgram", "diagnostics_channel", "dns", "domain", "events", "fs", "http", "http2", "https",
  "inspector", "module", "net", "os", "path", "perf_hooks", "process", "punycode", "querystring",
  "readline", "repl", "stream", "string_decoder", "timers", "tls", "trace_events", "tty", "url",
  "util", "v8", "vm", "wasi", "worker_threads", "zlib"
]);

/**
 * Blanks // and block comments (preserving newlines) so JSDoc examples
 * and commented-out code cannot produce phantom imports. String and
 * template literal contents are left intact — real specifiers live in
 * strings. Imports embedded in string fixtures remain a known limitation.
 */
export function stripComments(source: string): string {
  let out = "";
  let mode: "code" | "line" | "block" | "single" | "double" | "template" = "code";
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    const next = source[i + 1];
    switch (mode) {
      case "line":
        if (char === "\n") {
          mode = "code";
          out += char;
        }
        continue;
      case "block":
        if (char === "*" && next === "/") {
          mode = "code";
          i += 1;
        } else if (char === "\n") {
          out += char;
        }
        continue;
      case "single":
      case "double":
      case "template": {
        out += char;
        if (char === "\\") {
          out += next ?? "";
          i += 1;
        } else if (
          (mode === "single" && char === "'") ||
          (mode === "double" && char === '"') ||
          (mode === "template" && char === "`")
        ) {
          mode = "code";
        }
        continue;
      }
      default: {
        if (char === "/" && next === "/") {
          mode = "line";
          i += 1;
          continue;
        }
        if (char === "/" && next === "*") {
          mode = "block";
          i += 1;
          continue;
        }
        if (char === "'") mode = "single";
        else if (char === '"') mode = "double";
        else if (char === "`") mode = "template";
        out += char;
      }
    }
  }
  return out;
}

export function parseImports(source: string): ParsedImport[] {
  const imports: ParsedImport[] = [];
  collect(source, IMPORT_RE, "static", imports);
  collect(source, EXPORT_RE, "export", imports);
  collect(source, REQUIRE_RE, "require", imports);
  collect(source, DYNAMIC_RE, "dynamic", imports);
  return imports;
}

export function parseImportBindings(source: string): ImportBinding[] {
  const bindings: ImportBinding[] = [];
  for (const match of source.matchAll(BINDING_RE)) {
    const [, clause, specifier] = match;
    for (const local of parseClause(clause)) {
      bindings.push({ local, specifier });
    }
  }
  return bindings;
}

function parseClause(clause: string): string[] {
  const locals: string[] = [];
  let rest = clause.trim();
  const defaultMatch = rest.match(/^([A-Za-z_$][\w$]*)\s*(?:,\s*)?/);
  if (defaultMatch && !rest.startsWith("{") && !rest.startsWith("*")) {
    locals.push(defaultMatch[1]);
    rest = rest.slice(defaultMatch[0].length);
  }
  const namespaceMatch = rest.match(/^\*\s+as\s+([A-Za-z_$][\w$]*)/);
  if (namespaceMatch) locals.push(namespaceMatch[1]);
  const namedMatch = rest.match(/^\{([^}]*)\}/);
  if (namedMatch) {
    for (const entry of namedMatch[1].split(",")) {
      const trimmed = entry.trim();
      if (!trimmed || trimmed.startsWith("type ")) continue;
      const aliased = trimmed.match(/^[\w$]+\s+as\s+([A-Za-z_$][\w$]*)$/);
      const plain = trimmed.match(/^([A-Za-z_$][\w$]*)$/);
      if (aliased) locals.push(aliased[1]);
      else if (plain) locals.push(plain[1]);
    }
  }
  return locals;
}

function collect(source: string, regex: RegExp, kind: ParsedImport["kind"], imports: ParsedImport[]) {
  for (const match of source.matchAll(regex)) {
    imports.push({ specifier: match[1], kind });
  }
}

export function isNodeBuiltin(specifier: string): boolean {
  if (specifier.startsWith("node:")) return true;
  return NODE_BUILTINS.has(specifier.split("/")[0]);
}

export function externalPackageName(specifier: string): string {
  if (specifier.startsWith(".") || specifier.startsWith("/") || isNodeBuiltin(specifier)) {
    return "";
  }
  const parts = specifier.split("/");
  return specifier.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
}
