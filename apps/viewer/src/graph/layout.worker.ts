import { forceCenter, forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY } from "d3-force-3d";

export interface LayoutRequest {
  type: "layout";
  count: number;
  /** Flat [from, to, from, to, ...] import edges. */
  edges: Int32Array;
  clusterOf: Int32Array;
  clusterCount: number;
  radius: Float32Array;
  /** Flat [fileId, packageId, ...] external edges. */
  externalEdges: Int32Array;
  packageCount: number;
  /** Circular import groups so depth layering can condense them. */
  cycles: number[][];
}

export interface LayoutProgress {
  type: "progress";
  positions: Float32Array;
}

export interface LayoutDone {
  type: "done";
  positions: Float32Array;
  packagePositions: Float32Array;
  center: [number, number, number];
  radius: number;
  wallZ: number;
}

/** Big graphs get fewer, less chatty ticks: quality degrades gracefully, wall-clock does not. */
function tickPlan(count: number): { total: number; progressEvery: number } {
  if (count > 8000) return { total: 120, progressEvery: 60 };
  if (count > 3000) return { total: 200, progressEvery: 40 };
  return { total: 340, progressEvery: 20 };
}

self.onmessage = (event: MessageEvent<LayoutRequest>) => {
  const request = event.data;
  if (request.type !== "layout") return;
  runLayout(request);
};

/**
 * Layout contract: x/y is a force-laid plane where folder/workspace
 * clusters form regions; z is IMPORT DEPTH. Files nothing imports
 * (pages, tests, configs) sit at the front, every file sits behind its
 * importers, and the Blackwall closes the scene where the deepest code
 * hands over to external packages.
 */
function runLayout(request: LayoutRequest) {
  const { count, clusterOf, clusterCount, radius } = request;
  const random = mulberry32(0xc0dee);
  const anchors = clusterAnchors(clusterCount, count, random);
  const layers = depthLayers(request);

  // Files with no edges at all (loose configs, markdown, data) are visual
  // noise inside the graph: park them on a tidy shelf below it instead.
  const connected = new Uint8Array(count);
  for (let i = 0; i < request.edges.length; i += 2) {
    connected[request.edges[i]] = 1;
    connected[request.edges[i + 1]] = 1;
  }
  for (let i = 0; i < request.externalEdges.length; i += 2) {
    connected[request.externalEdges[i]] = 1;
  }

  const nodes = Array.from({ length: count }, (_, id) => {
    const anchor = anchors[clusterOf[id]];
    const jitter = 4 + Math.cbrt(count);
    return {
      index: id,
      x: anchor[0] + (random() - 0.5) * jitter,
      y: anchor[1] + (random() - 0.5) * jitter
    };
  });
  const links: Array<{ source: number; target: number }> = [];
  for (let i = 0; i < request.edges.length; i += 2) {
    links.push({ source: request.edges[i], target: request.edges[i + 1] });
  }

  // Depth is assigned, not simulated: the plane stays flat and readable.
  const spacing = Math.max(10, Math.min(20, 150 / (layers.maxLayer + 1)));
  const zOf = new Float32Array(count);
  for (let id = 0; id < count; id += 1) {
    zOf[id] = (layers.maxLayer / 2 - layers.layerOf[id]) * spacing + (random() - 0.5) * 2.4;
  }

  const simulation = forceSimulation(nodes, 2)
    .randomSource(random)
    .stop()
    .force("link", forceLink(links).distance(14).strength(0.28))
    .force("charge", forceManyBody().strength(-42).distanceMax(130))
    .force("collide", forceCollide((node: any) => radius[node.index] + 2.6).iterations(2))
    .force("anchorX", forceX((node: any) => anchors[clusterOf[node.index]][0]).strength(0.07))
    .force("anchorY", forceY((node: any) => anchors[clusterOf[node.index]][1]).strength(0.07))
    .force("center", forceCenter(0, 0));

  const plan = tickPlan(count);
  for (let tick = 1; tick <= plan.total; tick += 1) {
    simulation.tick();
    if (tick % plan.progressEvery === 0 && tick < plan.total) {
      shelveIsolated(nodes, connected, clusterOf, anchors, zOf, layers, spacing);
      post({ type: "progress", positions: collect(nodes, zOf) });
    }
  }

  shelveIsolated(nodes, connected, clusterOf, anchors, zOf, layers, spacing);
  const positions = collect(nodes, zOf);
  const { center, cloudRadius, minZ } = measure(positions, count);
  const wallZ = minZ - Math.max(12, cloudRadius * 0.22);
  const packagePositions = packageGrid(request, positions, wallZ, cloudRadius, center);

  post({
    type: "done",
    positions,
    packagePositions,
    center,
    radius: cloudRadius,
    wallZ
  });
}

