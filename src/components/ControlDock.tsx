import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  BatteryCharging,
  ChevronDown,
  ChevronUp,
  Compass,
  MapPinned,
  Pause,
  Plane,
  Play,
  RefreshCw,
  Sliders,
  Wind,
} from 'lucide-react';
import { AlgorithmType, CameraMode } from '../core/types.ts';
import { useLabStore } from '../store/useLabStore.ts';
import { WaypointPanel } from './WaypointPanel.tsx';

type DockSection = 'mission' | 'waypoints' | 'drone' | 'weights' | 'environment';

const DOCK_SECTIONS: { id: DockSection; label: string; icon: React.FC<{ className?: string }> }[] = [
  { id: 'mission', label: 'Route', icon: Compass },
  { id: 'waypoints', label: 'A → B', icon: MapPinned },
  { id: 'drone', label: 'Drone', icon: Plane },
  { id: 'weights', label: 'Cost', icon: Sliders },
  { id: 'environment', label: 'Wind', icon: Wind },
];

export const ControlDock: React.FC = () => {
  const [activeSection, setActiveSection] = useState<DockSection>('mission');

  const seed = useLabStore((s) => s.seed);
  const city = useLabStore((s) => s.city);
  const selectedPresetId = useLabStore((s) => s.selectedPresetId);
  const startPoint = useLabStore((s) => s.startPoint);
  const endPoint = useLabStore((s) => s.endPoint);
  const pickingMode = useLabStore((s) => s.pickingMode);

  const wind = useLabStore((s) => s.wind);
  const weights = useLabStore((s) => s.weights);
  const batteryLimitWh = useLabStore((s) => s.batteryLimitWh);
  const drone = useLabStore((s) => s.drone);
  const coverageAltitude = useLabStore((s) => s.coverageAltitude);
  const coverageSpacing = useLabStore((s) => s.coverageSpacing);
  // STAGED parameter drafts — sliders edit these without replanning
  const draftDrone = useLabStore((s) => s.draftDrone);
  const draftBatteryLimitWh = useLabStore((s) => s.draftBatteryLimitWh);
  const draftCoverageAltitude = useLabStore((s) => s.draftCoverageAltitude);
  const draftCoverageSpacing = useLabStore((s) => s.draftCoverageSpacing);

  const activeAlgorithm = useLabStore((s) => s.activeAlgorithm);
  const compareMode = useLabStore((s) => s.compareMode);
  const acoWorkerCount = useLabStore((s) => s.acoWorkerCount);
  const currentResult = useLabStore((s) => s.currentResult);

  const cameraMode = useLabStore((s) => s.cameraMode);
  const userDetachedCamera = useLabStore((s) => s.userDetachedCamera);
  const isPlaying = useLabStore((s) => s.isPlaying);
  const flightProgress = useLabStore((s) => s.flightProgress);
  const playbackSpeed = useLabStore((s) => s.playbackSpeed);

  const showWindField = useLabStore((s) => s.showWindField);
  const showAlgorithmOverlay = useLabStore((s) => s.showAlgorithmOverlay);
  const dockCollapsed = useLabStore((s) => s.dockCollapsed);

  const setSeed = useLabStore((s) => s.setSeed);
  const selectPresetRoute = useLabStore((s) => s.selectPresetRoute);
  const setPickingMode = useLabStore((s) => s.setPickingMode);
  const setWind = useLabStore((s) => s.setWind);
  const setWeights = useLabStore((s) => s.setWeights);
  const setBatteryLimitWh = useLabStore((s) => s.setBatteryLimitWh);
  const setDrone = useLabStore((s) => s.setDrone);
  const setCoverageAltitude = useLabStore((s) => s.setCoverageAltitude);
  const setCoverageSpacing = useLabStore((s) => s.setCoverageSpacing);
  const applyDroneChanges = useLabStore((s) => s.applyDroneChanges);
  const setActiveAlgorithm = useLabStore((s) => s.setActiveAlgorithm);
  const setCompareMode = useLabStore((s) => s.setCompareMode);
  const setAcoWorkerCount = useLabStore((s) => s.setAcoWorkerCount);
  const setCameraMode = useLabStore((s) => s.setCameraMode);
  const resumeFollowCamera = useLabStore((s) => s.resumeFollowCamera);
  const setIsPlaying = useLabStore((s) => s.setIsPlaying);
  const setFlightProgress = useLabStore((s) => s.setFlightProgress);
  const setPlaybackSpeed = useLabStore((s) => s.setPlaybackSpeed);
  const setShowWindField = useLabStore((s) => s.setShowWindField);
  const setShowAlgorithmOverlay = useLabStore((s) => s.setShowAlgorithmOverlay);
  const setDockCollapsed = useLabStore((s) => s.setDockCollapsed);
  const setAnalyticsOpen = useLabStore((s) => s.setAnalyticsOpen);

  // Keyboard shortcut 'H' to toggle Cinema / Zen Mode
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (e.key === 'h' || e.key === 'H') {
        setDockCollapsed(!useLabStore.getState().dockCollapsed);
      } else if (e.key === ' ') {
        e.preventDefault();
        setIsPlaying(!useLabStore.getState().isPlaying);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setDockCollapsed, setIsPlaying]);

  // Live step telemetry at current playback progress
  const telemLen = currentResult.telemetry.length;
  const activeStepIdx =
    telemLen > 0 ? Math.min(telemLen - 1, Math.floor(flightProgress * telemLen)) : 0;
  const activeStep = currentResult.telemetry[activeStepIdx];

  // ── Drone endurance / range model (matches core/costModel.ts physics) ──
  // Computed from the STAGED draft so the readouts preview what the drone
  // WILL do once the staged parameters are applied and re-simulated.
  const hoverPowerW = 195 * Math.pow(Math.max(0.2, draftDrone.massKg / 2.4), 1.5);
  const cruisePowerW = hoverPowerW + draftDrone.dragFactor * draftDrone.cruiseMps * draftDrone.cruiseMps;
  const hoverEnduranceMin = (draftBatteryLimitWh / hoverPowerW) * 60;
  const cruiseRangeKm = draftDrone.cruiseMps * (draftBatteryLimitWh / cruisePowerW) * 3.6;
  const routeAvgPowerW =
    currentResult.flightTimeSec > 0.01
      ? (currentResult.totalEnergyWh / currentResult.flightTimeSec) * 3600
      : hoverPowerW;
  const routeRemainingWh = Math.max(0, draftBatteryLimitWh - currentResult.totalEnergyWh);
  const routeTimeLeftMin = (routeRemainingWh / routeAvgPowerW) * 60;

  // True when staged edits differ from the applied simulation parameters
  const paramsDirty =
    draftDrone !== drone ||
    draftBatteryLimitWh !== batteryLimitWh ||
    draftCoverageAltitude !== coverageAltitude ||
    draftCoverageSpacing !== coverageSpacing;

  return (
    <section
      aria-label="Flight Mission Control Dock"
      className="pointer-events-none fixed bottom-2 left-1/2 z-20 flex w-[97vw] max-w-[1180px] -translate-x-1/2 flex-col items-center sm:bottom-3"
    >
      {/* Contextual Camera Action Pill & Collapse Toggle */}
      <div className="pointer-events-auto mb-1.5 flex max-w-full flex-wrap items-center justify-center gap-2">
        {cameraMode === 'intro' && (
          <button
            type="button"
            onClick={() => setCameraMode('chase')}
            className="flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-depart px-3.5 py-1 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-depart-strong"
          >
            Skip Intro
          </button>
        )}

        {(userDetachedCamera || cameraMode === 'orbit') && (
          <button
            type="button"
            onClick={resumeFollowCamera}
            className="flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-depart px-3.5 py-1 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-depart-strong"
          >
            Resume Follow Camera
          </button>
        )}

        {pickingMode !== 'none' && (
          <div className="flex items-center gap-2 whitespace-nowrap rounded-lg border border-line-strong bg-surface px-3 py-1 text-xs font-medium text-ink shadow-sm">
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${
                pickingMode === 'start' ? 'bg-depart' : 'bg-arrive'
              }`}
            />
            <span>
              Click any building, street, or ground to place{' '}
              <strong>{pickingMode === 'start' ? 'Departure (A)' : 'Arrival (B)'}</strong>
            </span>
            <button
              type="button"
              onClick={() => setPickingMode('none')}
              className="ml-1 underline text-ink-2 hover:text-ink"
            >
              Cancel
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={() => setDockCollapsed(!dockCollapsed)}
          aria-expanded={!dockCollapsed}
          className="flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-line bg-surface/95 px-3 py-1 text-xs font-medium text-ink-2 shadow-sm transition-colors hover:bg-surface hover:text-ink"
        >
          {dockCollapsed ? (
            <>
              <ChevronUp className="h-3.5 w-3.5" />
              Controls (H)
            </>
          ) : (
            <>
              <ChevronDown className="h-3.5 w-3.5" />
              Hide (H)
            </>
          )}
        </button>
      </div>

      {/* Main Dock Container */}
      {!dockCollapsed && (
        <div className="w-full pointer-events-auto rounded-xl border border-line bg-surface/95 px-3 py-2.5 shadow-lg backdrop-blur-sm sm:px-4">
          {/* Battery Exceeded Alert Banner */}
          {currentResult.batteryExceeded && (
            <div
              role="alert"
              className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-danger/30 bg-danger-soft px-3 py-1.5 text-xs text-danger"
            >
              <div className="flex min-w-0 items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span className="truncate text-danger">
                  <strong>Battery limit exceeded:</strong> needs{' '}
                  <span className="font-mono font-semibold">
                    {currentResult.totalEnergyWh.toFixed(2)} Wh
                  </span>{' '}
                  &gt; <span className="font-mono font-semibold">{batteryLimitWh.toFixed(1)} Wh</span> limit.
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setBatteryLimitWh(Math.ceil((currentResult.totalEnergyWh + 0.5) * 2) / 2);
                  applyDroneChanges();
                }}
                className="shrink-0 rounded bg-danger px-2.5 py-0.5 text-xs font-semibold text-white transition-colors hover:bg-danger/90"
              >
                Auto-Fit Battery
              </button>
            </div>
          )}

          {/* Row 1: Playback Scrubber + Live Route Telemetry KPIs (wraps on small screens) */}
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 border-b border-line pb-2 mb-2">
            {/* Left: Play/Pause + Speed + Scrubber + Instant Telemetry */}
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setIsPlaying(!isPlaying)}
                aria-label={isPlaying ? 'Pause flight playback' : 'Play flight playback'}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-ink text-white transition-colors hover:bg-ink-2"
              >
                {isPlaying ? (
                  <Pause className="h-3.5 w-3.5" />
                ) : (
                  <Play className="ml-0.5 h-3.5 w-3.5" />
                )}
              </button>

              <div className="flex shrink-0 items-center gap-0.5 rounded-md bg-surface-3 p-0.5">
                {[0.5, 1, 2].map((spd) => (
                  <button
                    key={spd}
                    type="button"
                    onClick={() => setPlaybackSpeed(spd)}
                    className={`rounded px-1.5 py-0.5 font-mono text-[11px] transition-colors ${
                      playbackSpeed === spd
                        ? 'bg-surface font-semibold text-ink shadow-xs'
                        : 'text-ink-2 hover:text-ink'
                    }`}
                  >
                    {spd}×
                  </button>
                ))}
              </div>

              <input
                type="range"
                aria-label="Flight path playback scrubber"
                min={0}
                max={1}
                step={0.005}
                value={flightProgress}
                onChange={(e) => {
                  setIsPlaying(false);
                  setFlightProgress(parseFloat(e.target.value));
                }}
                className="h-1.5 w-20 cursor-pointer appearance-none rounded-lg bg-line-strong accent-depart sm:w-36"
              />

              <span className="hidden whitespace-nowrap font-mono text-[11px] tabular-nums text-ink-2 md:inline">
                {(flightProgress * 100).toFixed(0)}% · Alt{' '}
                {activeStep ? `${activeStep.altitudeM.toFixed(0)}m` : '0m'} ·{' '}
                {activeStep ? `${activeStep.instantPowerW.toFixed(0)}W` : '195W'}
              </span>
            </div>

            {/* Right: Live Route Summary Metrics */}
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-xs tabular-nums text-ink-2">
              <span className="whitespace-nowrap">
                Dist <strong className="text-ink">{currentResult.totalDistanceM.toFixed(0)}m</strong>
              </span>
              <span aria-hidden="true" className="hidden text-line-strong sm:inline">·</span>
              <span className="whitespace-nowrap">
                Energy <strong className="text-ink">{currentResult.totalEnergyWh.toFixed(2)}Wh</strong>
              </span>
              <span aria-hidden="true" className="hidden text-line-strong sm:inline">·</span>
              <span className="whitespace-nowrap">
                Bat{' '}
                <strong className={currentResult.batteryExceeded ? 'text-danger' : 'text-depart'}>
                  {currentResult.batteryExceeded
                    ? '0% (OVER)'
                    : `${currentResult.batteryRemainingPct.toFixed(0)}%`}
                </strong>
              </span>
              <span aria-hidden="true" className="hidden text-line-strong lg:inline">·</span>
              <span className="hidden whitespace-nowrap lg:inline">
                Time <strong className="text-ink">{currentResult.flightTimeSec.toFixed(1)}s</strong>
              </span>
              <span aria-hidden="true" className="hidden text-line-strong lg:inline">·</span>
              <span className="hidden whitespace-nowrap lg:inline">
                Nodes <strong className="text-ink">{currentResult.nodesExplored.toLocaleString()}</strong>
              </span>
              <span aria-hidden="true" className="hidden text-line-strong lg:inline">·</span>
              <span className="hidden whitespace-nowrap lg:inline">
                Runtime <strong className="text-ink">{currentResult.runtimeMs.toFixed(1)}ms</strong>
              </span>
            </div>
          </div>

          {/* Row 2: Section switcher + active controls (all wrap-friendly) */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            {/* Left: Segmented Section Switcher */}
            <div className="flex shrink-0 items-center gap-0.5 rounded-lg bg-surface-3 p-0.5">
              {DOCK_SECTIONS.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveSection(id)}
                  className={`flex items-center gap-1 whitespace-nowrap rounded-md px-2 py-1 text-xs font-medium transition-colors ${
                    activeSection === id
                      ? 'bg-surface font-semibold text-ink shadow-xs'
                      : 'text-ink-2 hover:text-ink'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {label}
                </button>
              ))}
            </div>

            {/* Center: Active Section Controls */}
            <div className="flex min-w-0 flex-1 flex-wrap items-center justify-center gap-2">
              {activeSection === 'mission' && (
                <>
                  <div className="flex items-center gap-0.5 rounded-lg bg-surface-3 p-0.5">
                    {(
                      [
                        { id: 'astar', label: 'A* Search' },
                        { id: 'aco', label: `ACO (${acoWorkerCount}W)` },
                        { id: 'qlearning', label: 'Q-Learning' },
                        { id: 'coverage', label: 'Coverage' },
                      ] as { id: AlgorithmType; label: string }[]
                    ).map((alg) => (
                      <button
                        key={alg.id}
                        type="button"
                        onClick={() => setActiveAlgorithm(alg.id)}
                        className={`whitespace-nowrap rounded-md px-2 py-1 text-xs font-medium transition-colors ${
                          activeAlgorithm === alg.id
                            ? 'bg-depart font-semibold text-white shadow-xs'
                            : 'text-ink-2 hover:text-ink'
                        }`}
                      >
                        {alg.label}
                      </button>
                    ))}
                  </div>

                  {activeAlgorithm === 'coverage' && (
                    <>
                      <label className="flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-ink-2">
                        <span>Scan Alt:</span>
                        <input
                          type="range"
                          min={2}
                          max={Math.max(2, city.sizeY - 2)}
                          step={1}
                          value={draftCoverageAltitude}
                          onChange={(e) => setCoverageAltitude(parseInt(e.target.value, 10))}
                          className="h-1.5 w-16 cursor-pointer appearance-none rounded-lg bg-line-strong accent-depart"
                        />
                        <strong className="w-9 font-mono text-ink">
                          {(draftCoverageAltitude * 6).toFixed(0)}m
                        </strong>
                      </label>

                      <label className="flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-ink-2">
                        <span>Line Gap:</span>
                        <input
                          type="range"
                          min={1}
                          max={4}
                          step={1}
                          value={draftCoverageSpacing}
                          onChange={(e) => setCoverageSpacing(parseInt(e.target.value, 10))}
                          className="h-1.5 w-14 cursor-pointer appearance-none rounded-lg bg-line-strong accent-depart"
                        />
                        <strong className="w-8 font-mono text-ink">{draftCoverageSpacing}c</strong>
                      </label>

                      {typeof currentResult.coveragePct === 'number' && (
                        <span className="whitespace-nowrap rounded-md bg-surface-3 px-2 py-1 font-mono text-[11px] tabular-nums text-ink-2">
                          Sweep{' '}
                          <strong className={currentResult.coveragePct >= 99.5 ? 'text-depart' : 'text-arrive'}>
                            {currentResult.coveragePct.toFixed(0)}%
                          </strong>
                          {' · '}
                          {currentResult.scanAltitudeM?.toFixed(0)}m AGL plane
                        </span>
                      )}
                    </>
                  )}

                  {paramsDirty && activeSection === 'mission' && (
                    <button
                      type="button"
                      onClick={applyDroneChanges}
                      className="flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-arrive px-2.5 py-1 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-arrive-strong"
                      title="Re-run the simulation with the staged drone / scan parameters"
                    >
                      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" />
                      Apply Params
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setCompareMode(!compareMode)}
                    aria-pressed={compareMode}
                    className={`whitespace-nowrap rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                      compareMode
                        ? 'border-ink bg-ink text-white'
                        : 'border-line bg-surface text-ink-2 hover:border-line-strong hover:text-ink'
                    }`}
                  >
                    Compare All
                  </button>

                  <label className="sr-only" htmlFor="preset-route-select">
                    Select Preset City Route
                  </label>
                  <select
                    id="preset-route-select"
                    value={selectedPresetId}
                    onChange={(e) => {
                      if (e.target.value !== 'custom') {
                        selectPresetRoute(e.target.value);
                      }
                    }}
                    className="max-w-[170px] truncate rounded-lg border border-line bg-surface px-2 py-1 text-xs font-medium text-ink focus:border-depart focus:outline-none focus:ring-1 focus:ring-depart/40 sm:max-w-[185px]"
                  >
                    {city.presets.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                    {selectedPresetId === 'custom' && (
                      <option value="custom">
                        Custom ({startPoint.x},{startPoint.z} → {endPoint.x},{endPoint.z})
                      </option>
                    )}
                  </select>

                  <button
                    type="button"
                    onClick={() => setPickingMode(pickingMode === 'start' ? 'none' : 'start')}
                    className={`whitespace-nowrap rounded-lg border px-2 py-1 text-xs font-medium transition-colors ${
                      pickingMode === 'start'
                        ? 'border-depart bg-depart text-white'
                        : 'border-line bg-surface text-ink-2 hover:text-ink'
                    }`}
                  >
                    Pick A
                  </button>
                  <button
                    type="button"
                    onClick={() => setPickingMode(pickingMode === 'end' ? 'none' : 'end')}
                    className={`whitespace-nowrap rounded-lg border px-2 py-1 text-xs font-medium transition-colors ${
                      pickingMode === 'end'
                        ? 'border-arrive bg-arrive text-white'
                        : 'border-line bg-surface text-ink-2 hover:text-ink'
                    }`}
                  >
                    Pick B
                  </button>

                  <button
                    type="button"
                    onClick={() => setSeed(((seed * 1664525 + 1013904223) >>> 0) % 9000 + 1000)}
                    className="flex items-center gap-1 whitespace-nowrap rounded-lg border border-line bg-surface px-2 py-1 text-xs font-medium text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink"
                  >
                    <RefreshCw className="h-3 w-3" />
                    Seed #{seed}
                  </button>
                </>
              )}

              {activeSection === 'waypoints' && <WaypointPanel />}

              {activeSection === 'weights' && (
                <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5">
                  <label className="flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-ink-2">
                    <span>Dist:</span>
                    <input
                      type="range"
                      min={0.1}
                      max={2.0}
                      step={0.1}
                      value={weights.distance}
                      onChange={(e) => setWeights({ distance: parseFloat(e.target.value) })}
                      className="h-1.5 w-20 cursor-pointer appearance-none rounded-lg bg-line-strong accent-depart"
                    />
                    <strong className="w-6 font-mono text-ink">{weights.distance.toFixed(1)}</strong>
                  </label>

                  <label className="flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-ink-2">
                    <span>Energy:</span>
                    <input
                      type="range"
                      min={0.1}
                      max={2.0}
                      step={0.1}
                      value={weights.energy}
                      onChange={(e) => setWeights({ energy: parseFloat(e.target.value) })}
                      className="h-1.5 w-20 cursor-pointer appearance-none rounded-lg bg-line-strong accent-depart"
                    />
                    <strong className="w-6 font-mono text-ink">{weights.energy.toFixed(1)}</strong>
                  </label>

                  <label className="flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-ink-2">
                    <span>Risk:</span>
                    <input
                      type="range"
                      min={0.0}
                      max={2.0}
                      step={0.1}
                      value={weights.risk}
                      onChange={(e) => setWeights({ risk: parseFloat(e.target.value) })}
                      className="h-1.5 w-20 cursor-pointer appearance-none rounded-lg bg-line-strong accent-depart"
                    />
                    <strong className="w-6 font-mono text-ink">{weights.risk.toFixed(1)}</strong>
                  </label>
                </div>
              )}

              {activeSection === 'drone' && (
                <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5">
                  <label className="flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-ink-2">
                    <span>Mass:</span>
                    <input
                      type="range"
                      min={1}
                      max={6}
                      step={0.1}
                      value={draftDrone.massKg}
                      onChange={(e) => setDrone({ massKg: parseFloat(e.target.value) })}
                      className="h-1.5 w-20 cursor-pointer appearance-none rounded-lg bg-line-strong accent-depart"
                    />
                    <strong className="w-10 font-mono text-ink">{draftDrone.massKg.toFixed(1)}kg</strong>
                  </label>

                  <label className="flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-ink-2">
                    <span>Cruise:</span>
                    <input
                      type="range"
                      min={5}
                      max={18}
                      step={0.5}
                      value={draftDrone.cruiseMps}
                      onChange={(e) => setDrone({ cruiseMps: parseFloat(e.target.value) })}
                      className="h-1.5 w-20 cursor-pointer appearance-none rounded-lg bg-line-strong accent-depart"
                    />
                    <strong className="w-11 font-mono text-ink">{draftDrone.cruiseMps.toFixed(1)}m/s</strong>
                  </label>

                  <label className="flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-ink-2">
                    <span>Drag:</span>
                    <input
                      type="range"
                      min={0.4}
                      max={2.5}
                      step={0.1}
                      value={draftDrone.dragFactor}
                      onChange={(e) => setDrone({ dragFactor: parseFloat(e.target.value) })}
                      className="h-1.5 w-16 cursor-pointer appearance-none rounded-lg bg-line-strong accent-depart"
                    />
                    <strong className="w-7 font-mono text-ink">{draftDrone.dragFactor.toFixed(2)}</strong>
                  </label>

                  <label className="flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-ink-2">
                    <BatteryCharging className="h-3.5 w-3.5 text-depart" />
                    <span>Battery:</span>
                    <input
                      type="range"
                      min={2}
                      max={30}
                      step={0.5}
                      value={draftBatteryLimitWh}
                      onChange={(e) => setBatteryLimitWh(parseFloat(e.target.value))}
                      className="h-1.5 w-20 cursor-pointer appearance-none rounded-lg bg-line-strong accent-depart"
                    />
                    <strong className="w-11 font-mono text-ink">{draftBatteryLimitWh.toFixed(1)}Wh</strong>
                  </label>

                  {/* Live endurance readouts (preview of staged parameters) */}
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 rounded-lg bg-surface-3 px-2.5 py-1 font-mono text-[11px] tabular-nums text-ink-2">
                    <span className="whitespace-nowrap">
                      Hover <strong className="text-ink">{hoverPowerW.toFixed(0)}W</strong>
                    </span>
                    <span className="whitespace-nowrap">
                      Endure <strong className="text-ink">{hoverEnduranceMin.toFixed(1)}min</strong>
                    </span>
                    <span className="whitespace-nowrap">
                      Range <strong className="text-ink">{cruiseRangeKm.toFixed(2)}km</strong>
                    </span>
                    <span className="whitespace-nowrap">
                      Time Left{' '}
                      <strong className={routeTimeLeftMin <= 0 ? 'text-danger' : 'text-depart'}>
                        {routeTimeLeftMin.toFixed(1)}min
                      </strong>
                    </span>
                  </div>

                  {/* Staged-params Apply (also committed by Run Pathfinding) */}
                  <button
                    type="button"
                    onClick={applyDroneChanges}
                    className={`flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1 text-xs font-semibold shadow-xs transition-colors ${
                      paramsDirty
                        ? 'bg-arrive text-white hover:bg-arrive-strong'
                        : 'border border-line bg-surface text-ink-3'
                    }`}
                    title={
                      paramsDirty
                        ? 'Re-run the simulation with these drone parameters'
                        : 'Staged parameters are already applied to the current route'
                    }
                  >
                    {paramsDirty ? (
                      <>
                        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" />
                        Apply Params
                      </>
                    ) : (
                      'Params Applied'
                    )}
                  </button>
                </div>
              )}

              {activeSection === 'environment' && (
                <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5">
                  <label className="flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-ink-2">
                    <span>Wind:</span>
                    <input
                      type="range"
                      min={0}
                      max={16}
                      step={0.5}
                      value={wind.speed}
                      onChange={(e) => setWind({ speed: parseFloat(e.target.value) })}
                      className="h-1.5 w-20 cursor-pointer appearance-none rounded-lg bg-line-strong accent-depart"
                    />
                    <strong className="w-11 font-mono text-ink">{wind.speed.toFixed(1)}m/s</strong>
                  </label>

                  <label className="flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-ink-2">
                    <span>Dir:</span>
                    <input
                      type="range"
                      min={0}
                      max={360}
                      step={15}
                      value={wind.directionDeg}
                      onChange={(e) => setWind({ directionDeg: parseFloat(e.target.value) })}
                      className="h-1.5 w-16 cursor-pointer appearance-none rounded-lg bg-line-strong accent-depart"
                    />
                    <strong className="w-8 font-mono text-ink">{wind.directionDeg.toFixed(0)}°</strong>
                  </label>

                  <label className="flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-ink-2">
                    <span>Workers:</span>
                    <input
                      type="range"
                      min={1}
                      max={8}
                      step={1}
                      value={acoWorkerCount}
                      onChange={(e) => setAcoWorkerCount(parseInt(e.target.value, 10))}
                      className="h-1.5 w-14 cursor-pointer appearance-none rounded-lg bg-line-strong accent-depart"
                    />
                    <strong className="w-5 font-mono text-ink">{acoWorkerCount}W</strong>
                  </label>

                  <div className="flex items-center gap-0.5 rounded-lg bg-surface-3 p-0.5">
                    {(
                      [
                        { id: 'chase', label: 'Chase' },
                        { id: 'side', label: 'Side' },
                        { id: 'top', label: 'Top' },
                        { id: 'orbit', label: 'Orbit' },
                      ] as { id: CameraMode; label: string }[]
                    ).map((cam) => (
                      <button
                        key={cam.id}
                        type="button"
                        onClick={() => setCameraMode(cam.id)}
                        className={`rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${
                          cameraMode === cam.id
                            ? 'bg-surface font-semibold text-ink shadow-xs'
                            : 'text-ink-2 hover:text-ink'
                        }`}
                      >
                        {cam.label}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowWindField(!showWindField)}
                    aria-pressed={showWindField}
                    className={`rounded border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                      showWindField
                        ? 'border-ink bg-ink text-white'
                        : 'border-line bg-surface text-ink-2'
                    }`}
                  >
                    Wind Flow
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowAlgorithmOverlay(!showAlgorithmOverlay)}
                    aria-pressed={showAlgorithmOverlay}
                    className={`rounded border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                      showAlgorithmOverlay
                        ? 'border-ink bg-ink text-white'
                        : 'border-line bg-surface text-ink-2'
                    }`}
                  >
                    Frontier
                  </button>
                </div>
              )}
            </div>

            {/* Right: Quick Open Live Analytics Button */}
            <button
              type="button"
              onClick={() => setAnalyticsOpen(true)}
              className="flex shrink-0 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1 text-xs font-semibold text-ink shadow-xs transition-colors hover:bg-surface-2"
            >
              <BarChart3 className="h-3.5 w-3.5 text-depart" />
              <span className="hidden sm:inline">Analytics</span>
              <span className="sm:hidden">Data</span>
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
