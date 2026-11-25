import { create } from 'zustand';
import { runAStar } from '../core/algorithms.ts';
import { runCoveragePlan } from '../core/coverage.ts';
import { findSafeAirPoint, generateCityGrid } from '../core/cityGenerator.ts';
import {
  AlgorithmResult,
  AlgorithmType,
  CameraMode,
  CityGridData,
  CostWeights,
  DroneSpec,
  ParallelBenchmarkReport,
  Vec3,
  WindConfig,
  DEFAULT_DRONE,
} from '../core/types.ts';
import { workerPool } from '../workers/workerPool.ts';

export type PickingMode = 'none' | 'start' | 'end';
export type AnalyticsTab = 'telemetry' | 'convergence' | 'comparison' | 'benchmark';

interface LabState {
  // World & Endpoints
  seed: number;
  city: CityGridData;
  selectedPresetId: string;
  startPoint: Vec3;
  endPoint: Vec3;
  pickingMode: PickingMode;

  // Physics & Cost Parameters (APPLIED — used by the last simulation run)
  wind: WindConfig;
  weights: CostWeights;
  batteryLimitWh: number;
  drone: DroneSpec;
  coverageAltitude: number; // grid Y cell of the coverage scan plane
  coverageSpacing: number;  // survey line spacing in Z cells

  // STAGED parameters — edited via sliders before running; committed to the
  // applied values above when Run Pathfinding / Apply is pressed, so the 3D
  // map stays smooth and draggable while tuning the drone spec.
  draftDrone: DroneSpec;
  draftBatteryLimitWh: number;
  draftCoverageAltitude: number;
  draftCoverageSpacing: number;

  // Algorithms & Parallelism
  activeAlgorithm: AlgorithmType;
  compareMode: boolean;
  acoWorkerCount: number;
  isComputing: boolean;
  isBenchmarking: boolean;
  currentResult: AlgorithmResult;
  comparisonResults: Partial<Record<AlgorithmType, AlgorithmResult>>;
  benchmarkReport: ParallelBenchmarkReport | null;

  // Playback & Camera
  cameraMode: CameraMode;
  previousFollowMode: 'chase' | 'side' | 'top';
  userDetachedCamera: boolean;
  isPlaying: boolean;
  flightProgress: number; // 0 to 1
  playbackSpeed: number;  // 0.5x, 1x, 2x

  // Visualization Toggles & UI State
  showWindField: boolean;
  showAlgorithmOverlay: boolean;
  dockCollapsed: boolean;
  analyticsOpen: boolean;
  activeAnalyticsTab: AnalyticsTab;

  // True while the logo splash is on screen — the 3D intro flyover holds
  // its first frame until the splash finishes, then plays in full.
  introHold: boolean;
  setIntroHold: (hold: boolean) => void;

  // Actions
  setSeed: (seed: number) => void;
  selectPresetRoute: (presetId: string) => void;
  setPickingMode: (mode: PickingMode) => void;
  setPointFromWorldClick: (gridCandidate: Vec3) => void;
  setWaypoints: (start: Vec3, end: Vec3) => void;
  setWind: (partial: Partial<WindConfig>) => void;
  setWeights: (partial: Partial<CostWeights>) => void;
  setBatteryLimitWh: (limitWh: number) => void;
  setDrone: (partial: Partial<DroneSpec>) => void;
  setCoverageAltitude: (altitudeY: number) => void;
  setCoverageSpacing: (spacing: number) => void;
  applyDroneChanges: () => void;
  setActiveAlgorithm: (alg: AlgorithmType) => void;
  setCompareMode: (enabled: boolean) => void;
  setAcoWorkerCount: (count: number) => void;
  runPathfinding: () => Promise<void>;
  runBenchmark: () => Promise<void>;
  setCameraMode: (mode: CameraMode, userInitiated?: boolean) => void;
  detachCameraToOrbit: () => void;
  resumeFollowCamera: () => void;
  setIsPlaying: (playing: boolean) => void;
  setFlightProgress: (progress: number) => void;
  setPlaybackSpeed: (speed: number) => void;
  setShowWindField: (show: boolean) => void;
  setShowAlgorithmOverlay: (show: boolean) => void;
  setDockCollapsed: (collapsed: boolean) => void;
  setAnalyticsOpen: (open: boolean, tab?: AnalyticsTab) => void;
}

