import {
  ACOSubColonyOutput,
  runACOSubColony,
  runAStar,
  runQLearning,
} from '../core/algorithms.ts';
import {
  AlgorithmResult,
  CostWeights,
  DroneSpec,
  Vec3,
  WindConfig,
  DEFAULT_DRONE,
} from '../core/types.ts';

export type WorkerRequest =
  | {
      id: number;
      type: 'run_single';
      algorithm: 'astar' | 'qlearning';
      start: Vec3;
      end: Vec3;
      sizeX: number;
      sizeY: number;
      sizeZ: number;
      obstacles: Uint8Array;
      terrainHeight: Uint8Array;
      riskField: Float32Array;
      wind: WindConfig;
      weights: CostWeights;
      batteryLimitWh: number;
      drone?: DroneSpec;
    }
  | {
      id: number;
      type: 'run_aco_subcolony';
      workerId: number;
      iterations: number;
      antsPerIteration: number;
      start: Vec3;
      end: Vec3;
      sizeX: number;
      sizeY: number;
      sizeZ: number;
      obstacles: Uint8Array;
      riskField: Float32Array;
      wind: WindConfig;
      weights: CostWeights;
      drone?: DroneSpec;
    };

export type WorkerResponse =
  | {
      id: number;
      type: 'single_done';
      result: AlgorithmResult;
    }
  | {
      id: number;
      type: 'aco_subcolony_done';
      output: ACOSubColonyOutput;
      workerRuntimeMs: number;
    }
  | {
      id: number;
      type: 'error';
      message: string;
    };

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;
  try {
    if (req.type === 'run_single') {
      const drone = req.drone ?? DEFAULT_DRONE;
      const result =
        req.algorithm === 'astar'
          ? runAStar(
              req.start,
              req.end,
              req.sizeX,
              req.sizeY,
              req.sizeZ,
              req.obstacles,
              req.terrainHeight,
              req.riskField,
              req.wind,
              req.weights,
              req.batteryLimitWh,
              drone
            )
          : runQLearning(
              req.start,
              req.end,
              req.sizeX,
              req.sizeY,
              req.sizeZ,
              req.obstacles,
              req.terrainHeight,
              req.riskField,
              req.wind,
              req.weights,
              req.batteryLimitWh,
              65,
              drone
            );

      const response: WorkerResponse = {
        id: req.id,
        type: 'single_done',
        result,
      };
      self.postMessage(response);
    } else if (req.type === 'run_aco_subcolony') {
      const t0 = performance.now();
      const output = runACOSubColony(
        req.start,
        req.end,
        req.sizeX,
        req.sizeY,
        req.sizeZ,
        req.obstacles,
        req.riskField,
        req.wind,
        req.weights,
        req.workerId,
        req.iterations,
        req.antsPerIteration,
        req.drone ?? DEFAULT_DRONE
      );
      const workerRuntimeMs = Math.max(0.5, performance.now() - t0);
      const response: WorkerResponse = {
        id: req.id,
        type: 'aco_subcolony_done',
        output,
        workerRuntimeMs,
      };
      self.postMessage(response);
    }
  } catch (err) {
    const response: WorkerResponse = {
      id: req.id,
      type: 'error',
      message: err instanceof Error ? err.message : 'Worker computation failed',
    };
    self.postMessage(response);
  }
};
