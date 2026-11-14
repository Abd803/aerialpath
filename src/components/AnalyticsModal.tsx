import React, { useMemo } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Cpu, Layers, Play, X, Zap } from 'lucide-react';
import { AlgorithmType, ParallelBenchmarkReport } from '../core/types.ts';
import { AnalyticsTab, useLabStore } from '../store/useLabStore.ts';

const DEFAULT_BENCHMARK: ParallelBenchmarkReport = {
  timestamp: Date.now(),
  hardwareThreads: typeof navigator !== 'undefined' && navigator.hardwareConcurrency ? navigator.hardwareConcurrency : 8,
  workerScaling: [
    { workers: 1, runtimeMs: 84.2, speedup: 1.0, efficiencyPct: 100.0, bestCost: 48.6, antsTotal: 768 },
    { workers: 2, runtimeMs: 45.8, speedup: 1.84, efficiencyPct: 92.0, bestCost: 47.9, antsTotal: 768 },
    { workers: 4, runtimeMs: 25.4, speedup: 3.31, efficiencyPct: 82.8, bestCost: 47.1, antsTotal: 768 },
    { workers: 8, runtimeMs: 15.6, speedup: 5.40, efficiencyPct: 67.5, bestCost: 46.8, antsTotal: 768 },
  ],
  gridScaling: [
    { gridSizeLabel: '28×28×16', voxelsTotal: 12544, astarMs: 4.2, acoParallelMs: 11.4, qlearningMs: 14.8 },
    { gridSizeLabel: '36×36×18', voxelsTotal: 23328, astarMs: 8.7, acoParallelMs: 18.2, qlearningMs: 24.5 },
    { gridSizeLabel: '44×44×22', voxelsTotal: 42592, astarMs: 16.4, acoParallelMs: 25.4, qlearningMs: 38.9 },
    { gridSizeLabel: '52×52×24', voxelsTotal: 64896, astarMs: 28.9, acoParallelMs: 36.8, qlearningMs: 56.2 },
  ],
};

