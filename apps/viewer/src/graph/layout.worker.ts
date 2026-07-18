import { forceCenter, forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY } from "d3-force-3d";

/**
 * Four experimental layouts, one contract:
 * - react: the component render tree on a vertical plane facing the
 *   camera — bootstrap/entry at the top, rendered components cascading
 *   down, stores in the left gutter, hooks in the right.
 * - terrain: the ground plane IS the folder hierarchy (treemap districts,
 *   files standing on them). Deterministic, instant, stable across scans.
 * - flat: force-directed clusters squashed onto a single 2D plane.
 * - radar: a flat scope — most-imported core at the bullseye, rings step
 *   outward to the entry points, folders own angular sectors.
 * In every mode the Blackwall closes the scene behind the files and the
 * external package tree hangs beyond it.
 */
export type LayoutMode = "react" | "terrain" | "flat" | "radar";

/** Compact primary-role codes so the worker can reason about React roles. */
export const ROLE_CODE = { other: 0, component: 1, hook: 2, store: 3, route: 4 } as const;

export interface LayoutRequest {
  type: "layout";
  mode: LayoutMode;
  count: number;
  /** Flat [from, to, from, to, ...] import edges. */
  edges: Int32Array;
  /** Flat [renderer, rendered, ...] JSX render edges. */
  renderEdges: Int32Array;
  /** Primary role per file, encoded with ROLE_CODE. */
  roleCode: Uint8Array;
  clusterOf: Int32Array;
  clusterCount: number;
  radius: Float32Array;
  /** Flat [fileId, packageId, ...] external edges. */
  externalEdges: Int32Array;
  packageCount: number;
  /** Dependency spanning tree: parent package per package, -1 = root. */
  packageParent: Int32Array;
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
  /** Terrain only: [x, z, w, h] ground rect per cluster (empty otherwise). */
  clusterRects: Float32Array;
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
  if (request.mode === "react") reactLayout(request);
  else if (request.mode === "terrain") terrainLayout(request);
  else if (request.mode === "radar") radarLayout(request);
  else flatLayout(request);
};

/** Files with at least one import or package edge; the rest go to shelves/fillers. */
function findConnected(request: LayoutRequest): Uint8Array {
  const connected = new Uint8Array(request.count);
  for (let i = 0; i < request.edges.length; i += 2) {
    connected[request.edges[i]] = 1;
    connected[request.edges[i + 1]] = 1;
  }
  for (let i = 0; i < request.externalEdges.length; i += 2) {
    connected[request.externalEdges[i]] = 1;
  }
  return connected;
}

/** Shared tail: measure the cloud, stand the wall behind it, hang the package tree beyond. */
function finish(request: LayoutRequest, positions: Float32Array, clusterRects: Float32Array) {
  const { center, cloudRadius, minZ } = measure(positions, request.count);
  // Front-on layouts need more room before the wall or the package
  // constellation visually collides with the file plane.
  const margin = request.mode === "react" ? Math.max(30, cloudRadius * 0.45) : Math.max(12, cloudRadius * 0.22);
  const wallZ = minZ - margin;
  const packagePositions = packageTreeLayout(request, wallZ, center);
  post({
    type: "done",
    positions,
    packagePositions,
    clusterRects,
    center,
    radius: cloudRadius,
    wallZ
  });
}

/**
 * React: a tidy top-down render tree on a vertical plane. Bootstrap/entry
 * components sit at the top row, everything they render cascades down,
 * each subtree owning a horizontal span sized by its leaf count. Store
 * files line the left gutter and hooks the right, each at the height of
 * the components that use them, so the wiring reads at a glance. Files
 * outside the React world are parked on a shelf below.
 */