const INITIAL_SEED = 4208;
const initialCity = generateCityGrid(INITIAL_SEED, 44, 22, 44);
const initialPreset = initialCity.presets[0];
const initialWind: WindConfig = {
  speed: 7.5,
  directionDeg: 55,
  turbulence: 0.35,
};
const initialWeights: CostWeights = {
  distance: 1.0,
  energy: 1.2,
  risk: 0.9,
};
const INITIAL_BATTERY_WH = 8.5;
const INITIAL_COVERAGE_ALTITUDE = 10;
const INITIAL_COVERAGE_SPACING = 2;

// Generation token for runPathfinding — increments on every call so stale
// worker responses (e.g. a still-running ACO after switching to A*) are
// discarded instead of overwriting fresh results.
let runPathfindingToken = 0;

const initialAStarResult = runAStar(
  initialPreset.start,
  initialPreset.end,
  initialCity.sizeX,
  initialCity.sizeY,
  initialCity.sizeZ,
  initialCity.obstacles,
  initialCity.terrainHeight,
  initialCity.riskField,
  initialWind,
  initialWeights,
  INITIAL_BATTERY_WH
);

// Respect ?autostart=1 query param to skip intro flyover directly to chase cam
const hasAutostartParam =
  typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).get('autostart') === '1';

