import { useSyncExternalStore } from 'react';
import { loadCampusLandmarks } from '../restaurants/data/restaurantRepository.ts';
import type { Coordinates, Landmark, Restaurant } from '../restaurants/data/schema.ts';
import { isWithinRoutingServiceArea, loadCampusRoutingOverlay } from './campusOverlay.ts';
import { computeFallbackTravelEstimates } from './fallbackEstimator.ts';
import { routingClient, type RoadGraphStatus } from './routingClient.ts';
import type {
  GpsLocationStatus,
  OriginState,
  ScooterParkingId,
  TravelEstimate,
  TravelMode,
} from './types.ts';

export interface TravelSessionState {
  origin: OriginState;
  travelMode: TravelMode;
  scooterParkingId: ScooterParkingId;
  /** Canonical identifier of the currently active `{ origin, travelMode, scooterParkingId }`. */
  conditionKey: string;
  /** Canonical identifier of the conditions that produced `estimatesById` (null if empty/invalidated). */
  estimatesConditionKey: string | null;
  gpsStatus: GpsLocationStatus;
  gpsMessage: string | null;
  isPickingMapOrigin: boolean;
  isOutOfServiceArea: boolean;
  outOfAreaDismissed: boolean;
  graphStatus: RoadGraphStatus;
  usedFallback: boolean;
  isCalculating: boolean;
  estimatesById: Record<string, TravelEstimate>;
}

const LOW_ACCURACY_THRESHOLD_METERS = 150;
const EMPTY_ESTIMATES: Record<string, TravelEstimate> = {};

export function buildTravelConditionKey(
  origin: OriginState,
  mode: TravelMode,
  scooterParkingId: ScooterParkingId,
): string {
  const originTag = origin.kind === 'landmark' ? origin.landmarkId : origin.kind;
  const coordTag = `${origin.coordinates.lng.toFixed(6)},${origin.coordinates.lat.toFixed(6)}`;
  const parkingTag = mode === 'scooter' ? scooterParkingId : 'na';
  return `${originTag}:${coordTag}|${mode}|${parkingTag}`;
}

export function getMatchingTravelEstimates(
  state: Pick<TravelSessionState, 'conditionKey' | 'estimatesConditionKey' | 'estimatesById'>,
): Record<string, TravelEstimate> {
  if (!state.estimatesConditionKey || state.estimatesConditionKey !== state.conditionKey) {
    return EMPTY_ESTIMATES;
  }
  return state.estimatesById;
}

function stampEstimatesWithCondition(
  estimates: Record<string, TravelEstimate>,
  conditionKey: string,
): Record<string, TravelEstimate> {
  const stamped: Record<string, TravelEstimate> = {};
  for (const [id, est] of Object.entries(estimates)) {
    stamped[id] = { ...est, conditionKey };
  }
  return stamped;
}

function getDefaultLandmarkOrigin(): OriginState {
  const landmarks = loadCampusLandmarks();
  const def = landmarks.find((l) => l.isDefaultOrigin) ?? landmarks[0];
  if (def) {
    return {
      kind: 'landmark',
      landmarkId: def.id,
      label: def.name,
      coordinates: { ...def.coordinates },
    };
  }
  return {
    kind: 'landmark',
    landmarkId: 'landmark-ccu-gate',
    label: '中正大學校門口',
    coordinates: { lng: 120.47186, lat: 23.55852 },
  };
}

function createInitialState(): TravelSessionState {
  const defaultOrigin = getDefaultLandmarkOrigin();
  const travelMode: TravelMode = 'walking';
  const scooterParkingId: ScooterParkingId = 'auto_nearest_reference';
  return {
    origin: defaultOrigin,
    travelMode,
    scooterParkingId,
    conditionKey: buildTravelConditionKey(defaultOrigin, travelMode, scooterParkingId),
    estimatesConditionKey: null,
    gpsStatus: 'idle',
    gpsMessage: null,
    isPickingMapOrigin: false,
    isOutOfServiceArea: false,
    outOfAreaDismissed: false,
    graphStatus: 'idle',
    usedFallback: false,
    isCalculating: false,
    estimatesById: EMPTY_ESTIMATES,
  };
}

// Strictly in-memory session state: NEVER persisted to LocalStorage, IndexedDB, or Analytics
let sessionState: TravelSessionState = createInitialState();
let calcSeq = 0;
let originRequestSeq = 0;
let hasAttemptedInitialGps = false;
let hasAppliedInitialPreferenceDefaults = false;
let lastTargetsKey = '';
let cachedTargets: Array<{ id: string; coordinates: Coordinates }> = [];
const listeners = new Set<() => void>();

