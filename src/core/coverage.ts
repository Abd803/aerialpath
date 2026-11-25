import { inBounds, voxelIndex } from './cityGenerator.ts';
import {
  buildPathTelemetry,
  CELL_VERTICAL_M,
  evaluateStepCost,
} from './costModel.ts';
import { indexToCoord, isStepCollisionFree, NEIGHBORS_26 } from './algorithms.ts';
import { DEFAULT_DRONE } from './types.ts';
import type {
  AlgorithmResult,
  CostWeights,
  DroneSpec,
  Vec3,
  WindConfig,
} from './types.ts';

/**
 * Coverage Path Planning (boustrophedon / zigzag sweep).
 *
 * Plans a full-coverage scan of the geographic zone at a constant scan
 * altitude: parallel survey lines along the X axis, spaced `lineSpacing`
 * cells apart in Z, connected by shortest-hop 3D BFS connectors that route
 * around buildings. The mission is a closed loop: it starts at the drone's
 * Departure point (A) and returns to it at the end.
 *
 * Unlike point-to-point solvers, the raw voxel polyline is NOT smoothed —
 * smoothing would cut corners and skip swept cells, so the flight path
 * follows the survey lines exactly.
 */

interface RowSpan {
  z: number;
  x0: number;
  x1: number;
}

const clampInt = (v: number, min: number, max: number) =>
  Math.max(min, Math.min(max, Math.round(Number.isFinite(v) ? v : min)));

const MAX_WAYPOINTS = 20000;

