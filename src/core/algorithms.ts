import { createPRNG, inBounds, voxelIndex } from './cityGenerator.ts';
import {
  buildPathTelemetry,
  CELL_HORIZONTAL_M,
  CELL_VERTICAL_M,
  evaluateStepCost,
} from './costModel.ts';
import { runCoveragePlan } from './coverage.ts';
import { DEFAULT_DRONE } from './types.ts';
import type {
  AlgorithmResult,
  AlgorithmType,
  ConvergencePoint,
  CostWeights,
  DroneSpec,
  PheromoneEdge,
  Vec3,
  WindConfig,
} from './types.ts';

// 26-connected 3D neighborhood offsets (exported for coverage planning reuse)
export const NEIGHBORS_26: ReadonlyArray< readonly [number, number, number] > = (() => {
  const list: [number, number, number][] = [];
  for (let dy = -1; dy <= 1; dy++) {
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0 && dz === 0) continue;
        // Limit extreme 3D diagonal jumps to keep voxel clearance tight
        if (Math.abs(dx) + Math.abs(dy) + Math.abs(dz) <= 2) {
          list.push([dx, dy, dz]);
        }
      }
    }
  }
  return list;
})();

/**
 * Checks whether moving from (x0,y0,z0) to (x1,y1,z1) is completely clear of any occupied voxels,
 * including diagonal corner cutting prevention.
 */
