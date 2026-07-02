export interface ParsedImport {
  specifier: string;
  kind: "static" | "export" | "require" | "dynamic";
}

const IMPORT_RE = /\bimport\s+(?:type\s+)?(?:[^'"]*?\s+from\s+)?["']([^"']+)["']/g;
const EXPORT_RE = /\bexport\s+(?:type\s+)?(?:[^'"]*?\s+from\s+)["']([^"']+)["']/g;
const REQUIRE_RE = /\brequire\s*\(\s*["']([^"']+)["']\s*\)/g;
const DYNAMIC_RE = /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g;

export function parseImports(source: string): ParsedImport[] {
  const imports: ParsedImport[] = [];
  collect(source, IMPORT_RE, "static", imports);
  collect(source, EXPORT_RE, "export", imports);
  collect(source, REQUIRE_RE, "require", imports);
  collect(source, DYNAMIC_RE, "dynamic", imports);
  return imports;
}

function collect(source: string, regex: RegExp, kind: ParsedImport["kind"], imports: ParsedImport[]) {
  for (const match of source.matchAll(regex)) {
    imports.push({ specifier: match[1], kind });
  }
}

export function externalPackageName(specifier: string): string {
  if (specifier.startsWith(".") || specifier.startsWith("/") || specifier.startsWith("node:")) {
    return "";
  }
  const parts = specifier.split("/");
  return specifier.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
}
