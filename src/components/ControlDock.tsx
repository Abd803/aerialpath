import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  ChevronDown,
  ChevronUp,
  Compass,
  Crosshair,
  Navigation,
  Pause,
  Play,
  RefreshCw,
  Sliders,
  Wind,
} from 'lucide-react';
import { AlgorithmType, CameraMode } from '../core/types.ts';
import { useLabStore } from '../store/useLabStore.ts';

type DockSection = 'mission' | 'weights' | 'environment';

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

  return (
    <section
      aria-label="Flight Mission Control Dock"
      className="fixed bottom-3 left-1/2 -translate-x-1/2 z-20 w-[96vw] max-w-[1180px] pointer-events-none flex flex-col items-center"
    >
      {/* Contextual Camera Action Pill & Collapse Toggle */}
      <div className="flex items-center gap-2 mb-1.5 pointer-events-auto">
        {cameraMode === 'intro' && (
          <button
            type="button"
            onClick={() => setCameraMode('chase')}
            className="flex items-center gap-1.5 px-3.5 py-1 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded-lg shadow-sm transition-colors whitespace-nowrap shrink-0"
          >
            <Navigation className="w-3.5 h-3.5" />
            Skip Intro to Chase View
          </button>
        )}

        {(userDetachedCamera || cameraMode === 'orbit') && (
          <button
            type="button"
            onClick={resumeFollowCamera}
            className="flex items-center gap-1.5 px-3.5 py-1 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded-lg shadow-sm transition-colors whitespace-nowrap shrink-0"
          >
            <Navigation className="w-3.5 h-3.5" />
            Resume Follow Camera
          </button>
        )}

        {pickingMode !== 'none' && (
          <div className="flex items-center gap-2 px-3 py-1 text-xs font-medium text-stone-900 bg-amber-100 border border-amber-300 rounded-lg shadow-sm whitespace-nowrap">
            <Crosshair className="w-3.5 h-3.5 text-amber-800 shrink-0" />
            <span>
              Click 3D rooftop or street to place{' '}
              <strong>{pickingMode === 'start' ? 'Start (A)' : 'Destination (B)'}</strong>
            </span>
            <button
              type="button"
              onClick={() => setPickingMode('none')}
              className="ml-1 underline text-stone-700 hover:text-stone-900"
            >
              Cancel
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={() => setDockCollapsed(!dockCollapsed)}
          aria-expanded={!dockCollapsed}
          className="flex items-center gap-1.5 px-3 py-1 text-xs font-medium text-stone-700 bg-[#f6f3ec]/95 hover:bg-white border border-stone-900/12 rounded-lg shadow-sm transition-colors whitespace-nowrap shrink-0"
        >
          {dockCollapsed ? (
            <>
              <ChevronUp className="w-3.5 h-3.5" />
              Show Controls (H)
            </>
          ) : (
            <>
              <ChevronDown className="w-3.5 h-3.5" />
              Hide Controls (H)
            </>
          )}
        </button>
      </div>

      {/* Main Compact 2-Row Dock Container */}
      {!dockCollapsed && (
        <div className="w-full pointer-events-auto bg-[#f6f3ec]/96 border border-stone-900/12 rounded-xl shadow-lg px-4 py-2.5 transition-all">
          {/* Battery Exceeded Alert Banner */}
          {currentResult.batteryExceeded && (
            <div
              role="alert"
              className="flex items-center justify-between gap-3 px-3 py-1.5 mb-2 bg-red-50 border border-red-300 rounded-lg text-xs text-red-900"
            >
              <div className="flex items-center gap-2 truncate">
                <AlertTriangle className="w-4 h-4 text-red-700 shrink-0" />
                <span className="truncate">
                  <strong>Invalid Route — Battery Limit Exceeded:</strong> Requires{' '}
                  <span className="font-mono font-semibold">
                    {currentResult.totalEnergyWh.toFixed(2)} Wh
                  </span>{' '}
                  &gt; <span className="font-mono font-semibold">{batteryLimitWh.toFixed(1)} Wh</span>{' '}
                  limit.
                </span>
              </div>
              <button
                type="button"
                onClick={() =>
                  setBatteryLimitWh(Math.ceil((currentResult.totalEnergyWh + 0.5) * 2) / 2)
                }
                className="px-2.5 py-0.5 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded whitespace-nowrap shrink-0"
              >
                Auto-Fit Battery
              </button>
            </div>
          )}

          {/* Row 1: Single-line Playback Scrubber + Live Route Telemetry KPIs */}
          <div className="flex flex-wrap items-center justify-between gap-4 pb-2 mb-2 border-b border-stone-900/10">
            {/* Left: Play/Pause + Speed + Scrubber + Instant Telemetry */}
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setIsPlaying(!isPlaying)}
                aria-label={isPlaying ? 'Pause flight playback' : 'Play flight playback'}
                className="w-7 h-7 flex items-center justify-center rounded-lg bg-stone-900 text-white hover:bg-stone-800 transition-colors shrink-0"
              >
                {isPlaying ? (
                  <Pause className="w-3.5 h-3.5" />
                ) : (
                  <Play className="w-3.5 h-3.5 ml-0.5" />
                )}
              </button>

              <div className="flex items-center gap-0.5 bg-stone-200/80 p-0.5 rounded-md shrink-0">
                {[0.5, 1, 2].map((spd) => (
                  <button
                    key={spd}
                    type="button"
                    onClick={() => setPlaybackSpeed(spd)}
                    className={`px-1.5 py-0.5 text-[11px] font-mono rounded transition-colors whitespace-nowrap shrink-0 ${
                      playbackSpeed === spd
                        ? 'bg-white text-stone-900 font-semibold shadow-xs'
                        : 'text-stone-600 hover:text-stone-900'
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
                className="w-24 sm:w-36 h-1.5 bg-stone-300 rounded-lg appearance-none cursor-pointer accent-amber-700 shrink-0"
              />

              <span className="text-[11px] text-stone-600 font-mono tabular-nums whitespace-nowrap shrink-0">
                {(flightProgress * 100).toFixed(0)}% · Alt{' '}
                {activeStep ? `${activeStep.altitudeM.toFixed(0)}m` : '0m'} ·{' '}
                {activeStep ? `${activeStep.instantPowerW.toFixed(0)}W` : '195W'}
              </span>
            </div>

            {/* Right: Live Route Summary Metrics (Single-line Tabular Numerals) */}
            <div className="flex items-center gap-2 text-xs text-stone-700 font-mono tabular-nums whitespace-nowrap shrink-0">
              <span>
                Dist <strong className="text-stone-900">{currentResult.totalDistanceM.toFixed(0)}m</strong>
              </span>
              <span aria-hidden="true" className="text-stone-300">·</span>
              <span>
                Energy <strong className="text-stone-900">{currentResult.totalEnergyWh.toFixed(2)}Wh</strong>
              </span>
              <span aria-hidden="true" className="text-stone-300">·</span>
              <span>
                Bat{' '}
                <strong className={currentResult.batteryExceeded ? 'text-red-700' : 'text-teal-700'}>
                  {currentResult.batteryExceeded
                    ? '0% (OVER)'
                    : `${currentResult.batteryRemainingPct.toFixed(0)}%`}
                </strong>
              </span>
              <span aria-hidden="true" className="text-stone-300 hidden sm:inline">·</span>
              <span className="hidden sm:inline">
                Time <strong className="text-stone-900">{currentResult.flightTimeSec.toFixed(1)}s</strong>
              </span>
              <span aria-hidden="true" className="text-stone-300 hidden md:inline">·</span>
              <span className="hidden md:inline">
                Nodes <strong className="text-stone-900">{currentResult.nodesExplored.toLocaleString()}</strong>
              </span>
              <span aria-hidden="true" className="text-stone-300 hidden md:inline">·</span>
              <span className="hidden md:inline">
                Runtime <strong className="text-stone-900">{currentResult.runtimeMs.toFixed(1)}ms</strong>
              </span>
            </div>
          </div>

          {/* Row 2: Single-Line Horizontal Control Deck */}
          <div className="flex items-center justify-between gap-2.5 overflow-x-auto">
            {/* Left: Segmented Section Switcher */}
            <div className="flex items-center gap-1 p-0.5 bg-stone-200/80 rounded-lg shrink-0">
              <button
                type="button"
                onClick={() => setActiveSection('mission')}
                className={`flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  activeSection === 'mission'
                    ? 'bg-white text-stone-900 shadow-xs font-semibold'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                <Compass className="w-3.5 h-3.5" />
                Route & Algorithm
              </button>
              <button
                type="button"
                onClick={() => setActiveSection('weights')}
                className={`flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  activeSection === 'weights'
                    ? 'bg-white text-stone-900 shadow-xs font-semibold'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                <Sliders className="w-3.5 h-3.5" />
                Cost & Battery
              </button>
              <button
                type="button"
                onClick={() => setActiveSection('environment')}
                className={`flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  activeSection === 'environment'
                    ? 'bg-white text-stone-900 shadow-xs font-semibold'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                <Wind className="w-3.5 h-3.5" />
                Wind & Camera
              </button>
            </div>

            {/* Center: Single-line Active Section Controls */}
            <div className="flex items-center gap-2 shrink-0">
              {activeSection === 'mission' && (
                <>
                  <div className="flex items-center gap-0.5 bg-stone-200/80 p-0.5 rounded-lg shrink-0">
                    {(
                      [
                        { id: 'astar', label: 'A* Search' },
                        { id: 'aco', label: `ACO (${acoWorkerCount}W)` },
                        { id: 'qlearning', label: 'Q-Learning' },
                      ] as { id: AlgorithmType; label: string }[]
                    ).map((alg) => (
                      <button
                        key={alg.id}
                        type="button"
                        onClick={() => setActiveAlgorithm(alg.id)}
                        className={`px-2 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                          activeAlgorithm === alg.id
                            ? 'bg-amber-700 text-white font-semibold shadow-xs'
                            : 'text-stone-700 hover:text-stone-900'
                        }`}
                      >
                        {alg.label}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => setCompareMode(!compareMode)}
                    aria-pressed={compareMode}
                    className={`px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                      compareMode
                        ? 'bg-stone-900 text-white border-stone-900'
                        : 'bg-white text-stone-700 border-stone-300 hover:border-stone-400'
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
                    className="px-2 py-1 text-xs font-medium text-stone-800 bg-white border border-stone-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-700 max-w-[185px] truncate shrink-0"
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
                    className={`px-2 py-1 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                      pickingMode === 'start'
                        ? 'bg-teal-700 text-white border-teal-700'
                        : 'bg-white text-stone-700 border-stone-300 hover:bg-stone-50'
                    }`}
                  >
                    Pick Start (A)
                  </button>
                  <button
                    type="button"
                    onClick={() => setPickingMode(pickingMode === 'end' ? 'none' : 'end')}
                    className={`px-2 py-1 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                      pickingMode === 'end'
                        ? 'bg-amber-700 text-white border-amber-700'
                        : 'bg-white text-stone-700 border-stone-300 hover:bg-stone-50'
                    }`}
                  >
                    Pick Dest (B)
                  </button>

                  <button
                    type="button"
                    onClick={() => setSeed(((seed * 1664525 + 1013904223) >>> 0) % 9000 + 1000)}
                    className="flex items-center gap-1 px-2 py-1 text-xs font-medium text-stone-700 bg-white border border-stone-300 rounded-lg hover:bg-stone-50 transition-colors whitespace-nowrap shrink-0"
                  >
                    <RefreshCw className="w-3 h-3" />
                    Seed #{seed}
                  </button>
                </>
              )}

              {activeSection === 'weights' && (
                <div className="flex items-center gap-4 shrink-0">
                  <label className="flex items-center gap-1.5 text-xs font-medium text-stone-700 whitespace-nowrap">
                    <span>Dist:</span>
                    <input
                      type="range"
                      min={0.1}
                      max={2.0}
                      step={0.1}
                      value={weights.distance}
                      onChange={(e) => setWeights({ distance: parseFloat(e.target.value) })}
                      className="w-20 h-1.5 bg-stone-300 rounded-lg appearance-none cursor-pointer accent-amber-700"
                    />
                    <strong className="font-mono w-6">{weights.distance.toFixed(1)}</strong>
                  </label>

                  <label className="flex items-center gap-1.5 text-xs font-medium text-stone-700 whitespace-nowrap">
                    <span>Energy:</span>
                    <input
                      type="range"
                      min={0.1}
                      max={2.0}
                      step={0.1}
                      value={weights.energy}
                      onChange={(e) => setWeights({ energy: parseFloat(e.target.value) })}
                      className="w-20 h-1.5 bg-stone-300 rounded-lg appearance-none cursor-pointer accent-amber-700"
                    />
                    <strong className="font-mono w-6">{weights.energy.toFixed(1)}</strong>
                  </label>

                  <label className="flex items-center gap-1.5 text-xs font-medium text-stone-700 whitespace-nowrap">
                    <span>Risk:</span>
                    <input
                      type="range"
                      min={0.0}
                      max={2.0}
                      step={0.1}
                      value={weights.risk}
                      onChange={(e) => setWeights({ risk: parseFloat(e.target.value) })}
                      className="w-20 h-1.5 bg-stone-300 rounded-lg appearance-none cursor-pointer accent-amber-700"
                    />
                    <strong className="font-mono w-6">{weights.risk.toFixed(1)}</strong>
                  </label>

                  <label className="flex items-center gap-1.5 text-xs font-medium text-stone-700 whitespace-nowrap">
                    <span>Battery:</span>
                    <input
                      type="range"
                      min={2.0}
                      max={12.0}
                      step={0.5}
                      value={batteryLimitWh}
                      onChange={(e) => setBatteryLimitWh(parseFloat(e.target.value))}
                      className="w-20 h-1.5 bg-stone-300 rounded-lg appearance-none cursor-pointer accent-amber-700"
                    />
                    <strong className="font-mono w-12">{batteryLimitWh.toFixed(1)}Wh</strong>
                  </label>
                </div>
              )}

              {activeSection === 'environment' && (
                <div className="flex items-center gap-3 shrink-0">
                  <label className="flex items-center gap-1.5 text-xs font-medium text-stone-700 whitespace-nowrap">
                    <span>Wind:</span>
                    <input
                      type="range"
                      min={0}
                      max={16}
                      step={0.5}
                      value={wind.speed}
                      onChange={(e) => setWind({ speed: parseFloat(e.target.value) })}
                      className="w-20 h-1.5 bg-stone-300 rounded-lg appearance-none cursor-pointer accent-amber-700"
                    />
                    <strong className="font-mono w-11">{wind.speed.toFixed(1)}m/s</strong>
                  </label>

                  <label className="flex items-center gap-1.5 text-xs font-medium text-stone-700 whitespace-nowrap">
                    <span>Dir:</span>
                    <input
                      type="range"
                      min={0}
                      max={360}
                      step={15}
                      value={wind.directionDeg}
                      onChange={(e) => setWind({ directionDeg: parseFloat(e.target.value) })}
                      className="w-16 h-1.5 bg-stone-300 rounded-lg appearance-none cursor-pointer accent-amber-700"
                    />
                    <strong className="font-mono w-8">{wind.directionDeg.toFixed(0)}°</strong>
                  </label>

                  <label className="flex items-center gap-1.5 text-xs font-medium text-stone-700 whitespace-nowrap">
                    <span>Workers:</span>
                    <input
                      type="range"
                      min={1}
                      max={8}
                      step={1}
                      value={acoWorkerCount}
                      onChange={(e) => setAcoWorkerCount(parseInt(e.target.value, 10))}
                      className="w-14 h-1.5 bg-stone-300 rounded-lg appearance-none cursor-pointer accent-amber-700"
                    />
                    <strong className="font-mono w-5">{acoWorkerCount}W</strong>
                  </label>

                  <div className="flex items-center gap-0.5 bg-stone-200/80 p-0.5 rounded-lg shrink-0">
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
                        className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                          cameraMode === cam.id
                            ? 'bg-white text-stone-900 font-semibold shadow-xs'
                            : 'text-stone-600 hover:text-stone-900'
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
                    className={`px-2 py-0.5 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
                      showWindField
                        ? 'bg-stone-800 text-white border-stone-800'
                        : 'bg-white text-stone-600 border-stone-300'
                    }`}
                  >
                    Wind Flow
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowAlgorithmOverlay(!showAlgorithmOverlay)}
                    aria-pressed={showAlgorithmOverlay}
                    className={`px-2 py-0.5 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
                      showAlgorithmOverlay
                        ? 'bg-stone-800 text-white border-stone-800'
                        : 'bg-white text-stone-600 border-stone-300'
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
              className="flex items-center gap-1.5 px-3 py-1 text-xs font-semibold text-stone-900 bg-white hover:bg-stone-100 border border-stone-300 rounded-lg shadow-xs transition-colors whitespace-nowrap shrink-0"
            >
              <BarChart3 className="w-3.5 h-3.5 text-amber-700" />
              Analytics & Benchmark
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
