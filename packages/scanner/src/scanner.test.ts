import { describe, expect, it } from "vitest";
import { externalPackageName, parseImports, parseLcov, rolesForPath } from "./index.js";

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

describe("externalPackageName", () => {
  it("normalizes package subpaths", () => {
    expect(externalPackageName("lodash/get")).toBe("lodash");
    expect(externalPackageName("@scope/package/subpath")).toBe("@scope/package");
    expect(externalPackageName("./local")).toBe("");
  });
});

describe("rolesForPath", () => {
  it("detects source roles", () => {
    expect(rolesForPath("src/components/Button.tsx")).toContain("component");
    expect(rolesForPath("src/Button.test.tsx")).toContain("test");
    expect(rolesForPath("app/page.tsx")).toContain("route");
    expect(rolesForPath("vite.config.ts")).toContain("config");
  });
});

describe("parseLcov", () => {
  it("maps line percentages", () => {
    const result = parseLcov("SF:src/a.ts\nLF:10\nLH:8\nFNF:2\nFNH:1\nBRF:4\nBRH:2\nend_of_record", "/repo");
    expect(result.get("src/a.ts")).toEqual({ lines: 80, functions: 50, branches: 50, statements: 80 });
  });
});