function emitChange(): void {
  for (const listener of listeners) {
    listener();
  }
}

function setState(updater: (prev: TravelSessionState) => TravelSessionState): void {
  sessionState = updater(sessionState);
  emitChange();
}

export function getTravelSessionSnapshot(): TravelSessionState {
  return sessionState;
}

export function subscribeTravelSession(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useTravelSession(): TravelSessionState {
  return useSyncExternalStore(
    subscribeTravelSession,
    getTravelSessionSnapshot,
    getTravelSessionSnapshot,
  );
}

async function triggerRecompute(): Promise<void> {
  if (cachedTargets.length === 0) return;
  const seq = ++calcSeq;
  const { origin, travelMode, scooterParkingId, conditionKey } = sessionState;
  const hasWarmGraph = routingClient.hasCachedGraph();

  // During cold Slow 4G initial load (before graph is ready), immediately compute honest
  // rough estimates stamped with the CURRENT conditionKey so users never see stale numbers
  // and never wait blankly for 5+ seconds. Once the graph is warm, invalidate stale estimates
  // immediately while the ~20-50ms Worker recalculation runs.
  setState((prev) => {
    const canKeepMatching = prev.estimatesConditionKey === conditionKey;
    if (canKeepMatching && Object.keys(prev.estimatesById).length > 0) {
      return {
        ...prev,
        isCalculating: true,
        graphStatus: prev.graphStatus === 'idle' ? 'loading' : prev.graphStatus,
      };
    }
    if (!hasWarmGraph && prev.graphStatus !== 'ready') {
      const initialFallback = stampEstimatesWithCondition(
        computeFallbackTravelEstimates(
          origin.coordinates,
          travelMode,
          scooterParkingId,
          cachedTargets,
        ),
        conditionKey,
      );
      return {
        ...prev,
        isCalculating: true,
        graphStatus: prev.graphStatus === 'idle' ? 'loading' : prev.graphStatus,
        usedFallback: true,
        estimatesConditionKey: conditionKey,
        estimatesById: initialFallback,
      };
    }
    return {
      ...prev,
      isCalculating: true,
      estimatesConditionKey: null,
      estimatesById: EMPTY_ESTIMATES,
    };
  });

  const output = await routingClient.computeBatch({
    origin: origin.coordinates,
    mode: travelMode,
    scooterParkingId,
    targets: cachedTargets,
  });

  // Race-condition protection: discard stale async responses
  if (seq !== calcSeq || sessionState.conditionKey !== conditionKey) return;

  const stamped = stampEstimatesWithCondition(output.estimates, conditionKey);
  setState((prev) => ({
    ...prev,
    isCalculating: false,
    graphStatus: output.graphStatus,
    usedFallback: output.usedFallback,
    estimatesConditionKey: conditionKey,
    estimatesById: stamped,
  }));
}

let onlineListenerBound = false;
function bindOnlineRecoveryListener(): void {
  if (onlineListenerBound || typeof window === 'undefined') return;
  onlineListenerBound = true;
  window.addEventListener('online', () => {
    if (sessionState.graphStatus === 'failed' && cachedTargets.length > 0) {
      retryRoadGraph();
    }
  });
}

export function retryRoadGraph(): void {
  routingClient.resetForRetry();
  setState((prev) => ({
    ...prev,
    graphStatus: 'loading',
  }));
  void triggerRecompute();
}

export function syncRoutingTargets(restaurants: readonly Restaurant[]): void {
  bindOnlineRecoveryListener();
  const nextKey = restaurants
    .map((r) => `${r.id}:${r.coordinates.lng},${r.coordinates.lat}`)
    .join('|');
  const isFreshForCondition =
    sessionState.estimatesConditionKey === sessionState.conditionKey &&
    Object.keys(sessionState.estimatesById).length > 0;
  if (nextKey === lastTargetsKey && isFreshForCondition && !sessionState.isCalculating) {
    return;
  }
  lastTargetsKey = nextKey;
  cachedTargets = restaurants.map((r) => ({ id: r.id, coordinates: r.coordinates }));
  void triggerRecompute();
}

export function setTravelMode(mode: TravelMode): void {
  if (sessionState.travelMode === mode) return;
  setState((prev) => {
    const nextConditionKey = buildTravelConditionKey(prev.origin, mode, prev.scooterParkingId);
    return {
      ...prev,
      travelMode: mode,
      conditionKey: nextConditionKey,
      isCalculating: cachedTargets.length > 0,
      estimatesConditionKey: null,
      estimatesById: EMPTY_ESTIMATES,
    };
  });
  void triggerRecompute();
}

export function setScooterParkingId(parkingId: ScooterParkingId): void {
  if (sessionState.scooterParkingId === parkingId) return;
  setState((prev) => {
    const nextConditionKey = buildTravelConditionKey(prev.origin, prev.travelMode, parkingId);
    return {
      ...prev,
      scooterParkingId: parkingId,
      conditionKey: nextConditionKey,
      isCalculating: prev.travelMode === 'scooter' && cachedTargets.length > 0,
      estimatesConditionKey: prev.travelMode === 'scooter' ? null : prev.estimatesConditionKey,
      estimatesById: prev.travelMode === 'scooter' ? EMPTY_ESTIMATES : prev.estimatesById,
    };
  });
  void triggerRecompute();
}

export function selectLandmarkOrigin(landmark: Landmark): void {
  originRequestSeq += 1;
  const nextOrigin: OriginState = {
    kind: 'landmark',
    landmarkId: landmark.id,
    label: landmark.name,
    coordinates: { ...landmark.coordinates },
  };
  const overlay = loadCampusRoutingOverlay();
  const within = isWithinRoutingServiceArea(nextOrigin.coordinates, overlay);
  setState((prev) => {
    const nextConditionKey = buildTravelConditionKey(
      nextOrigin,
      prev.travelMode,
      prev.scooterParkingId,
    );
    const sameCond =
      nextConditionKey === prev.conditionKey && prev.estimatesConditionKey === nextConditionKey;
    return {
      ...prev,
      origin: nextOrigin,
      conditionKey: nextConditionKey,
      isCalculating: cachedTargets.length > 0 && !sameCond,
      estimatesConditionKey: sameCond ? prev.estimatesConditionKey : null,
      estimatesById: sameCond ? prev.estimatesById : EMPTY_ESTIMATES,
      isPickingMapOrigin: false,
      isOutOfServiceArea: !within,
      outOfAreaDismissed: false,
      gpsStatus:
        prev.gpsStatus === 'locating' ||
        prev.gpsStatus === 'active' ||
        prev.gpsStatus === 'low_accuracy'
          ? 'idle'
          : prev.gpsStatus,
      gpsMessage: null,
    };
  });
  void triggerRecompute();
}

export function selectDefaultGateOrigin(): void {
  originRequestSeq += 1;
  const def = getDefaultLandmarkOrigin();
  setState((prev) => {
    const nextConditionKey = buildTravelConditionKey(def, prev.travelMode, prev.scooterParkingId);
    const sameCond =
      nextConditionKey === prev.conditionKey && prev.estimatesConditionKey === nextConditionKey;
    return {
      ...prev,
      origin: def,
      conditionKey: nextConditionKey,
      isCalculating: cachedTargets.length > 0 && !sameCond,
      estimatesConditionKey: sameCond ? prev.estimatesConditionKey : null,
      estimatesById: sameCond ? prev.estimatesById : EMPTY_ESTIMATES,
      isPickingMapOrigin: false,
      isOutOfServiceArea: false,
      outOfAreaDismissed: false,
      gpsStatus: 'idle',
      gpsMessage: null,
    };
  });
  void triggerRecompute();
}

/**
 * Enters or exits manual map-click origin picking.
 * Entering map-pick mode ("last explicit user action wins") supersedes any in-flight GPS
 * request by incrementing `originRequestSeq` and ending locating state without altering
 * the currently confirmed origin; cancelling returns to the last confirmed origin and
 * does NOT resurrect the superseded GPS request.
 */
export function setMapPickOriginMode(active: boolean): void {
  if (active) {
    originRequestSeq += 1;
    setState((prev) => ({
      ...prev,
      isPickingMapOrigin: true,
      gpsStatus: prev.gpsStatus === 'locating' ? 'idle' : prev.gpsStatus,
      gpsMessage:
        prev.gpsStatus === 'locating' ||
        prev.gpsStatus === 'denied' ||
        prev.gpsStatus === 'timeout' ||
        prev.gpsStatus === 'unavailable'
          ? null
          : prev.gpsMessage,
    }));
    return;
  }
  setState((prev) => ({ ...prev, isPickingMapOrigin: false }));
}

export function selectManualMapOrigin(coordinates: Coordinates): void {
  originRequestSeq += 1;
  const overlay = loadCampusRoutingOverlay();
  const within = isWithinRoutingServiceArea(coordinates, overlay);
  const nextOrigin: OriginState = {
    kind: 'manual_map',
    label: '地圖自訂起點',
    coordinates: {
      lng: Number(coordinates.lng.toFixed(6)),
      lat: Number(coordinates.lat.toFixed(6)),
    },
  };
  setState((prev) => {
    const nextConditionKey = buildTravelConditionKey(
      nextOrigin,
      prev.travelMode,
      prev.scooterParkingId,
    );
    return {
      ...prev,
      origin: nextOrigin,
      conditionKey: nextConditionKey,
      isCalculating: cachedTargets.length > 0,
      estimatesConditionKey: null,
      estimatesById: EMPTY_ESTIMATES,
      isPickingMapOrigin: false,
      isOutOfServiceArea: !within,
      outOfAreaDismissed: false,
      gpsStatus:
        prev.gpsStatus === 'locating' ||
        prev.gpsStatus === 'active' ||
        prev.gpsStatus === 'low_accuracy'
          ? 'idle'
          : prev.gpsStatus,
      gpsMessage: null,
    };
  });
  void triggerRecompute();
}

export function dismissOutOfAreaPrompt(): void {
  setState((prev) => ({ ...prev, outOfAreaDismissed: true }));
}

export function clearGpsNotice(): void {
  setState((prev) => ({ ...prev, gpsMessage: null }));
}

export function requestUserGpsLocation(trigger: 'manual' | 'auto' = 'manual'): void {
  if (trigger === 'auto') {
    if (hasAttemptedInitialGps) return;
    if (
      sessionState.origin.kind !== 'landmark' ||
      sessionState.gpsStatus !== 'idle' ||
      sessionState.isPickingMapOrigin
    ) {
      hasAttemptedInitialGps = true;
      return;
    }
  }
  hasAttemptedInitialGps = true;

  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    originRequestSeq += 1;
    setState((prev) => ({
      ...prev,
      gpsStatus: 'unsupported',
      gpsMessage:
        trigger === 'auto' ? null : '此瀏覽器不支援定位，目前以校門口計算（可手動選擇出發點）。',
    }));
    return;
  }

  const gpsSeq = ++originRequestSeq;

  setState((prev) => ({
    ...prev,
    isPickingMapOrigin: false,
    gpsStatus: 'locating',
    gpsMessage: trigger === 'auto' ? null : '正在取得目前位置…',
  }));

  navigator.geolocation.getCurrentPosition(
    (pos) => {
      // Ignore stale GPS resolution if user switched to a manual origin or entered map-pick mode
      if (gpsSeq !== originRequestSeq) return;

      const coords: Coordinates = {
        lng: pos.coords.longitude,
        lat: pos.coords.latitude,
      };
      const accuracyMeters = Math.round(pos.coords.accuracy || 0);
      const overlay = loadCampusRoutingOverlay();
      const within = isWithinRoutingServiceArea(coords, overlay);
      const isLowAccuracy = accuracyMeters > LOW_ACCURACY_THRESHOLD_METERS;

      const nextOrigin: OriginState = {
        kind: 'gps',
        coordinates: coords,
        accuracyMeters,
        acquiredAt: Date.now(),
        label: isLowAccuracy ? `目前位置（±${accuracyMeters}m）` : '目前位置',
      };

      setState((prev) => {
        const nextConditionKey = buildTravelConditionKey(
          nextOrigin,
          prev.travelMode,
          prev.scooterParkingId,
        );
        return {
          ...prev,
          origin: nextOrigin,
          conditionKey: nextConditionKey,
          isCalculating: cachedTargets.length > 0,
          estimatesConditionKey: null,
          estimatesById: EMPTY_ESTIMATES,
          gpsStatus: isLowAccuracy ? 'low_accuracy' : 'active',
          gpsMessage: isLowAccuracy
            ? `定位誤差較大（±${accuracyMeters}m），可改選常用地點。`
            : null,
          isOutOfServiceArea: !within,
          outOfAreaDismissed: false,
        };
      });
      void triggerRecompute();
    },
    (err) => {
      // Ignore stale GPS failure if user already switched origin or entered map-pick mode
      if (gpsSeq !== originRequestSeq) return;

      // Preserve existing valid origin on any GPS failure!
      let nextStatus: GpsLocationStatus = 'unavailable';
      let msg =
        trigger === 'auto'
          ? '暫時無法定位，目前以校門口計算'
          : '無法取得目前位置，已維持原出發點；可改選常用地點或地圖點選。';
      if (err.code === 1) {
        nextStatus = 'denied';
        msg =
          trigger === 'auto'
            ? '未開啟定位，目前以校門口計算'
            : '未授權定位權限，已維持原出發點；可改選常用地點或地圖點選。';
      } else if (err.code === 3) {
        nextStatus = 'timeout';
        msg =
          trigger === 'auto'
            ? '定位逾時，目前以校門口計算'
            : '定位逾時，已維持原出發點；可重試或手動選擇出發點。';
      }
      setState((prev) => ({
        ...prev,
        gpsStatus: nextStatus,
        gpsMessage: msg,
      }));
    },
    {
      enableHighAccuracy: true,
      timeout: 10_000,
      maximumAge: 30_000,
    },
  );
}