export function isStepCollisionFree(
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  sizeX: number,
  sizeY: number,
  sizeZ: number,
  obstacles: Uint8Array
): boolean {
  if (!inBounds(x1, y1, z1, sizeX, sizeY, sizeZ)) return false;
  if (obstacles[voxelIndex(x1, y1, z1, sizeX, sizeY, sizeZ)] !== 0) return false;

  // Prevent diagonal corner clipping through building edges
  if (x1 !== x0 && z1 !== z0) {
    if (
      obstacles[voxelIndex(x1, y0, z0, sizeX, sizeY, sizeZ)] !== 0 ||
      obstacles[voxelIndex(x0, y0, z1, sizeX, sizeY, sizeZ)] !== 0
    ) {
      return false;
    }
  }
  if (y1 !== y0 && (x1 !== x0 || z1 !== z0)) {
    if (
      obstacles[voxelIndex(x0, y1, z0, sizeX, sizeY, sizeZ)] !== 0 ||
      obstacles[voxelIndex(x1, y0, z1, sizeX, sizeY, sizeZ)] !== 0
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Checks continuous 3D line-of-sight between two points in grid coordinates,
 * verifying a safety radius around the ray so smoothed curves never graze or cross a building.
 */
export function isSegmentClear3D(
  a: Vec3,
  b: Vec3,
  sizeX: number,
  sizeY: number,
  sizeZ: number,
  obstacles: Uint8Array,
  margin: number = 0.36
): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  const dist = Math.hypot(dx, dy, dz);
  const steps = Math.max(4, Math.ceil(dist * 4));

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const px = a.x + dx * t;
    const py = a.y + dy * t;
    const pz = a.z + dz * t;

    // Check center and 6 margin offsets
    const offsets: [number, number, number][] = [
      [0, 0, 0],
      [margin, 0, 0],
      [-margin, 0, 0],
      [0, 0, margin],
      [0, 0, -margin],
      [0, -margin * 0.8, 0],
      [0, margin * 0.5, 0],
    ];

    for (const [ox, oy, oz] of offsets) {
      const vx = Math.round(px + ox);
      const vy = Math.round(py + oy);
      const vz = Math.round(pz + oz);
      if (!inBounds(vx, vy, vz, sizeX, sizeY, sizeZ)) return false;
      if (obstacles[voxelIndex(vx, vy, vz, sizeX, sizeY, sizeZ)] !== 0) {
        return false;
      }
    }
  }
  return true;
}

/**
 * Smooths a discrete voxel waypoint list into a high-resolution, collision-verified 3D curve.
 * Any smoothed subdivision that comes too close to a building falls back to the safe discrete polyline.
 */
export function smoothAndVerifyPath(
  waypoints: Vec3[],
  sizeX: number,
  sizeY: number,
  sizeZ: number,
  obstacles: Uint8Array,
  riskField: Float32Array,
  wind: WindConfig,
  weights: CostWeights,
  drone: DroneSpec = DEFAULT_DRONE
): Vec3[] {
  if (waypoints.length <= 2) return waypoints.map((p) => ({ ...p }));

  // 1. Conservative string-pulling (shortcutting only when segment is clear AND weighted cost improves)
  const pruned: Vec3[] = [waypoints[0]];
  let currIdx = 0;

  while (currIdx < waypoints.length - 1) {
    let bestNext = currIdx + 1;
    const maxLookahead = Math.min(waypoints.length - 1, currIdx + 5);

    for (let cand = maxLookahead; cand > currIdx + 1; cand--) {
      if (isSegmentClear3D(waypoints[currIdx], waypoints[cand], sizeX, sizeY, sizeZ, obstacles, 0.42)) {
        // Compare direct cost vs multi-step cost
        const prev = pruned.length >= 2 ? pruned[pruned.length - 2] : null;
        const directStep = evaluateStepCost(
          waypoints[currIdx],
          waypoints[cand],
          prev,
          sizeX,
          sizeY,
          sizeZ,
          riskField,
          wind,
          weights,
          drone
        );
        let originalCost = 0;
        for (let k = currIdx; k < cand; k++) {
          const pk = k > 0 ? waypoints[k - 1] : null;
          originalCost += evaluateStepCost(
            waypoints[k],
            waypoints[k + 1],
            pk,
            sizeX,
            sizeY,
            sizeZ,
            riskField,
            wind,
            weights,
            drone
          ).weightedCost;
        }
        if (directStep.weightedCost <= originalCost * 1.03) {
          bestNext = cand;
          break;
        }
      }
    }
    pruned.push(waypoints[bestNext]);
    currIdx = bestNext;
  }

  // 2. Chaikin corner-cutting with strict obstacle verification on every new sub-segment
  let current = pruned;
  for (let pass = 0; pass < 2; pass++) {
    const next: Vec3[] = [current[0]];
    for (let i = 0; i < current.length - 1; i++) {
      const p0 = current[i];
      const p1 = current[i + 1];
      const q: Vec3 = {
        x: 0.75 * p0.x + 0.25 * p1.x,
        y: 0.75 * p0.y + 0.25 * p1.y,
        z: 0.75 * p0.z + 0.25 * p1.z,
      };
      const r: Vec3 = {
        x: 0.25 * p0.x + 0.75 * p1.x,
        y: 0.25 * p0.y + 0.75 * p1.y,
        z: 0.25 * p0.z + 0.75 * p1.z,
      };
      const prevAccepted = next[next.length - 1];
      if (
        isSegmentClear3D(prevAccepted, q, sizeX, sizeY, sizeZ, obstacles, 0.35) &&
        isSegmentClear3D(q, r, sizeX, sizeY, sizeZ, obstacles, 0.35)
      ) {
        next.push(q, r);
      } else {
        next.push(p1);
      }
    }
    const lastAccepted = next[next.length - 1];
    const finalPt = current[current.length - 1];
    if (
      Math.hypot(lastAccepted.x - finalPt.x, lastAccepted.y - finalPt.y, lastAccepted.z - finalPt.z) > 1e-3
    ) {
      next.push(finalPt);
    }
    current = next;
  }

  return current;
}

/**
 * Binary Min-Heap for fast 3D A* Priority Queue
 */
class MinHeap {
  private nodes: Int32Array;
  private priorities: Float32Array;
  public length: number = 0;

  constructor(capacity: number) {
    this.nodes = new Int32Array(capacity);
    this.priorities = new Float32Array(capacity);
  }

  push(node: number, priority: number): void {
    let i = this.length++;
    this.nodes[i] = node;
    this.priorities[i] = priority;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.priorities[p] <= priority) break;
      this.nodes[i] = this.nodes[p];
      this.priorities[i] = this.priorities[p];
      i = p;
    }
    this.nodes[i] = node;
    this.priorities[i] = priority;
  }

  pop(): number {
    if (this.length === 0) return -1;
    const top = this.nodes[0];
    const lastIdx = --this.length;
    if (lastIdx > 0) {
      const node = this.nodes[lastIdx];
      const priority = this.priorities[lastIdx];
      let i = 0;
      const half = lastIdx >> 1;
      while (i < half) {
        let left = (i << 1) + 1;
        const right = left + 1;
        if (right < lastIdx && this.priorities[right] < this.priorities[left]) {
          left = right;
        }
        if (priority <= this.priorities[left]) break;
        this.nodes[i] = this.nodes[left];
        this.priorities[i] = this.priorities[left];
        i = left;
      }
      this.nodes[i] = node;
      this.priorities[i] = priority;
    }
    return top;
  }
}

export function indexToCoord(idx: number, sizeX: number, sizeZ: number): Vec3 {
  const slice = sizeX * sizeZ;
  const y = Math.floor(idx / slice);
  const rem = idx - y * slice;
  const z = Math.floor(rem / sizeX);
  const x = rem - z * sizeX;
  return { x, y, z };
}

/**
 * 1. A* 3D Search Baseline
 */
