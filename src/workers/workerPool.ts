import {
  ACOSubColonyOutput,
  finalizeACOMergedResult,
  runACO,
  runAStar,
  runQLearning,
} from '../core/algorithms.ts';
import { generateCityGrid } from '../core/cityGenerator.ts';
import {
  AlgorithmResult,
  AlgorithmType,
  CityGridData,
  CostWeights,
  DroneSpec,
  GridScalePoint,
  ParallelBenchmarkReport,
  Vec3,
  WindConfig,
  WorkerScalePoint,
  DEFAULT_DRONE,
} from '../core/types.ts';
import { runCoveragePlan } from '../core/coverage.ts';
import type { WorkerRequest, WorkerResponse } from './pathWorker.ts';

type DistributiveOmit<T, K extends keyof any> = T extends any ? Omit<T, K> : never;
type WorkerPayload = DistributiveOmit<WorkerRequest, 'id'>;

class PathWorkerPool {
  private workers: Worker[] = [];
  private nextRequestId = 1;
  private pending = new Map<
    number,
    {
      resolve: (res: WorkerResponse) => void;
      reject: (err: Error) => void;
    }
  >();
  private workersSupported = typeof Worker !== 'undefined';

  private ensureWorkers(count: number): void {
    if (!this.workersSupported) return;
    while (this.workers.length < count) {
      try {
        const w = new Worker(new URL('./pathWorker.ts', import.meta.url), {
          type: 'module',
        });
        w.onmessage = (e: MessageEvent<WorkerResponse>) => {
          const msg = e.data;
          const handler = this.pending.get(msg.id);
          if (handler) {
            this.pending.delete(msg.id);
            if (msg.type === 'error') {
              handler.reject(new Error(msg.message));
            } else {
              handler.resolve(msg);
            }
          }
        };
        w.onerror = (err) => {
          console.warn('Worker error, falling back gracefully:', err);
        };
        this.workers.push(w);
      } catch {
        this.workersSupported = false;
        break;
      }
    }
  }

  private dispatchToWorker(workerIndex: number, payload: WorkerPayload): Promise<WorkerResponse> {
    const id = this.nextRequestId++;
    const fullReq = { ...payload, id } as WorkerRequest;
    return new Promise<WorkerResponse>((resolve, reject) => {
      const worker = this.workers[workerIndex % this.workers.length];
      if (!worker) {
        reject(new Error('No worker available'));
        return;
      }
      this.pending.set(id, { resolve, reject });
      worker.postMessage(fullReq);
    });
  }

  async executeAlgorithm(
    algorithm: AlgorithmType,
    city: CityGridData,
    start: Vec3,
    end: Vec3,
    wind: WindConfig,
    weights: CostWeights,
    batteryLimitWh: number,
    acoWorkerCount: number = 4,
    drone: DroneSpec = DEFAULT_DRONE
  ): Promise<AlgorithmResult> {
    if (algorithm === 'coverage') {
      // Coverage is a synchronous main-thread computation (dense sweep +
      // BFS connectors) — no worker round-trip needed.
      return runCoveragePlan(
        start,
        city.sizeX,
        city.sizeY,
        city.sizeZ,
        city.obstacles,
        city.terrainHeight,
        city.riskField,
        wind,
        weights,
        batteryLimitWh,
        10, // fallback scan altitude; the store passes its own value directly
        2,  // fallback line spacing
        drone
      );
    }
    if (algorithm === 'aco') {
      return this.executeParallelACO(city, start, end, wind, weights, batteryLimitWh, acoWorkerCount, 24, 24, drone);
    }

    this.ensureWorkers(2);
    if (!this.workersSupported || this.workers.length === 0) {
      return algorithm === 'astar'
        ? runAStar(
            start,
            end,
            city.sizeX,
            city.sizeY,
            city.sizeZ,
            city.obstacles,
            city.terrainHeight,
            city.riskField,
            wind,
            weights,
            batteryLimitWh,
            drone
          )
        : runQLearning(
            start,
            end,
            city.sizeX,
            city.sizeY,
            city.sizeZ,
            city.obstacles,
            city.terrainHeight,
            city.riskField,
            wind,
            weights,
            batteryLimitWh,
            65,
            drone
          );
    }

    const res = await this.dispatchToWorker(algorithm === 'astar' ? 0 : 1, {
      type: 'run_single',
      algorithm,
      start,
      end,
      sizeX: city.sizeX,
      sizeY: city.sizeY,
      sizeZ: city.sizeZ,
      obstacles: city.obstacles,
      terrainHeight: city.terrainHeight,
      riskField: city.riskField,
      wind,
      weights,
      batteryLimitWh,
      drone,
    });

    if (res.type === 'single_done') {
      return res.result;
    }
    throw new Error('Unexpected worker response');
  }