export interface TravelPreferenceDefaults {
  preferredTravelMode: TravelMode | null;
  preferredScooterParkingId: ScooterParkingId | null;
  preferredDefaultLandmarkId: string | null;
}

function resolveLandmarkById(landmarkId: string | null): OriginState | null {
  if (!landmarkId) return null;
  const landmarks = loadCampusLandmarks();
  const matched = landmarks.find((l) => l.id === landmarkId);
  if (!matched) return null;
  return {
    kind: 'landmark',
    landmarkId: matched.id,
    label: matched.name,
    coordinates: { ...matched.coordinates },
  };
}

/**
 * Applies explicitly saved user defaults ONCE on cold session startup BEFORE live GPS resolves.
 * - NEVER overrides an active GPS or manual map-picked origin.
 * - NEVER persists coordinates; only resolves verified campus landmark IDs.
 */
export function applyInitialPreferenceDefaults(defaults: TravelPreferenceDefaults): void {
  if (hasAppliedInitialPreferenceDefaults) return;
  hasAppliedInitialPreferenceDefaults = true;

  const nextMode = defaults.preferredTravelMode ?? sessionState.travelMode;
  const nextParking = defaults.preferredScooterParkingId ?? sessionState.scooterParkingId;
  const preferredOrigin =
    sessionState.origin.kind === 'landmark'
      ? (resolveLandmarkById(defaults.preferredDefaultLandmarkId) ?? sessionState.origin)
      : sessionState.origin;

  const nextConditionKey = buildTravelConditionKey(preferredOrigin, nextMode, nextParking);
  if (nextConditionKey === sessionState.conditionKey) return;

  setState((prev) => ({
    ...prev,
    origin: preferredOrigin,
    travelMode: nextMode,
    scooterParkingId: nextParking,
    conditionKey: nextConditionKey,
    isOutOfServiceArea: false,
    outOfAreaDismissed: false,
    isCalculating: cachedTargets.length > 0,
    estimatesConditionKey: null,
    estimatesById: EMPTY_ESTIMATES,
  }));

  if (cachedTargets.length > 0) {
    void triggerRecompute();
  }
}

