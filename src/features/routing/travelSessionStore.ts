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
  return {
    origin: defaultOrigin,
    travelMode: 'walking',
    scooterParkingId: 'auto_nearest_reference',
    gpsStatus: 'idle',
    gpsMessage: null,
    isPickingMapOrigin: false,
    isOutOfServiceArea: false,
    outOfAreaDismissed: false,
    graphStatus: 'idle',
    usedFallback: false,
    isCalculating: false,
    estimatesById: {},
  };
}

// Strictly in-memory session state: NEVER persisted to LocalStorage, IndexedDB, or Analytics
let sessionState: TravelSessionState = createInitialState();
let calcSeq = 0;
let originRequestSeq = 0;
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
  const { origin, travelMode, scooterParkingId } = sessionState;

  // Immediate synchronous rough estimates ONLY on very first calculation before graph is ready,
  // preserving previous estimates smoothly during subsequent updates so UI doesn't flash blank.
  const hasPrevious = Object.keys(sessionState.estimatesById).length > 0;
  setState((prev) => ({
    ...prev,
    isCalculating: true,
    graphStatus: prev.graphStatus === 'idle' ? 'loading' : prev.graphStatus,
    estimatesById: hasPrevious
      ? prev.estimatesById
      : computeFallbackTravelEstimates(
          origin.coordinates,
          travelMode,
          scooterParkingId,
          cachedTargets,
        ),
  }));

  const output = await routingClient.computeBatch({
    origin: origin.coordinates,
    mode: travelMode,
    scooterParkingId,
    targets: cachedTargets,
  });

  // Race-condition protection: discard stale async responses
  if (seq !== calcSeq) return;

  setState((prev) => ({
    ...prev,
    isCalculating: false,
    graphStatus: output.graphStatus,
    usedFallback: output.usedFallback,
    estimatesById: output.estimates,
  }));
}

export function syncRoutingTargets(restaurants: readonly Restaurant[]): void {
  const nextKey = restaurants
    .map((r) => `${r.id}:${r.coordinates.lng},${r.coordinates.lat}`)
    .join('|');
  if (nextKey === lastTargetsKey && Object.keys(sessionState.estimatesById).length > 0) {
    return;
  }
  lastTargetsKey = nextKey;
  cachedTargets = restaurants.map((r) => ({ id: r.id, coordinates: r.coordinates }));
  void triggerRecompute();
}

export function setTravelMode(mode: TravelMode): void {
  if (sessionState.travelMode === mode) return;
  setState((prev) => ({ ...prev, travelMode: mode }));
  void triggerRecompute();
}

export function setScooterParkingId(parkingId: ScooterParkingId): void {
  if (sessionState.scooterParkingId === parkingId) return;
  setState((prev) => ({ ...prev, scooterParkingId: parkingId }));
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
  setState((prev) => ({
    ...prev,
    origin: nextOrigin,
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
  }));
  void triggerRecompute();
}

export function selectDefaultGateOrigin(): void {
  originRequestSeq += 1;
  const def = getDefaultLandmarkOrigin();
  setState((prev) => ({
    ...prev,
    origin: def,
    isPickingMapOrigin: false,
    isOutOfServiceArea: false,
    outOfAreaDismissed: false,
    gpsStatus: 'idle',
    gpsMessage: null,
  }));
  void triggerRecompute();
}

export function setMapPickOriginMode(active: boolean): void {
  setState((prev) => ({ ...prev, isPickingMapOrigin: active }));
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
  setState((prev) => ({
    ...prev,
    origin: nextOrigin,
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
  }));
  void triggerRecompute();
}

export function dismissOutOfAreaPrompt(): void {
  setState((prev) => ({ ...prev, outOfAreaDismissed: true }));
}

export function clearGpsNotice(): void {
  setState((prev) => ({ ...prev, gpsMessage: null }));
}

export function requestUserGpsLocation(): void {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    originRequestSeq += 1;
    setState((prev) => ({
      ...prev,
      gpsStatus: 'unsupported',
      gpsMessage: '此瀏覽器不支援 GPS 定位，維持目前出發點計算（可手動選擇常用地點或地圖點選）。',
    }));
    return;
  }

  const gpsSeq = ++originRequestSeq;

  setState((prev) => ({
    ...prev,
    isPickingMapOrigin: false,
    gpsStatus: 'locating',
    gpsMessage: '正在取得目前位置…',
  }));

  navigator.geolocation.getCurrentPosition(
    (pos) => {
      // Ignore stale GPS resolution if user switched to a manual origin before GPS resolved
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
        label: isLowAccuracy ? `目前位置（精度約 ±${accuracyMeters}m）` : '目前 GPS 位置',
      };

      setState((prev) => ({
        ...prev,
        origin: nextOrigin,
        gpsStatus: isLowAccuracy ? 'low_accuracy' : 'active',
        gpsMessage: isLowAccuracy
          ? `已取得定位，但目前誤差約 ±${accuracyMeters} 公尺，距離僅供參考。`
          : null,
        isOutOfServiceArea: !within,
        outOfAreaDismissed: false,
      }));
      void triggerRecompute();
    },
    (err) => {
      // Ignore stale GPS failure if user already switched origin manually
      if (gpsSeq !== originRequestSeq) return;

      // Preserve existing valid origin on any GPS failure!
      let nextStatus: GpsLocationStatus = 'unavailable';
      let msg = '無法取得目前位置，已維持原出發點計算；您可改選校園常用地點或在地圖點選。';
      if (err.code === 1) {
        nextStatus = 'denied';
        msg = '您未授權位置權限，已維持原出發點計算；可隨時改選校園常用地點或在地圖點選。';
      } else if (err.code === 3) {
        nextStatus = 'timeout';
        msg = '定位請求逾時，已維持原出發點計算；您可重試或手動選擇出發位置。';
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

export function resetTravelSessionStore(): void {
  calcSeq += 1;
  originRequestSeq += 1;
  lastTargetsKey = '';
  cachedTargets = [];
  routingClient.resetForRetry();
  sessionState = createInitialState();
  emitChange();
}