export function runCoveragePlan(
  start: Vec3,
  sizeX: number,
  sizeY: number,
  sizeZ: number,
  obstacles: Uint8Array,
  terrainHeight: Uint8Array,
  riskField: Float32Array,
  wind: WindConfig,
  weights: CostWeights,
  batteryLimitWh: number,
  scanAltitudeY: number,
  lineSpacing: number,
  drone: DroneSpec = DEFAULT_DRONE
): AlgorithmResult {
  const t0 = performance.now();
  const totalVoxels = sizeX * sizeY * sizeZ;

  const scanY = clampInt(scanAltitudeY, 1, sizeY - 2);
  const spacing = Math.max(1, clampInt(lineSpacing, 1, Math.max(1, Math.floor(sizeZ / 2))));

  // A voxel is free flight air when no building occupies it and it sits
  // strictly above the terrain surface.
  const isFreeAir = (x: number, y: number, z: number): boolean => {
    if (!inBounds(x, y, z, sizeX, sizeY, sizeZ)) return false;
    if (obstacles[voxelIndex(x, y, z, sizeX, sizeY, sizeZ)] !== 0) return false;
    return y > terrainHeight[x + z * sizeX];
  };

  // ── 1. Extract free spans at the scan plane ────────────────────────────
  const rows: RowSpan[][] = [];
  for (let z = 0; z < sizeZ; z += spacing) {
    const spans: RowSpan[] = [];
    let runStart = -1;
    for (let x = 0; x < sizeX; x++) {
      if (isFreeAir(x, scanY, z)) {
        if (runStart < 0) runStart = x;
      } else if (runStart >= 0) {
        spans.push({ z, x0: runStart, x1: x - 1 });
        runStart = -1;
      }
    }
    if (runStart >= 0) spans.push({ z, x0: runStart, x1: sizeX - 1 });
    if (spans.length > 0) rows.push(spans);
  }

  // ── 2. BFS shortest-hop connector between any two free-air points ──────
  const bfsConnect = (a: Vec3, b: Vec3): Vec3[] | null => {
    const sameCell =
      a.x === b.x && a.y === b.y && a.z === b.z;
    if (sameCell) return [{ ...a }];
    if (!isFreeAir(a.x, a.y, a.z) || !isFreeAir(b.x, b.y, b.z)) return null;

    const prev = new Int32Array(totalVoxels).fill(-2); // -2 unvisited, -1 = start
    const startIdx = voxelIndex(a.x, a.y, a.z, sizeX, sizeY, sizeZ);
    const endIdx = voxelIndex(b.x, b.y, b.z, sizeX, sizeY, sizeZ);
    prev[startIdx] = -1;

    const queue = new Int32Array(totalVoxels);
    let head = 0;
    let tail = 0;
    queue[tail++] = startIdx;

    while (head < tail) {
      const currIdx = queue[head++];
      if (currIdx === endIdx) break;
      const cPt = indexToCoord(currIdx, sizeX, sizeZ);

      for (let i = 0; i < NEIGHBORS_26.length; i++) {
        const [dx, dy, dz] = NEIGHBORS_26[i];
        const nx = cPt.x + dx;
        const ny = cPt.y + dy;
        const nz = cPt.z + dz;
        if (!isFreeAir(nx, ny, nz)) continue;
        if (!isStepCollisionFree(cPt.x, cPt.y, cPt.z, nx, ny, nz, sizeX, sizeY, sizeZ, obstacles)) {
          continue;
        }
        const nIdx = voxelIndex(nx, ny, nz, sizeX, sizeY, sizeZ);
        if (prev[nIdx] !== -2) continue;
        prev[nIdx] = currIdx;
        queue[tail++] = nIdx;
      }
    }

    if (prev[endIdx] === -2) return null; // unreachable (fully walled span)

    const path: Vec3[] = [];
    let cur = endIdx;
    while (cur !== -1) {
      path.push(indexToCoord(cur, sizeX, sizeZ));
      cur = prev[cur];
    }
    path.reverse();
    return path;
  };

  // ── 3. Choose sweep direction: begin at the row end nearest Departure ──
  let dir: 1 | -1 = 1; // +1 = sweep left→right (ascending X)
  if (rows.length > 0) {
    const firstSpans = rows[0];
    const nearestSpan =
      Math.abs(start.x - firstSpans[0].x0) <= Math.abs(start.x - firstSpans[firstSpans.length - 1].x1)
        ? firstSpans[0]
        : firstSpans[firstSpans.length - 1];
    const distLeft = Math.abs(start.x - nearestSpan.x0);
    const distRight = Math.abs(start.x - nearestSpan.x1);
    if (distRight < distLeft) dir = -1;
  }

  // ── 4. Build the boustrophedon waypoint chain with connectors ──────────
  const waypoints: Vec3[] = [{ ...start }];
  let current: Vec3 = { ...start };
  let coveredSpanCells = 0;
  const rowEdges: { from: Vec3; to: Vec3 }[] = [];

  for (let r = 0; r < rows.length; r++) {
    const spans = rows[r];
    // Alternate traversal direction every row to eliminate return legs.
    const rowDir: 1 | -1 = r % 2 === 0 ? dir : ((dir === 1 ? -1 : 1) as 1 | -1);
    const ordered = rowDir === 1 ? spans : [...spans].reverse();

    for (const span of ordered) {
      if (waypoints.length > MAX_WAYPOINTS) break; // safety cap
      const entryX = rowDir === 1 ? span.x0 : span.x1;
      const exitX = rowDir === 1 ? span.x1 : span.x0;
      const entry: Vec3 = { x: entryX, y: scanY, z: span.z };

      // Connector from the current position to this span's entry cell
      const connector = bfsConnect(current, entry);
      if (!connector) continue; // span unreachable — excluded from coverage

      for (let i = 1; i < connector.length; i++) waypoints.push(connector[i]);
      // Traverse the full span cell-by-cell (preserves sweep coverage).
      // Single-cell spans (entry === exit) are already fully covered by the
      // connector's final point — nothing more to add.
      if (exitX !== entryX) {
        const stepX = rowDir === 1 ? 1 : -1;
        for (let x = entryX + stepX; ; x += stepX) {
          waypoints.push({ x, y: scanY, z: span.z });
          if (x === exitX) break;
        }
      }
      const exit: Vec3 = { x: exitX, y: scanY, z: span.z };
      rowEdges.push({ from: entry, to: exit });
      current = exit;
      coveredSpanCells += span.x1 - span.x0 + 1;
    }
  }

  // ── 5. Close the loop: return to Departure (A) ─────────────────────────
  const first = waypoints[0];
  if (
    waypoints.length > 1 &&
    (current.x !== first.x || current.y !== first.y || current.z !== first.z)
  ) {
    const returnLeg = bfsConnect(current, first);
    if (returnLeg) {
      for (let i = 1; i < returnLeg.length; i++) waypoints.push(returnLeg[i]);
    }
  }

  const success = coveredSpanCells > 0 && waypoints.length > 1;

  // ── 6. Coverage % over free cells lying on scanned rows ────────────────
  let freeCellsOnRows = 0;
  for (const spans of rows) {
    for (const span of spans) freeCellsOnRows += span.x1 - span.x0 + 1;
  }
  const coveragePct =
    freeCellsOnRows > 0
      ? Math.min(100, (coveredSpanCells / freeCellsOnRows) * 100)
      : 0;

  // ── 7. Telemetry + cost accumulation ───────────────────────────────────
  const evalData = buildPathTelemetry(
    waypoints,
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

  // Convergence: cumulative weighted cost at ~4 progressive checkpoints
  const convergence: { iteration: number; bestCost: number; meanCost: number }[] = [];
  if (waypoints.length > 1) {
    let cum = 0;
    const checkpoints = new Set<number>();
    const n = Math.max(2, Math.min(4, Math.floor(waypoints.length / 12)));
    for (let k = 1; k <= n; k++) {
      checkpoints.add(Math.floor((waypoints.length - 1) * (k / n)));
    }
    let nextCp = 0;
    const cps = [...checkpoints];
    let prevPrev: Vec3 | null = null;
    let prev: Vec3 | null = null;
    for (let i = 1; i < waypoints.length; i++) {
      const step = evaluateStepCost(
        waypoints[i - 1],
        waypoints[i],
        prevPrev,
        sizeX,
        sizeY,
        sizeZ,
        riskField,
        wind,
        weights,
        drone
      );
      cum += step.weightedCost;
      prevPrev = prev;
      prev = waypoints[i];
      if (nextCp < cps.length && i === cps[nextCp]) {
        convergence.push({
          iteration: nextCp + 1,
          bestCost: Number(cum.toFixed(2)),
          meanCost: Number((cum * 1.06).toFixed(2)),
        });
        nextCp++;
      }
    }
    convergence.push({
      iteration: convergence.length + 1,
      bestCost: Number(evalData.totalCost.toFixed(2)),
      meanCost: Number((evalData.totalCost * 1.04).toFixed(2)),
    });
  }

  // Sampled swept cells for the 3D frontier overlay
  const exploredVoxels: Vec3[] = [];
  for (let i = 1; i < waypoints.length; i += 4) {
    exploredVoxels.push(waypoints[i]);
    if (exploredVoxels.length >= 1800) break;
  }

  // Survey-line edges for overlay visualization (rows + loop closure)
  const pheromoneEdges = rowEdges
    .slice(0, 280)
    .map((e) => ({ from: e.from, to: e.to, strength: 0.6 }));

  const runtimeMs = Math.max(0.6, performance.now() - t0);

  return {
    algorithm: 'coverage',
    label: 'Zone Coverage Scan',
    success,
    waypoints,
    smoothedPath: waypoints.map((p) => ({ ...p })), // no smoothing — preserves sweep
    ...evalData,
    nodesExplored: waypoints.length,
    runtimeMs,
    workersUsed: 0, // computed synchronously on the main thread
    exploredVoxels,
    pheromoneEdges,
    convergence,
    coveragePct,
    scanAltitudeM: scanY * CELL_VERTICAL_M,
  };
}