function reactLayout(request: LayoutRequest) {
  const { count, renderEdges, roleCode, edges } = request;
  const rendersOut: number[][] = Array.from({ length: count }, () => []);
  const rendersInCount = new Int32Array(count);
  const inTree = new Uint8Array(count);
  for (let i = 0; i < renderEdges.length; i += 2) {
    rendersOut[renderEdges[i]].push(renderEdges[i + 1]);
    rendersInCount[renderEdges[i + 1]] += 1;
    inTree[renderEdges[i]] = 1;
    inTree[renderEdges[i + 1]] = 1;
  }

  // Spanning tree over render edges; render cycles (recursive components)
  // are broken by whoever claims the node first.
  const parent = new Int32Array(count).fill(-2);
  const depth = new Int32Array(count);
  const order: number[] = [];
  const claim = (root: number) => {
    parent[root] = -1;
    order.push(root);
    for (let head = order.length - 1; head < order.length; head += 1) {
      const node = order[head];
      for (const child of rendersOut[node]) {
        if (parent[child] !== -2) continue;
        parent[child] = node;
        depth[child] = depth[node] + 1;
        order.push(child);
      }
    }
  };
  for (let id = 0; id < count; id += 1) {
    if (inTree[id] && rendersInCount[id] === 0 && parent[id] === -2) claim(id);
  }
  for (let id = 0; id < count; id += 1) {
    if (inTree[id] && parent[id] === -2) claim(id);
  }

  const children: number[][] = Array.from({ length: count }, () => []);
  const roots: number[] = [];
  for (const id of order) {
    if (parent[id] === -1) roots.push(id);
    else children[parent[id]].push(id);
  }
  const leaves = new Float32Array(count).fill(1);
  for (let i = order.length - 1; i >= 0; i -= 1) {
    const id = order[i];
    if (children[id].length > 0) {
      leaves[id] = 0;
      for (const child of children[id]) leaves[id] += leaves[child];
    }
  }
  roots.sort((a, b) => leaves[b] - leaves[a] || a - b);
  for (const list of children) list.sort((a, b) => leaves[b] - leaves[a] || a - b);

  const cellW = 10.5;
  const rowGap = 24;
  let maxDepth = 0;
  for (const id of order) maxDepth = Math.max(maxDepth, depth[id]);
  const topY = (maxDepth * rowGap) / 2;

  const positions = new Float32Array(count * 3);
  const placed = new Uint8Array(count);
  let cursor = 0;
  let totalLeaves = 0;
  for (const root of roots) totalLeaves += leaves[root];
  cursor = (-totalLeaves * cellW) / 2;
  const assign = (id: number, x0: number, x1: number) => {
    positions[id * 3] = (x0 + x1) / 2;
    positions[id * 3 + 1] = topY - depth[id] * rowGap;
    positions[id * 3 + 2] = 0;
    placed[id] = 1;
    let childX = x0;
    for (const child of children[id]) {
      const span = (leaves[child] / leaves[id]) * (x1 - x0);
      assign(child, childX, childX + span);
      childX += span;
    }
  };
  for (const root of roots) {
    assign(root, cursor, cursor + leaves[root] * cellW);
    cursor += leaves[root] * cellW;
  }

  // Stores and hooks flank the tree at the average height of their
  // consumers; a monotonic pass keeps them from overlapping.
  const treeLeft = (-totalLeaves * cellW) / 2;
  const treeRight = (totalLeaves * cellW) / 2;
  const gutter = (ids: number[], x: number) => {
    const targets = ids.map((id) => {
      let sum = 0;
      let n = 0;
      for (let i = 0; i < edges.length; i += 2) {
        if (edges[i + 1] === id && placed[edges[i]]) {
          sum += positions[edges[i] * 3 + 1];
          n += 1;
        }
      }
      return { id, y: n > 0 ? sum / n : topY };
    });
    targets.sort((a, b) => b.y - a.y || a.id - b.id);
    let nextY = Infinity;
    for (const target of targets) {
      const y = Math.min(target.y, nextY);
      positions[target.id * 3] = x;
      positions[target.id * 3 + 1] = y;
      positions[target.id * 3 + 2] = 0;
      placed[target.id] = 1;
      nextY = y - 9;
    }
  };
  const stores: number[] = [];
  const hooks: number[] = [];
  for (let id = 0; id < count; id += 1) {
    if (placed[id]) continue;
    if (roleCode[id] === 3) stores.push(id);
    else if (roleCode[id] === 2) hooks.push(id);
  }
  gutter(stores, treeLeft - 30);
  gutter(hooks, treeRight + 30);

  // Everything outside the React world goes to the shelf below.
  const leftover: number[] = [];
  for (let id = 0; id < count; id += 1) {
    if (!placed[id]) leftover.push(id);
  }
  leftover.sort((a, b) => request.clusterOf[a] - request.clusterOf[b] || a - b);
  shelfGrid(positions, leftover, topY - (maxDepth + 1) * rowGap - 18);

  finish(request, positions, new Float32Array(0));
}

