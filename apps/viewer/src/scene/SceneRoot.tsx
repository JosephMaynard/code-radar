import { Stars } from "@react-three/drei";
import { Bloom, EffectComposer, Vignette } from "@react-three/postprocessing";
import { SURFACE } from "../palette";
import { useRadar } from "../state/store";
import { Blackwall } from "./Blackwall";
import { CameraRig } from "./CameraRig";
import { ClusterNodes } from "./ClusterNodes";
import { ClusterPlates } from "./ClusterPlates";
import { Edges } from "./Edges";
import { FileNodes } from "./FileNodes";
import { GlowNodes } from "./GlowNodes";
import { Labels } from "./Labels";
import { PackageNodes } from "./PackageNodes";

export function SceneRoot() {
  const sceneRadius = useRadar((s) => s.sceneRadius);
  const wallZ = useRadar((s) => s.wallZ);
  const viewMode = useRadar((s) => s.viewMode);
  const expandedCluster = useRadar((s) => s.expandedCluster);
  const layoutSettled = useRadar((s) => s.layoutSettled);
  // The module map takes over once settled on big repos; drilling into a
  // module (or files mode) shows real files.
  const filesLayer = viewMode === "files" || expandedCluster !== null || !layoutSettled;

  return (
    <>
      <color attach="background" args={[SURFACE]} />
      <fog attach="fog" args={[SURFACE, sceneRadius * 1.6, sceneRadius * 8]} />
      <ambientLight intensity={0.75} color="#a8c4e6" />
      <directionalLight position={[sceneRadius, sceneRadius * 1.2, sceneRadius * 1.5]} intensity={1.6} color="#cfe4ff" />
      <pointLight position={[0, 12, wallZ - 24]} intensity={2.4} decay={0} color="#ff3050" />

      <Stars radius={Math.max(500, sceneRadius * 9)} depth={sceneRadius * 2} count={2400} factor={4} saturation={0} fade speed={0.35} />
      <Blackwall />
      <ClusterPlates />
      {filesLayer ? (
        <>
          <Edges />
          <FileNodes />
          <GlowNodes />
          <Labels />
        </>
      ) : (
        <ClusterNodes />
      )}
      <PackageNodes />
      <CameraRig />

      <EffectComposer multisampling={0}>
        <Bloom intensity={0.85} luminanceThreshold={0.24} luminanceSmoothing={0.18} mipmapBlur radius={0.72} />
        <Vignette eskil={false} offset={0.16} darkness={0.72} />
      </EffectComposer>
    </>
  );
}
