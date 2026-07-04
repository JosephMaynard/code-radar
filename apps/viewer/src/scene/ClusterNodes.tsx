import { Html } from "@react-three/drei";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { DIM_MIX, EDGE_BASE, EDGE_PULSE, SURFACE, mixHex, roleColor } from "../palette";
import { useRadar } from "../state/store";
import { EdgeLines } from "./EdgeLines";

const MAX_MAP_LABELS = 26;

/**
 * The module map: one node per cluster (folder-group), sized by file
 * count and colored by its dominant role, connected by cables whose
 * opacity carries the volume of imports between modules. Double-click
 * drills into a module's files.
 */
/** Last two path segments are usually enough to identify a module on the map. */
function shortName(name: string): string {
  const segments = name.split("/");
  return segments.length > 2 ? `…/${segments.slice(-2).join("/")}` : name;
}

export function ClusterNodes() {
  const derived = useRadar((s) => s.derived)!;
  const centroids = useRadar((s) => s.clusterCentroids);
  const hoveredCluster = useRadar((s) => s.hoveredCluster);
  const selectedCluster = useRadar((s) => s.selectedCluster);
  const showLabels = useRadar((s) => s.showLabels);
  const showEdges = useRadar((s) => s.showEdges);
  const selectCluster = useRadar((s) => s.selectCluster);
  const hoverCluster = useRadar((s) => s.hoverCluster);
  const expandCluster = useRadar((s) => s.expandCluster);

  const sceneRadius = useRadar((s) => s.sceneRadius);
  const count = derived.clusterNames.length;
  const mesh = useRef<THREE.InstancedMesh>(null);
  const colored = useRef(false);

  const sizes = useMemo(() => {
    const scale = Math.max(1, sceneRadius / 230);
    return derived.clusterMembers.map((members) => Math.min(15, 2.4 + Math.log2(members.length + 1) * 1.5) * scale);
  }, [derived, sceneRadius]);

  useEffect(() => {
    const instanced = mesh.current;
    if (!instanced || !centroids) return;
    const dummy = new THREE.Object3D();
    for (let id = 0; id < count; id += 1) {
      dummy.position.set(centroids[id * 3], centroids[id * 3 + 1], centroids[id * 3 + 2]);
      dummy.scale.setScalar(sizes[id]);
      dummy.updateMatrix();
      instanced.setMatrixAt(id, dummy.matrix);
    }
    instanced.instanceMatrix.needsUpdate = true;
    instanced.computeBoundingSphere();
  }, [centroids, sizes, count]);

  useEffect(() => {
    const instanced = mesh.current;
    if (!instanced) return;
    const color = new THREE.Color();
    for (let id = 0; id < count; id += 1) {
      let hex = roleColor(derived.clusterDominantRole[id]);
      if (selectedCluster !== null && selectedCluster !== id) hex = mixHex(hex, SURFACE, DIM_MIX * 0.7);
      if (selectedCluster === id) hex = mixHex(hex, "#ffffff", 0.4);
      else if (hoveredCluster === id) hex = mixHex(hex, "#ffffff", 0.25);
      instanced.setColorAt(id, color.set(hex));
    }
    if (instanced.instanceColor) instanced.instanceColor.needsUpdate = true;
    if (!colored.current) {
      colored.current = true;
      (instanced.material as THREE.Material).needsUpdate = true;
    }
  }, [derived, hoveredCluster, selectedCluster, count]);

  const edgePairs = useMemo(() => Int32Array.from(derived.clusterEdges.flatMap(([from, to]) => [from, to])), [derived]);
  const edgeStyle = useMemo(() => {
    const edgeCount = derived.clusterEdges.length;
    const alphas = new Float32Array(edgeCount);
    const colors = new Float32Array(edgeCount * 3);
    const base = new THREE.Color(EDGE_BASE);
    const max = derived.clusterEdges[0]?.[2] ?? 1;
    derived.clusterEdges.forEach(([from, to, volume], i) => {
      let alpha = 0.3 + 0.65 * Math.sqrt(volume / max);
      if (selectedCluster !== null && from !== selectedCluster && to !== selectedCluster) alpha = 0.06;
      alphas[i] = alpha;
      colors[i * 3] = base.r;
      colors[i * 3 + 1] = base.g;
      colors[i * 3 + 2] = base.b;
    });
    return { alphas, colors };
  }, [derived, selectedCluster]);

  const labelIds = useMemo(() => {
    const order = derived.clusterMembers.map((members, id) => ({ id, size: members.length })).sort((a, b) => b.size - a.size);
    return new Set(order.slice(0, MAX_MAP_LABELS).map((entry) => entry.id));
  }, [derived]);

  useEffect(() => {
    document.body.style.cursor = hoveredCluster !== null ? "pointer" : "auto";
    return () => {
      document.body.style.cursor = "auto";
    };
  }, [hoveredCluster]);

  if (!centroids) return null;
  return (
    <group>
      <instancedMesh
        ref={mesh}
        args={[undefined as unknown as THREE.BufferGeometry, undefined as unknown as THREE.Material, count]}
        onPointerMove={(event) => {
          event.stopPropagation();
          hoverCluster(event.instanceId ?? null);
        }}
        onPointerOut={() => hoverCluster(null)}
        onClick={(event) => {
          if (event.delta > 5) return;
          event.stopPropagation();
          selectCluster(event.instanceId ?? null);
        }}
        onDoubleClick={(event) => {
          event.stopPropagation();
          if (event.instanceId !== undefined) expandCluster(event.instanceId);
        }}
      >
        <icosahedronGeometry args={[1, 3]} />
        <meshStandardMaterial roughness={0.35} metalness={0.2} />
      </instancedMesh>

      <EdgeLines
        edges={edgePairs}
        sourcePositions={centroids}
        targetPositions={centroids}
        alphas={edgeStyle.alphas}
        colors={edgeStyle.colors}
        pulseColor={EDGE_PULSE}
        speed={0.12}
        lineWidth={4}
        visible={showEdges}
      />

      {showLabels &&
        derived.clusterNames.map(
          (name, id) =>
            labelIds.has(id) && (
              <Html
                key={name}
                position={[centroids[id * 3], centroids[id * 3 + 1] + sizes[id] + 2.4, centroids[id * 3 + 2]]}
                center
                zIndexRange={[12, 0]}
                style={{ pointerEvents: "none" }}
              >
                <div className={selectedCluster === id || hoveredCluster === id ? "clusterLabel mapLabel strong" : "clusterLabel mapLabel"}>
                  {shortName(name)}
                  <span>{derived.clusterMembers[id].length}</span>
                </div>
              </Html>
            )
        )}
    </group>
  );
}