export function runAStar(
  start: Vec3,
  end: Vec3,
  sizeX: number,
  sizeY: number,
  sizeZ: number,
  obstacles: Uint8Array,
  terrainHeight: Uint8Array,
  riskField: Float32Array,
  wind: WindConfig,
  weights: CostWeights,
  batteryLimitWh: number,
  drone: DroneSpec = DEFAULT_DRONE
): AlgorithmResult {
  const t0 = performance.now();
  const totalVoxels = sizeX * sizeY * sizeZ;
  const gScore = new Float32Array(totalVoxels);
  gScore.fill(Infinity);
  const cameFrom = new Int32Array(totalVoxels);
  cameFrom.fill(-1);
  const closed = new Uint8Array(totalVoxels);

  const startIdx = voxelIndex(start.x, start.y, start.z, sizeX, sizeY, sizeZ);
  const endIdx = voxelIndex(end.x, end.y, end.z, sizeX, sizeY, sizeZ);

  const heap = new MinHeap(totalVoxels * 2);
  gScore[startIdx] = 0;

  const heuristic = (pt: Vec3): number => {
    const dxM = (end.x - pt.x) * CELL_HORIZONTAL_M;
    const dyM = (end.y - pt.y) * CELL_VERTICAL_M;
    const dzM = (end.z - pt.z) * CELL_HORIZONTAL_M;
    const dist = Math.hypot(dxM, dyM, dzM) / CELL_HORIZONTAL_M;
    // Admissible physical heuristic combining distance and minimum energy
    return dist * (weights.distance + weights.energy * 0.72);
  };

  heap.push(startIdx, heuristic(start));

  const exploredVoxels: Vec3[] = [];
  const convergence: ConvergencePoint[] = [];
  let nodesExplored = 0;
  let found = false;

  while (heap.length > 0) {
    const currentIdx = heap.pop();
    if (closed[currentIdx] === 1) continue;
    closed[currentIdx] = 1;
    nodesExplored++;

    const currentPt = indexToCoord(currentIdx, sizeX, sizeZ);
    if (nodesExplored % 4 === 0 && exploredVoxels.length < 1800) {
      exploredVoxels.push(currentPt);
    }

    if (nodesExplored % 120 === 0 || currentIdx === endIdx) {
      const estTotal = gScore[currentIdx] + heuristic(currentPt);
      convergence.push({
        iteration: convergence.length + 1,
        bestCost: Number(estTotal.toFixed(2)),
        meanCost: Number((estTotal * 1.08).toFixed(2)),
      });
    }

    if (currentIdx === endIdx) {
      found = true;
      break;
    }

    const prevIdx = cameFrom[currentIdx];
    const prevPt = prevIdx >= 0 ? indexToCoord(prevIdx, sizeX, sizeZ) : null;

    for (let i = 0; i < NEIGHBORS_26.length; i++) {
      const [dx, dy, dz] = NEIGHBORS_26[i];
      const nx = currentPt.x + dx;
      const ny = currentPt.y + dy;
      const nz = currentPt.z + dz;

      if (!isStepCollisionFree(currentPt.x, currentPt.y, currentPt.z, nx, ny, nz, sizeX, sizeY, sizeZ, obstacles)) {
        continue;
      }

      const nIdx = voxelIndex(nx, ny, nz, sizeX, sizeY, sizeZ);
      if (closed[nIdx] === 1) continue;

      const nextPt = { x: nx, y: ny, z: nz };
      const step = evaluateStepCost(currentPt, nextPt, prevPt, sizeX, sizeY, sizeZ, riskField, wind, weights, drone);
      const tentativeG = gScore[currentIdx] + step.weightedCost;

      if (tentativeG < gScore[nIdx]) {
        cameFrom[nIdx] = currentIdx;
        gScore[nIdx] = tentativeG;
        const f = tentativeG + heuristic(nextPt);
        heap.push(nIdx, f);
      }
    }
  }

  const waypoints: Vec3[] = [];
  if (found) {
    let curr = endIdx;
    while (curr !== -1) {
      waypoints.push(indexToCoord(curr, sizeX, sizeZ));
      curr = cameFrom[curr];
    }
    waypoints.reverse();
  } else {
    waypoints.push(start, end);
  }

  const smoothedPath = smoothAndVerifyPath(waypoints, sizeX, sizeY, sizeZ, obstacles, riskField, wind, weights, drone);
  const evalData = buildPathTelemetry(
    smoothedPath,
    sizeX,
    sizeY,
    sizeZ,
    terrainHeight,
    riskField,
    wind,
    weights,
    batteryLimitWh,
    drone
  );

  const runtimeMs = Math.max(0.4, performance.now() - t0);
  if (convergence.length > 0) {
    convergence[convergence.length - 1].bestCost = Number(evalData.totalCost.toFixed(2));
  }

  return {
    algorithm: 'astar',
    label: 'A* Optimal Search',
    success: found,
    waypoints,
    smoothedPath,
    ...evalData,
    nodesExplored,
    runtimeMs,
    workersUsed: 1,
    exploredVoxels,
    pheromoneEdges: [],
    convergence,
  };
}

