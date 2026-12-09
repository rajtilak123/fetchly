import type { ScoreBreakdown } from '@/lib/matching/scoring';

const DIMENSIONS: Array<{
  key: keyof ScoreBreakdown;
  label: string;
  max: number;
}> = [
  { key: 'category', label: 'Category', max: 25 },
  { key: 'color', label: 'Color', max: 20 },
  { key: 'brand', label: 'Brand / Model', max: 20 },
  { key: 'features', label: 'Features & Text', max: 20 },
  { key: 'location', label: 'Location', max: 10 },
  { key: 'date', label: 'Date Proximity', max: 5 },
];

export function ScoreBreakdownLedger({ breakdown }: { breakdown: Partial<ScoreBreakdown> }) {
  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
      {DIMENSIONS.map((dim) => {
        const val = Number(breakdown[dim.key] ?? 0);
        const pct = Math.min(100, Math.round((val / dim.max) * 100));
        return (
          <div key={dim.key}>
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-[#20201D]/80">{dim.label}</span>
              <span className="font-medium text-[#20201D] tabular-nums">
                {val}/{dim.max}
              </span>
            </div>
            <div
              role="progressbar"
              aria-label={`${dim.label} score`}
              aria-valuemin={0}
              aria-valuemax={dim.max}
              aria-valuenow={val}
              className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[#D9D0C1]/70"
            >
              <div className="h-full bg-[#20201D]" style={{ width: `${pct}%` }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}
