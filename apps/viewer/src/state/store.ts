import type { FileRole, RadarReport } from "@code-radar/shared";
import { create } from "zustand";
import { deriveGraph, type DerivedGraph } from "../graph/derive";
import { ROLE_CODE, type LayoutDone, type LayoutMode, type LayoutProgress, type LayoutRequest } from "../graph/layout.worker";

export type { LayoutMode };

export type Lens = "structure" | "activity" | "coverage" | "cycles" | "react";
export type CameraMode = "orbit" | "fly";
/** map = one node per module/folder-group; files = every file. */
export type ViewMode = "map" | "files";

/** Above this size the viewer opens in the module map instead of raw files. */
export const MAP_MODE_THRESHOLD = 400;

export interface CameraGoal {
  position: [number, number, number];
  target: [number, number, number];
  key: number;
}

export interface Focus {
  files: Set<number>;
  packages: Set<number>;
}

interface RadarStore {
  report: RadarReport | null;
  derived: DerivedGraph | null;
  loadError: string | null;

  positions: Float32Array | null;
  packagePositions: Float32Array | null;
  /** Terrain mode: [x, z, w, h] ground rect per cluster. */
  clusterRects: Float32Array | null;
  layoutMode: LayoutMode;
  layoutSettled: boolean;
  center: [number, number, number];
  sceneRadius: number;
  wallZ: number;

  selected: number | null;
  selectedPackage: number | null;
  hovered: number | null;
  hoveredPackage: number | null;
  focus: Focus | null;

  viewMode: ViewMode;
  /** Cluster currently drilled into (shows only its files); null = none. */
  expandedCluster: number | null;
  selectedCluster: number | null;
  hoveredCluster: number | null;
  /** xyz per cluster, computed when the layout settles. */
  clusterCentroids: Float32Array | null;
  /** Max member distance from centroid per cluster (camera framing). */
  clusterExtents: Float32Array | null;

  lens: Lens;
  hiddenRoles: Set<FileRole>;
  showEdges: boolean;
  showExternals: boolean;
  showLabels: boolean;
  cameraMode: CameraMode;
  /** True while pointer-lock flight is engaged. */
  flyLocked: boolean;
  searchOpen: boolean;
  helpOpen: boolean;
  toast: { message: string; action?: "reset"; key: number } | null;
  cameraGoal: CameraGoal | null;

  loadReport: (report: RadarReport) => void;
  setLayoutMode: (mode: LayoutMode) => void;
  /** Re-run the layout worker with the current report and layout mode. */
  relayout: () => void;
  setLoadError: (message: string) => void;
  select: (id: number | null) => void;
  selectPackage: (id: number | null) => void;
  hover: (id: number | null) => void;
  hoverPackage: (id: number | null) => void;
  setViewMode: (mode: ViewMode) => void;
  selectCluster: (id: number | null) => void;
  hoverCluster: (id: number | null) => void;
  /** Drill into a cluster (null returns to the module map / full view). */
  expandCluster: (id: number | null) => void;
  flyToCluster: (id: number) => void;
  setLens: (lens: Lens) => void;
  toggleRole: (role: FileRole) => void;
  setShowEdges: (value: boolean) => void;
  setShowExternals: (value: boolean) => void;
  setShowLabels: (value: boolean) => void;
  setCameraMode: (mode: CameraMode) => void;
  setFlyLocked: (locked: boolean) => void;
  setSearchOpen: (open: boolean) => void;
  setHelpOpen: (open: boolean) => void;
  showToast: (message: string, action?: "reset") => void;
  clearToast: () => void;
  flyToFile: (id: number) => void;
  flyToPackage: (id: number) => void;
  setGoal: (position: [number, number, number], target: [number, number, number]) => void;
  resetView: () => void;
  clearCameraGoal: () => void;
}

let worker: Worker | null = null;
let goalKey = 0;
let toastKey = 0;