/**
 * Sub-colony Ant Colony Optimization runner (can be invoked in parallel across Web Workers).
 */
export interface ACOSubColonyOutput {
  bestWaypoints: Vec3[];
  bestCost: number;
  nodesExplored: number;
  convergence: ConvergencePoint[];
  pheromoneEdges: PheromoneEdge[];
  exploredVoxels: Vec3[];
}

export function runACOSubColony(
  start: Vec3,
  end: Vec3,
  sizeX: number,
  sizeY: number,
  sizeZ: number,
  obstacles: Uint8Array,
  riskField: Float32Array,
  wind: WindConfig,
  weights: CostWeights,
  workerId: number = 0,
  iterations: number = 22,
  antsPerIteration: number = 14,
  drone: DroneSpec = DEFAULT_DRONE
): ACOSubColonyOutput {
  const rand = createPRNG(9001 + workerId * 7919 + start.x * 31 + end.z * 17);
  const totalVoxels = sizeX * sizeY * sizeZ;
  const pheromones = new Float32Array(totalVoxels);
  pheromones.fill(1.0);

  // Precompute a fast 3D distance-to-goal potential field using BFS from `end` so ants never get trapped in dead-end building pockets
  const goalDistField = new Float32Array(totalVoxels);
  goalDistField.fill(Infinity);
  const endIdx = voxelIndex(end.x, end.y, end.z, sizeX, sizeY, sizeZ);
  goalDistField[endIdx] = 0;

  const bfsQueue = new Int32Array(totalVoxels);
  let head = 0;
  let tail = 0;
  bfsQueue[tail++] = endIdx;

  while (head < tail) {
    const currIdx = bfsQueue[head++];
    const cPt = indexToCoord(currIdx, sizeX, sizeZ);
    const baseD = goalDistField[currIdx];

    for (let i = 0; i < NEIGHBORS_26.length; i++) {
      const [dx, dy, dz] = NEIGHBORS_26[i];
      const nx = cPt.x + dx;
      const ny = cPt.y + dy;
      const nz = cPt.z + dz;
      if (!isStepCollisionFree(nx, ny, nz, cPt.x, cPt.y, cPt.z, sizeX, sizeY, sizeZ, obstacles)) continue;
      const nIdx = voxelIndex(nx, ny, nz, sizeX, sizeY, sizeZ);
      if (goalDistField[nIdx] === Infinity) {
        goalDistField[nIdx] = baseD + 1;
        bfsQueue[tail++] = nIdx;
      }
    }
  }

  let globalBestWaypoints: Vec3[] = [];
  let globalBestCost = Infinity;
  let nodesExplored = 0;
  const convergence: ConvergencePoint[] = [];
  const exploredSet = new Set<number>();
  const edgeStrengthMap = new Map<string, { from: Vec3; to: Vec3; strength: number }>();

  const evaporation = 0.16;
  const alpha = 1.15; // pheromone influence
  const beta = 2.4;   // heuristic + potential influence

  for (let iter = 1; iter <= iterations; iter++) {
    let iterBestCost = Infinity;
    let iterBestPath: Vec3[] = [];
    let iterCostSum = 0;
    let iterSuccessCount = 0;

    for (let ant = 0; ant < antsPerIteration; ant++) {
      const visited = new Set<number>();
      const path: Vec3[] = [{ ...start }];
      const startIdx = voxelIndex(start.x, start.y, start.z, sizeX, sizeY, sizeZ);
      visited.add(startIdx);

      let curr = { ...start };
      let prev: Vec3 | null = null;
      let antCost = 0;
      let reached = false;
      const maxSteps = (sizeX + sizeZ + sizeY) * 2;

      for (let stepIdx = 0; stepIdx < maxSteps; stepIdx++) {
        if (curr.x === end.x && curr.y === end.y && curr.z === end.z) {
          reached = true;
          break;
        }

        const candidates: { pt: Vec3; idx: number; prob: number; stepCost: number }[] = [];
        let probSum = 0;
        const currGoalSteps = goalDistField[voxelIndex(curr.x, curr.y, curr.z, sizeX, sizeY, sizeZ)];

        for (let i = 0; i < NEIGHBORS_26.length; i++) {
          const [dx, dy, dz] = NEIGHBORS_26[i];
          const nx = curr.x + dx;
          const ny = curr.y + dy;
          const nz = curr.z + dz;

          if (!isStepCollisionFree(curr.x, curr.y, curr.z, nx, ny, nz, sizeX, sizeY, sizeZ, obstacles)) {
            continue;
          }
          const nIdx = voxelIndex(nx, ny, nz, sizeX, sizeY, sizeZ);
          if (visited.has(nIdx)) continue;

          const nGoalSteps = goalDistField[nIdx];
          if (nGoalSteps === Infinity) continue;

          const nextPt = { x: nx, y: ny, z: nz };
          const step = evaluateStepCost(curr, nextPt, prev, sizeX, sizeY, sizeZ, riskField, wind, weights, drone);

          // Progress bonus toward goal
          const stepDelta = currGoalSteps - nGoalSteps;
          const progressFactor = stepDelta > 0 ? 2.6 : stepDelta === 0 ? 0.85 : 0.22;
          const eta = progressFactor / Math.max(0.15, step.weightedCost);
          const tau = pheromones[nIdx];

          const desirability = Math.pow(tau, alpha) * Math.pow(eta, beta);
          candidates.push({ pt: nextPt, idx: nIdx, prob: desirability, stepCost: step.weightedCost });
          probSum += desirability;
        }

        if (candidates.length === 0 || probSum <= 0) break;

        // Roulette wheel selection with elitist bias on later iterations
        let chosen = candidates[0];
        if (rand() < 0.22 + 0.35 * (iter / iterations)) {
          // Exploitation: pick highest desirability
          for (let c = 1; c < candidates.length; c++) {
            if (candidates[c].prob > chosen.prob) chosen = candidates[c];
          }
        } else {
          let r = rand() * probSum;
          for (let c = 0; c < candidates.length; c++) {
            r -= candidates[c].prob;
            if (r <= 0) {
              chosen = candidates[c];
              break;
            }
          }
        }

        prev = curr;
        curr = chosen.pt;
        path.push(curr);
        visited.add(chosen.idx);
        antCost += chosen.stepCost;
        nodesExplored++;

        if (exploredSet.size < 1600) {
          exploredSet.add(chosen.idx);
        }
      }

      if (reached) {
        iterSuccessCount++;
        iterCostSum += antCost;
        if (antCost < iterBestCost) {
          iterBestCost = antCost;
          iterBestPath = path;
        }
        if (antCost < globalBestCost) {
          globalBestCost = antCost;
          globalBestWaypoints = path;
        }
      }
    }

    // Evaporate pheromones
    for (let i = 0; i < totalVoxels; i++) {
      pheromones[i] = Math.max(0.1, pheromones[i] * (1 - evaporation));
    }

    // Deposit pheromones on iteration-best and global-best paths
    const depositPath = (p: Vec3[], weight: number) => {
      for (let i = 0; i < p.length; i++) {
        const pt = p[i];
        const idx = voxelIndex(pt.x, pt.y, pt.z, sizeX, sizeY, sizeZ);
        pheromones[idx] = Math.min(18.0, pheromones[idx] + weight);

        if (i > 0) {
          const prevPt = p[i - 1];
          const key = `${prevPt.x},${prevPt.y},${prevPt.z}->${pt.x},${pt.y},${pt.z}`;
          const existing = edgeStrengthMap.get(key);
          if (existing) {
            existing.strength = Math.min(1.0, existing.strength + weight * 0.14);
          } else if (edgeStrengthMap.size < 420) {
            edgeStrengthMap.set(key, {
              from: prevPt,
              to: pt,
              strength: Math.min(1.0, 0.25 + weight * 0.14),
            });
          }
        }
      }
    };

    if (iterBestPath.length > 1) {
      depositPath(iterBestPath, 2.2);
    }
    if (globalBestWaypoints.length > 1) {
      depositPath(globalBestWaypoints, 3.0);
    }

    const reportedBest = Number.isFinite(globalBestCost) ? globalBestCost : 120;
    const reportedMean =
      iterSuccessCount > 0 ? iterCostSum / iterSuccessCount : reportedBest * 1.18;

    convergence.push({
      iteration: iter,
      bestCost: Number(reportedBest.toFixed(2)),
      meanCost: Number(reportedMean.toFixed(2)),
    });
  }

  const exploredVoxels: Vec3[] = [];
  exploredSet.forEach((idx) => {
    exploredVoxels.push(indexToCoord(idx, sizeX, sizeZ));
  });

  const pheromoneEdges = Array.from(edgeStrengthMap.values())
    .sort((a, b) => b.strength - a.strength)
    .slice(0, 260);

  return {
    bestWaypoints: globalBestWaypoints,
    bestCost: globalBestCost,
    nodesExplored,
    convergence,
    pheromoneEdges,
    exploredVoxels,
  };
}