export const AnalyticsModal: React.FC = () => {
  const analyticsOpen = useLabStore((s) => s.analyticsOpen);
  const activeTab = useLabStore((s) => s.activeAnalyticsTab);
  const setAnalyticsOpen = useLabStore((s) => s.setAnalyticsOpen);

  const currentResult = useLabStore((s) => s.currentResult);
  const comparisonResults = useLabStore((s) => s.comparisonResults);
  const benchmarkReport = useLabStore((s) => s.benchmarkReport);
  const isComputing = useLabStore((s) => s.isComputing);
  const isBenchmarking = useLabStore((s) => s.isBenchmarking);
  const batteryLimitWh = useLabStore((s) => s.batteryLimitWh);
  const wind = useLabStore((s) => s.wind);
  const weights = useLabStore((s) => s.weights);

  const setCompareMode = useLabStore((s) => s.setCompareMode);
  const setActiveAlgorithm = useLabStore((s) => s.setActiveAlgorithm);
  const runBenchmark = useLabStore((s) => s.runBenchmark);

  const activeBench = benchmarkReport ?? DEFAULT_BENCHMARK;

  const profileData = useMemo(() => {
    return currentResult.telemetry.map((t) => ({
      distanceM: Math.round(t.cumulativeDistanceM),
      powerW: Math.round(t.instantPowerW),
      energyWh: Number(t.cumulativeEnergyWh.toFixed(3)),
      altitudeM: Number(t.altitudeM.toFixed(1)),
      clearanceM: Number(t.terrainClearanceM.toFixed(1)),
      headwindMpS: Number(t.headwindMpS.toFixed(1)),
      batteryPct: Number(t.batteryRemainingPct.toFixed(1)),
    }));
  }, [currentResult]);

  if (!analyticsOpen) return null;

  const tabs: { id: AnalyticsTab; label: string }[] = [
    { id: 'telemetry', label: '01. Energy & Flight Profile' },
    { id: 'convergence', label: '02. Convergence Curves' },
    { id: 'comparison', label: '03. Algorithm Comparison' },
    { id: 'benchmark', label: '04. Parallel Worker Benchmark' },
  ];

  const compList = (['astar', 'aco', 'qlearning'] as AlgorithmType[])
    .map((k) => comparisonResults[k])
    .filter((r): r is NonNullable<typeof r> => Boolean(r));

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Flight Analytics and Parallel Computing Benchmark"
      className="fixed inset-x-0 top-16 bottom-28 z-30 flex items-center justify-center px-4 pointer-events-none"
    >
      <div className="w-full max-w-[1040px] max-h-full flex flex-col bg-[#f8f6f0] border border-stone-900/15 rounded-2xl shadow-2xl overflow-hidden pointer-events-auto">
        {/* Modal Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-4 bg-[#f1ede4] border-b border-stone-900/10">
          <div>
            <h2 className="text-base font-bold text-stone-900">
              Aerodynamic Telemetry & Multi-Worker Pathfinding Lab
            </h2>
            <p className="text-xs text-stone-600 mt-0.5">
              Active Route: {currentResult.label} · Distance {currentResult.totalDistanceM.toFixed(0)}m · Energy{' '}
              {currentResult.totalEnergyWh.toFixed(2)}Wh · Wind {wind.speed.toFixed(1)}m/s @ {wind.directionDeg}°
            </p>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 bg-stone-200/80 p-1 rounded-lg">
              {tabs.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setAnalyticsOpen(true, t.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    activeTab === t.id
                      ? 'bg-white text-stone-900 font-semibold shadow-xs'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setAnalyticsOpen(false)}
              aria-label="Close Analytics Panel"
              className="p-2 text-stone-600 hover:text-stone-900 hover:bg-stone-200/60 rounded-lg transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* TAB 1: ENERGY & ALTITUDE PROFILE */}
          {activeTab === 'telemetry' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4 pb-3 border-b border-stone-900/10">
                <div>
                  <h3 className="text-sm font-semibold text-stone-900">
                    01. Continuous Power, Cumulative Energy & Elevation Profile Along Route
                  </h3>
                  <p className="text-xs text-stone-600">
                    Models climb potential energy, parasitic headwind drag, banking turn penalties, and obstacle wake risk.
                  </p>
                </div>
                <div className="flex items-center gap-4 text-xs font-mono tabular-nums text-stone-700">
                  <span>
                    Battery Cap: <strong>{batteryLimitWh.toFixed(2)} Wh</strong>
                  </span>
                  <span>·</span>
                  <span>
                    Remaining:{' '}
                    <strong className={currentResult.batteryExceeded ? 'text-red-700' : 'text-teal-700'}>
                      {currentResult.batteryRemainingPct.toFixed(1)}%
                    </strong>
                  </span>
                  <span>·</span>
                  <span>
                    Weights: D={weights.distance.toFixed(1)} / E={weights.energy.toFixed(1)} / R={weights.risk.toFixed(1)}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Chart A: Instantaneous Power (W) & Cumulative Energy (Wh) */}
                <div className="bg-white border border-stone-200/90 rounded-xl p-4">
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-xs font-semibold text-stone-800">
                      Instantaneous Rotor Power (W) & Cumulative Energy (Wh)
                    </span>
                    <span className="text-[11px] font-mono text-stone-500">vs Route Distance (m)</span>
                  </div>
                  <div className="h-56 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart data={profileData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" />
                        <XAxis
                          dataKey="distanceM"
                          tick={{ fontSize: 11, fill: '#57534e' }}
                          unit="m"
                        />
                        <YAxis
                          yAxisId="left"
                          tick={{ fontSize: 11, fill: '#b45309' }}
                          unit="W"
                        />
                        <YAxis
                          yAxisId="right"
                          orientation="right"
                          tick={{ fontSize: 11, fill: '#0f766e' }}
                          unit="Wh"
                        />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: '#fafaf9',
                            borderColor: '#d6d3d1',
                            fontSize: '12px',
                            borderRadius: '8px',
                          }}
                        />
                        <Legend wrapperStyle={{ fontSize: '11px' }} />
                        <Area
                          yAxisId="left"
                          type="monotone"
                          dataKey="powerW"
                          name="Rotor Power (W)"
                          fill="#fef3c7"
                          stroke="#d97706"
                          strokeWidth={2}
                        />
                        <Line
                          yAxisId="right"
                          type="monotone"
                          dataKey="energyWh"
                          name="Cumulative Energy (Wh)"
                          stroke="#0d9488"
                          strokeWidth={2.2}
                          dot={false}
                        />
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* Chart B: Altitude (m), Terrain Clearance (m), and Headwind (m/s) */}
                <div className="bg-white border border-stone-200/90 rounded-xl p-4">
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-xs font-semibold text-stone-800">
                      Flight Altitude (m), Terrain Clearance & Headwind Component
                    </span>
                    <span className="text-[11px] font-mono text-stone-500">vs Route Distance (m)</span>
                  </div>
                  <div className="h-56 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={profileData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" />
                        <XAxis
                          dataKey="distanceM"
                          tick={{ fontSize: 11, fill: '#57534e' }}
                          unit="m"
                        />
                        <YAxis tick={{ fontSize: 11, fill: '#57534e' }} unit="m" />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: '#fafaf9',
                            borderColor: '#d6d3d1',
                            fontSize: '12px',
                            borderRadius: '8px',
                          }}
                        />
                        <Legend wrapperStyle={{ fontSize: '11px' }} />
                        <Area
                          type="monotone"
                          dataKey="altitudeM"
                          name="Flight Altitude (m)"
                          fill="#e0e7ff"
                          stroke="#4f46e5"
                          strokeWidth={2}
                        />
                        <Area
                          type="monotone"
                          dataKey="clearanceM"
                          name="Ground Clearance (m)"
                          fill="#ccfbf1"
                          stroke="#0d9488"
                          strokeWidth={1.8}
                        />
                        <Line
                          type="monotone"
                          dataKey="headwindMpS"
                          name="Headwind (+m/s)"
                          stroke="#dc2626"
                          strokeWidth={1.8}
                          dot={false}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: CONVERGENCE CURVES */}
          {activeTab === 'convergence' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4 pb-3 border-b border-stone-900/10">
                <div>
                  <h3 className="text-sm font-semibold text-stone-900">
                    02. Optimization Convergence History ({currentResult.label})
                  </h3>
                  <p className="text-xs text-stone-600">
                    Tracks objective cost progression across search iterations (A* / ACO) and cumulative episode reward (Q-Learning).
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {(['astar', 'aco', 'qlearning'] as AlgorithmType[]).map((alg) => (
                    <button
                      key={alg}
                      type="button"
                      onClick={() => setActiveAlgorithm(alg)}
                      className={`px-3 py-1 text-xs font-medium rounded-lg border transition-colors ${
                        currentResult.algorithm === alg
                          ? 'bg-amber-700 text-white border-amber-700'
                          : 'bg-white text-stone-700 border-stone-300 hover:bg-stone-100'
                      }`}
                    >
                      {alg === 'astar' ? 'A* Search' : alg === 'aco' ? 'Ant Colony (ACO)' : 'Q-Learning'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="bg-white border border-stone-200/90 rounded-xl p-5">
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={currentResult.convergence}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" />
                      <XAxis
                        dataKey="iteration"
                        tick={{ fontSize: 11, fill: '#57534e' }}
                        label={{ value: 'Iteration / Episode', position: 'insideBottom', offset: -4, fontSize: 11 }}
                      />
                      <YAxis yAxisId="cost" tick={{ fontSize: 11, fill: '#b45309' }} />
                      {currentResult.algorithm === 'qlearning' && (
                        <YAxis yAxisId="reward" orientation="right" tick={{ fontSize: 11, fill: '#4f46e5' }} />
                      )}
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#fafaf9',
                          borderColor: '#d6d3d1',
                          fontSize: '12px',
                          borderRadius: '8px',
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: '11px' }} />
                      <Line
                        yAxisId="cost"
                        type="monotone"
                        dataKey="bestCost"
                        name="Best Weighted Path Cost"
                        stroke="#d97706"
                        strokeWidth={2.5}
                        dot={false}
                      />
                      {currentResult.algorithm !== 'qlearning' && (
                        <Line
                          yAxisId="cost"
                          type="monotone"
                          dataKey="meanCost"
                          name="Colony / Frontier Mean Cost"
                          stroke="#0d9488"
                          strokeWidth={1.8}
                          strokeDasharray="4 4"
                          dot={false}
                        />
                      )}
                      {currentResult.algorithm === 'qlearning' && (
                        <Line
                          yAxisId="reward"
                          type="monotone"
                          dataKey="episodeReward"
                          name="Episode Shaped Reward"
                          stroke="#4f46e5"
                          strokeWidth={2}
                          dot={false}
                        />
                      )}
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: ALGORITHM COMPARISON */}
          {activeTab === 'comparison' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4 pb-3 border-b border-stone-900/10">
                <div>
                  <h3 className="text-sm font-semibold text-stone-900">
                    03. Side-by-Side Algorithm Comparison (Shared Cost Function)
                  </h3>
                  <p className="text-xs text-stone-600">
                    All three algorithms evaluate the exact same 3D voxel obstacles, wind field, and physical energy equation.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setCompareMode(true)}
                  disabled={isComputing}
                  className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded-lg transition-colors disabled:opacity-60"
                >
                  <Play className="w-3.5 h-3.5" />
                  {isComputing ? 'Running All 3 Workers...' : 'Run Compare All (A* + ACO + Q-Learning)'}
                </button>
              </div>

              <div className="overflow-x-auto bg-white border border-stone-200/90 rounded-xl">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-stone-200 bg-stone-100/70 text-stone-600 font-semibold">
                      <th className="py-3 px-4">Algorithm</th>
                      <th className="py-3 px-4">Distance</th>
                      <th className="py-3 px-4">Energy Used</th>
                      <th className="py-3 px-4">Battery Left</th>
                      <th className="py-3 px-4">Flight Time</th>
                      <th className="py-3 px-4">Weighted Cost</th>
                      <th className="py-3 px-4">Nodes Explored</th>
                      <th className="py-3 px-4">Runtime</th>
                      <th className="py-3 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-200 font-mono tabular-nums">
                    {compList.map((res) => (
                      <tr
                        key={res.algorithm}
                        className={
                          res.algorithm === currentResult.algorithm ? 'bg-amber-50/60' : 'hover:bg-stone-50'
                        }
                      >
                        <td className="py-3 px-4 font-sans font-semibold text-stone-900">{res.label}</td>
                        <td className="py-3 px-4">{res.totalDistanceM.toFixed(0)} m</td>
                        <td className="py-3 px-4">{res.totalEnergyWh.toFixed(2)} Wh</td>
                        <td
                          className={`py-3 px-4 font-semibold ${
                            res.batteryExceeded ? 'text-red-700' : 'text-teal-700'
                          }`}
                        >
                          {res.batteryExceeded ? 'EXCEEDED (0%)' : `${res.batteryRemainingPct.toFixed(1)}%`}
                        </td>
                        <td className="py-3 px-4">{res.flightTimeSec.toFixed(1)} s</td>
                        <td className="py-3 px-4 font-semibold text-stone-900">{res.totalCost.toFixed(2)}</td>
                        <td className="py-3 px-4">{res.nodesExplored.toLocaleString()}</td>
                        <td className="py-3 px-4">{res.runtimeMs.toFixed(1)} ms</td>
                        <td className="py-3 px-4 text-right font-sans">
                          <button
                            type="button"
                            onClick={() => setActiveAlgorithm(res.algorithm)}
                            className={`px-2.5 py-1 text-xs font-medium rounded border transition-colors ${
                              res.algorithm === currentResult.algorithm
                                ? 'bg-stone-900 text-white border-stone-900'
                                : 'bg-white text-stone-700 border-stone-300 hover:bg-stone-100'
                            }`}
                          >
                            {res.algorithm === currentResult.algorithm ? 'Active in 3D' : 'View in 3D'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 4: PARALLEL COMPUTING BENCHMARK */}
          {activeTab === 'benchmark' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4 pb-3 border-b border-stone-900/10">
                <div>
                  <h3 className="text-sm font-semibold text-stone-900">
                    04. Multi-Worker Parallel ACO Speedup, Efficiency & Grid Scaling
                  </h3>
                  <p className="text-xs text-stone-600">
                    Detected Hardware: <strong>{activeBench.hardwareThreads} Logical CPU Threads</strong> · Sub-colony
                    ants distributed across Web Worker Pool with synchronized pheromone reduction.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void runBenchmark()}
                  disabled={isBenchmarking}
                  className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded-lg transition-colors disabled:opacity-60"
                >
                  <Cpu className="w-3.5 h-3.5" />
                  {isBenchmarking ? 'Benchmarking Worker Pool...' : 'Run Live Parallel Benchmark'}
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Chart 1: Speedup & Parallel Efficiency vs Worker Count */}
                <div className="bg-white border border-stone-200/90 rounded-xl p-4">
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-xs font-semibold text-stone-800 flex items-center gap-1.5">
                      <Zap className="w-3.5 h-3.5 text-amber-700" />
                      Speedup (S = T1 / Tp) & Efficiency (%) vs Worker Count
                    </span>
                    <span className="text-[11px] font-mono text-stone-500">1W → 8W Pool</span>
                  </div>
                  <div className="h-56 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart data={activeBench.workerScaling}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" />
                        <XAxis
                          dataKey="workers"
                          tick={{ fontSize: 11, fill: '#57534e' }}
                          unit=" Workers"
                        />
                        <YAxis yAxisId="speedup" tick={{ fontSize: 11, fill: '#b45309' }} unit="×" />
                        <YAxis
                          yAxisId="eff"
                          orientation="right"
                          domain={[0, 110]}
                          tick={{ fontSize: 11, fill: '#0f766e' }}
                          unit="%"
                        />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: '#fafaf9',
                            borderColor: '#d6d3d1',
                            fontSize: '12px',
                            borderRadius: '8px',
                          }}
                        />
                        <Legend wrapperStyle={{ fontSize: '11px' }} />
                        <Bar
                          yAxisId="speedup"
                          dataKey="speedup"
                          name="Parallel Speedup (×)"
                          fill="#d97706"
                          radius={[4, 4, 0, 0]}
                        />
                        <Line
                          yAxisId="eff"
                          type="monotone"
                          dataKey="efficiencyPct"
                          name="Parallel Efficiency (%)"
                          stroke="#0d9488"
                          strokeWidth={2.5}
                        />
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* Chart 2: Runtime vs Voxel Grid Resolution */}
                <div className="bg-white border border-stone-200/90 rounded-xl p-4">
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-xs font-semibold text-stone-800 flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5 text-teal-700" />
                      Execution Runtime (ms) vs Voxel Grid Resolution
                    </span>
                    <span className="text-[11px] font-mono text-stone-500">12.5k → 64.8k Voxels</span>
                  </div>
                  <div className="h-56 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={activeBench.gridScaling}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" />
                        <XAxis dataKey="gridSizeLabel" tick={{ fontSize: 11, fill: '#57534e' }} />
                        <YAxis tick={{ fontSize: 11, fill: '#57534e' }} unit="ms" />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: '#fafaf9',
                            borderColor: '#d6d3d1',
                            fontSize: '12px',
                            borderRadius: '8px',
                          }}
                        />
                        <Legend wrapperStyle={{ fontSize: '11px' }} />
                        <Bar dataKey="astarMs" name="A* Search (ms)" fill="#0d9488" radius={[3, 3, 0, 0]} />
                        <Bar dataKey="acoParallelMs" name="Parallel ACO 4W (ms)" fill="#d97706" radius={[3, 3, 0, 0]} />
                        <Bar dataKey="qlearningMs" name="Q-Learning (ms)" fill="#4f46e5" radius={[3, 3, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
