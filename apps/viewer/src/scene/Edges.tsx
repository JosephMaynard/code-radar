import { useMemo } from "react";
import * as THREE from "three";
import {
  ATTENTION,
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
  const selectedPackage = useRadar((s) => s.selectedPackage);
  const hiddenRoles = useRadar((s) => s.hiddenRoles);
  const showEdges = useRadar((s) => s.showEdges);
  const showExternals = useRadar((s) => s.showExternals);
  const layoutSettled = useRadar((s) => s.layoutSettled);

  const importPairs = useMemo(() => Int32Array.from(report.graph.imports.flat()), [report]);
  const renderPairs = useMemo(() => Int32Array.from(report.graph.renders.flat()), [report]);
  const externalPairs = useMemo(() => Int32Array.from(report.graph.external.flat()), [report]);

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
    for (let i = 0; i < count; i += 1) {
      const from = importPairs[i * 2];
      const to = importPairs[i * 2 + 1];
      let alpha = 0.5;
      color.copy(base);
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
      }
      if (!fileVisible[from] || !fileVisible[to]) alpha = 0;
      alphas[i] = alpha;
      colors[i * 3] = color.r;
      colors[i * 3 + 1] = color.g;
      colors[i * 3 + 2] = color.b;
    }
    return { alphas, colors };
  }, [importPairs, derived, lens, focus, selected, selectedPackage, fileVisible]);

  const renders = useMemo(() => {
    const count = renderPairs.length / 2;
    const alphas = new Float32Array(count);
    const colors = new Float32Array(count * 3);
    const base = new THREE.Color(RENDER_EDGE_BASE);
    for (let i = 0; i < count; i += 1) {
      const from = renderPairs[i * 2];
      const to = renderPairs[i * 2 + 1];
      let alpha = 0;
      if (lens === "react") alpha = 0.85;
      if (selected !== null) alpha = from === selected || to === selected ? 1 : lens === "react" ? 0.06 : 0;
      if (!fileVisible[from] || !fileVisible[to]) alpha = 0;
      alphas[i] = alpha;
      colors[i * 3] = base.r;
      colors[i * 3 + 1] = base.g;
      colors[i * 3 + 2] = base.b;
    }
    return { alphas, colors };
  }, [renderPairs, lens, selected, fileVisible]);

  const external = useMemo(() => {
    const count = externalPairs.length / 2;
    const alphas = new Float32Array(count);
    const colors = new Float32Array(count * 3);
    const base = new THREE.Color(EXTERNAL_EDGE_BASE);
    for (let i = 0; i < count; i += 1) {
      const file = externalPairs[i * 2];
      const pkg = externalPairs[i * 2 + 1];
      let alpha = 0.16;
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
  }, [externalPairs, focus, selected, selectedPackage, fileVisible]);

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
    </>
  );
}
