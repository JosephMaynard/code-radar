import { useEffect, useRef } from "react";
import * as THREE from "three";
import { DIM_MIX, PACKAGE_COLOR, SURFACE, mixHex } from "../palette";
import { useRadar } from "../state/store";

export function PackageNodes() {
  const report = useRadar((s) => s.report)!;
  const derived = useRadar((s) => s.derived)!;
  const packagePositions = useRadar((s) => s.packagePositions);
  const focus = useRadar((s) => s.focus);
  const selectedPackage = useRadar((s) => s.selectedPackage);
  const hoveredPackage = useRadar((s) => s.hoveredPackage);
  const showExternals = useRadar((s) => s.showExternals);
  const selectPackage = useRadar((s) => s.selectPackage);
  const hoverPackage = useRadar((s) => s.hoverPackage);
  const flyToPackage = useRadar((s) => s.flyToPackage);

  const count = report.packages.length;
  const mesh = useRef<THREE.InstancedMesh>(null);
  const colored = useRef(false);

  useEffect(() => {
    const instanced = mesh.current;
    if (!instanced || !packagePositions) return;
    const dummy = new THREE.Object3D();
    for (let id = 0; id < count; id += 1) {
      dummy.position.set(packagePositions[id * 3], packagePositions[id * 3 + 1], packagePositions[id * 3 + 2]);
      const users = derived.usersOfPackage[id].length;
      // Direct dependencies scale with how much of the project leans on
      // them; sub-dependencies stay small, scaled by their dependents.
      const scale =
        derived.packageParent[id] === -1
          ? 0.9 + Math.log2(users + 1) * 0.35
          : 0.55 + Math.log2(derived.packageDepsIn[id].length + 1) * 0.16;
      dummy.scale.setScalar(scale);
      dummy.updateMatrix();
      instanced.setMatrixAt(id, dummy.matrix);
    }
    instanced.instanceMatrix.needsUpdate = true;
    instanced.computeBoundingSphere();
  }, [packagePositions, derived, count]);

  useEffect(() => {
    const instanced = mesh.current;
    if (!instanced) return;
    const color = new THREE.Color();
    for (let id = 0; id < count; id += 1) {
      let hex = PACKAGE_COLOR;
      // Sub-dependencies recede a little, declared-but-unused more so.
      if (derived.packageParent[id] !== -1) hex = mixHex(hex, SURFACE, 0.38);
      else if (derived.usersOfPackage[id].length === 0) hex = mixHex(hex, SURFACE, 0.55);
      if (focus && !focus.packages.has(id)) hex = mixHex(hex, SURFACE, DIM_MIX);
      if (selectedPackage === id) hex = mixHex(hex, "#ffffff", 0.4);
      else if (hoveredPackage === id) hex = mixHex(hex, "#ffffff", 0.25);
      instanced.setColorAt(id, color.set(hex));
    }
    if (instanced.instanceColor) instanced.instanceColor.needsUpdate = true;
    if (!colored.current) {
      colored.current = true;
      (instanced.material as THREE.Material).needsUpdate = true;
    }
  }, [focus, selectedPackage, hoveredPackage, count]);

  if (count === 0) return null;
  return (
    <instancedMesh
      ref={mesh}
      visible={showExternals}
      args={[undefined as unknown as THREE.BufferGeometry, undefined as unknown as THREE.Material, count]}
      onPointerMove={(event) => {
        if (!showExternals) return;
        event.stopPropagation();
        hoverPackage(event.instanceId ?? null);
      }}
      onPointerOut={() => hoverPackage(null)}
      onClick={(event) => {
        if (!showExternals || event.delta > 5) return;
        event.stopPropagation();
        selectPackage(event.instanceId ?? null);
      }}
      onDoubleClick={(event) => {
        event.stopPropagation();
        if (event.instanceId !== undefined) flyToPackage(event.instanceId);
      }}
    >
      <octahedronGeometry args={[1, 0]} />
      <meshStandardMaterial roughness={0.3} metalness={0.35} emissive={new THREE.Color("#3d1206")} emissiveIntensity={0.6} />
    </instancedMesh>
  );
}