/**
 * Terrain: clusters get treemap districts sized by file count; files stand
 * on their district in a tidy grid (id order = path order, so siblings sit
 * together). Geography never shifts between scans.
 */
function terrainLayout(request: LayoutRequest) {
  const { count, clusterOf, clusterCount, radius } = request;
  const sizes = new Float32Array(clusterCount);
  for (let id = 0; id < count; id += 1) sizes[clusterOf[id]] += 1;
  const order = Array.from({ length: clusterCount }, (_, i) => i).sort((a, b) => sizes[b] - sizes[a] || a - b);

  const area = Math.max(count, 12) * 150;
  const width = Math.sqrt(area * 1.7);
  const height = area / width;
  const rects: Rect[] = new Array(clusterCount);
  bspDivide(order, sizes, { x: -width / 2, y: -height / 2, w: width, h: height }, rects);

  const members: number[][] = Array.from({ length: clusterCount }, () => []);
  for (let id = 0; id < count; id += 1) members[clusterOf[id]].push(id);

  const positions = new Float32Array(count * 3);
  const clusterRects = new Float32Array(clusterCount * 4);
  for (let c = 0; c < clusterCount; c += 1) {
    // Streets between districts keep the map legible.
    const pad = Math.min(rects[c].w, rects[c].h) * 0.1 + 1;
    const rect = { x: rects[c].x + pad, y: rects[c].y + pad, w: rects[c].w - pad * 2, h: rects[c].h - pad * 2 };
    clusterRects[c * 4] = rect.x;
    clusterRects[c * 4 + 1] = rect.y;
    clusterRects[c * 4 + 2] = rect.w;
    clusterRects[c * 4 + 3] = rect.h;

    const list = members[c];
    const cols = Math.max(1, Math.round(Math.sqrt(list.length * (rect.w / Math.max(rect.h, 1)))));
    const rows = Math.max(1, Math.ceil(list.length / cols));
    list.forEach((id, slot) => {
      const col = slot % cols;
      const row = Math.floor(slot / cols);
      positions[id * 3] = rect.x + ((col + 0.5) / cols) * rect.w;
      positions[id * 3 + 1] = radius[id]; // rest on the ground
      positions[id * 3 + 2] = rect.y + ((row + 0.5) / rows) * rect.h;
    });
  }
  finish(request, positions, clusterRects);
}

/**
 * Radar: rings mean import depth. Utilities everything leans on sit at the
 * bullseye; entry points ring the rim; folders own angular sectors sized
 * by file count.
 */
function radarLayout(request: LayoutRequest) {
  const { count, clusterOf, clusterCount } = request;
  const layers = depthLayers(request);
  const connected = findConnected(request);

  const sizes = new Float32Array(clusterCount);
  let total = 0;
  for (let id = 0; id < count; id += 1) {
    if (connected[id]) {
      sizes[clusterOf[id]] += 1;
      total += 1;
    }
  }

  const stride = layers.maxLayer + 1;
  const byClusterLayer = new Map<number, number[]>();
  for (let id = 0; id < count; id += 1) {
    if (!connected[id]) continue;
    const key = clusterOf[id] * stride + layers.layerOf[id];
    const list = byClusterLayer.get(key) ?? [];
    list.push(id);
    byClusterLayer.set(key, list);
  }

  const ringGap = Math.max(7, Math.sqrt(Math.max(total, 1)) * 1.15);
  const coreR = ringGap * 0.8;
  const gap = Math.min(0.05, (Math.PI * 0.5) / Math.max(clusterCount, 1));
  const usable = Math.PI * 2 - gap * clusterCount;

  const positions = new Float32Array(count * 3);
  let angle = -Math.PI / 2;
  for (let c = 0; c < clusterCount; c += 1) {
    const span = total > 0 ? (sizes[c] / total) * usable : 0;
    for (let layer = 0; layer <= layers.maxLayer; layer += 1) {
      const list = byClusterLayer.get(c * stride + layer);
      if (!list) continue;
      const r = coreR + (layers.maxLayer - layer) * ringGap;
      list.forEach((id, k) => {
        const a = angle + span * ((k + 0.5) / list.length);
        positions[id * 3] = Math.cos(a) * r;
        positions[id * 3 + 1] = Math.sin(a) * r;
        positions[id * 3 + 2] = 0;
      });
    }
    angle += span + gap;
  }

  const isolated: number[] = [];
  for (let id = 0; id < count; id += 1) {
    if (!connected[id]) isolated.push(id);
  }
  isolated.sort((a, b) => clusterOf[a] - clusterOf[b] || a - b);
  shelfGrid(positions, isolated, -(coreR + layers.maxLayer * ringGap) - 16);

  finish(request, positions, new Float32Array(0));
}

