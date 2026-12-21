import type { ResolvedLocale } from '@/shared/i18n/types';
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

const TRAVEL_MODE_EN_LABELS: Record<TravelMode, string> = {
  walking: 'Walking',
  ebike: 'E-Bike',
  scooter: 'Scooter',
};

const TRAVEL_MODE_EN_SHORT_LABELS: Record<TravelMode, string> = {
  walking: 'Walk',
  ebike: 'E-Bike',
  scooter: 'Scooter',
};

export function getLocalizedTravelModeLabel(
  mode: TravelMode,
  locale: ResolvedLocale = 'zh-TW',
  short = false,
): string {
  if (locale === 'en') {
    return short ? TRAVEL_MODE_EN_SHORT_LABELS[mode] : TRAVEL_MODE_EN_LABELS[mode];
  }
  return short ? TRAVEL_MODE_SHORT_LABELS[mode] : TRAVEL_MODE_LABELS[mode];
}

export function formatDistanceLabel(
  meters: number | null,
  locale: ResolvedLocale = 'zh-TW',
): string {
  if (meters === null || !Number.isFinite(meters)) {
    return locale === 'en' ? 'Distance unknown' : '距離未知';
  }
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

export function formatDurationLabel(
  minutes: number | null,
  locale: ResolvedLocale = 'zh-TW',
): string {
  if (minutes === null || !Number.isFinite(minutes)) {
    return locale === 'en' ? 'Time unknown' : '時間未知';
  }
  if (locale === 'en') {
    if (minutes <= 1) return '~1 min';
    if (minutes < 60) return `~${Math.round(minutes)} min`;
    const hrs = Math.floor(minutes / 60);
    const mins = Math.round(minutes % 60);
    return mins > 0 ? `~${hrs} hr ${mins} min` : `~${hrs} hr`;
  }
  if (minutes <= 1) return '約 1 分鐘';
  if (minutes < 60) return `約 ${Math.round(minutes)} 分鐘`;
  const hrs = Math.floor(minutes / 60);
  const mins = Math.round(minutes % 60);
  return mins > 0 ? `約 ${hrs} 小時 ${mins} 分` : `約 ${hrs} 小時`;
}

export function formatShortDurationLabel(
  minutes: number | null,
  locale: ResolvedLocale = 'zh-TW',
): string {
  if (minutes === null || !Number.isFinite(minutes)) return '';
  if (locale === 'en') {
    if (minutes <= 1) return '~1 min';
    if (minutes < 60) return `~${Math.round(minutes)} min`;
    const hrs = Math.floor(minutes / 60);
    const mins = Math.round(minutes % 60);
    return mins > 0 ? `~${hrs}h ${mins}m` : `~${hrs}h`;
  }
  if (minutes <= 1) return '約 1 分';
  if (minutes < 60) return `約 ${Math.round(minutes)} 分`;
  const hrs = Math.floor(minutes / 60);
  const mins = Math.round(minutes % 60);
  return mins > 0 ? `約 ${hrs}h${mins}m` : `約 ${hrs}h`;
}

export function formatCompactTravelSummary(
  estimate: TravelEstimate | undefined,
  locale: ResolvedLocale = 'zh-TW',
): {
  primaryText: string;
  badgeText: string | null;
  isEstimatedOrFallback: boolean;
} {
  const isEn = locale === 'en';
  if (!estimate) {
    return {
      primaryText: isEn ? 'Calculating route…' : '交通資訊計算中…',
      badgeText: null,
      isEstimatedOrFallback: false,
    };
  }

  const modeShort = getLocalizedTravelModeLabel(estimate.mode, locale, true);

  if (estimate.status === 'straight_line_only') {
    return {
      primaryText: isEn
        ? `${formatDistanceLabel(estimate.straightLineMeters, locale)} straight-line (outside CCU area)`
        : `直線 ${formatDistanceLabel(estimate.straightLineMeters, locale)}（超出道路服務範圍）`,
      badgeText: isEn ? 'Straight-line only' : '僅直線參考',
      isEstimatedOrFallback: true,
    };
  }

  if (estimate.status === 'unreachable' || estimate.status === 'prohibited') {
    return {
      primaryText: isEn
        ? `No legal ${modeShort.toLowerCase()} route (${formatDistanceLabel(estimate.straightLineMeters, locale)} straight)`
        : `${modeShort}無合法路線（直線 ${formatDistanceLabel(estimate.straightLineMeters, locale)}）`,
      badgeText: isEn
        ? estimate.status === 'prohibited'
          ? 'Restricted'
          : 'No Route'
        : estimate.basisLabel,
      isEstimatedOrFallback: true,
    };
  }

  const distText = formatDistanceLabel(estimate.distanceMeters, locale);
  const timeText = formatShortDurationLabel(estimate.durationMinutes, locale);

  if (estimate.status === 'campus_walk_override') {
    return {
      primaryText: isEn ? `${distText} · Walk ${timeText}` : `${distText} · 步行 ${timeText}`,
      badgeText: isEn ? 'Walk inside CCU' : '校內禁行機車',
      isEstimatedOrFallback: false,
    };
  }

  if (estimate.status === 'multimodal_parking') {
    const prefix = isEn
      ? estimate.isAssumedParkingLot
        ? 'Incl. walk & lot (ref.)'
        : 'Incl. walk & parking'
      : estimate.isAssumedParkingLot
        ? '含步行轉乘(參考)'
        : '含步行轉乘';
    return {
      primaryText: `${distText} · ${modeShort} ${timeText}`,
      badgeText: prefix,
      isEstimatedOrFallback: Boolean(estimate.isAssumedParkingLot),
    };
  }

  if (estimate.status === 'rough_estimate') {
    const roughModeLabel = estimate.isCampusWalkOverride ? (isEn ? 'Walk' : '步行') : modeShort;
    const roughBadge = isEn
      ? estimate.isCampusWalkOverride
        ? 'Rough est. (walk on campus)'
        : 'Rough estimate'
      : estimate.isCampusWalkOverride
        ? '粗略估算（校內改計步行）'
        : '粗略估算';
    return {
      primaryText: isEn
        ? `~${distText} · ${roughModeLabel} ${timeText}`
        : `約 ${distText} · ${roughModeLabel} ${timeText}`,
      badgeText: roughBadge,
      isEstimatedOrFallback: true,
    };
  }

  if (estimate.mode === 'ebike' && estimate.includesDismountSegment) {
    return {
      primaryText: `${distText} · ${modeShort} ${timeText}`,
      badgeText: isEn
        ? estimate.walkAccessMeters && estimate.walkAccessMeters > 50
          ? 'Incl. walk & push'
          : 'Incl. push zone'
        : estimate.walkAccessMeters && estimate.walkAccessMeters > 50
          ? '含步行接駁與牽行'
          : '含牽行段',
      isEstimatedOrFallback: false,
    };
  }

  if (estimate.walkAccessMeters && estimate.walkAccessMeters > 50) {
    return {
      primaryText: `${distText} · ${modeShort} ${timeText}`,
      badgeText: isEn ? 'Incl. walk access' : '含步行接駁',
      isEstimatedOrFallback: false,
    };
  }

  return {
    primaryText: `${distText} · ${modeShort} ${timeText}`,
    badgeText: null,
    isEstimatedOrFallback: false,
  };
}

/** Translates dynamic GPS status notices generated by travelSessionStore for English mode. */
export function localizeGpsStatusMessage(
  message: string | null,
  locale: ResolvedLocale,
): string | null {
  if (!message || locale !== 'en') return message;
  if (message.includes('未開啟定位') || message.includes('預設以校門口')) {
    return 'Location off — showing routes from CCU Main Gate';
  }
  if (message.includes('拒絕')) {
    return 'Location permission denied — keeping current origin';
  }
  if (message.includes('逾時')) {
    return 'Location request timed out — keeping current origin';
  }
  if (message.includes('不支援')) {
    return 'GPS location is not supported in this browser';
  }
  if (message.includes('精度')) {
    const match = message.match(/(\d+)\s*m/i);
    return match
      ? `Low GPS accuracy (~±${match[1]}m) — route estimates are approximate`
      : 'Low GPS accuracy — route estimates are approximate';
  }
  if (message.includes('超出')) {
    return 'Current location is outside the CCU routing area';
  }
  if (message.includes('無法取得') || message.includes('失敗')) {
    return 'Location unavailable — pick a campus landmark instead';
  }
  return message;
}
