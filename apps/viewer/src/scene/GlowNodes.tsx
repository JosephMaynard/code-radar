import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useRadar } from "../state/store";
import { glowEntries } from "./colors";

const MAX_GLOWS = 420;

/**
 * Additive halo spheres over highlight-worthy nodes (high fan-in, hot
 * files, cycle members, low coverage, the selection). These are what the
 * bloom pass picks up, so "glow = importance" reads at a glance.
 */
export function GlowNodes() {
  const report = useRadar((s) => s.report)!;
  const derived = useRadar((s) => s.derived)!;
  const positions = useRadar((s) => s.positions);
  const lens = useRadar((s) => s.lens);
  const focus = useRadar((s) => s.focus);
  const selected = useRadar((s) => s.selected);
  const hovered = useRadar((s) => s.hovered);
  const hiddenRoles = useRadar((s) => s.hiddenRoles);

  const mesh = useRef<THREE.InstancedMesh>(null);
  const material = useRef<THREE.MeshBasicMaterial>(null);

  const expandedCluster = useRadar((s) => s.expandedCluster);
  const entries = useMemo(
    () =>
      glowEntries({ report, derived, lens, focus, selected, hovered }).filter(
        (entry) =>
          !hiddenRoles.has(derived.primaryRole[entry.id]) &&
          (expandedCluster === null || derived.clusterOf[entry.id] === expandedCluster)
      ),
    [report, derived, lens, focus, selected, hovered, hiddenRoles, expandedCluster]
  );

  useEffect(() => {
    const instanced = mesh.current;
    if (!instanced || !positions) return;
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    const count = Math.min(entries.length, MAX_GLOWS);
    for (let i = 0; i < count; i += 1) {
      const { id, color: hex } = entries[i];
      dummy.position.set(positions[id * 3], positions[id * 3 + 1], positions[id * 3 + 2]);
      dummy.scale.setScalar(derived.radius[id] * 1.65);
      dummy.updateMatrix();
      instanced.setMatrixAt(i, dummy.matrix);
      instanced.setColorAt(i, color.set(hex).multiplyScalar(1.6));
    }
    instanced.count = count;
    instanced.instanceMatrix.needsUpdate = true;
    if (instanced.instanceColor) instanced.instanceColor.needsUpdate = true;
    (instanced.material as THREE.Material).needsUpdate = true;
  }, [entries, positions, derived]);

  useFrame((state) => {
    if (material.current) {
      material.current.opacity = 0.26 + Math.sin(state.clock.elapsedTime * 2.1) * 0.07;
    }
  });

  return (
    <instancedMesh
      ref={mesh}
      args={[undefined as unknown as THREE.BufferGeometry, undefined as unknown as THREE.Material, MAX_GLOWS]}
      raycast={() => undefined}
      frustumCulled={false}
    >
      <sphereGeometry args={[1, 12, 12]} />
      <meshBasicMaterial
        ref={material}
        transparent
        opacity={0.28}
        blending={THREE.AdditiveBlending}
        depthWrite={false}
        toneMapped={false}
      />
    </instancedMesh>
  );
}