/**
 * Longest-path depth from the import roots, with circular groups
 * condensed to one node so cycles cannot break the ordering.
 */
function depthLayers(request: LayoutRequest): { layerOf: Int32Array; maxLayer: number } {
  const { count, edges, cycles } = request;
  const sccOf = new Int32Array(count).fill(-1);
  cycles.forEach((cycle, index) => {
    for (const member of cycle) sccOf[member] = index;
  });
  let sccCount = cycles.length;
  for (let id = 0; id < count; id += 1) {
    if (sccOf[id] === -1) sccOf[id] = sccCount++;
  }

  const outgoing: number[][] = Array.from({ length: sccCount }, () => []);
  const indegree = new Int32Array(sccCount);
  const seen = new Set<number>();
  for (let i = 0; i < edges.length; i += 2) {
    const from = sccOf[edges[i]];
    const to = sccOf[edges[i + 1]];
    if (from === to) continue;
    const key = from * sccCount + to;
    if (seen.has(key)) continue;
    seen.add(key);
    outgoing[from].push(to);
    indegree[to] += 1;
  }

  const layer = new Int32Array(sccCount);
  const queue: number[] = [];
  for (let scc = 0; scc < sccCount; scc += 1) {
    if (indegree[scc] === 0) queue.push(scc);
  }
  let head = 0;
  let maxLayer = 0;
  while (head < queue.length) {
    const scc = queue[head++];
    for (const next of outgoing[scc]) {
      layer[next] = Math.max(layer[next], layer[scc] + 1);
      maxLayer = Math.max(maxLayer, layer[next]);
      indegree[next] -= 1;
      if (indegree[next] === 0) queue.push(next);
    }
  }

  const layerOf = new Int32Array(count);
  for (let id = 0; id < count; id += 1) layerOf[id] = layer[sccOf[id]];
  return { layerOf, maxLayer };
}

/** Pins zero-edge files to a tidy grid shelf under the cloud, grouped by cluster. */
function shelveIsolated(
  nodes: Array<{ x: number; y: number }>,
  connected: Uint8Array,
  clusterOf: Int32Array,
  anchors: Array<[number, number]>,
  zOf: Float32Array,
  layers: { layerOf: Int32Array; maxLayer: number },
  spacing: number
) {
  void anchors;
  const isolated: number[] = [];
  for (let id = 0; id < nodes.length; id += 1) {
    if (!connected[id]) isolated.push(id);
  }
  if (isolated.length === 0) return;
  isolated.sort((a, b) => clusterOf[a] - clusterOf[b] || a - b);

  let yMin = 0;
  for (let id = 0; id < nodes.length; id += 1) {
    if (connected[id]) yMin = Math.min(yMin, nodes[id].y);
  }
  const cols = Math.max(4, Math.ceil(Math.sqrt(isolated.length * 2.5)));
  const cellW = 6.5;
  const cellH = 6;
  isolated.forEach((id, slot) => {
    const col = slot % cols;
    const row = Math.floor(slot / cols);
    nodes[id].x = (col - (cols - 1) / 2) * cellW;
    nodes[id].y = yMin - 16 - row * cellH;
    zOf[id] = (layers.maxLayer / 2 - layers.layerOf[id]) * spacing;
  });
}