export const useLabStore = create<LabState>((set, get) => ({
  seed: INITIAL_SEED,
  city: initialCity,
  selectedPresetId: initialPreset.id,
  startPoint: initialPreset.start,
  endPoint: initialPreset.end,
  pickingMode: 'none',

  wind: initialWind,
  weights: initialWeights,
  batteryLimitWh: INITIAL_BATTERY_WH,
  drone: DEFAULT_DRONE,
  coverageAltitude: INITIAL_COVERAGE_ALTITUDE,
  coverageSpacing: INITIAL_COVERAGE_SPACING,
  draftDrone: DEFAULT_DRONE,
  draftBatteryLimitWh: INITIAL_BATTERY_WH,
  draftCoverageAltitude: INITIAL_COVERAGE_ALTITUDE,
  draftCoverageSpacing: INITIAL_COVERAGE_SPACING,

  activeAlgorithm: 'astar',
  compareMode: false,
  acoWorkerCount: 4,
  isComputing: false,
  isBenchmarking: false,
  currentResult: initialAStarResult,
  comparisonResults: { astar: initialAStarResult },
  benchmarkReport: null,

  cameraMode: hasAutostartParam ? 'chase' : 'intro',
  previousFollowMode: 'chase',
  userDetachedCamera: false,
  isPlaying: true,
  flightProgress: 0,
  playbackSpeed: 1.0,

  showWindField: true,
  showAlgorithmOverlay: true,
  dockCollapsed: false,
  analyticsOpen: false,
  activeAnalyticsTab: 'telemetry',

  // With ?autostart=1 the splash is skipped, so the intro starts immediately
  introHold: !hasAutostartParam,

  setSeed: (newSeed: number) => {
    const city = generateCityGrid(newSeed, 44, 22, 44);
    const preset = city.presets[0];
    set({
      seed: newSeed,
      city,
      selectedPresetId: preset.id,
      startPoint: preset.start,
      endPoint: preset.end,
      pickingMode: 'none',
    });
    void get().runPathfinding();
  },

  selectPresetRoute: (presetId: string) => {
    const { city } = get();
    const preset = city.presets.find((p) => p.id === presetId) ?? city.presets[0];
    set({
      selectedPresetId: preset.id,
      startPoint: preset.start,
      endPoint: preset.end,
      pickingMode: 'none',
      flightProgress: 0,
      isPlaying: true,
    });
    void get().runPathfinding();
  },

  setPickingMode: (mode: PickingMode) => set({ pickingMode: mode }),

  setPointFromWorldClick: (gridCandidate: Vec3) => {
    const { city, pickingMode, startPoint, endPoint } = get();
    const safePt = findSafeAirPoint(
      city.obstacles,
      city.terrainHeight,
      city.sizeX,
      city.sizeY,
      city.sizeZ,
      gridCandidate.x,
      gridCandidate.y,
      gridCandidate.z
    );

    if (pickingMode === 'start') {
      set({
        startPoint: safePt,
        pickingMode: 'end', // Automatically advance to picking destination!
        selectedPresetId: 'custom',
      });
    } else if (pickingMode === 'end') {
      // Avoid identical start and end
      if (safePt.x === startPoint.x && safePt.z === startPoint.z && safePt.y === startPoint.y) {
        return;
      }
      set({
        endPoint: safePt,
        pickingMode: 'none',
        selectedPresetId: 'custom',
        flightProgress: 0,
        isPlaying: true,
      });
      void get().runPathfinding();
    } else {
      // If user wasn't explicitly in pickingMode, alternate setting Start then Destination
      const distToStart = Math.hypot(safePt.x - startPoint.x, safePt.z - startPoint.z);
      const distToEnd = Math.hypot(safePt.x - endPoint.x, safePt.z - endPoint.z);
      if (distToStart < distToEnd) {
        set({ startPoint: safePt, selectedPresetId: 'custom', flightProgress: 0 });
      } else {
        set({ endPoint: safePt, selectedPresetId: 'custom', flightProgress: 0 });
      }
      void get().runPathfinding();
    }
  },

  /**
   * Explicitly sets the drone's Departure (A) and Arrival (B) points from
   * numeric grid coordinates (waypoint panel). Coordinates are clamped into
   * bounds and snapped to the nearest unobstructed air voxel via
   * findSafeAirPoint before replanning.
   */
  setWaypoints: (start: Vec3, end: Vec3) => {
    const { city } = get();
    const clamp = (v: number, min: number, max: number) =>
      Math.max(min, Math.min(max, Math.round(Number.isFinite(v) ? v : min)));
    const sx = clamp(start.x, 1, city.sizeX - 2);
    const sy = clamp(start.y, 1, city.sizeY - 2);
    const sz = clamp(start.z, 1, city.sizeZ - 2);
    const ex = clamp(end.x, 1, city.sizeX - 2);
    const ey = clamp(end.y, 1, city.sizeY - 2);
    const ez = clamp(end.z, 1, city.sizeZ - 2);

    const safeStart = findSafeAirPoint(
      city.obstacles, city.terrainHeight, city.sizeX, city.sizeY, city.sizeZ, sx, sy, sz
    );
    let safeEnd = findSafeAirPoint(
      city.obstacles, city.terrainHeight, city.sizeX, city.sizeY, city.sizeZ, ex, ey, ez
    );

    // Never allow identical A and B: nudge destination along +X to clear air
    if (
      safeStart.x === safeEnd.x &&
      safeStart.y === safeEnd.y &&
      safeStart.z === safeEnd.z
    ) {
      const bumped = findSafeAirPoint(
        city.obstacles,
        city.terrainHeight,
        city.sizeX,
        city.sizeY,
        city.sizeZ,
        Math.min(city.sizeX - 3, safeEnd.x + 3),
        safeEnd.y,
        safeEnd.z
      );
      safeEnd = bumped;
      if (
        safeStart.x === safeEnd.x &&
        safeStart.y === safeEnd.y &&
        safeStart.z === safeEnd.z
      ) {
        return; // Degenerate request in fully blocked geometry — ignore.
      }
    }

    set({
      startPoint: safeStart,
      endPoint: safeEnd,
      selectedPresetId: 'custom',
      pickingMode: 'none',
      flightProgress: 0,
      isPlaying: true,
    });
    void get().runPathfinding();
  },

  setWind: (partial: Partial<WindConfig>) => {
    set((s) => ({ wind: { ...s.wind, ...partial } }));
    void get().runPathfinding();
  },

  setWeights: (partial: Partial<CostWeights>) => {
    set((s) => ({ weights: { ...s.weights, ...partial } }));
    void get().runPathfinding();
  },

  setBatteryLimitWh: (limitWh: number) => {
    // Staged: applies on Run Pathfinding / Apply so slider drags never
    // trigger a synchronous replan (keeps 3D map dragging smooth).
    set({ draftBatteryLimitWh: limitWh });
  },

  setDrone: (partial: Partial<DroneSpec>) => {
    set((s) => ({ draftDrone: { ...s.draftDrone, ...partial } }));
  },

  setCoverageAltitude: (altitudeY: number) => {
    set({ draftCoverageAltitude: altitudeY });
  },

  setCoverageSpacing: (spacing: number) => {
    set({ draftCoverageSpacing: spacing });
  },

  applyDroneChanges: () => {
    const s = get();
    const changed =
      s.draftDrone !== s.drone ||
      s.draftBatteryLimitWh !== s.batteryLimitWh ||
      s.draftCoverageAltitude !== s.coverageAltitude ||
      s.draftCoverageSpacing !== s.coverageSpacing;
    set({
      drone: s.draftDrone,
      batteryLimitWh: s.draftBatteryLimitWh,
      coverageAltitude: s.draftCoverageAltitude,
      coverageSpacing: s.draftCoverageSpacing,
    });
    if (changed) {
      void get().runPathfinding();
    }
  },

  setActiveAlgorithm: (alg: AlgorithmType) => {
    const existing = get().comparisonResults[alg];
    if (existing && get().compareMode) {
      set({ activeAlgorithm: alg, currentResult: existing });
    } else {
      set({ activeAlgorithm: alg });
      void get().runPathfinding();
    }
  },

  setCompareMode: (enabled: boolean) => {
    set({ compareMode: enabled });
    void get().runPathfinding();
  },

  setAcoWorkerCount: (count: number) => {
    set({ acoWorkerCount: count });
    if (get().activeAlgorithm === 'aco' || get().compareMode) {
      void get().runPathfinding();
    }
  },

  runPathfinding: async () => {
    // Monotonic token: only the most recently issued run may commit its
    // result. Without this, a slow ACO/compare-all computation that was
    // started before an algorithm switch can finish AFTER the new A*
    // request and overwrite the displayed result with the old algorithm's.
    const token = ++runPathfindingToken;
    // Commit any STAGED drone/battery/coverage edits so an explicit
    // Run Pathfinding always simulates with the parameters on screen.
    const staged = get();
    if (
      staged.draftDrone !== staged.drone ||
      staged.draftBatteryLimitWh !== staged.batteryLimitWh ||
      staged.draftCoverageAltitude !== staged.coverageAltitude ||
      staged.draftCoverageSpacing !== staged.coverageSpacing
    ) {
      set({
        drone: staged.draftDrone,
        batteryLimitWh: staged.draftBatteryLimitWh,
        coverageAltitude: staged.draftCoverageAltitude,
        coverageSpacing: staged.draftCoverageSpacing,
      });
    }
    const {
      city,
      startPoint,
      endPoint,
      wind,
      weights,
      batteryLimitWh,
      drone,
      coverageAltitude,
      coverageSpacing,
      activeAlgorithm,
      compareMode,
      acoWorkerCount,
    } = get();

    set({ isComputing: true });
    try {
      if (compareMode) {
        const all = await workerPool.executeCompareAll(
          city,
          startPoint,
          endPoint,
          wind,
          weights,
          batteryLimitWh,
          acoWorkerCount,
          drone
        );
        if (token !== runPathfindingToken) return; // stale run — discard
        // Coverage is computed synchronously on the main thread (no worker).
        const coverageRes = runCoveragePlan(
          startPoint,
          city.sizeX,
          city.sizeY,
          city.sizeZ,
          city.obstacles,
          city.terrainHeight,
          city.riskField,
          wind,
          weights,
          batteryLimitWh,
          coverageAltitude,
          coverageSpacing,
          drone
        );
        const merged: Partial<Record<AlgorithmType, AlgorithmResult>> = {
          ...all,
          coverage: coverageRes,
        };
        set({
          comparisonResults: merged,
          currentResult: merged[get().activeAlgorithm] ?? get().currentResult,
          isComputing: false,
        });
      } else if (activeAlgorithm === 'coverage') {
        // Coverage runs synchronously on the main thread — no worker pool.
        const res = runCoveragePlan(
          startPoint,
          city.sizeX,
          city.sizeY,
          city.sizeZ,
          city.obstacles,
          city.terrainHeight,
          city.riskField,
          wind,
          weights,
          batteryLimitWh,
          coverageAltitude,
          coverageSpacing,
          drone
        );
        if (token !== runPathfindingToken) return; // stale run — discard
        set((s) => ({
          currentResult: res,
          comparisonResults: { ...s.comparisonResults, [activeAlgorithm]: res },
          isComputing: false,
        }));
      } else {
        const res = await workerPool.executeAlgorithm(
          activeAlgorithm,
          city,
          startPoint,
          endPoint,
          wind,
          weights,
          batteryLimitWh,
          acoWorkerCount,
          drone
        );
        if (token !== runPathfindingToken) return; // stale run — discard
        set((s) => ({
          currentResult: res,
          comparisonResults: { ...s.comparisonResults, [activeAlgorithm]: res },
          isComputing: false,
        }));
      }
    } catch (err) {
      console.error('Pathfinding execution error:', err);
      if (token !== runPathfindingToken) return;
      set({ isComputing: false });
    }
  },

  runBenchmark: async () => {
    // Commit staged parameter edits before benchmarking as well
    const staged = get();
    if (
      staged.draftDrone !== staged.drone ||
      staged.draftBatteryLimitWh !== staged.batteryLimitWh
    ) {
      set({
        drone: staged.draftDrone,
        batteryLimitWh: staged.draftBatteryLimitWh,
      });
    }
    const { city, startPoint, endPoint, wind, weights, batteryLimitWh, drone } = get();
    set({ isBenchmarking: true, analyticsOpen: true, activeAnalyticsTab: 'benchmark' });
    try {
      const report = await workerPool.runParallelBenchmark(
        city,
        startPoint,
        endPoint,
        wind,
        weights,
        batteryLimitWh,
        drone
      );
      set({ benchmarkReport: report, isBenchmarking: false });
    } catch (err) {
      console.error('Benchmark error:', err);
      set({ isBenchmarking: false });
    }
  },

  setCameraMode: (mode: CameraMode, userInitiated = true) => {
    set((s) => ({
      cameraMode: mode,
      previousFollowMode:
        mode === 'chase' || mode === 'side' || mode === 'top' ? mode : s.previousFollowMode,
      userDetachedCamera: userInitiated && mode === 'orbit' ? false : false,
    }));
  },

  detachCameraToOrbit: () => {
    const { cameraMode } = get();
    if (cameraMode !== 'orbit') {
      set({
        previousFollowMode:
          cameraMode === 'chase' || cameraMode === 'side' || cameraMode === 'top'
            ? cameraMode
            : 'chase',
        cameraMode: 'orbit',
        userDetachedCamera: true,
      });
    }
  },

  resumeFollowCamera: () => {
    const { previousFollowMode } = get();
    set({
      cameraMode: previousFollowMode || 'chase',
      userDetachedCamera: false,
      isPlaying: true,
    });
  },

  setIsPlaying: (playing: boolean) => set({ isPlaying: playing }),
  setFlightProgress: (progress: number) =>
    set({ flightProgress: Math.max(0, Math.min(1, progress)) }),
  setPlaybackSpeed: (speed: number) => set({ playbackSpeed: speed }),
  setShowWindField: (show: boolean) => set({ showWindField: show }),
  setShowAlgorithmOverlay: (show: boolean) => set({ showAlgorithmOverlay: show }),
  setDockCollapsed: (collapsed: boolean) => set({ dockCollapsed: collapsed }),
  setIntroHold: (hold: boolean) => set({ introHold: hold }),
  setAnalyticsOpen: (open: boolean, tab?: AnalyticsTab) =>
    set((s) => ({
      analyticsOpen: open,
      activeAnalyticsTab: tab ?? s.activeAnalyticsTab,
    })),
}));