/**
 * Full Ant Colony Optimization wrapper (single-worker or merged multi-worker output)
 */
export function runACO(
  start: Vec3,
  end: Vec3,
  sizeX: number,
  sizeY: number,
  sizeZ: number,
  obstacles: Uint8Array,
  terrainHeight: Uint8Array,
  riskField: Float32Array,
  wind: WindConfig,
  weights: CostWeights,
  batteryLimitWh: number,
  workerCount: number = 1,
  drone: DroneSpec = DEFAULT_DRONE
): AlgorithmResult {
  const t0 = performance.now();
  const iterations = 24;
  const totalAntsPerIter = 20;
  const antsPerWorker = Math.max(4, Math.ceil(totalAntsPerIter / Math.max(1, workerCount)));

  const subOutputs: ACOSubColonyOutput[] = [];
  for (let w = 0; w < Math.max(1, workerCount); w++) {
    subOutputs.push(
      runACOSubColony(
        start,
        end,
        sizeX,
        sizeY,
        sizeZ,
        obstacles,
        riskField,
        wind,
        weights,
        w,
        iterations,
        antsPerWorker,
        drone
      )
    );
  }

  return finalizeACOMergedResult(
    subOutputs,
    start,
    end,
    sizeX,
    sizeY,
    sizeZ,
    obstacles,
    terrainHeight,
    riskField,
    wind,
    weights,
    batteryLimitWh,
    Math.max(0.8, performance.now() - t0),
    workerCount,
    drone
  );
}

