import { useRadar } from "../state/store";
import { SURFACE, mixHex, roleColor } from "../palette";

/**
 * Terrain districts: a translucent ground plate per cluster with a
 * brighter rim, tinted by the cluster's dominant role. This is what makes
 * the zoomed-out view read as named territory instead of a node cloud.
 */
export function ClusterPlates() {
  const derived = useRadar((s) => s.derived)!;
  const clusterRects = useRadar((s) => s.clusterRects);
  const layoutMode = useRadar((s) => s.layoutMode);
  const expandedCluster = useRadar((s) => s.expandedCluster);
  const selectedCluster = useRadar((s) => s.selectedCluster);
  const hoveredCluster = useRadar((s) => s.hoveredCluster);

  if (layoutMode !== "terrain" || !clusterRects || clusterRects.length === 0) return null;

  return (
    <group>
      {derived.clusterNames.map((_, cluster) => {
        const x = clusterRects[cluster * 4];
        const z = clusterRects[cluster * 4 + 1];
        const w = clusterRects[cluster * 4 + 2];
        const h = clusterRects[cluster * 4 + 3];
        if (w <= 0 || h <= 0) return null;

        const role = roleColor(derived.clusterDominantRole[cluster]);
        const lit = cluster === expandedCluster || cluster === selectedCluster || cluster === hoveredCluster;
        const faded = expandedCluster !== null && cluster !== expandedCluster;
        const rim = mixHex(role, SURFACE, lit ? 0.15 : 0.5);
        const fill = mixHex(role, SURFACE, lit ? 0.78 : 0.88);

        return (
          <group key={cluster} position={[x + w / 2, 0, z + h / 2]}>
            <mesh position={[0, -0.5, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => undefined}>
              <planeGeometry args={[w, h]} />
              <meshBasicMaterial color={rim} transparent opacity={faded ? 0.12 : 0.55} depthWrite={false} />
            </mesh>
            <mesh position={[0, -0.42, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => undefined}>
              <planeGeometry args={[Math.max(w - 1.4, 0.1), Math.max(h - 1.4, 0.1)]} />
              <meshBasicMaterial color={fill} transparent opacity={faded ? 0.3 : 0.92} depthWrite={false} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}