/** Force-directed clusters, squashed onto a single flat plane. */
function flatLayout(request: LayoutRequest) {
  const { count, clusterOf, clusterCount, radius } = request;
  const random = mulberry32(0xc0dee);
  const anchors = clusterAnchors(clusterCount, clusterOf, count);
  const connected = findConnected(request);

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

  const simulation = forceSimulation(nodes, 2)
    .randomSource(random)
    .stop()
    .force("link", forceLink(links).distance(14).strength(0.28))
    .force("charge", forceManyBody().strength(-42).distanceMax(130))
    .force("collide", forceCollide((node: any) => radius[node.index] + 2.6).iterations(2))
    .force("anchorX", forceX((node: any) => anchors[clusterOf[node.index]][0]).strength(0.11))
    .force("anchorY", forceY((node: any) => anchors[clusterOf[node.index]][1]).strength(0.11))
    .force("center", forceCenter(0, 0));

  const plan = tickPlan(count);
  for (let tick = 1; tick <= plan.total; tick += 1) {
    simulation.tick();
    if (tick % plan.progressEvery === 0 && tick < plan.total) {
      shelveIsolated(nodes, connected, clusterOf);
      post({ type: "progress", positions: collect(nodes) });
    }
  }

  shelveIsolated(nodes, connected, clusterOf);
  finish(request, collect(nodes), new Float32Array(0));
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

/** Pins zero-edge files to a tidy grid shelf under the flat graph. */
function shelveIsolated(nodes: Array<{ x: number; y: number }>, connected: Uint8Array, clusterOf: Int32Array) {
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
  isolated.forEach((id, slot) => {
    nodes[id].x = ((slot % cols) - (cols - 1) / 2) * 6.5;
    nodes[id].y = yMin - 16 - Math.floor(slot / cols) * 6;
  });
}

/** Same shelf, writing straight into a positions buffer (deterministic modes). */
function shelfGrid(positions: Float32Array, ids: number[], top: number) {
  if (ids.length === 0) return;
  const cols = Math.max(4, Math.ceil(Math.sqrt(ids.length * 2.5)));
  ids.forEach((id, slot) => {
    positions[id * 3] = ((slot % cols) - (cols - 1) / 2) * 6.5;
    positions[id * 3 + 1] = top - Math.floor(slot / cols) * 6;
    positions[id * 3 + 2] = 0;
  });
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Weight-balanced binary partition: each id gets a rectangle proportional to its weight. */
function bspDivide(ids: number[], weights: ArrayLike<number>, rect: Rect, out: Rect[]) {
  if (ids.length === 0) return;
  if (ids.length === 1) {
    out[ids[0]] = rect;
    return;
  }
  let total = 0;
  for (const id of ids) total += weights[id];
  let acc = 0;
  let cut = 0;
  while (cut < ids.length - 1 && acc < total / 2) {
    acc += weights[ids[cut]];
    cut += 1;
  }
  const ratio = total > 0 ? acc / total : 0.5;
  const first = ids.slice(0, cut);
  const second = ids.slice(cut);
  // Always slice the long side so cells stay roughly square.
  if (rect.w >= rect.h) {
    bspDivide(first, weights, { x: rect.x, y: rect.y, w: rect.w * ratio, h: rect.h }, out);
    bspDivide(second, weights, { x: rect.x + rect.w * ratio, y: rect.y, w: rect.w * (1 - ratio), h: rect.h }, out);
  } else {
    bspDivide(first, weights, { x: rect.x, y: rect.y, w: rect.w, h: rect.h * ratio }, out);
    bspDivide(second, weights, { x: rect.x, y: rect.y + rect.h * ratio, w: rect.w, h: rect.h * (1 - ratio) }, out);
  }
}

/**
 * Flat-mode anchors: clusters get treemap rectangles sized by member count,
 * so hierarchy still decides rough geography even under force.
 */
function clusterAnchors(clusterCount: number, clusterOf: Int32Array, total: number): Array<[number, number]> {
  if (clusterCount <= 1) return [[0, 0]];
  const sizes = new Float32Array(clusterCount);
  for (let id = 0; id < total; id += 1) sizes[clusterOf[id]] += 1;
  const ids = Array.from({ length: clusterCount }, (_, i) => i).sort((a, b) => sizes[b] - sizes[a] || a - b);
  const area = Math.max(total, 12) * 130;
  const width = Math.sqrt(area * 1.6);
  const rects: Rect[] = new Array(clusterCount);
  bspDivide(ids, sizes, { x: -width / 2, y: -area / width / 2, w: width, h: area / width }, rects);
  return rects.map((rect) => [rect.x + rect.w / 2, rect.y + rect.h / 2]);
}

/**
 * Packages hang behind the wall as a dependency tree: the packages the
 * project imports sit just behind it, and each ring of sub-dependencies
 * sits one layer deeper, inside its dependent's patch of the wall, so
 * subtrees stay together and every node has clear space around it.
 */
function packageTreeLayout(request: LayoutRequest, wallZ: number, center: [number, number, number]): Float32Array {
  const { packageCount, externalEdges, packageParent } = request;
  const result = new Float32Array(packageCount * 3);
  if (packageCount === 0) return result;

  const usage = new Int32Array(packageCount);
  for (let i = 0; i < externalEdges.length; i += 2) usage[externalEdges[i + 1]] += 1;

  const children: number[][] = Array.from({ length: packageCount }, () => []);
  const roots: number[] = [];
  for (let id = 0; id < packageCount; id += 1) {
    if (packageParent[id] === -1) roots.push(id);
    else children[packageParent[id]].push(id);
  }

  const order = [...roots];
  const depth = new Int32Array(packageCount);
  for (let head = 0; head < order.length; head += 1) {
    const pkg = order[head];
    for (const child of children[pkg]) depth[child] = depth[pkg] + 1;
    order.push(...children[pkg]);
  }

  // Subtree size decides how much wall each package's tree gets.
  const weight = new Float32Array(packageCount).fill(1);
  for (let i = order.length - 1; i >= 0; i -= 1) {
    const pkg = order[i];
    if (packageParent[pkg] !== -1) weight[packageParent[pkg]] += weight[pkg];
  }
  const byWeight = (a: number, b: number) => weight[b] - weight[a] || usage[b] - usage[a] || a - b;
  roots.sort(byWeight);
  for (const list of children) list.sort(byWeight);

  const area = packageCount * 72;
  const width = Math.sqrt(area * 1.6);
  const height = area / width;
  // Terrain has a ground plane: lift the tree so it hangs in the sky
  // beyond the wall instead of dipping below the map.
  const lift = request.mode === "terrain" ? height / 2 + 6 : 0;
  const rects: Rect[] = new Array(packageCount);
  bspDivide(roots, weight, { x: center[0] - width / 2, y: center[1] - height / 2 + lift, w: width, h: height }, rects);
  for (const pkg of order) {
    const kids = children[pkg];
    if (kids.length === 0) continue;
    const parentRect = rects[pkg];
    if (kids.length === 1) {
      // Nudge an only child so it is not hidden exactly behind its parent.
      rects[kids[0]] = {
        x: parentRect.x + parentRect.w * 0.1,
        y: parentRect.y + parentRect.h * 0.3,
        w: parentRect.w * 0.8,
        h: parentRect.h * 0.7
      };
    } else {
      bspDivide(kids, weight, parentRect, rects);
    }
  }

  for (let id = 0; id < packageCount; id += 1) {
    const rect = rects[id];
    result[id * 3] = rect.x + rect.w / 2;
    result[id * 3 + 1] = rect.y + rect.h / 2;
    result[id * 3 + 2] = wallZ - 12 - depth[id] * 11;
  }
  return result;
}

function collect(nodes: Array<{ x: number; y: number }>): Float32Array {
  const positions = new Float32Array(nodes.length * 3);
  nodes.forEach((node, id) => {
    positions[id * 3] = node.x;
    positions[id * 3 + 1] = node.y;
    positions[id * 3 + 2] = 0;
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
  const transfers = [message.positions.buffer];
  if ("packagePositions" in message) transfers.push(message.packagePositions.buffer, message.clusterRects.buffer);
  (self as unknown as Worker).postMessage(message, transfers);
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
