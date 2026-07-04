/**
 * Finds strongly connected components with 2+ members (circular import
 * groups) using an iterative Tarjan so deep import chains cannot blow the
 * call stack.
 *
 * @param nodeCount number of nodes (ids 0..nodeCount-1)
 * @param edges directed [from, to] pairs
 */
export function findCycles(nodeCount: number, edges: Array<[number, number]>): number[][] {
  const adjacency: number[][] = Array.from({ length: nodeCount }, () => []);
  for (const [from, to] of edges) {
    if (from !== to) adjacency[from].push(to);
  }

  const index = new Int32Array(nodeCount).fill(-1);
  const lowLink = new Int32Array(nodeCount);
  const onStack = new Uint8Array(nodeCount);
  const stack: number[] = [];
  const cycles: number[][] = [];
  let nextIndex = 0;

  for (let start = 0; start < nodeCount; start += 1) {
    if (index[start] !== -1) continue;
    // Each frame is [node, childCursor].
    const frames: Array<[number, number]> = [[start, 0]];
    index[start] = lowLink[start] = nextIndex++;
    stack.push(start);
    onStack[start] = 1;

    while (frames.length > 0) {
      const frame = frames[frames.length - 1];
      const [node] = frame;
      if (frame[1] < adjacency[node].length) {
        const child = adjacency[node][frame[1]];
        frame[1] += 1;
        if (index[child] === -1) {
          index[child] = lowLink[child] = nextIndex++;
          stack.push(child);
          onStack[child] = 1;
          frames.push([child, 0]);
        } else if (onStack[child]) {
          lowLink[node] = Math.min(lowLink[node], index[child]);
        }
        continue;
      }
      frames.pop();
      if (frames.length > 0) {
        const parent = frames[frames.length - 1][0];
        lowLink[parent] = Math.min(lowLink[parent], lowLink[node]);
      }
      if (lowLink[node] === index[node]) {
        const component: number[] = [];
        let member: number;
        do {
          member = stack.pop()!;
          onStack[member] = 0;
          component.push(member);
        } while (member !== node);
        if (component.length > 1) cycles.push(component.sort((a, b) => a - b));
      }
    }
  }

  return cycles.sort((a, b) => b.length - a.length);
}
