import { useMemo } from "react";
import * as THREE from "three";
import {
  ATTENTION,
  CATEGORICAL,
  EDGE_BASE,
  EDGE_PULSE,
  EXTERNAL_EDGE_BASE,
  EXTERNAL_EDGE_PULSE,
  RENDER_EDGE_BASE,
  RENDER_EDGE_PULSE
} from "../palette";
import { useRadar } from "../state/store";
import { EdgeLines } from "./EdgeLines";

/** Computes per-edge alpha/color from lens + focus state and renders the three edge sets. */
export function Edges() {
  const report = useRadar((s) => s.report)!;
  const derived = useRadar((s) => s.derived)!;
  const positions = useRadar((s) => s.positions);
  const packagePositions = useRadar((s) => s.packagePositions);
  const lens = useRadar((s) => s.lens);
  const focus = useRadar((s) => s.focus);
  const selected = useRadar((s) => s.selected);
  const hovered = useRadar((s) => s.hovered);
  const layoutMode = useRadar((s) => s.layoutMode);
  const selectedPackage = useRadar((s) => s.selectedPackage);
  const hiddenRoles = useRadar((s) => s.hiddenRoles);
  const showEdges = useRadar((s) => s.showEdges);
  const showExternals = useRadar((s) => s.showExternals);
  const layoutSettled = useRadar((s) => s.layoutSettled);

  const importPairs = useMemo(() => Int32Array.from(report.graph.imports.flat()), [report]);
  const renderPairs = useMemo(() => Int32Array.from(report.graph.renders.flat()), [report]);
  const externalPairs = useMemo(() => Int32Array.from(report.graph.external.flat()), [report]);
  const packageDepPairs = useMemo(() => Int32Array.from((report.graph.packageDeps ?? []).flat()), [report]);

  // Rebuilding ribbon buffers for tens of thousands of edges on every
  // settle tick janks the main thread; huge edge sets appear once settled.
  const liveDuringSettle = (pairs: Int32Array) => (layoutSettled || pairs.length / 2 < 20000 ? positions : null);

  const expandedCluster = useRadar((s) => s.expandedCluster);
  const fileVisible = useMemo(
    () =>
      report.files.map(
        (_, id) =>
          !hiddenRoles.has(derived.primaryRole[id]) && (expandedCluster === null || derived.clusterOf[id] === expandedCluster)
      ),
    [report, derived, hiddenRoles, expandedCluster]
  );

  const imports = useMemo(() => {
    const count = importPairs.length / 2;
    const alphas = new Float32Array(count);
    const colors = new Float32Array(count * 3);
    const base = new THREE.Color(EDGE_BASE);
    const bright = new THREE.Color(EDGE_PULSE);
    const cycleColor = new THREE.Color(ATTENTION);
    const color = new THREE.Color();
    // On the map layouts, edges are an overlay, not the scenery: they
    // whisper until a file is hovered or selected. In React mode the
    // render tree carries the story, but store/hook wiring keeps its
    // role color so "how does storage connect" reads at rest.
    const restingAlpha = layoutMode === "terrain" ? 0.09 : layoutMode === "react" ? 0.05 : layoutMode === "radar" ? 0.3 : 0.5;
    const storeColor = new THREE.Color(CATEGORICAL.store!).multiplyScalar(0.55);
    const hookColor = new THREE.Color(CATEGORICAL.hook!).multiplyScalar(0.55);
    for (let i = 0; i < count; i += 1) {
      const from = importPairs[i * 2];
      const to = importPairs[i * 2 + 1];
      let alpha = restingAlpha;
      color.copy(base);
      if (layoutMode === "react") {
        if (derived.primaryRole[to] === "store" || derived.primaryRole[from] === "store") {
          alpha = 0.55;
          color.copy(storeColor);
        } else if (derived.primaryRole[to] === "hook") {
          alpha = 0.4;
          color.copy(hookColor);
        }
      }
      if (lens === "cycles") {
        if (derived.cycleEdgeIndices.has(i)) {
          alpha = 0.95;
          color.copy(cycleColor);
        } else {
          alpha = 0.05;
        }
      } else if (lens === "react") {
        alpha = 0.08;
      }
      if (selected !== null) {
        if (from === selected || to === selected) {
          alpha = 1;
          if (lens !== "cycles" || !derived.cycleEdgeIndices.has(i)) color.copy(bright).multiplyScalar(0.55);
        } else {
          alpha = 0.04;
        }
      } else if (selectedPackage !== null) {
        alpha = 0.04;
      } else if (focus) {
        alpha = focus.files.has(from) && focus.files.has(to) ? alpha : 0.04;
      } else if (hovered !== null && (from === hovered || to === hovered)) {
        alpha = 0.9;
        color.copy(bright).multiplyScalar(0.5);
      }
      if (!fileVisible[from] || !fileVisible[to]) alpha = 0;
      alphas[i] = alpha;
      colors[i * 3] = color.r;
      colors[i * 3 + 1] = color.g;
      colors[i * 3 + 2] = color.b;
    }
    return { alphas, colors };
  }, [importPairs, derived, lens, focus, selected, selectedPackage, hovered, layoutMode, fileVisible]);

  const renders = useMemo(() => {
    const count = renderPairs.length / 2;
    const alphas = new Float32Array(count);
    const colors = new Float32Array(count * 3);
    const base = new THREE.Color(RENDER_EDGE_BASE);
    for (let i = 0; i < count; i += 1) {
      const from = renderPairs[i * 2];
      const to = renderPairs[i * 2 + 1];
      let alpha = 0;
      if (lens === "react" || layoutMode === "react") alpha = 0.85;
      if (selected !== null) alpha = from === selected || to === selected ? 1 : lens === "react" ? 0.06 : 0;
      if (!fileVisible[from] || !fileVisible[to]) alpha = 0;
      alphas[i] = alpha;
      colors[i * 3] = base.r;
      colors[i * 3 + 1] = base.g;
      colors[i * 3 + 2] = base.b;
    }
    return { alphas, colors };
  }, [renderPairs, lens, layoutMode, selected, fileVisible]);

  const external = useMemo(() => {
    const count = externalPairs.length / 2;
    const alphas = new Float32Array(count);
    const colors = new Float32Array(count * 3);
    const base = new THREE.Color(EXTERNAL_EDGE_BASE);
    // Package edges rest near-invisible on the map layouts; selection is
    // what draws them out.
    const restingAlpha = layoutMode === "terrain" || layoutMode === "react" ? 0.03 : 0.16;
    for (let i = 0; i < count; i += 1) {
      const file = externalPairs[i * 2];
      const pkg = externalPairs[i * 2 + 1];
      let alpha = restingAlpha;
      if (selected !== null) alpha = file === selected ? 0.95 : 0.03;
      else if (selectedPackage !== null) alpha = pkg === selectedPackage ? 0.95 : 0.03;
      else if (focus) alpha = focus.files.has(file) && focus.packages.has(pkg) ? 0.95 : 0.03;
      if (!fileVisible[file]) alpha = 0;
      alphas[i] = alpha;
      colors[i * 3] = base.r;
      colors[i * 3 + 1] = base.g;
      colors[i * 3 + 2] = base.b;
    }
    return { alphas, colors };
  }, [externalPairs, focus, selected, selectedPackage, layoutMode, fileVisible]);

  const packageDeps = useMemo(() => {
    const count = packageDepPairs.length / 2;
    const alphas = new Float32Array(count);
    const colors = new Float32Array(count * 3);
    const base = new THREE.Color(EXTERNAL_EDGE_BASE);
    const bright = new THREE.Color(EXTERNAL_EDGE_PULSE);
    const color = new THREE.Color();
    // The tree stays faintly visible so the shelf reads as a tree; dense
    // dependency forests calm down so they don't out-glow the project.
    const restingAlpha = layoutMode === "react" ? 0.06 : count > 600 ? 0.1 : 0.2;
    for (let i = 0; i < count; i += 1) {
      const from = packageDepPairs[i * 2];
      const to = packageDepPairs[i * 2 + 1];
      let alpha = restingAlpha;
      color.copy(base);
      if (selectedPackage !== null) {
        if (focus && focus.packages.has(from) && focus.packages.has(to)) {
          alpha = 0.95;
          color.copy(bright).multiplyScalar(0.5);
        } else {
          alpha = 0.02;
        }
      } else if (selected !== null || focus) {
        alpha = 0.03;
      }
      alphas[i] = alpha;
      colors[i * 3] = color.r;
      colors[i * 3 + 1] = color.g;
      colors[i * 3 + 2] = color.b;
    }
    return { alphas, colors };
  }, [packageDepPairs, focus, selected, selectedPackage, layoutMode]);

  return (
    <>
      <EdgeLines
        edges={importPairs}
        sourcePositions={liveDuringSettle(importPairs)}
        targetPositions={liveDuringSettle(importPairs)}
        alphas={imports.alphas}
        colors={imports.colors}
        pulseColor={EDGE_PULSE}
        lineWidth={2.6}
        visible={showEdges}
      />
      <EdgeLines
        edges={renderPairs}
        sourcePositions={liveDuringSettle(renderPairs)}
        targetPositions={liveDuringSettle(renderPairs)}
        alphas={renders.alphas}
        colors={renders.colors}
        pulseColor={RENDER_EDGE_PULSE}
        speed={0.3}
        lineWidth={3}
        visible={showEdges}
      />
      <EdgeLines
        edges={externalPairs}
        sourcePositions={liveDuringSettle(externalPairs)}
        targetPositions={packagePositions}
        alphas={external.alphas}
        colors={external.colors}
        pulseColor={EXTERNAL_EDGE_PULSE}
        speed={0.16}
        lineWidth={2}
        visible={showExternals}
      />
      <EdgeLines
        edges={packageDepPairs}
        sourcePositions={packagePositions}
        targetPositions={packagePositions}
        alphas={packageDeps.alphas}
        colors={packageDeps.colors}
        pulseColor={EXTERNAL_EDGE_PULSE}
        speed={0.12}
        lineWidth={1.8}
        visible={showExternals}
      />
    </>
  );
}