export const useRadar = create<RadarStore>((set, get) => ({
  report: null,
  derived: null,
  loadError: null,

  positions: null,
  packagePositions: null,
  clusterRects: null,
  layoutMode: "terrain",
  layoutSettled: false,
  center: [0, 0, 0],
  sceneRadius: 60,
  wallZ: -60,

  selected: null,
  selectedPackage: null,
  hovered: null,
  hoveredPackage: null,
  focus: null,

  viewMode: "files",
  expandedCluster: null,
  selectedCluster: null,
  hoveredCluster: null,
  clusterCentroids: null,
  clusterExtents: null,

  lens: "structure",
  hiddenRoles: new Set<FileRole>(),
  showEdges: true,
  showExternals: true,
  showLabels: true,
  cameraMode: "orbit",
  flyLocked: false,
  searchOpen: false,
  helpOpen: false,
  toast: null,
  cameraGoal: null,

  loadReport: (report) => {
    // v2 reports simply lack the package dependency tree; still readable.
    if (report.schemaVersion !== 2 && report.schemaVersion !== 3) {
      set({ loadError: `Unsupported report schema version ${report.schemaVersion} (viewer expects 3). Re-run the scan with this version of code-radar.` });
      return;
    }
    const derived = deriveGraph(report);
    const estimate = Math.max(24, Math.cbrt(report.files.length) * 12);
    set({
      report,
      derived,
      loadError: null,
      // A repo with a render tree opens as one; the rest open as terrain.
      layoutMode: report.graph.renders.length >= 2 ? "react" : "terrain",
      positions: null,
      packagePositions: null,
      layoutSettled: false,
      sceneRadius: estimate,
      center: [0, 0, 0],
      wallZ: -estimate * 1.4,
      selected: null,
      selectedPackage: null,
      hovered: null,
      hoveredPackage: null,
      focus: null,
      viewMode: report.files.length > MAP_MODE_THRESHOLD ? "map" : "files",
      expandedCluster: null,
      selectedCluster: null,
      hoveredCluster: null,
      clusterCentroids: null,
      clusterExtents: null,
      cameraGoal: null
    });

    get().relayout();
  },

  setLayoutMode: (mode) => {
    if (get().layoutMode === mode) return;
    set({ layoutMode: mode });
    get().relayout();
  },

  relayout: () => {
    const { report, derived } = get();
    if (!report || !derived) return;
    set({ layoutSettled: false, clusterRects: null });
    worker?.terminate();
    worker = new Worker(new URL("../graph/layout.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (event: MessageEvent<LayoutProgress | LayoutDone>) => {
      const message = event.data;
      if (message.type === "progress") {
        set({ positions: message.positions });
      } else {
        const { centroids, extents } = clusterGeometry(message.positions, derived.clusterMembers);
        set({
          positions: message.positions,
          packagePositions: message.packagePositions,
          clusterRects: message.clusterRects,
          layoutSettled: true,
          center: message.center,
          sceneRadius: message.radius,
          wallZ: message.wallZ,
          clusterCentroids: centroids,
          clusterExtents: extents
        });
        get().resetView();
      }
    };
    const request: LayoutRequest = {
      type: "layout",
      mode: get().layoutMode,
      count: report.files.length,
      edges: Int32Array.from(report.graph.imports.flat()),
      renderEdges: Int32Array.from(report.graph.renders.flat()),
      roleCode: Uint8Array.from(derived.primaryRole, (role) => ROLE_CODE[role as keyof typeof ROLE_CODE] ?? 0),
      clusterOf: derived.clusterOf,
      clusterCount: derived.clusterNames.length,
      radius: derived.radius,
      externalEdges: Int32Array.from(report.graph.external.flat()),
      packageCount: report.packages.length,
      packageParent: derived.packageParent,
      cycles: report.graph.cycles
    };
    worker.postMessage(request);
  },

  setLoadError: (message) => set({ loadError: message }),

  select: (id) => {
    const { derived } = get();
    if (id === null || !derived) {
      set({ selected: null, selectedPackage: null, selectedCluster: null, focus: null });
      return;
    }
    const files = new Set<number>([id, ...derived.outgoing[id], ...derived.incoming[id], ...derived.rendersOut[id], ...derived.rendersIn[id]]);
    const packages = new Set<number>(derived.packagesOf[id]);
    set({ selected: id, selectedPackage: null, selectedCluster: null, focus: { files, packages } });
  },

  selectPackage: (id) => {
    const { derived } = get();
    if (id === null || !derived) {
      set({ selected: null, selectedPackage: null, selectedCluster: null, focus: null });
      return;
    }
    // Light the whole transitive dependency subtree plus direct dependents.
    const packages = new Set<number>([id]);
    const queue = [id];
    while (queue.length > 0) {
      const pkg = queue.pop()!;
      for (const dep of derived.packageDepsOut[pkg]) {
        if (!packages.has(dep)) {
          packages.add(dep);
          queue.push(dep);
        }
      }
    }
    for (const dependent of derived.packageDepsIn[id]) packages.add(dependent);
    set({
      selected: null,
      selectedPackage: id,
      selectedCluster: null,
      focus: { files: new Set(derived.usersOfPackage[id]), packages }
    });
  },

  setViewMode: (mode) => set({ viewMode: mode, expandedCluster: null, selectedCluster: null, hoveredCluster: null }),

  selectCluster: (id) => set({ selectedCluster: id, selected: null, selectedPackage: null, focus: null }),

  hoverCluster: (id) => {
    if (get().hoveredCluster !== id) set({ hoveredCluster: id });
  },

  expandCluster: (id) => {
    set({ expandedCluster: id, selectedCluster: null, hoveredCluster: null, selected: null, selectedPackage: null, focus: null });
    if (id !== null) get().flyToCluster(id);
    else if (get().viewMode === "map") get().resetView();
  },

  flyToCluster: (id) => {
    const { clusterCentroids, clusterExtents, center } = get();
    if (!clusterCentroids || !clusterExtents) return;
    const node: [number, number, number] = [clusterCentroids[id * 3], clusterCentroids[id * 3 + 1], clusterCentroids[id * 3 + 2]];
    const away = normalize([node[0] - center[0], node[1] - center[1] + 6, 40]);
    const distance = clusterExtents[id] * 2.4 + 24;
    set({
      cameraGoal: {
        position: [node[0] + away[0] * distance, node[1] + away[1] * distance, node[2] + away[2] * distance],
        target: node,
        key: ++goalKey
      }
    });
  },

  hover: (id) => {
    if (get().hovered !== id) set({ hovered: id, hoveredPackage: id === null ? get().hoveredPackage : null });
  },
  hoverPackage: (id) => {
    if (get().hoveredPackage !== id) set({ hoveredPackage: id, hovered: id === null ? get().hovered : null });
  },

  setLens: (lens) => set({ lens }),
  toggleRole: (role) => {
    const hiddenRoles = new Set(get().hiddenRoles);
    if (hiddenRoles.has(role)) hiddenRoles.delete(role);
    else hiddenRoles.add(role);
    set({ hiddenRoles });
  },
  setShowEdges: (value) => set({ showEdges: value }),
  setShowExternals: (value) => set({ showExternals: value }),
  setShowLabels: (value) => set({ showLabels: value }),
  setCameraMode: (mode) => set({ cameraMode: mode, flyLocked: mode === "fly" ? get().flyLocked : false }),
  setFlyLocked: (locked) => set({ flyLocked: locked }),
  setSearchOpen: (open) => set({ searchOpen: open }),
  setHelpOpen: (open) => set({ helpOpen: open }),
  showToast: (message, action) => set({ toast: { message, action, key: ++toastKey } }),
  clearToast: () => set({ toast: null }),

  flyToFile: (id) => {
    const { positions, center, derived } = get();
    if (!positions || !derived) return;
    const node: [number, number, number] = [positions[id * 3], positions[id * 3 + 1], positions[id * 3 + 2]];
    const away = normalize([node[0] - center[0], node[1] - center[1] + 4, node[2] - center[2] + 10]);
    const distance = 22 + Math.min(42, (derived.fanIn[id] + derived.fanOut[id]) * 1.4);
    set({
      cameraGoal: {
        position: [node[0] + away[0] * distance, node[1] + away[1] * distance, node[2] + away[2] * distance],
        target: node,
        key: ++goalKey
      }
    });
  },

  flyToPackage: (id) => {
    const { packagePositions } = get();
    if (!packagePositions) return;
    const node: [number, number, number] = [packagePositions[id * 3], packagePositions[id * 3 + 1], packagePositions[id * 3 + 2]];
    set({
      cameraGoal: {
        position: [node[0], node[1] + 6, node[2] - 26],
        target: node,
        key: ++goalKey
      }
    });
  },

  setGoal: (position, target) => set({ cameraGoal: { position, target, key: ++goalKey } }),

  resetView: () => {
    const { center, sceneRadius, layoutMode } = get();
    // Terrain reads best from a raised holotable angle; the flat modes
    // slightly elevated, mostly front-on so the plane reads as a plane.
    const away =
      layoutMode === "terrain"
        ? normalize([0.08, 0.95, 1])
        : layoutMode === "radar" || layoutMode === "react"
          ? normalize([0.04, 0.12, 1])
          : normalize([0.12, 0.34, 1]);
    const distance = sceneRadius * (layoutMode === "terrain" ? 1.8 : layoutMode === "react" ? 1.5 : 2.1) + 24;
    set({
      cameraGoal: {
        position: [center[0] + away[0] * distance, center[1] + away[1] * distance, center[2] + away[2] * distance],
        target: center,
        key: ++goalKey
      },
      toast: null
    });
  },

  clearCameraGoal: () => set({ cameraGoal: null })
}));

function normalize(vector: [number, number, number]): [number, number, number] {
  const length = Math.hypot(...vector) || 1;
  return [vector[0] / length, vector[1] / length, vector[2] / length];
}

function clusterGeometry(positions: Float32Array, clusterMembers: number[][]): { centroids: Float32Array; extents: Float32Array } {
  const centroids = new Float32Array(clusterMembers.length * 3);
  const extents = new Float32Array(clusterMembers.length);
  clusterMembers.forEach((members, cluster) => {
    if (members.length === 0) return;
    let x = 0;
    let y = 0;
    let z = 0;
    for (const id of members) {
      x += positions[id * 3];
      y += positions[id * 3 + 1];
      z += positions[id * 3 + 2];
    }
    x /= members.length;
    y /= members.length;
    z /= members.length;
    centroids[cluster * 3] = x;
    centroids[cluster * 3 + 1] = y;
    centroids[cluster * 3 + 2] = z;
    let extent = 6;
    for (const id of members) {
      extent = Math.max(extent, Math.hypot(positions[id * 3] - x, positions[id * 3 + 1] - y, positions[id * 3 + 2] - z));
    }
    extents[cluster] = extent;
  });
  return { centroids, extents };
}