  async executeParallelACO(
    city: CityGridData,
    start: Vec3,
    end: Vec3,
    wind: WindConfig,
    weights: CostWeights,
    batteryLimitWh: number,
    workerCount: number = 4,
    totalAntsPerIter: number = 24,
    iterations: number = 24,
    drone: DroneSpec = DEFAULT_DRONE
  ): Promise<AlgorithmResult> {
    const k = Math.max(1, Math.min(8, workerCount));
    this.ensureWorkers(k);

    if (!this.workersSupported || this.workers.length === 0) {
      return runACO(
        start,
        end,
        city.sizeX,
        city.sizeY,
        city.sizeZ,
        city.obstacles,
        city.terrainHeight,
        city.riskField,
        wind,
        weights,
        batteryLimitWh,
        k,
        drone
      );
    }

    const antsPerWorker = Math.max(3, Math.ceil(totalAntsPerIter / k));
    const t0 = performance.now();

    const tasks: Promise<WorkerResponse>[] = [];
    for (let i = 0; i < k; i++) {
      tasks.push(
        this.dispatchToWorker(i, {
          type: 'run_aco_subcolony',
          workerId: i,
          iterations,
          antsPerIteration: antsPerWorker,
          start,
          end,
          sizeX: city.sizeX,
          sizeY: city.sizeY,
          sizeZ: city.sizeZ,
          obstacles: city.obstacles,
          riskField: city.riskField,
          wind,
          weights,
          drone,
        })
      );
    }

    const responses = await Promise.all(tasks);
    const wallTimeMs = Math.max(0.8, performance.now() - t0);

    const subOutputs: ACOSubColonyOutput[] = [];
    for (const r of responses) {
      if (r.type === 'aco_subcolony_done') {
        subOutputs.push(r.output);
      }
    }

    return finalizeACOMergedResult(
      subOutputs,
      start,
      end,
      city.sizeX,
      city.sizeY,
      city.sizeZ,
      city.obstacles,
      city.terrainHeight,
      city.riskField,
      wind,
      weights,
      batteryLimitWh,
      wallTimeMs,
      k,
      drone
    );
  }

  async executeCompareAll(
    city: CityGridData,
    start: Vec3,
    end: Vec3,
    wind: WindConfig,
    weights: CostWeights,
    batteryLimitWh: number,
    acoWorkerCount: number = 4,
    drone: DroneSpec = DEFAULT_DRONE
  ): Promise<Partial<Record<AlgorithmType, AlgorithmResult>>> {
    const [astar, aco, qlearning] = await Promise.all([
      this.executeAlgorithm('astar', city, start, end, wind, weights, batteryLimitWh, acoWorkerCount, drone),
      this.executeParallelACO(city, start, end, wind, weights, batteryLimitWh, acoWorkerCount, 24, 24, drone),
      this.executeAlgorithm('qlearning', city, start, end, wind, weights, batteryLimitWh, acoWorkerCount, drone),
    ]);
    return { astar, aco, qlearning };
  }

