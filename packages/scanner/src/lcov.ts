import path from "node:path";
import type { CoverageSummary } from "../../shared/src/index.js";

export function parseLcov(text: string, targetRoot: string): Map<string, CoverageSummary> {
  const result = new Map<string, CoverageSummary>();
  for (const record of text.split("end_of_record")) {
    const sf = record.match(/^SF:(.+)$/m)?.[1];
    if (!sf) continue;
    const filePath = path.isAbsolute(sf) ? path.relative(targetRoot, sf) : sf;
    const linesFound = Number(record.match(/^LF:(\d+)$/m)?.[1] ?? 0);
    const linesHit = Number(record.match(/^LH:(\d+)$/m)?.[1] ?? 0);
    const fFound = Number(record.match(/^FNF:(\d+)$/m)?.[1] ?? 0);
    const fHit = Number(record.match(/^FNH:(\d+)$/m)?.[1] ?? 0);
    const bFound = Number(record.match(/^BRF:(\d+)$/m)?.[1] ?? 0);
    const bHit = Number(record.match(/^BRH:(\d+)$/m)?.[1] ?? 0);
    result.set(filePath.split(path.sep).join("/"), {
      lines: percent(linesHit, linesFound),
      functions: percent(fHit, fFound),
      branches: percent(bHit, bFound),
      statements: percent(linesHit, linesFound)
    });
  }
  return result;
}

function percent(hit: number, found: number): number | undefined {
  return found > 0 ? Math.round((hit / found) * 1000) / 10 : undefined;
}
