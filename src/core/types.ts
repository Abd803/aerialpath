export type AlgorithmType = 'astar' | 'aco' | 'qlearning' | 'coverage';

export type CameraMode = 'intro' | 'chase' | 'side' | 'top' | 'orbit';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface CostWeights {
  distance: number; // 0.1 to 2.0
  energy: number;   // 0.1 to 2.0
  risk: number;     // 0.0 to 2.0
}

/** Tunable physical drone specification (Drone panel). */
export interface DroneSpec {
  massKg: number;      // total take-off mass
  cruiseMps: number;   // nominal cruise airspeed target
  dragFactor: number;  // parasitic drag power coefficient (W per (m/s)^2 of airspeed^2)
}

export const DEFAULT_DRONE: DroneSpec = {
  massKg: 2.4,
  cruiseMps: 11.5,
  dragFactor: 1.18,
};

export interface WindConfig {
  speed: number;      // m/s (0 to 18)
  directionDeg: number; // 0 to 360 degrees (0 = blowing toward +Z, 90 = +X)
  turbulence: number; // 0 to 1
}

export type DistrictType = 'financial' | 'tech' | 'residential' | 'harbor' | 'park';

export interface BuildingDescriptor {
  id: number;
  gridX: number;
  gridZ: number;
  width: number;  // in grid cells
  depth: number;  // in grid cells
  baseY: number;  // terrain height in grid cells
  height: number; // building height in grid cells
  district: DistrictType;
  style: 'stepped' | 'tower' | 'podium' | 'warehouse' | 'terrace';
  hasHelipad: boolean;
  hasSpire: boolean;
  colorTint: number; // subtle warm/cool architectural tint
}

export interface CityPresetRoute {
  id: string;
  name: string;
  subtitle: string;
  start: Vec3;
  end: Vec3;
}

export interface CityGridData {
  seed: number;
  sizeX: number;
  sizeY: number;
  sizeZ: number;
  /** 1 = occupied by terrain or building, 0 = air */
  obstacles: Uint8Array;
  /** Terrain surface height in grid Y cells for each (x, z) */
  terrainHeight: Uint8Array;
  /** District ID per (x, z): 0=park, 1=financial, 2=tech, 3=residential, 4=harbor */
  districtMap: Uint8Array;
  /** Obstacle proximity risk [0..1] for each 3D voxel */
  riskField: Float32Array;
  buildings: BuildingDescriptor[];
  presets: CityPresetRoute[];
}

export interface PathStepTelemetry {
  index: number;
  point: Vec3;          // Grid coordinates (can be fractional on smoothed curve)
  worldPos: Vec3;       // World coordinates in meters
  segmentDistanceM: number;
  cumulativeDistanceM: number;
  segmentEnergyWh: number;
  cumulativeEnergyWh: number;
  instantPowerW: number;
  localEnergyIntensity: number; // normalized [0..1] for tube coloring
  altitudeM: number;
  terrainClearanceM: number;
  headwindMpS: number;  // positive = headwind, negative = tailwind
  turnAngleDeg: number;
  riskLevel: number;    // [0..1]
  batteryRemainingPct: number;
  elapsedTimeSec: number;
}

export interface ConvergencePoint {
  iteration: number;
  bestCost: number;
  meanCost?: number;
  episodeReward?: number;
}

export interface PheromoneEdge {
  from: Vec3;
  to: Vec3;
  strength: number; // [0..1]
}

export interface AlgorithmResult {
  algorithm: AlgorithmType;
  label: string;
  success: boolean;
  waypoints: Vec3[];       // Discrete voxel path
  smoothedPath: Vec3[];    // Obstacle-safe smoothed 3D points in grid space
  telemetry: PathStepTelemetry[];
  totalDistanceM: number;
  totalEnergyWh: number;
  totalCost: number;
  averageRisk: number;
  flightTimeSec: number;
  batteryRemainingPct: number;
  batteryExceeded: boolean;
  nodesExplored: number;
  runtimeMs: number;
  workersUsed: number;
  exploredVoxels: Vec3[];  // Sampled explored frontier cells for 3D visualization
  pheromoneEdges: PheromoneEdge[]; // Top pheromone trails (ACO) or policy edges (Q-Learning)
  convergence: ConvergencePoint[];
  coveragePct?: number;     // Coverage mode: % of free cells swept at scan plane
  scanAltitudeM?: number;   // Coverage mode: constant scan altitude in meters
}

export interface WorkerScalePoint {
  workers: number;
  runtimeMs: number;
  speedup: number;
  efficiencyPct: number;
  bestCost: number;
  antsTotal: number;
}

export interface GridScalePoint {
  gridSizeLabel: string;
  voxelsTotal: number;
  astarMs: number;
  acoParallelMs: number;
  qlearningMs: number;
}

export interface ParallelBenchmarkReport {
  timestamp: number;
  hardwareThreads: number;
  workerScaling: WorkerScalePoint[];
  gridScaling: GridScalePoint[];
}
