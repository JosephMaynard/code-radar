import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";

export interface EdgeLinesProps {
  /** Flat [from, to, ...] index pairs. */
  edges: Int32Array;
  sourcePositions: Float32Array | null;
  targetPositions: Float32Array | null;
  /** Per-edge alpha (0 hides an edge). */
  alphas: Float32Array;
  /** Per-edge rgb triples. */
  colors: Float32Array;
  pulseColor: string;
  /** Pulse travel speed; pulses run from `from` to `to`. */
  speed?: number;
  /** Ribbon width in pixels. */
  lineWidth?: number;
  visible?: boolean;
}

/** Curve segments per edge — enough for a smooth arc, cheap to rebuild. */
const SEGMENTS = 10;
const VERTS_PER_EDGE = SEGMENTS * 4;

/**
 * Edges as camera-facing ribbons: each curve segment is a quad expanded
 * perpendicular to the projected line in the vertex shader, giving real
 * pixel thickness (WebGL ignores line widths). Pulses travel in import
 * direction; per-edge alpha/color are attributes so focus and lens
 * changes only rewrite buffers.
 */
export function EdgeLines({
  edges,
  sourcePositions,
  targetPositions,
  alphas,
  colors,
  pulseColor,
  speed = 0.22,
  lineWidth = 2.4,
  visible = true
}: EdgeLinesProps) {
  const edgeCount = edges.length / 2;

  const { geometry, material } = useMemo(() => {
    const geometry = new THREE.BufferGeometry();
    const vertexCount = edgeCount * VERTS_PER_EDGE;
    geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(vertexCount * 3), 3));
    geometry.setAttribute("aEnd", new THREE.BufferAttribute(new Float32Array(vertexCount * 3), 3));
    const side = new Float32Array(vertexCount);
    const which = new Float32Array(vertexCount);
    const t = new Float32Array(vertexCount);
    const seed = new Float32Array(vertexCount);
    const index = new Uint32Array(edgeCount * SEGMENTS * 6);
    for (let i = 0; i < edgeCount; i += 1) {
      const s = ((i * 2654435761) >>> 0) / 4294967296;
      for (let segment = 0; segment < SEGMENTS; segment += 1) {
        const v = i * VERTS_PER_EDGE + segment * 4;
        // Vertex order per quad: start-left, start-right, end-left, end-right.
        side[v] = -1;
        side[v + 1] = 1;
        side[v + 2] = -1;
        side[v + 3] = 1;
        which[v] = 0;
        which[v + 1] = 0;
        which[v + 2] = 1;
        which[v + 3] = 1;
        const t0 = segment / SEGMENTS;
        const t1 = (segment + 1) / SEGMENTS;
        t[v] = t0;
        t[v + 1] = t0;
        t[v + 2] = t1;
        t[v + 3] = t1;
        seed[v] = s;
        seed[v + 1] = s;
        seed[v + 2] = s;
        seed[v + 3] = s;
        const idx = (i * SEGMENTS + segment) * 6;
        index[idx] = v;
        index[idx + 1] = v + 2;
        index[idx + 2] = v + 1;
        index[idx + 3] = v + 2;
        index[idx + 4] = v + 3;
        index[idx + 5] = v + 1;
      }
    }
    geometry.setAttribute("aSide", new THREE.BufferAttribute(side, 1));
    geometry.setAttribute("aWhich", new THREE.BufferAttribute(which, 1));
    geometry.setAttribute("aT", new THREE.BufferAttribute(t, 1));
    geometry.setAttribute("aSeed", new THREE.BufferAttribute(seed, 1));
    geometry.setAttribute("aColor", new THREE.BufferAttribute(new Float32Array(vertexCount * 3), 3));
    geometry.setAttribute("aAlpha", new THREE.BufferAttribute(new Float32Array(vertexCount), 1));
    geometry.setIndex(new THREE.BufferAttribute(index, 1));

    const material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uSpeed: { value: speed },
        uPulse: { value: new THREE.Color(pulseColor) },
        uWidth: { value: lineWidth },
        uResolution: { value: new THREE.Vector2(1, 1) }
      },
      vertexShader: /* glsl */ `
        attribute vec3 aEnd;
        attribute float aSide;
        attribute float aWhich;
        attribute float aT;
        attribute float aSeed;
        attribute vec3 aColor;
        attribute float aAlpha;
        uniform float uWidth;
        uniform vec2 uResolution;
        varying float vT;
        varying float vSeed;
        varying float vSide;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vT = aT;
          vSeed = aSeed;
          vSide = aSide;
          vColor = aColor;
          vAlpha = aAlpha;
          mat4 mvp = projectionMatrix * modelViewMatrix;
          vec4 clipStart = mvp * vec4(position, 1.0);
          vec4 clipEnd = mvp * vec4(aEnd, 1.0);
          float aspect = uResolution.x / uResolution.y;
          vec2 ndcStart = clipStart.xy / max(clipStart.w, 0.0001);
          vec2 ndcEnd = clipEnd.xy / max(clipEnd.w, 0.0001);
          vec2 dir = ndcEnd - ndcStart;
          dir.x *= aspect;
          float len = length(dir);
          dir = len > 0.0001 ? dir / len : vec2(1.0, 0.0);
          vec2 normal = vec2(-dir.y, dir.x);
          normal.x /= aspect;
          vec4 clip = mix(clipStart, clipEnd, aWhich);
          clip.xy += normal * aSide * (uWidth / uResolution.y) * clip.w;
          gl_Position = clip;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uSpeed;
        uniform vec3 uPulse;
        varying float vT;
        varying float vSeed;
        varying float vSide;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          if (vAlpha < 0.01) discard;
          float phase = fract(uTime * uSpeed + vSeed);
          float band = smoothstep(0.12, 0.0, abs(vT - phase));
          // Soft anti-aliased ribbon sides.
          float body = smoothstep(1.0, 0.45, abs(vSide));
          vec3 color = vColor * 0.65 + uPulse * band;
          float alpha = vAlpha * body * (0.32 + band * 0.68);
          gl_FragColor = vec4(color, alpha);
        }
      `,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    return { geometry, material };
  }, [edgeCount, pulseColor, speed, lineWidth]);

  useEffect(() => () => {
    geometry.dispose();
    material.dispose();
  }, [geometry, material]);

  useEffect(() => {
    if (!sourcePositions || !targetPositions) return;
    const startAttribute = geometry.getAttribute("position") as THREE.BufferAttribute;
    const endAttribute = geometry.getAttribute("aEnd") as THREE.BufferAttribute;
    const starts = startAttribute.array as Float32Array;
    const ends = endAttribute.array as Float32Array;
    const points = new Float32Array((SEGMENTS + 1) * 3);
    for (let i = 0; i < edgeCount; i += 1) {
      const from = edges[i * 2];
      const to = edges[i * 2 + 1];
      const x0 = sourcePositions[from * 3];
      const y0 = sourcePositions[from * 3 + 1];
      const z0 = sourcePositions[from * 3 + 2];
      const x2 = targetPositions[to * 3];
      const y2 = targetPositions[to * 3 + 1];
      const z2 = targetPositions[to * 3 + 2];

      // Control point: midpoint pushed sideways in the plane (alternating
      // by edge index) and slightly towards the camera, for a gentle arc.
      const dx = x2 - x0;
      const dy = y2 - y0;
      const dz = z2 - z0;
      const length = Math.hypot(dx, dy, dz) || 1;
      const bow = Math.min(11, length * 0.16) * (i % 2 === 0 ? 1 : -1);
      let px = -dy;
      let py = dx;
      const planar = Math.hypot(px, py);
      if (planar < 0.001) {
        px = 0;
        py = 1;
      } else {
        px /= planar;
        py /= planar;
      }
      const cx = (x0 + x2) / 2 + px * bow;
      const cy = (y0 + y2) / 2 + py * bow;
      const cz = (z0 + z2) / 2 + Math.min(6, length * 0.08);

      for (let sample = 0; sample <= SEGMENTS; sample += 1) {
        const t = sample / SEGMENTS;
        const a = (1 - t) * (1 - t);
        const b = 2 * (1 - t) * t;
        const c = t * t;
        points[sample * 3] = a * x0 + b * cx + c * x2;
        points[sample * 3 + 1] = a * y0 + b * cy + c * y2;
        points[sample * 3 + 2] = a * z0 + b * cz + c * z2;
      }
      for (let segment = 0; segment < SEGMENTS; segment += 1) {
        const v = i * VERTS_PER_EDGE + segment * 4;
        for (const [offset, sample] of [
          [v, segment],
          [v + 1, segment],
          [v + 2, segment],
          [v + 3, segment]
        ] as Array<[number, number]>) {
          starts[offset * 3] = points[sample * 3];
          starts[offset * 3 + 1] = points[sample * 3 + 1];
          starts[offset * 3 + 2] = points[sample * 3 + 2];
          ends[offset * 3] = points[(sample + 1) * 3];
          ends[offset * 3 + 1] = points[(sample + 1) * 3 + 1];
          ends[offset * 3 + 2] = points[(sample + 1) * 3 + 2];
        }
      }
    }
    startAttribute.needsUpdate = true;
    endAttribute.needsUpdate = true;
    geometry.computeBoundingSphere();
  }, [geometry, edges, edgeCount, sourcePositions, targetPositions]);

  useEffect(() => {
    const colorAttribute = geometry.getAttribute("aColor") as THREE.BufferAttribute;
    const alphaAttribute = geometry.getAttribute("aAlpha") as THREE.BufferAttribute;
    const colorArray = colorAttribute.array as Float32Array;
    const alphaArray = alphaAttribute.array as Float32Array;
    for (let i = 0; i < edgeCount; i += 1) {
      for (let vertex = i * VERTS_PER_EDGE; vertex < (i + 1) * VERTS_PER_EDGE; vertex += 1) {
        colorArray[vertex * 3] = colors[i * 3];
        colorArray[vertex * 3 + 1] = colors[i * 3 + 1];
        colorArray[vertex * 3 + 2] = colors[i * 3 + 2];
        alphaArray[vertex] = alphas[i];
      }
    }
    colorAttribute.needsUpdate = true;
    alphaAttribute.needsUpdate = true;
  }, [geometry, edgeCount, alphas, colors]);

  useFrame((state) => {
    material.uniforms.uTime.value = state.clock.elapsedTime;
    material.uniforms.uResolution.value.set(state.size.width * state.viewport.dpr, state.size.height * state.viewport.dpr);
    material.uniforms.uWidth.value = lineWidth * state.viewport.dpr;
  });

  return <mesh geometry={geometry} material={material} visible={visible} renderOrder={10} frustumCulled={false} />;
}
