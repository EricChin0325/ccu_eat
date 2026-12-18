import type { TravelEstimate, TravelMode } from './types.ts';

export const TRAVEL_MODE_LABELS: Record<TravelMode, string> = {
  walking: '步行',
  ebike: '電動自行車',
  scooter: '機車',
};

export const TRAVEL_MODE_SHORT_LABELS: Record<TravelMode, string> = {
  walking: '步行',
  ebike: '電動車',
  scooter: '機車',
};

export function formatDistanceLabel(meters: number | null): string {
  if (meters === null || !Number.isFinite(meters)) return '距離未知';
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

export function formatDurationLabel(minutes: number | null): string {
  if (minutes === null || !Number.isFinite(minutes)) return '時間未知';
  if (minutes <= 1) return '約 1 分鐘';
  if (minutes < 60) return `約 ${Math.round(minutes)} 分鐘`;
  const hrs = Math.floor(minutes / 60);
  const mins = Math.round(minutes % 60);
  return mins > 0 ? `約 ${hrs} 小時 ${mins} 分` : `約 ${hrs} 小時`;
}

export function formatShortDurationLabel(minutes: number | null): string {
  if (minutes === null || !Number.isFinite(minutes)) return '';
  if (minutes <= 1) return '約 1 分';
  if (minutes < 60) return `約 ${Math.round(minutes)} 分`;
  const hrs = Math.floor(minutes / 60);
  const mins = Math.round(minutes % 60);
  return mins > 0 ? `約 ${hrs}h${mins}m` : `約 ${hrs}h`;
}

export function formatCompactTravelSummary(estimate: TravelEstimate | undefined): {
  primaryText: string;
  badgeText: string | null;
  isEstimatedOrFallback: boolean;
} {
  if (!estimate) {
    return {
      primaryText: '交通資訊計算中…',
      badgeText: null,
      isEstimatedOrFallback: false,
    };
  }

  const modeShort = TRAVEL_MODE_SHORT_LABELS[estimate.mode];

  if (estimate.status === 'straight_line_only') {
    return {
      primaryText: `直線 ${formatDistanceLabel(estimate.straightLineMeters)}（超出道路服務範圍）`,
      badgeText: '僅直線參考',
      isEstimatedOrFallback: true,
    };
  }

  if (estimate.status === 'unreachable' || estimate.status === 'prohibited') {
    return {
      primaryText: `${modeShort}無合法路線（直線 ${formatDistanceLabel(estimate.straightLineMeters)}）`,
      badgeText: estimate.basisLabel,
      isEstimatedOrFallback: true,
    };
  }

  const distText = formatDistanceLabel(estimate.distanceMeters);
  const timeText = formatShortDurationLabel(estimate.durationMinutes);

  if (estimate.status === 'campus_walk_override') {
    return {
      primaryText: `${distText} · 步行 ${timeText}`,
      badgeText: '校內禁行機車',
      isEstimatedOrFallback: false,
    };
  }

  if (estimate.status === 'multimodal_parking') {
    const prefix = estimate.isAssumedParkingLot ? '含步行轉乘(參考)' : '含步行轉乘';
    return {
      primaryText: `${distText} · ${modeShort} ${timeText}`,
      badgeText: prefix,
      isEstimatedOrFallback: Boolean(estimate.isAssumedParkingLot),
    };
  }

  if (estimate.status === 'rough_estimate') {
    const roughModeLabel = estimate.isCampusWalkOverride ? '步行' : modeShort;
    const roughBadge = estimate.isCampusWalkOverride ? '粗略估算（校內改計步行）' : '粗略估算';
    return {
      primaryText: `約 ${distText} · ${roughModeLabel} ${timeText}`,
      badgeText: roughBadge,
      isEstimatedOrFallback: true,
    };
  }

  if (estimate.mode === 'ebike' && estimate.includesDismountSegment) {
    return {
      primaryText: `${distText} · ${modeShort} ${timeText}`,
      badgeText:
        estimate.walkAccessMeters && estimate.walkAccessMeters > 50
          ? '含步行接駁與牽行'
          : '含牽行段',
      isEstimatedOrFallback: false,
    };
  }

  if (estimate.walkAccessMeters && estimate.walkAccessMeters > 50) {
    return {
      primaryText: `${distText} · ${modeShort} ${timeText}`,
      badgeText: '含步行接駁',
      isEstimatedOrFallback: false,
    };
  }

  return {
    primaryText: `${distText} · ${modeShort} ${timeText}`,
    badgeText: null,
    isEstimatedOrFallback: false,
  };
}