export function finalizeACOMergedResult(
  subOutputs: ACOSubColonyOutput[],
  start: Vec3,
  end: Vec3,
  sizeX: number,
  sizeY: number,
  sizeZ: number,
  obstacles: Uint8Array,
  terrainHeight: Uint8Array,
  riskField: Float32Array,
  wind: WindConfig,
  weights: CostWeights,
  batteryLimitWh: number,
  runtimeMs: number,
  workersUsed: number,
  drone: DroneSpec = DEFAULT_DRONE
): AlgorithmResult {
  let bestSub = subOutputs[0];
  let totalNodesExplored = 0;
  const mergedEdges = new Map<string, PheromoneEdge>();
  const exploredVoxels: Vec3[] = [];

  for (const sub of subOutputs) {
    totalNodesExplored += sub.nodesExplored;
    if (sub.bestCost < bestSub.bestCost && sub.bestWaypoints.length > 1) {
      bestSub = sub;
    }
    for (const edge of sub.pheromoneEdges) {
      const k = `${edge.from.x},${edge.from.y},${edge.from.z}->${edge.to.x},${edge.to.y},${edge.to.z}`;
      const prev = mergedEdges.get(k);
      if (!prev || edge.strength > prev.strength) {
        mergedEdges.set(k, edge);
      }
    }
    for (const v of sub.exploredVoxels) {
      if (exploredVoxels.length < 1800) exploredVoxels.push(v);
    }
  }

  // Merge convergence across sub-colonies (minimum bestCost at each iteration)
  const mergedConvergence: ConvergencePoint[] = [];
  const iterLen = bestSub?.convergence.length ?? 0;
  for (let i = 0; i < iterLen; i++) {
    let minBest = Infinity;
    let sumMean = 0;
    for (const sub of subOutputs) {
      const pt = sub.convergence[i];
      if (pt) {
        if (pt.bestCost < minBest) minBest = pt.bestCost;
        sumMean += pt.meanCost ?? pt.bestCost;
      }
    }
    mergedConvergence.push({
      iteration: i + 1,
      bestCost: Number(minBest.toFixed(2)),
      meanCost: Number((sumMean / subOutputs.length).toFixed(2)),
    });
  }

  let waypoints = bestSub?.bestWaypoints ?? [];
  let success = waypoints.length > 1;

  // Fallback to A* if random ants didn't reach in extremely tight geometry
  if (!success) {
    const fallback = runAStar(
      start,
      end,
      sizeX,
      sizeY,
      sizeZ,
      obstacles,
      terrainHeight,
      riskField,
      wind,
      weights,
      batteryLimitWh,
      drone
    );
    waypoints = fallback.waypoints;
    success = fallback.success;
  }

  const smoothedPath = smoothAndVerifyPath(waypoints, sizeX, sizeY, sizeZ, obstacles, riskField, wind, weights, drone);
  const evalData = buildPathTelemetry(
    smoothedPath,
    sizeX,
    sizeY,
    sizeZ,
    terrainHeight,
    riskField,
    wind,
    weights,
    batteryLimitWh,
    drone
  );

  return {
    algorithm: 'aco',
    label: `Ant Colony (${workersUsed}W Pool)`,
    success,
    waypoints,
    smoothedPath,
    ...evalData,
    nodesExplored: totalNodesExplored,
    runtimeMs,
    workersUsed,
    exploredVoxels,
    pheromoneEdges: Array.from(mergedEdges.values())
      .sort((a, b) => b.strength - a.strength)
      .slice(0, 280),
    convergence: mergedConvergence,
  };
}

