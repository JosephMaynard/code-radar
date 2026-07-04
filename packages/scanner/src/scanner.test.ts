import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { RadarReport } from "@code-radar/shared";
import {
  externalPackageName,
  extractHooks,
  extractRenderedComponents,
  findCycles,
  normalizeNumstatPath,
  parseImportBindings,
  parseImports,
  parseLcov,
  rolesForPath,
  scanProject,
  stripComments,
  stripJsonc
} from "./index.js";

describe("parseImports", () => {
  it("finds common import forms", () => {
    const imports = parseImports(`
      import React from "react";
      import("./lazy");
      export { x } from "../x";
      const fs = require("node:fs");
    `);
    expect(imports.map((item) => item.specifier).sort()).toEqual(["../x", "./lazy", "node:fs", "react"]);
  });
});

describe("parseImportBindings", () => {
  it("captures default, named, aliased, and namespace bindings", () => {
    const bindings = parseImportBindings(`
      import Button from "./Button";
      import { Icon, Label as Tag } from "./bits";
      import * as Widgets from "./widgets";
      import type Props from "./types";
      import { type Other } from "./types";
    `);
    expect(bindings).toEqual([
      { local: "Button", specifier: "./Button" },
      { local: "Icon", specifier: "./bits" },
      { local: "Tag", specifier: "./bits" },
      { local: "Widgets", specifier: "./widgets" }
    ]);
  });
});

describe("externalPackageName", () => {
  it("normalizes package subpaths", () => {
    expect(externalPackageName("lodash/get")).toBe("lodash");
    expect(externalPackageName("@scope/package/subpath")).toBe("@scope/package");
    expect(externalPackageName("./local")).toBe("");
    expect(externalPackageName("fs")).toBe("");
    expect(externalPackageName("node:path")).toBe("");
  });
});

describe("rolesForPath", () => {
  it("detects source roles", () => {
    expect(rolesForPath("src/components/Button.tsx")).toContain("component");
    expect(rolesForPath("src/Button.test.tsx")).toContain("test");
    expect(rolesForPath("app/page.tsx")).toContain("route");
    expect(rolesForPath("vite.config.ts")).toContain("config");
    expect(rolesForPath("src/useThing.ts")).toContain("hook");
  });

  it("limits route role to entry files, not everything under app/", () => {
    expect(rolesForPath("app/dashboard/page.tsx")).toContain("route");
    expect(rolesForPath("app/dashboard/layout.tsx")).toContain("route");
    expect(rolesForPath("app/api/scan/route.ts")).toContain("route");
    expect(rolesForPath("app/dashboard/Chart.tsx")).not.toContain("route");
    expect(rolesForPath("pages/about.tsx")).toContain("route");
  });

  it("does not call capitalized non-code files components", () => {
    expect(rolesForPath("README.md")).not.toContain("component");
    expect(rolesForPath("README.md")).toContain("markdown");
    expect(rolesForPath("Dockerfile")).not.toContain("component");
  });
});

describe("parseLcov", () => {
  it("maps line percentages", () => {
    const result = parseLcov("SF:src/a.ts\nLF:10\nLH:8\nFNF:2\nFNH:1\nBRF:4\nBRH:2\nend_of_record", "/repo");
    expect(result.get("src/a.ts")).toEqual({ lines: 80, functions: 50, branches: 50, statements: 80 });
  });
});

describe("extractRenderedComponents", () => {
  it("finds JSX tags but not TS generics", () => {
    const source = `
      const items = useState<Props>(list);
      const x: Array<Thing> = [];
      return (
        <Layout title="hi">
          <Button.Group />
          {items.map((item) => <Row key={item.id} />)}
        </Layout>
      );
    `;
    expect(extractRenderedComponents(source).sort()).toEqual(["Button", "Layout", "Row"]);
  });
});

describe("extractHooks", () => {
  it("collects distinct hook calls", () => {
    expect(extractHooks("useEffect(() => {}); const [a] = useState(0); useState(1); useDraftStore()")).toEqual([
      "useDraftStore",
      "useEffect",
      "useState"
    ]);
  });
});

describe("findCycles", () => {
  it("finds strongly connected groups", () => {
    const cycles = findCycles(5, [
      [0, 1],
      [1, 2],
      [2, 0],
      [3, 4]
    ]);
    expect(cycles).toEqual([[0, 1, 2]]);
  });
});

describe("stripComments", () => {
  it("blanks comments but keeps string contents", () => {
    const source = `
      // import Fake from "./fake";
      /* import Fake2 from "./fake2"; */
      import Real from "./real"; // trailing
      const url = "http://example.com/not-a-comment";
      const doc = \`import InString from "./in-string"\`;
    `;
    const stripped = stripComments(source);
    expect(stripped).not.toContain("./fake");
    expect(stripped).toContain("./real");
    expect(stripped).toContain("http://example.com/not-a-comment");
    expect(stripped).toContain("./in-string");
  });
});

describe("stripJsonc", () => {
  it("removes comments and trailing commas but keeps strings intact", () => {
    const text = `{
      // line comment
      "a": "http://example.com", /* block */
      "b": [1, 2,],
    }`;
    expect(JSON.parse(stripJsonc(text))).toEqual({ a: "http://example.com", b: [1, 2] });
  });
});

