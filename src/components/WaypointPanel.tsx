import React, { useEffect, useState } from 'react';
import { ArrowLeftRight, Check, Crosshair, MapPin } from 'lucide-react';
import { Vec3 } from '../core/types.ts';
import { useLabStore } from '../store/useLabStore.ts';

interface AxisDraft {
  x: string;
  y: string;
  z: string;
}

const toDraft = (p: Vec3): AxisDraft => ({
  x: String(Math.round(p.x)),
  y: String(Math.round(p.y)),
  z: String(Math.round(p.z)),
});

/**
 * Departure (A) / Arrival (B) waypoint specification panel.
 * Lets the user type exact grid coordinates for either endpoint,
 * swap A and B, or hand control to 3D crosshair picking.
 * Edits commit on blur / Enter and are clamped to grid bounds,
 * then snapped to unobstructed air by the store action.
 */
export const WaypointPanel: React.FC = () => {
  const city = useLabStore((s) => s.city);
  const startPoint = useLabStore((s) => s.startPoint);
  const endPoint = useLabStore((s) => s.endPoint);
  const pickingMode = useLabStore((s) => s.pickingMode);
  const setWaypoints = useLabStore((s) => s.setWaypoints);
  const setPickingMode = useLabStore((s) => s.setPickingMode);

  const [draftStart, setDraftStart] = useState<AxisDraft>(() => toDraft(startPoint));
  const [draftEnd, setDraftEnd] = useState<AxisDraft>(() => toDraft(endPoint));

  // Keep drafts in sync when endpoints change from elsewhere (3D pick, preset, swap)
  useEffect(() => setDraftStart(toDraft(startPoint)), [startPoint]);
  useEffect(() => setDraftEnd(toDraft(endPoint)), [endPoint]);

  const bounds = { x: city.sizeX - 1, y: city.sizeY - 1, z: city.sizeZ - 1 };

  const commit = (
    side: 'start' | 'end',
    draft: AxisDraft,
    reference: Vec3
  ) => {
    const parse = (raw: string, axis: 'x' | 'y' | 'z') => {
      const n = parseInt(raw, 10);
      return Number.isFinite(n) ? Math.max(0, Math.min(bounds[axis], n)) : reference[axis];
    };
    const next: Vec3 = {
      x: parse(draft.x, 'x'),
      y: parse(draft.y, 'y'),
      z: parse(draft.z, 'z'),
    };
    if (
      next.x === reference.x &&
      next.y === reference.y &&
      next.z === reference.z
    ) {
      return;
    }
    if (side === 'start') {
      setWaypoints(next, endPoint);
    } else {
      setWaypoints(startPoint, next);
    }
  };

  const startChanged =
    draftStart.x !== String(Math.round(startPoint.x)) ||
    draftStart.y !== String(Math.round(startPoint.y)) ||
    draftStart.z !== String(Math.round(startPoint.z));
  const endChanged =
    draftEnd.x !== String(Math.round(endPoint.x)) ||
    draftEnd.y !== String(Math.round(endPoint.y)) ||
    draftEnd.z !== String(Math.round(endPoint.z));

  const coordField = (
    side: 'start' | 'end',
    draft: AxisDraft,
    setDraft: (d: AxisDraft) => void
  ) =>
    (['x', 'y', 'z'] as const).map((axis) => (
      <label key={axis} className="flex items-center gap-1">
        <span
          className={`text-[10px] font-semibold uppercase ${
            side === 'start' ? 'text-depart' : 'text-arrive'
          }`}
        >
          {axis}
        </span>
        <input
          type="number"
          inputMode="numeric"
          min={0}
          max={bounds[axis]}
          value={draft[axis]}
          onChange={(e) => setDraft({ ...draft, [axis]: e.target.value })}
          onBlur={() =>
            commit(
              side,
              draft,
              side === 'start' ? startPoint : endPoint
            )
          }
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              (e.target as HTMLInputElement).blur();
            }
          }}
          className="coord-input w-11 rounded-md border border-line bg-surface px-1.5 py-1 text-center font-mono text-xs text-ink focus:border-depart focus:outline-none focus:ring-1 focus:ring-depart/40 sm:w-14"
          aria-label={`${side === 'start' ? 'Departure' : 'Arrival'} ${axis} grid coordinate`}
        />
      </label>
    ));

  return (
    <div className="flex flex-wrap items-stretch justify-center gap-2">
      {/* Departure card */}
      <div className="flex items-center gap-2 rounded-lg border border-line bg-depart-soft px-2.5 py-1.5">
        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-depart text-[10px] font-bold text-white">
          A
        </span>
        <div className="flex flex-col gap-0.5">
          <span className="text-[10px] font-semibold text-ink-2">Departure</span>
          <div className="flex items-center gap-1.5">{coordField('start', draftStart, setDraftStart)}</div>
        </div>
        <button
          type="button"
          onClick={() => setPickingMode(pickingMode === 'start' ? 'none' : 'start')}
          title="Pick departure point by clicking the 3D city"
          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border transition-colors ${
            pickingMode === 'start'
              ? 'border-depart bg-depart text-white'
              : 'border-line bg-surface text-ink-2 hover:text-depart'
          }`}
        >
          <Crosshair className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Swap */}
      <button
        type="button"
        onClick={() => setWaypoints(endPoint, startPoint)}
        title="Swap departure and arrival"
        className="flex shrink-0 items-center justify-center self-center rounded-md border border-line bg-surface px-2 py-1.5 text-ink-2 transition-colors hover:border-depart hover:text-depart"
      >
        <ArrowLeftRight className="h-3.5 w-3.5" />
      </button>

      {/* Arrival card */}
      <div className="flex items-center gap-2 rounded-lg border border-line bg-arrive-soft px-2.5 py-1.5">
        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-arrive text-[10px] font-bold text-white">
          B
        </span>
        <div className="flex flex-col gap-0.5">
          <span className="text-[10px] font-semibold text-ink-2">Arrival</span>
          <div className="flex items-center gap-1.5">{coordField('end', draftEnd, setDraftEnd)}</div>
        </div>
        <button
          type="button"
          onClick={() => setPickingMode(pickingMode === 'end' ? 'none' : 'end')}
          title="Pick arrival point by clicking the 3D city"
          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border transition-colors ${
            pickingMode === 'end'
              ? 'border-arrive bg-arrive text-white'
              : 'border-line bg-surface text-ink-2 hover:text-arrive'
          }`}
        >
          <Crosshair className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Apply indicator + usage hint */}
      <div className="flex items-center self-center text-[10px] font-medium text-ink-3">
        {startChanged || endChanged ? (
          <span className="flex items-center gap-1">
            <MapPin className="h-3 w-3 text-depart" />
            Press Enter to apply
          </span>
        ) : (
          <span className="flex items-center gap-1">
            <Check className="h-3 w-3 text-depart" />
            Route replanned
          </span>
        )}
      </div>

      <p className="w-full text-center text-[10px] text-ink-3">
        Type X · Y · Z grid cells above (Enter to apply), or press ⌖ then click the 3D city —
        the point snaps to clear air above terrain and buildings.
      </p>
    </div>
  );
};