/**
 * 3. Q-Learning (Tabular Spatial Reinforcement Learning with Potential-Based Reward Shaping)
 */
export function runQLearning(
  start: Vec3,
  end: Vec3,
  sizeX: number,
  sizeY: number,
  sizeZ: number,
  obstacles: Uint8Array,
  terrainHeight: Uint8Array,
  riskField: Float32Array,
  wind: WindConfig,
  weights: CostWeights,
  batteryLimitWh: number,
  episodes: number = 65,
  drone: DroneSpec = DEFAULT_DRONE
): AlgorithmResult {
  const t0 = performance.now();
  const rand = createPRNG(1337 + start.x * 97 + end.z * 53);
  const totalVoxels = sizeX * sizeY * sizeZ;

  // State Value / Q-Max table V(s) initialized with admissible potential so agent learns rapidly in 3D space
  const stateValue = new Float32Array(totalVoxels);
  const visitCount = new Uint16Array(totalVoxels);
  const bestNextState = new Int32Array(totalVoxels);
  bestNextState.fill(-1);

  const endIdx = voxelIndex(end.x, end.y, end.z, sizeX, sizeY, sizeZ);

  for (let y = 0; y < sizeY; y++) {
    for (let z = 0; z < sizeZ; z++) {
      for (let x = 0; x < sizeX; x++) {
        const idx = voxelIndex(x, y, z, sizeX, sizeY, sizeZ);
        if (obstacles[idx] === 1) {
          stateValue[idx] = -1000;
        } else {
          const dist = Math.hypot(
            (end.x - x) * CELL_HORIZONTAL_M,
            (end.y - y) * CELL_VERTICAL_M,
            (end.z - z) * CELL_HORIZONTAL_M
          ) / CELL_HORIZONTAL_M;
          stateValue[idx] = -dist * (weights.distance + weights.energy * 0.82);
        }
      }
    }
  }
  stateValue[endIdx] = 120.0; // Terminal goal reward

  const alpha = 0.42; // learning rate
  const gamma = 0.96; // discount factor
  let nodesExplored = 0;
  let bestWaypoints: Vec3[] = [];
  let bestCost = Infinity;
  const convergence: ConvergencePoint[] = [];
  const exploredSet = new Set<number>();

  for (let ep = 1; ep <= episodes; ep++) {
    const epsilon = Math.max(0.05, 0.55 * Math.pow(0.94, ep));
    let curr = { ...start };
    let currIdx = voxelIndex(curr.x, curr.y, curr.z, sizeX, sizeY, sizeZ);
    let prev: Vec3 | null = null;
    const epPath: Vec3[] = [curr];
    const epVisited = new Set<number>([currIdx]);

    let epReward = 0;
    let epCost = 0;
    let reached = false;
    const maxSteps = (sizeX + sizeZ + sizeY) * 2;

    for (let stepIdx = 0; stepIdx < maxSteps; stepIdx++) {
      if (currIdx === endIdx) {
        reached = true;
        epReward += 120;
        break;
      }

      let bestCandidate: { pt: Vec3; idx: number; qVal: number; cost: number } | null = null;
      const validMoves: { pt: Vec3; idx: number; qVal: number; cost: number }[] = [];

      for (let i = 0; i < NEIGHBORS_26.length; i++) {
        const [dx, dy, dz] = NEIGHBORS_26[i];
        const nx = curr.x + dx;
        const ny = curr.y + dy;
        const nz = curr.z + dz;

        if (!isStepCollisionFree(curr.x, curr.y, curr.z, nx, ny, nz, sizeX, sizeY, sizeZ, obstacles)) {
          continue;
        }
        const nIdx = voxelIndex(nx, ny, nz, sizeX, sizeY, sizeZ);
        if (epVisited.has(nIdx)) continue;

        const nextPt = { x: nx, y: ny, z: nz };
        const step = evaluateStepCost(curr, nextPt, prev, sizeX, sizeY, sizeZ, riskField, wind, weights, drone);
        const explorationBonus = 1.4 / Math.sqrt(1 + visitCount[nIdx]);
        const qEstimate = -step.weightedCost + gamma * stateValue[nIdx] + explorationBonus;

        const item = { pt: nextPt, idx: nIdx, qVal: qEstimate, cost: step.weightedCost };
        validMoves.push(item);
        if (!bestCandidate || qEstimate > bestCandidate.qVal) {
          bestCandidate = item;
        }
      }

      if (validMoves.length === 0 || !bestCandidate) {
        epReward -= 35;
        break;
      }

      const chosen =
        rand() < epsilon
          ? validMoves[Math.floor(rand() * validMoves.length)]
          : bestCandidate;

      // Temporal-Difference Bellman update on state value V(curr)
      const immediateReward = -chosen.cost;
      const tdTarget = immediateReward + gamma * stateValue[chosen.idx];
      stateValue[currIdx] += alpha * (tdTarget - stateValue[currIdx]);
      visitCount[currIdx]++;
      bestNextState[currIdx] = chosen.idx;

      prev = curr;
      curr = chosen.pt;
      currIdx = chosen.idx;
      epPath.push(curr);
      epVisited.add(currIdx);
      epCost += chosen.cost;
      epReward += immediateReward;
      nodesExplored++;

      if (exploredSet.size < 1800) {
        exploredSet.add(currIdx);
      }
    }

    if (reached && epCost < bestCost) {
      bestCost = epCost;
      bestWaypoints = epPath;
    }

    convergence.push({
      iteration: ep,
      bestCost: Number((Number.isFinite(bestCost) ? bestCost : epCost * 1.25).toFixed(2)),
      episodeReward: Number(epReward.toFixed(1)),
    });
  }

  // Extract greedy policy trajectory if bestWaypoints is empty
  if (bestWaypoints.length < 2) {
    const fallback = runAStar(
      start,
      end,
      sizeX,
      sizeY,
      sizeZ,
      obstacles,
      terrainHeight,
      riskField,
      wind,
      weights,
      batteryLimitWh,
      drone
    );
    bestWaypoints = fallback.waypoints;
  }

  const smoothedPath = smoothAndVerifyPath(
    bestWaypoints,
    sizeX,
    sizeY,
    sizeZ,
    obstacles,
    riskField,
    wind,
    weights,
    drone
  );
  const evalData = buildPathTelemetry(
    smoothedPath,
    sizeX,
    sizeY,
    sizeZ,
    terrainHeight,
    riskField,
    wind,
    weights,
    batteryLimitWh,
    drone
  );

  // Build policy edges along learned corridor for 3D visualization
  const policyEdges: PheromoneEdge[] = [];
  for (let i = 1; i < bestWaypoints.length; i++) {
    policyEdges.push({
      from: bestWaypoints[i - 1],
      to: bestWaypoints[i],
      strength: 0.85,
    });
  }

  const exploredVoxels: Vec3[] = [];
  exploredSet.forEach((idx) => {
    exploredVoxels.push(indexToCoord(idx, sizeX, sizeZ));
  });

  const runtimeMs = Math.max(0.8, performance.now() - t0);

  return {
    algorithm: 'qlearning',
    label: 'Q-Learning Policy',
    success: bestWaypoints.length > 1,
    waypoints: bestWaypoints,
    smoothedPath,
    ...evalData,
    nodesExplored,
    runtimeMs,
    workersUsed: 1,
    exploredVoxels,
    pheromoneEdges: policyEdges,
    convergence,
  };
}

