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
    <header className="fixed top-0 left-0 right-0 z-20 flex items-center justify-between gap-3 bg-surface/95 border-b border-line px-3 py-2.5 sm:gap-6 sm:px-6 sm:py-3.5">
      {/* Zone 1: Wordmark */}
      <a
        href="#top"
        onClick={(e) => {
          e.preventDefault();
          setAnalyticsOpen(false);
        }}
        className="text-base font-bold tracking-tight text-ink whitespace-nowrap sm:text-lg"
      >
        Aerial Path
      </a>

      {/* Zone 2: Analytics navigation — scrollable strip on small screens */}
      <nav
        aria-label="Laboratory views"
        className="min-w-0 flex-1 flex items-center gap-4 overflow-x-auto text-xs font-medium text-ink-2 sm:gap-6 sm:text-sm md:justify-center"
      >
        {(
          [
            { id: 'telemetry', label: 'Energy Profile' },
            { id: 'convergence', label: 'Convergence' },
            { id: 'comparison', label: 'Comparison' },
            { id: 'benchmark', label: 'Benchmark' },
          ] as { id: AnalyticsTab; label: string }[]
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => openTab(item.id)}
            className={`shrink-0 whitespace-nowrap py-0.5 underline-offset-8 transition-colors hover:text-ink ${
              analyticsOpen && activeAnalyticsTab === item.id
                ? 'font-semibold text-ink underline decoration-depart decoration-2'
                : ''
            }`}
          >
            {item.label}
          </button>
        ))}
      </nav>

      {/* Zone 3: Primary action */}
      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={() => void runPathfinding()}
          disabled={isComputing}
          className="rounded-lg bg-depart px-3 py-1.5 text-xs font-semibold text-white transition-all hover:bg-depart-strong active:scale-[0.99] disabled:opacity-60 sm:px-4 sm:py-2"
        >
          {isComputing ? 'Computing…' : 'Run Pathfinding'}
        </button>
      </div>
    </header>
  );
};