function clusterAnchors(clusterCount: number, total: number, random: () => number): Array<[number, number]> {
  const spread = Math.max(34, Math.cbrt(total) * 15) * (1 + clusterCount * 0.03);
  if (clusterCount <= 1) return [[0, 0]];
  const anchors: Array<[number, number]> = [];
  for (let i = 0; i < clusterCount; i += 1) {
    const angle = (i / clusterCount) * Math.PI * 2 + random() * 0.2;
    // Alternate radius rings so neighbouring clusters do not crowd.
    const ring = clusterCount > 6 && i % 2 === 1 ? 0.62 : 1;
    anchors.push([Math.cos(angle) * spread * ring, Math.sin(angle) * spread * 0.7 * ring]);
  }
  return anchors;
}

/**
 * Packages form a tidy grid shelf behind the wall, most-imported first
 * (reading order, centred), instead of floating at random.
 */
function packageGrid(
  request: LayoutRequest,
  positions: Float32Array,
  wallZ: number,
  cloudRadius: number,
  center: [number, number, number]
): Float32Array {
  const { packageCount, externalEdges } = request;
  const usage = new Int32Array(packageCount);
  for (let i = 0; i < externalEdges.length; i += 2) usage[externalEdges[i + 1]] += 1;

  const order = Array.from({ length: packageCount }, (_, id) => id).sort((a, b) => usage[b] - usage[a] || a - b);
  const cols = Math.max(1, Math.ceil(Math.sqrt(packageCount * 1.9)));
  const rows = Math.max(1, Math.ceil(packageCount / cols));
  const cellW = Math.min(11, Math.max(5, (cloudRadius * 2.2) / cols));
  const cellH = cellW * 0.72;

  const result = new Float32Array(packageCount * 3);
  order.forEach((pkg, slot) => {
    const col = slot % cols;
    const row = Math.floor(slot / cols);
    result[pkg * 3] = center[0] + (col - (cols - 1) / 2) * cellW;
    result[pkg * 3 + 1] = center[1] + ((rows - 1) / 2 - row) * cellH;
    result[pkg * 3 + 2] = wallZ - 13;
  });
  return result;
}

function collect(nodes: Array<{ x: number; y: number }>, zOf: Float32Array): Float32Array {
  const positions = new Float32Array(nodes.length * 3);
  nodes.forEach((node, id) => {
    positions[id * 3] = node.x;
    positions[id * 3 + 1] = node.y;
    positions[id * 3 + 2] = zOf[id];
  });
  return positions;
}

function measure(positions: Float32Array, count: number) {
  const center: [number, number, number] = [0, 0, 0];
  let minZ = Infinity;
  for (let id = 0; id < count; id += 1) {
    center[0] += positions[id * 3];
    center[1] += positions[id * 3 + 1];
    center[2] += positions[id * 3 + 2];
    minZ = Math.min(minZ, positions[id * 3 + 2]);
  }
  if (count > 0) {
    center[0] /= count;
    center[1] /= count;
    center[2] /= count;
  } else {
    minZ = 0;
  }
  let cloudRadius = 12;
  for (let id = 0; id < count; id += 1) {
    const dx = positions[id * 3] - center[0];
    const dy = positions[id * 3 + 1] - center[1];
    const dz = positions[id * 3 + 2] - center[2];
    cloudRadius = Math.max(cloudRadius, Math.hypot(dx, dy, dz));
  }
  return { center, cloudRadius, minZ };
}

function post(message: LayoutProgress | LayoutDone) {
  (self as unknown as Worker).postMessage(message, [message.positions.buffer, ...("packagePositions" in message ? [message.packagePositions.buffer] : [])]);
}

function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
