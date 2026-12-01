export type MapHealthStatus = 'loading' | 'ready' | 'degraded' | 'unavailable';

export type MapFailureReason =
  | 'webgl_unsupported'
  | 'webgl_context_lost'
  | 'style_load_failed'
  | 'tiles_unavailable'
  | 'network_offline'
  | 'init_failed';

export interface MapHealthState {
  status: MapHealthStatus;
  reason: MapFailureReason | null;
  message: string | null;
  transientTileErrors: number;
}

export const INITIAL_MAP_HEALTH: MapHealthState = {
  status: 'loading',
  reason: null,
  message: null,
  transientTileErrors: 0,
};

export const FAILURE_MESSAGES: Record<MapFailureReason, string> = {
  webgl_unsupported:
    '您的瀏覽器或裝置目前不支援 WebGL 地圖渲染，您仍可完整瀏覽下方／左側餐廳清單。',
  webgl_context_lost: '地圖圖形介面暫時中斷（WebGL Context Lost），可點擊重試或直接使用餐廳清單。',
  style_load_failed: '地圖圖資描述檔載入失敗，請檢查網路連線或稍後重試，餐廳清單不受影響。',
  tiles_unavailable: '地圖圖磚服務持續無法回應，已切換為安全提示模式；您仍可正常使用餐廳清單。',
  network_offline: '偵測到目前處於離線狀態，無法載入線上向量地圖；餐廳清單仍可離線瀏覽。',
  init_failed: '地圖元件初始化發生異常，請重試載入地圖或直接瀏覽餐廳清單。',
};

/**
 * Safe WebGL capability check that releases any temporary test context cleanly.
 */
export function detectWebGLSupport(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return false;
  }

  try {
    const canvas = document.createElement('canvas');
    const gl =
      canvas.getContext('webgl2', { failIfMajorPerformanceCaveat: false }) ??
      canvas.getContext('webgl', { failIfMajorPerformanceCaveat: false }) ??
      canvas.getContext('experimental-webgl');

    if (!gl) {
      return false;
    }

    const loseExt = (gl as WebGLRenderingContext).getExtension?.('WEBGL_lose_context');
    loseExt?.loseContext();
    return true;
  } catch {
    return false;
  }
}

export interface TileFailureWindowConfig {
  threshold: number;
  windowMs: number;
}

export const DEFAULT_TILE_FAILURE_CONFIG: TileFailureWindowConfig = {
  threshold: 5,
  windowMs: 10_000,
};

/**
 * Classifies incoming MapLibre error events into transient tile hiccups vs fatal map failures.
 * Individual tile failures do NOT immediately force list-only fallback.
 */
export class MapErrorTracker {
  private tileErrorTimestamps: number[] = [];
  private readonly config: TileFailureWindowConfig;

  constructor(config: TileFailureWindowConfig = DEFAULT_TILE_FAILURE_CONFIG) {
    this.config = config;
  }

  reset(): void {
    this.tileErrorTimestamps = [];
  }

  recordMapError(
    errorLike: { message?: string; status?: number; url?: string } | Error | undefined,
    options: { isStyleLoaded: boolean; isOnline: boolean; sourceId?: string; now?: number },
  ): MapHealthState {
    const now = options.now ?? Date.now();

    if (!options.isOnline) {
      return {
        status: 'unavailable',
        reason: 'network_offline',
        message: FAILURE_MESSAGES.network_offline,
        transientTileErrors: this.tileErrorTimestamps.length,
      };
    }

    const message = (errorLike?.message ?? '').toLowerCase();
    const url = (
      'url' in (errorLike ?? {}) ? String((errorLike as { url?: string }).url) : ''
    ).toLowerCase();
    const sourceId = options.sourceId ?? '';

    const looksLikeStyleOrTileJsonFailure =
      !options.isStyleLoaded &&
      (sourceId === 'openmaptiles' ||
        url.includes('/planet') ||
        url.includes('/styles/') ||
        message.includes('failed to fetch') ||
        message.includes('networkerror') ||
        message.includes('ajaxerror') ||
        message.includes('load failed'));

    if (looksLikeStyleOrTileJsonFailure) {
      return {
        status: 'unavailable',
        reason: 'style_load_failed',
        message: FAILURE_MESSAGES.style_load_failed,
        transientTileErrors: this.tileErrorTimestamps.length,
      };
    }

    // Track individual tile/resource failures inside a sliding time window
    this.tileErrorTimestamps = this.tileErrorTimestamps.filter(
      (ts) => now - ts <= this.config.windowMs,
    );
    this.tileErrorTimestamps.push(now);

    if (this.tileErrorTimestamps.length >= this.config.threshold) {
      return {
        status: 'unavailable',
        reason: 'tiles_unavailable',
        message: FAILURE_MESSAGES.tiles_unavailable,
        transientTileErrors: this.tileErrorTimestamps.length,
      };
    }

    return {
      status: 'degraded',
      reason: null,
      message: '部分地圖圖磚載入較慢，正在自動重試…',
      transientTileErrors: this.tileErrorTimestamps.length,
    };
  }
}
