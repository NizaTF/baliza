export type LatencyQuality = 'good' | 'fair' | 'poor' | 'unknown';

export function classifyLatencyMs(
  ms: number | null | undefined
): LatencyQuality {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) {
    return 'unknown';
  }
  if (ms <= 85) return 'good';
  if (ms <= 180) return 'fair';
  return 'poor';
}

export function formatLatencyMs(ms: number | null | undefined): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) {
    return '—';
  }
  const rounded = Math.round(ms);
  return `${rounded} ms`;
}

export function getLatencyColorClass(ms: number | null | undefined): string {
  const quality = classifyLatencyMs(ms);
  switch (quality) {
    case 'good':
      return 'text-emerald-700';
    case 'fair':
      return 'text-amber-700';
    case 'poor':
      return 'text-rose-600';
    default:
      return 'text-slate-400';
  }
}

export function computeSmoothedLatencyMs(
  samples: number[],
  latestMs: number
): number {
  const cleanLatest = Math.max(0, Math.round(latestMs));
  const valid = [...samples, cleanLatest]
    .filter((v) => Number.isFinite(v) && v >= 0)
    .slice(-4);
  if (valid.length === 0) return cleanLatest;
  const sorted = [...valid].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return Math.round(sorted[mid]);
  }
  return Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}
