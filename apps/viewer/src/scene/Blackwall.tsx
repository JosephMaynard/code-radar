import { useFrame } from "@react-three/fiber";
import { useMemo } from "react";
import * as THREE from "three";
import { WALL_COLOR } from "../palette";
import { useRadar } from "../state/store";

/**
 * The Blackwall: a translucent, faintly seething plane between the
 * project and its external dependencies. Import edges pierce it; the
 * packages live in the dark on the other side.
 */
export function Blackwall() {
  const wallZ = useRadar((s) => s.wallZ);
  const sceneRadius = useRadar((s) => s.sceneRadius);
  const center = useRadar((s) => s.center);
  const showExternals = useRadar((s) => s.showExternals);

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uColor: { value: new THREE.Color(WALL_COLOR) }
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uTime;
          uniform vec3 uColor;
          varying vec2 vUv;

          void main() {
            vec2 uv = vUv;
            float t = uTime * 0.4;
            // Gentle water: three interfering low-frequency waves.
            vec2 p = uv - 0.5;
            float wave =
              sin(p.x * 21.0 + t * 1.1) * sin(p.y * 17.0 - t * 0.9) * 0.5 +
              sin(length(p) * 34.0 - t * 1.6) * 0.35 +
              sin((p.x + p.y) * 26.0 + t * 0.7) * 0.25;
            // The ripples softly displace a fine lattice, like light on a pond.
            vec2 ruv = uv + wave * 0.006;
            vec2 grid = abs(fract(ruv * 42.0) - 0.5);
            float lattice = smoothstep(0.5, 0.465, max(grid.x, grid.y)) * 0.1;
            // Crests catch the light.
            float crest = smoothstep(0.55, 1.0, wave) * 0.12;
            // Soft rectangular falloff towards the plane's borders.
            vec2 edge = smoothstep(0.0, 0.18, uv) * smoothstep(0.0, 0.18, 1.0 - uv);
            float fade = edge.x * edge.y;
            float intensity = (0.045 + lattice + crest) * fade;
            gl_FragColor = vec4(uColor * intensity, intensity * 0.4);
          }
        `,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide
      }),
    []
  );

  useFrame((state) => {
    material.uniforms.uTime.value = state.clock.elapsedTime;
  });

  const size = Math.max(120, sceneRadius * 3.6);
  return (
    <mesh
      position={[center[0], center[1], wallZ]}
      material={material}
      visible={showExternals}
      renderOrder={5}
      raycast={() => undefined}
    >
      <planeGeometry args={[size, size * 0.72]} />
    </mesh>
  );
}
