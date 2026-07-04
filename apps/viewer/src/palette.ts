import type { FileRole } from "@code-radar/shared";

/**
 * Scene palette. The six categorical role hues were validated with the
 * dataviz six-checks (all-pairs CVD deltaE >= 13.5 under protan/deutan,
 * >= 3:1 contrast on the scene surface, OKLCH lightness band) against
 * SURFACE. Plain source/support files intentionally wear low-chroma
 * neutrals so the identity hues pop; red is reserved for cycles/attention
 * and always pairs with glow + panel text, never color alone.
 */
export const SURFACE = "#05070d";

export const CATEGORICAL: Partial<Record<FileRole, string>> = {
  component: "#4d94e8",
  hook: "#8b4fd8",
  store: "#d8569a",
  route: "#ba8512",
  test: "#199e70",
  story: "#199e70"
};

export const NEUTRALS: Partial<Record<FileRole, string>> = {
  source: "#64778e",
  config: "#49596c",
  style: "#5d5a78",
  markdown: "#465666",
  generated: "#3a4757"
};

export const PACKAGE_COLOR = "#bf4013";
export const ATTENTION = "#ff4d63";

export const EDGE_BASE = "#1d4258";
export const EDGE_PULSE = "#35e0ff";
export const RENDER_EDGE_BASE = "#2a4f8a";
export const RENDER_EDGE_PULSE = "#7ab8ff";
export const EXTERNAL_EDGE_BASE = "#4a2618";
export const EXTERNAL_EDGE_PULSE = "#ff8a50";

export const WALL_COLOR = "#ff2444";
export const GRID_COLOR = "#1fd4c0";

export const DIM_MIX = 0.85;

/** Role precedence when a file has several; first match wins for color. */
export const ROLE_PRIORITY: FileRole[] = [
  "test",
  "story",
  "route",
  "store",
  "hook",
  "component",
  "style",
  "markdown",
  "config",
  "generated",
  "source"
];

export function roleColor(role: FileRole): string {
  return CATEGORICAL[role] ?? NEUTRALS[role] ?? NEUTRALS.source!;
}

/** Sequential amber ramp for the activity lens (0 = dormant, 1 = hot). */
const ACTIVITY_STOPS = ["#232733", "#4a3b23", "#7a5a1d", "#a97c14", "#d3a112"];

/** Sequential green ramp for the coverage lens (0 = uncovered, 1 = fully covered). */
const COVERAGE_STOPS = ["#1d2b31", "#175243", "#127a52", "#0da35e", "#25c273"];

export const NO_DATA = "#39434f";

export function activityColor(t: number): string {
  return sampleRamp(ACTIVITY_STOPS, t);
}

export function coverageColor(t: number): string {
  return sampleRamp(COVERAGE_STOPS, t);
}

function sampleRamp(stops: string[], t: number): string {
  const clamped = Math.min(1, Math.max(0, t));
  const scaled = clamped * (stops.length - 1);
  const index = Math.min(stops.length - 2, Math.floor(scaled));
  return mixHex(stops[index], stops[index + 1], scaled - index);
}

export function mixHex(a: string, b: string, t: number): string {
  const av = parseHex(a);
  const bv = parseHex(b);
  const out = av.map((channel, i) => Math.round(channel + (bv[i] - channel) * t));
  return `#${out.map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
}

function parseHex(hex: string): number[] {
  return [hex.slice(1, 3), hex.slice(3, 5), hex.slice(5, 7)].map((pair) => parseInt(pair, 16));
}
