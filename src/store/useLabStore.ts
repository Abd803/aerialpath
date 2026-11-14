import { create } from 'zustand';
import { runAStar } from '../core/algorithms.ts';
import { findSafeAirPoint, generateCityGrid } from '../core/cityGenerator.ts';
import {
  AlgorithmResult,
  AlgorithmType,
  CameraMode,
  CityGridData,
  CostWeights,
  ParallelBenchmarkReport,
  Vec3,
  WindConfig,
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

  // Physics & Cost Parameters
  wind: WindConfig;
  weights: CostWeights;
  batteryLimitWh: number;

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

  // Actions
  setSeed: (seed: number) => void;
  selectPresetRoute: (presetId: string) => void;
  setPickingMode: (mode: PickingMode) => void;
  setPointFromWorldClick: (gridCandidate: Vec3) => void;
  setWind: (partial: Partial<WindConfig>) => void;
  setWeights: (partial: Partial<CostWeights>) => void;
  setBatteryLimitWh: (limitWh: number) => void;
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

  setWind: (partial: Partial<WindConfig>) => {
    set((s) => ({ wind: { ...s.wind, ...partial } }));
    void get().runPathfinding();
  },

  setWeights: (partial: Partial<CostWeights>) => {
    set((s) => ({ weights: { ...s.weights, ...partial } }));
    void get().runPathfinding();
  },

  setBatteryLimitWh: (limitWh: number) => {
    set({ batteryLimitWh: limitWh });
    void get().runPathfinding();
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
    const {
      city,
      startPoint,
      endPoint,
      wind,
      weights,
      batteryLimitWh,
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
          acoWorkerCount
        );
        set({
          comparisonResults: all,
          currentResult: all[activeAlgorithm],
          isComputing: false,
        });
      } else {
        const res = await workerPool.executeAlgorithm(
          activeAlgorithm,
          city,
          startPoint,
          endPoint,
          wind,
          weights,
          batteryLimitWh,
          acoWorkerCount
        );
        set((s) => ({
          currentResult: res,
          comparisonResults: { ...s.comparisonResults, [activeAlgorithm]: res },
          isComputing: false,
        }));
      }
    } catch (err) {
      console.error('Pathfinding execution error:', err);
      set({ isComputing: false });
    }
  },

  runBenchmark: async () => {
    const { city, startPoint, endPoint, wind, weights, batteryLimitWh } = get();
    set({ isBenchmarking: true, analyticsOpen: true, activeAnalyticsTab: 'benchmark' });
    try {
      const report = await workerPool.runParallelBenchmark(
        city,
        startPoint,
        endPoint,
        wind,
        weights,
        batteryLimitWh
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
  setAnalyticsOpen: (open: boolean, tab?: AnalyticsTab) =>
    set((s) => ({
      analyticsOpen: open,
      activeAnalyticsTab: tab ?? s.activeAnalyticsTab,
    })),
}));