describe("normalizeNumstatPath", () => {
  it("resolves rename notation to the new path", () => {
    expect(normalizeNumstatPath("src/{old => new}/file.ts")).toBe("src/new/file.ts");
    expect(normalizeNumstatPath("old.ts => new.ts")).toBe("new.ts");
    expect(normalizeNumstatPath("src/plain.ts")).toBe("src/plain.ts");
  });
});

describe("scanProject", () => {
  let root: string;
  let report: RadarReport;

  beforeAll(async () => {
    root = await mkdtemp(path.join(tmpdir(), "code-radar-fixture-"));
    await write(root, "package.json", {
      name: "fixture",
      dependencies: { react: "^18.0.0" },
      devDependencies: { vitest: "^2.0.0" }
    });
    await write(root, "pnpm-workspace.yaml", "packages:\n  - packages/*\n");
    await write(root, "tsconfig.json", `{
      // jsonc on purpose
      "compilerOptions": {
        "baseUrl": ".",
        "paths": { "@/*": ["./src/*"] },
      }
    }`);
    await write(root, "src/App.tsx", `
      import React, { useState } from "react";
      import Button from "@/components/Button";
      import { helperA } from "./util/a";
      import { fromUi } from "@fixture/ui";
      export function App() {
        const [open, setOpen] = useState(false);
        return <Button open={open} label={helperA(fromUi)} />;
      }
    `);
    await write(root, "src/components/Button.tsx", `
      import React from "react";
      export default function Button(props: { open: boolean; label: string }) {
        return <button>{props.label}</button>;
      }
    `);
    await write(root, "src/util/a.ts", `
      import { helperB } from "./b";
      export const helperA = (x: string) => helperB(x);
    `);
    await write(root, "src/util/b.ts", `
      import { helperA } from "./a";
      export const helperB = (x: string) => (x ? x : helperA("y"));
    `);
    await write(root, "src/esm.ts", `
      // import Ghost from "./ghost";
      import { helperA } from "./util/a.js";
      export const esm = helperA;
    `);
    await write(root, "src/App.test.tsx", `
      import { App } from "./App";
      it("renders", () => { App(); });
    `);
    await write(root, "packages/ui/package.json", { name: "@fixture/ui" });
    await write(root, "packages/ui/src/index.ts", `export const fromUi = "ui";`);
    report = await scanProject({ target: root, git: false });
  }, 30000);

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  function id(filePath: string): number {
    const index = report.files.findIndex((file) => file.path === filePath);
    expect(index, `file ${filePath} should be scanned`).toBeGreaterThanOrEqual(0);
    return index;
  }

  it("emits schema v2 with sorted files", () => {
    expect(report.schemaVersion).toBe(2);
    expect([...report.files.map((file) => file.path)].sort()).toEqual(report.files.map((file) => file.path));
  });

  it("resolves tsconfig path aliases to internal edges", () => {
    expect(report.graph.imports).toContainEqual([id("src/App.tsx"), id("src/components/Button.tsx")]);
  });

  it("resolves relative imports", () => {
    expect(report.graph.imports).toContainEqual([id("src/App.tsx"), id("src/util/a.ts")]);
  });

  it("resolves NodeNext .js specifiers to .ts sources and ignores commented imports", () => {
    expect(report.graph.imports).toContainEqual([id("src/esm.ts"), id("src/util/a.ts")]);
    expect(report.files[id("src/esm.ts")].unresolved).toBeUndefined();
  });

  it("resolves workspace package imports across packages", () => {
    expect(report.graph.imports).toContainEqual([id("src/App.tsx"), id("packages/ui/src/index.ts")]);
  });

  it("assigns workspace membership", () => {
    expect(report.project.workspaces).toEqual([{ name: "@fixture/ui", dir: "packages/ui" }]);
    expect(report.files[id("packages/ui/src/index.ts")].workspace).toBe(0);
    expect(report.files[id("src/App.tsx")].workspace).toBeUndefined();
  });

  it("detects circular imports", () => {
    expect(report.graph.cycles).toContainEqual([id("src/util/a.ts"), id("src/util/b.ts")].sort((a, b) => a - b));
  });

  it("records external package usage with declarations", () => {
    const react = report.packages.find((pkg) => pkg.name === "react");
    expect(react?.version).toBe("^18.0.0");
    expect(react?.declaredAs).toEqual(["dependency"]);
    const reactId = report.packages.findIndex((pkg) => pkg.name === "react");
    expect(report.graph.external).toContainEqual([id("src/App.tsx"), reactId]);
  });

  it("keeps declared-but-unused packages without edges", () => {
    const vitestId = report.packages.findIndex((pkg) => pkg.name === "vitest");
    expect(vitestId).toBeGreaterThanOrEqual(0);
    expect(report.graph.external.some(([, pkg]) => pkg === vitestId)).toBe(false);
  });

  it("does not list workspace packages as external", () => {
    expect(report.packages.some((pkg) => pkg.name === "@fixture/ui")).toBe(false);
  });

  it("extracts React render edges through aliases", () => {
    expect(report.graph.renders).toContainEqual([id("src/App.tsx"), id("src/components/Button.tsx")]);
  });

  it("collects hooks", () => {
    expect(report.files[id("src/App.tsx")].hooks).toContain("useState");
  });

  it("leaves no unresolved imports in the fixture", () => {
    for (const file of report.files) {
      expect(file.unresolved ?? []).toEqual([]);
    }
  });
});

async function write(root: string, relative: string, content: string | object) {
  const filePath = path.join(root, relative);
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, typeof content === "string" ? content : JSON.stringify(content, null, 2));
}