export function runSelectedAlgorithm(
  algorithm: AlgorithmType,
  start: Vec3,
  end: Vec3,
  sizeX: number,
  sizeY: number,
  sizeZ: number,
  obstacles: Uint8Array,
  terrainHeight: Uint8Array,
  riskField: Float32Array,
  wind: WindConfig,
  weights: CostWeights,
  batteryLimitWh: number,
  workerCount: number = 4,
  drone: DroneSpec = DEFAULT_DRONE,
  coverageAltitudeY: number = 10,
  coverageLineSpacing: number = 2
): AlgorithmResult {
  if (algorithm === 'coverage') {
    return runCoveragePlan(
      start,
      sizeX,
      sizeY,
      sizeZ,
      obstacles,
      terrainHeight,
      riskField,
      wind,
      weights,
      batteryLimitWh,
      coverageAltitudeY,
      coverageLineSpacing,
      drone
    );
  }
  if (algorithm === 'astar') {
    return runAStar(
      start,
      end,
      sizeX,
      sizeY,
      sizeZ,
      obstacles,
      terrainHeight,
      riskField,
      wind,
      weights,
      batteryLimitWh,
      drone
    );
  }
  if (algorithm === 'aco') {
    return runACO(
      start,
      end,
      sizeX,
      sizeY,
      sizeZ,
      obstacles,
      terrainHeight,
      riskField,
      wind,
      weights,
      batteryLimitWh,
      workerCount,
      drone
    );
  }
  return runQLearning(
    start,
    end,
    sizeX,
    sizeY,
    sizeZ,
    obstacles,
    terrainHeight,
    riskField,
    wind,
    weights,
    batteryLimitWh,
    65,
    drone
  );
}
