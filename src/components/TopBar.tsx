import React from 'react';
import { AnalyticsTab, useLabStore } from '../store/useLabStore.ts';

export const TopBar: React.FC = () => {
  const analyticsOpen = useLabStore((s) => s.analyticsOpen);
  const activeAnalyticsTab = useLabStore((s) => s.activeAnalyticsTab);
  const setAnalyticsOpen = useLabStore((s) => s.setAnalyticsOpen);
  const runPathfinding = useLabStore((s) => s.runPathfinding);
  const isComputing = useLabStore((s) => s.isComputing);

  const openTab = (tab: AnalyticsTab) => {
    if (analyticsOpen && activeAnalyticsTab === tab) {
      setAnalyticsOpen(false);
    } else {
      setAnalyticsOpen(true, tab);
    }
  };

  return (
    <header className="fixed top-0 left-0 right-0 z-20 flex items-center justify-between gap-8 px-6 py-3.5 bg-[#f6f3ec]/95 border-b border-stone-900/10">
      {/* Zone 1: Single text element wordmark */}
      <a
        href="#top"
        onClick={(e) => {
          e.preventDefault();
          setAnalyticsOpen(false);
        }}
        className="text-lg font-bold tracking-tight text-stone-900 whitespace-nowrap shrink-0"
      >
        Aerial Path
      </a>

      {/* Zone 2: 4 concise single-line text navigation links */}
      <nav aria-label="Laboratory views" className="hidden md:flex items-center gap-6 text-sm font-medium text-stone-600">
        <button
          type="button"
          onClick={() => openTab('telemetry')}
          className={`hover:text-stone-900 transition-colors whitespace-nowrap shrink-0 underline-offset-8 ${
            analyticsOpen && activeAnalyticsTab === 'telemetry' ? 'text-stone-900 underline font-semibold' : ''
          }`}
        >
          Energy Profile
        </button>
        <button
          type="button"
          onClick={() => openTab('convergence')}
          className={`hover:text-stone-900 transition-colors whitespace-nowrap shrink-0 underline-offset-8 ${
            analyticsOpen && activeAnalyticsTab === 'convergence' ? 'text-stone-900 underline font-semibold' : ''
          }`}
        >
          Convergence
        </button>
        <button
          type="button"
          onClick={() => openTab('comparison')}
          className={`hover:text-stone-900 transition-colors whitespace-nowrap shrink-0 underline-offset-8 ${
            analyticsOpen && activeAnalyticsTab === 'comparison' ? 'text-stone-900 underline font-semibold' : ''
          }`}
        >
          Algorithm Comparison
        </button>
        <button
          type="button"
          onClick={() => openTab('benchmark')}
          className={`hover:text-stone-900 transition-colors whitespace-nowrap shrink-0 underline-offset-8 ${
            analyticsOpen && activeAnalyticsTab === 'benchmark' ? 'text-stone-900 underline font-semibold' : ''
          }`}
        >
          Parallel Benchmark
        </button>
      </nav>

      {/* Zone 3: 1 primary action */}
      <div className="flex items-center gap-3 shrink-0">
        <button
          type="button"
          onClick={() => void runPathfinding()}
          disabled={isComputing}
          className="px-4 py-2 text-xs font-semibold text-white bg-amber-700 rounded-lg hover:bg-amber-800 active:scale-[0.99] transition-all whitespace-nowrap shrink-0 disabled:opacity-60"
        >
          {isComputing ? 'Computing Route...' : 'Run Pathfinding'}
        </button>
      </div>
    </header>
  );
};