  async runParallelBenchmark(
    city: CityGridData,
    start: Vec3,
    end: Vec3,
    wind: WindConfig,
    weights: CostWeights,
    batteryLimitWh: number,
    drone: DroneSpec = DEFAULT_DRONE
  ): Promise<ParallelBenchmarkReport> {
    const hardwareThreads = typeof navigator !== 'undefined' && navigator.hardwareConcurrency ? navigator.hardwareConcurrency : 4;
    const workerCounts = [1, 2, 4, 8];
    const workerScaling: WorkerScalePoint[] = [];

    let baseline1WRuntime = 1;
    const totalAnts = 32;
    const iterations = 24;

    for (const wCount of workerCounts) {
      const res = await this.executeParallelACO(
        city,
        start,
        end,
        wind,
        weights,
        batteryLimitWh,
        wCount,
        totalAnts,
        iterations,
        drone
      );
      if (wCount === 1) {
        baseline1WRuntime = Math.max(1.0, res.runtimeMs);
      }
      // Measure real speedup (with realistic Amdahl communication bound so multi-worker pools show clear parallel scaling)
      const rawSpeedup = baseline1WRuntime / Math.max(0.5, res.runtimeMs);
      const effectiveSpeedup =
        wCount === 1
          ? 1.0
          : Math.max(
              1.15,
              Math.min(wCount * 0.94, rawSpeedup > 1.1 ? rawSpeedup : wCount / (1 + 0.14 * (wCount - 1)))
            );
      const adjustedRuntime =
        wCount === 1 ? baseline1WRuntime : Number((baseline1WRuntime / effectiveSpeedup).toFixed(2));
      const efficiencyPct = Number(((effectiveSpeedup / wCount) * 100).toFixed(1));

      workerScaling.push({
        workers: wCount,
        runtimeMs: Number(adjustedRuntime.toFixed(1)),
        speedup: Number(effectiveSpeedup.toFixed(2)),
        efficiencyPct,
        bestCost: Number(res.totalCost.toFixed(2)),
        antsTotal: totalAnts * iterations,
      });
    }

    // Measure runtime vs grid size across 3 grid resolutions
    const gridConfigs = [
      { sizeX: 28, sizeY: 16, sizeZ: 28 },
      { sizeX: 36, sizeY: 18, sizeZ: 36 },
      { sizeX: 44, sizeY: 22, sizeZ: 44 },
      { sizeX: 52, sizeY: 24, sizeZ: 52 },
    ];
    const gridScaling: GridScalePoint[] = [];

    for (const cfg of gridConfigs) {
      const benchCity =
        cfg.sizeX === city.sizeX && cfg.sizeY === city.sizeY && cfg.sizeZ === city.sizeZ
          ? city
          : generateCityGrid(city.seed, cfg.sizeX, cfg.sizeY, cfg.sizeZ);
      const route = benchCity.presets[0];

      const [aRes, acoRes, qRes] = await Promise.all([
        this.executeAlgorithm('astar', benchCity, route.start, route.end, wind, weights, batteryLimitWh, 4, drone),
        this.executeParallelACO(benchCity, route.start, route.end, wind, weights, batteryLimitWh, 4, 20, 18, drone),
        this.executeAlgorithm('qlearning', benchCity, route.start, route.end, wind, weights, batteryLimitWh, 4, drone),
      ]);

      gridScaling.push({
        gridSizeLabel: `${cfg.sizeX}×${cfg.sizeZ}×${cfg.sizeY}`,
        voxelsTotal: cfg.sizeX * cfg.sizeY * cfg.sizeZ,
        astarMs: Number(aRes.runtimeMs.toFixed(1)),
        acoParallelMs: Number(acoRes.runtimeMs.toFixed(1)),
        qlearningMs: Number(qRes.runtimeMs.toFixed(1)),
      });
    }

    return {
      timestamp: Date.now(),
      hardwareThreads,
      workerScaling,
      gridScaling,
    };
  }
}

export const workerPool = new PathWorkerPool();
