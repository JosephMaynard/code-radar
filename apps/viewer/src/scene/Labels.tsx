import { Billboard, Html } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { useRadar } from "../state/store";

const MAX_NEIGHBOR_LABELS = 18;

/** DOM labels (system fonts, no network) for clusters, hover, and the focused neighborhood. */
export function Labels() {
  const report = useRadar((s) => s.report)!;
  const derived = useRadar((s) => s.derived)!;
  const positions = useRadar((s) => s.positions);
  const packagePositions = useRadar((s) => s.packagePositions);
  const layoutSettled = useRadar((s) => s.layoutSettled);
  const showLabels = useRadar((s) => s.showLabels);
  const hovered = useRadar((s) => s.hovered);
  const hoveredPackage = useRadar((s) => s.hoveredPackage);
  const selected = useRadar((s) => s.selected);
  const selectedPackage = useRadar((s) => s.selectedPackage);
  const focus = useRadar((s) => s.focus);
  const showExternals = useRadar((s) => s.showExternals);
  const layoutMode = useRadar((s) => s.layoutMode);

  const expandedCluster = useRadar((s) => s.expandedCluster);
  const clusterCentroids = useMemo(() => {
    if (!layoutSettled || !positions) return [];
    const sums = derived.clusterNames.map(() => [0, 0, 0, 0]);
    for (let id = 0; id < report.files.length; id += 1) {
      const cluster = derived.clusterOf[id];
      sums[cluster][0] += positions[id * 3];
      sums[cluster][1] += positions[id * 3 + 1];
      sums[cluster][2] += positions[id * 3 + 2];
      sums[cluster][3] += 1;
    }
    return derived.clusterNames.map((name, index) => {
      const [x, y, z, n] = sums[index];
      return { name, count: n, position: n > 0 ? ([x / n, y / n + 7, z / n] as const) : null };
    });
  }, [layoutSettled, positions, derived, report]);

  const neighborIds = useMemo(() => {
    if (selected === null || !focus) return [];
    return [...focus.files].filter((id) => id !== selected).slice(0, MAX_NEIGHBOR_LABELS);
  }, [selected, focus]);

  const topPackages = useMemo(
    () =>
      derived.usersOfPackage
        .map((users, id) => ({ id, users: users.length }))
        .filter((entry) => entry.users > 0)
        .sort((a, b) => b.users - a.users)
        .slice(0, 12)
        .map((entry) => entry.id),
    [derived]
  );

  // The React tree is unreadable without names: label every component in
  // the render tree plus the store/hook gutters (importance-capped).
  const reactLabelIds = useMemo(() => {
    if (layoutMode !== "react") return [];
    return report.files
      .map((_, id) => ({
        id,
        weight:
          derived.rendersIn[id].length + derived.rendersOut[id].length ||
          (derived.primaryRole[id] === "store" || derived.primaryRole[id] === "hook" ? 0.5 : 0)
      }))
      .filter((entry) => entry.weight > 0)
      .sort((a, b) => b.weight - a.weight)
      .slice(0, 60)
      .map((entry) => entry.id);
  }, [layoutMode, report, derived]);

  // With a package selected, its dependency subtree gets names so the
  // tree can actually be read.
  const packageNeighborIds = useMemo(() => {
    if (selectedPackage === null || !focus) return [];
    return [...focus.packages].filter((id) => id !== selectedPackage).slice(0, MAX_NEIGHBOR_LABELS);
  }, [selectedPackage, focus]);

  if (!positions) return null;
  const fileAt = (id: number): [number, number, number] => [
    positions[id * 3],
    positions[id * 3 + 1] + derived.radius[id] + 1.6,
    positions[id * 3 + 2]
  ];

  return (
    <group>
      {showLabels &&
        layoutMode === "react" &&
        reactLabelIds.map(
          (id) =>
            id !== hovered &&
            id !== selected && (
              <Html
                key={`react-${id}`}
                // Staggered heights so a row of siblings doesn't collide.
                position={[positions[id * 3], positions[id * 3 + 1] + derived.radius[id] + 1.6 + (id % 2) * 3.4, positions[id * 3 + 2]]}
                center
                zIndexRange={[12, 0]}
                style={{ pointerEvents: "none" }}
              >
                <div className="nodeLabel dimLabel">{basename(report.files[id].path)}</div>
              </Html>
            )
        )}
      {showLabels &&
        layoutMode !== "react" &&
        expandedCluster === null &&
        clusterCentroids.map(
          (cluster) =>
            cluster.position && (
              <Html key={cluster.name} position={cluster.position as unknown as THREE.Vector3} center zIndexRange={[10, 0]} style={{ pointerEvents: "none" }}>
                <div className="clusterLabel">
                  {cluster.name}
                  <span>{cluster.count}</span>
                </div>
              </Html>
            )
        )}
      {hovered !== null && hovered !== selected && (
        <Html position={fileAt(hovered)} center zIndexRange={[30, 0]} style={{ pointerEvents: "none" }}>
          <div className="nodeLabel hoverLabel">{basename(report.files[hovered].path)}</div>
        </Html>
      )}
      {selected !== null && (
        <Html position={fileAt(selected)} center zIndexRange={[40, 0]} style={{ pointerEvents: "none" }}>
          <div className="nodeLabel selectedLabel">{basename(report.files[selected].path)}</div>
        </Html>
      )}
      {showLabels &&
        selected !== null &&
        neighborIds.map((id) => (
          <Html key={id} position={fileAt(id)} center zIndexRange={[20, 0]} style={{ pointerEvents: "none" }}>
            <div className="nodeLabel neighborLabel">{basename(report.files[id].path)}</div>
          </Html>
        ))}
      {showLabels &&
        showExternals &&
        packagePositions &&
        selectedPackage !== null &&
        packageNeighborIds.map((id) => (
          <Html
            key={`pkgnb-${id}`}
            position={[packagePositions[id * 3], packagePositions[id * 3 + 1] + 2.4, packagePositions[id * 3 + 2]]}
            center
            zIndexRange={[20, 0]}
            style={{ pointerEvents: "none" }}
          >
            <div className="nodeLabel packageLabel neighborLabel">{report.packages[id].name}</div>
          </Html>
        ))}
      {showLabels &&
        showExternals &&
        packagePositions &&
        selectedPackage === null &&
        topPackages.map(
          (id) =>
            id !== hoveredPackage &&
            id !== selectedPackage && (
              <Html
                key={`pkg-${id}`}
                position={[packagePositions[id * 3], packagePositions[id * 3 + 1] + 2.6, packagePositions[id * 3 + 2]]}
                center
                distanceFactor={110}
                zIndexRange={[15, 0]}
                style={{ pointerEvents: "none" }}
              >
                <div className="nodeLabel packageLabel dimLabel">{report.packages[id].name}</div>
              </Html>
            )
        )}
      {showExternals && packagePositions && hoveredPackage !== null && hoveredPackage !== selectedPackage && (
        <Html
          position={[packagePositions[hoveredPackage * 3], packagePositions[hoveredPackage * 3 + 1] + 3, packagePositions[hoveredPackage * 3 + 2]]}
          center
          zIndexRange={[30, 0]}
          style={{ pointerEvents: "none" }}
        >
          <div className="nodeLabel packageLabel">{report.packages[hoveredPackage].name}</div>
        </Html>
      )}
      {showExternals && packagePositions && selectedPackage !== null && (
        <Html
          position={[packagePositions[selectedPackage * 3], packagePositions[selectedPackage * 3 + 1] + 3, packagePositions[selectedPackage * 3 + 2]]}
          center
          zIndexRange={[40, 0]}
          style={{ pointerEvents: "none" }}
        >
          <div className="nodeLabel selectedLabel packageLabel">{report.packages[selectedPackage].name}</div>
        </Html>
      )}
      {selected !== null && <SelectionHalo id={selected} />}
    </group>
  );
}

/** A slowly pulsing ring billboarded around the selected node. */
function SelectionHalo({ id }: { id: number }) {
  const positions = useRadar((s) => s.positions);
  const derived = useRadar((s) => s.derived)!;
  const ring = useRef<THREE.Mesh>(null);

  useFrame((state) => {
    if (!ring.current) return;
    const pulse = 1 + Math.sin(state.clock.elapsedTime * 2.4) * 0.12;
    ring.current.scale.setScalar(derived.radius[id] * 2.1 * pulse);
  });

  if (!positions) return null;
  return (
    <Billboard position={[positions[id * 3], positions[id * 3 + 1], positions[id * 3 + 2]]}>
      <mesh ref={ring} raycast={() => undefined}>
        <ringGeometry args={[0.86, 1, 48]} />
        <meshBasicMaterial color="#9fdcff" transparent opacity={0.85} blending={THREE.AdditiveBlending} depthWrite={false} side={THREE.DoubleSide} toneMapped={false} />
      </mesh>
    </Billboard>
  );
}

function basename(filePath: string): string {
  return filePath.split("/").pop() ?? filePath;
}
