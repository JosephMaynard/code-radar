import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useRadar } from "../state/store";
import { fileColorHex } from "./colors";

export function FileNodes() {
  const report = useRadar((s) => s.report)!;
  const derived = useRadar((s) => s.derived)!;
  const positions = useRadar((s) => s.positions);
  const lens = useRadar((s) => s.lens);
  const focus = useRadar((s) => s.focus);
  const selected = useRadar((s) => s.selected);
  const hovered = useRadar((s) => s.hovered);
  const hiddenRoles = useRadar((s) => s.hiddenRoles);
  const expandedCluster = useRadar((s) => s.expandedCluster);
  const select = useRadar((s) => s.select);
  const hover = useRadar((s) => s.hover);
  const flyToFile = useRadar((s) => s.flyToFile);

  const count = report.files.length;
  const mesh = useRef<THREE.InstancedMesh>(null);
  const colored = useRef(false);

  useEffect(() => {
    const instanced = mesh.current;
    if (!instanced || !positions) return;
    const dummy = new THREE.Object3D();
    for (let id = 0; id < count; id += 1) {
      dummy.position.set(positions[id * 3], positions[id * 3 + 1], positions[id * 3 + 2]);
      const hidden =
        hiddenRoles.has(derived.primaryRole[id]) || (expandedCluster !== null && derived.clusterOf[id] !== expandedCluster);
      dummy.scale.setScalar(hidden ? 0.0001 : derived.radius[id]);
      dummy.updateMatrix();
      instanced.setMatrixAt(id, dummy.matrix);
    }
    instanced.instanceMatrix.needsUpdate = true;
    instanced.computeBoundingSphere();
  }, [positions, hiddenRoles, expandedCluster, derived, count]);

  const colorContext = useMemo(
    () => ({ report, derived, lens, focus, selected, hovered }),
    [report, derived, lens, focus, selected, hovered]
  );

  useEffect(() => {
    const instanced = mesh.current;
    if (!instanced) return;
    const color = new THREE.Color();
    for (let id = 0; id < count; id += 1) {
      instanced.setColorAt(id, color.set(fileColorHex(id, colorContext)));
    }
    if (instanced.instanceColor) instanced.instanceColor.needsUpdate = true;
    if (!colored.current) {
      colored.current = true;
      (instanced.material as THREE.Material).needsUpdate = true;
    }
  }, [colorContext, count]);

  useEffect(() => {
    document.body.style.cursor = hovered !== null ? "pointer" : "auto";
    return () => {
      document.body.style.cursor = "auto";
    };
  }, [hovered]);

  return (
    <instancedMesh
      ref={mesh}
      args={[undefined as unknown as THREE.BufferGeometry, undefined as unknown as THREE.Material, count]}
      onPointerMove={(event) => {
        event.stopPropagation();
        hover(event.instanceId ?? null);
      }}
      onPointerOut={() => hover(null)}
      onClick={(event) => {
        if (event.delta > 5) return;
        event.stopPropagation();
        select(event.instanceId ?? null);
      }}
      onDoubleClick={(event) => {
        event.stopPropagation();
        if (event.instanceId !== undefined) flyToFile(event.instanceId);
      }}
    >
      <icosahedronGeometry args={[1, 2]} />
      <meshStandardMaterial roughness={0.42} metalness={0.12} />
    </instancedMesh>
  );
}