/**
 * Applies newly saved preference defaults when the user explicitly clicks Save in Preferences.
 * Strictly preserves live GPS or manual map-picked origins (Decision #5).
 */
export function applySavedPreferenceDefaults(defaults: TravelPreferenceDefaults): void {
  hasAppliedInitialPreferenceDefaults = true;
  const nextMode = defaults.preferredTravelMode ?? sessionState.travelMode;
  const nextParking = defaults.preferredScooterParkingId ?? sessionState.scooterParkingId;
  let nextOrigin = sessionState.origin;

  // Only update fallback landmark if user is NOT currently using live GPS or manual map pin
  if (sessionState.origin.kind === 'landmark') {
    nextOrigin = defaults.preferredDefaultLandmarkId
      ? (resolveLandmarkById(defaults.preferredDefaultLandmarkId) ?? getDefaultLandmarkOrigin())
      : getDefaultLandmarkOrigin();
  }

  const nextConditionKey = buildTravelConditionKey(nextOrigin, nextMode, nextParking);
  if (nextConditionKey === sessionState.conditionKey) return;

  setState((prev) => ({
    ...prev,
    origin: nextOrigin,
    travelMode: nextMode,
    scooterParkingId: nextParking,
    conditionKey: nextConditionKey,
    isOutOfServiceArea: false,
    outOfAreaDismissed: false,
    isCalculating: cachedTargets.length > 0,
    estimatesConditionKey: null,
    estimatesById: EMPTY_ESTIMATES,
  }));

  if (cachedTargets.length > 0) {
    void triggerRecompute();
  }
}

export function requestInitialGpsLocationIfNeeded(): void {
  requestUserGpsLocation('auto');
}

export function resetTravelSessionStore(): void {
  calcSeq += 1;
  originRequestSeq += 1;
  hasAttemptedInitialGps = false;
  hasAppliedInitialPreferenceDefaults = false;
  lastTargetsKey = '';
  cachedTargets = [];
  routingClient.resetForRetry();
  sessionState = createInitialState();
  emitChange();
}
