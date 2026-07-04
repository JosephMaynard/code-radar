import type { RadarReport } from "@code-radar/shared";
import type { DerivedGraph } from "../graph/derive";
import type { Focus, Lens } from "../state/store";
import {
  ATTENTION,
  DIM_MIX,
  NEUTRALS,
  NO_DATA,
  SURFACE,
  activityColor,
  coverageColor,
  mixHex,
  roleColor
} from "../palette";

export interface ColorContext {
  report: RadarReport;
  derived: DerivedGraph;
  lens: Lens;
  focus: Focus | null;
  selected: number | null;
  hovered: number | null;
}

export function fileColorHex(id: number, ctx: ColorContext): string {
  const { report, derived, lens } = ctx;
  const file = report.files[id];
  let base: string;
  switch (lens) {
    case "activity":
      base = file.git ? activityColor(derived.activity[id]) : NO_DATA;
      break;
    case "coverage":
      base = file.coverage?.lines !== undefined ? coverageColor(file.coverage.lines / 100) : NO_DATA;
      break;
    case "cycles":
      base = derived.cycleOf[id] !== -1 ? ATTENTION : NEUTRALS.generated!;
      break;
    case "react": {
      const role = derived.primaryRole[id];
      base =
        role === "component" || role === "hook" || role === "store" || role === "route"
          ? roleColor(role)
          : NEUTRALS.generated!;
      break;
    }
    default:
      base = roleColor(derived.primaryRole[id]);
  }

  if (ctx.focus && !ctx.focus.files.has(id)) {
    base = mixHex(base, SURFACE, DIM_MIX);
  }
  if (ctx.selected === id) {
    base = mixHex(base, "#ffffff", 0.4);
  } else if (ctx.hovered === id) {
    base = mixHex(base, "#ffffff", 0.25);
  }
  return base;
}

/** Which files deserve a bloom glow under the current lens. */
export function glowEntries(ctx: ColorContext): Array<{ id: number; color: string }> {
  const { report, derived, lens, focus, selected } = ctx;
  const entries: Array<{ id: number; color: string }> = [];
  const include = (id: number, color: string) => {
    if (focus && !focus.files.has(id)) return;
    entries.push({ id, color });
  };
  for (let id = 0; id < report.files.length && entries.length < 400; id += 1) {
    switch (lens) {
      case "structure":
        if (derived.fanIn[id] >= 6) include(id, roleColor(derived.primaryRole[id]));
        break;
      case "activity":
        if (derived.activity[id] > 0.6) include(id, activityColor(derived.activity[id]));
        break;
      case "coverage": {
        const lines = report.files[id].coverage?.lines;
        if (lines !== undefined && lines < 50) include(id, ATTENTION);
        break;
      }
      case "cycles":
        if (derived.cycleOf[id] !== -1) include(id, ATTENTION);
        break;
      case "react": {
        const role = derived.primaryRole[id];
        if (role === "store") include(id, roleColor(role));
        else if (role === "hook" && derived.fanIn[id] >= 2) include(id, roleColor(role));
        break;
      }
    }
  }
  if (selected !== null && !entries.some((entry) => entry.id === selected)) {
    entries.push({ id: selected, color: "#bfe9ff" });
  }
  return entries;
}
