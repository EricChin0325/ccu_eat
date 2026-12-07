import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  loadCampusLandmarks,
  loadProductionRestaurants,
} from '../restaurants/data/restaurantRepository.ts';
import { resetHomeViewSnapshot } from '../map/homeViewState.ts';
import { computeFallbackTravelEstimates } from './fallbackEstimator.ts';
import { routingClient } from './routingClient.ts';
import {
  dismissOutOfAreaPrompt,
  getTravelSessionSnapshot,
  requestUserGpsLocation,
  resetTravelSessionStore,
  selectDefaultGateOrigin,
  selectLandmarkOrigin,
  selectManualMapOrigin,
  setMapPickOriginMode,
  setScooterParkingId,
  setTravelMode,
  syncRoutingTargets,
} from './travelSessionStore.ts';

describe('travelSessionStore & routingClient cancellation / degradation', () => {
  const dataset = loadProductionRestaurants();
  const landmarks = loadCampusLandmarks();
  const originalDescriptor = Object.getOwnPropertyDescriptor(Navigator.prototype, 'geolocation');

  beforeEach(() => {
    localStorage.clear();
    resetHomeViewSnapshot();
    resetTravelSessionStore();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    if (originalDescriptor) {
      Object.defineProperty(Navigator.prototype, 'geolocation', originalDescriptor);
    } else {
      Reflect.deleteProperty(navigator, 'geolocation');
    }
    vi.restoreAllMocks();
  });

  it('defaults to verified CCU main gate without requesting GPS on load and stores nothing in localStorage', () => {
    const snap = getTravelSessionSnapshot();
    expect(snap.origin.kind).toBe('landmark');
    expect(snap.origin.label).toBe('中正大學校門口');
    expect(snap.gpsStatus).toBe('idle');
    expect(snap.travelMode).toBe('walking');
    expect(localStorage.length).toBe(0);
  });

  it('ignores stale async routing responses when travel mode changes rapidly (calcSeq race protection)', async () => {
    let resolveFirst!: (value: Awaited<ReturnType<typeof routingClient.computeBatch>>) => void;
    let resolveSecond!: (value: Awaited<ReturnType<typeof routingClient.computeBatch>>) => void;

    const firstPromise = new Promise<Awaited<ReturnType<typeof routingClient.computeBatch>>>(
      (res) => {
        resolveFirst = res;
      },
    );
    const secondPromise = new Promise<Awaited<ReturnType<typeof routingClient.computeBatch>>>(
      (res) => {
        resolveSecond = res;
      },
    );

    const spy = vi
      .spyOn(routingClient, 'computeBatch')
      .mockReturnValueOnce(firstPromise)
      .mockReturnValueOnce(secondPromise);

    syncRoutingTargets(dataset.restaurants);
    setTravelMode('ebike');

    expect(spy).toHaveBeenCalledTimes(2);
    const walkingStale = computeFallbackTravelEstimates(
      getTravelSessionSnapshot().origin.coordinates,
      'walking',
      'auto_nearest_reference',
      dataset.restaurants.map((r) => ({ id: r.id, coordinates: r.coordinates })),
    );
    const ebikeCurrent = computeFallbackTravelEstimates(
      getTravelSessionSnapshot().origin.coordinates,
      'ebike',
      'auto_nearest_reference',
      dataset.restaurants.map((r) => ({ id: r.id, coordinates: r.coordinates })),
    );

    // Resolve the second (latest) request first, then resolve the stale walking request afterward
    resolveSecond({ estimates: ebikeCurrent, graphStatus: 'ready', usedFallback: false });
    await Promise.resolve();
    await Promise.resolve();

    resolveFirst({ estimates: walkingStale, graphStatus: 'ready', usedFallback: false });
    await Promise.resolve();
    await Promise.resolve();

    const finalSnap = getTravelSessionSnapshot();
    expect(finalSnap.travelMode).toBe('ebike');
    const firstId = dataset.restaurants[0]!.id;
    expect(finalSnap.estimatesById[firstId]?.mode).toBe('ebike');
  });

  it('handles GPS denial cleanly by preserving the existing origin', () => {
    const library = landmarks.find((l) => l.id === 'landmark-ccu-library')!;
    vi.spyOn(routingClient, 'computeBatch').mockImplementation(
      async ({ origin, mode, scooterParkingId, targets }) => ({
        estimates: computeFallbackTravelEstimates(origin, mode, scooterParkingId, targets),
        graphStatus: 'ready',
        usedFallback: false,
      }),
    );

    syncRoutingTargets(dataset.restaurants);
    selectLandmarkOrigin(library);

    Object.defineProperty(Navigator.prototype, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: (_ok: PositionCallback, err: PositionErrorCallback) => {
          err({
            code: 1,
            message: 'User denied Geolocation',
            PERMISSION_DENIED: 1,
            POSITION_UNAVAILABLE: 2,
            TIMEOUT: 3,
          });
        },
      },
    });

    requestUserGpsLocation();
    const snap = getTravelSessionSnapshot();
    expect(snap.gpsStatus).toBe('denied');
    expect(snap.origin.kind).toBe('landmark');
    expect(snap.origin.label).toBe(library.name);
    expect(snap.gpsMessage).toContain('未授權位置權限');
  });

  it('flags out-of-service-area GPS without silently swapping origin back to CCU gate until user confirms', () => {
    vi.spyOn(routingClient, 'computeBatch').mockImplementation(
      async ({ origin, mode, scooterParkingId, targets }) => ({
        estimates: computeFallbackTravelEstimates(origin, mode, scooterParkingId, targets),
        graphStatus: 'ready',
        usedFallback: false,
      }),
    );

    syncRoutingTargets(dataset.restaurants);

    // Taipei Main Station (~200km away)
    Object.defineProperty(Navigator.prototype, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: (ok: PositionCallback) => {
          ok({
            coords: {
              latitude: 25.0478,
              longitude: 121.517,
              accuracy: 35,
              altitude: null,
              altitudeAccuracy: null,
              heading: null,
              speed: null,
              toJSON: () => ({}),
            },
            timestamp: Date.now(),
            toJSON: () => ({}),
          });
        },
      },
    });

    requestUserGpsLocation();
    let snap = getTravelSessionSnapshot();
    expect(snap.origin.kind).toBe('gps');
    expect(snap.isOutOfServiceArea).toBe(true);
    expect(snap.outOfAreaDismissed).toBe(false);
    // Never persisted to localStorage
    expect(localStorage.length).toBe(0);

    dismissOutOfAreaPrompt();
    expect(getTravelSessionSnapshot().outOfAreaDismissed).toBe(true);

    selectDefaultGateOrigin();
    snap = getTravelSessionSnapshot();
    expect(snap.origin.kind).toBe('landmark');
    expect(snap.origin.label).toBe('中正大學校門口');
    expect(snap.isOutOfServiceArea).toBe(false);
  });

  it('supports manual map-click origin picking and scooter parking lot switching', () => {
    vi.spyOn(routingClient, 'computeBatch').mockImplementation(
      async ({ origin, mode, scooterParkingId, targets }) => ({
        estimates: computeFallbackTravelEstimates(origin, mode, scooterParkingId, targets),
        graphStatus: 'ready',
        usedFallback: false,
      }),
    );

    syncRoutingTargets(dataset.restaurants);
    setMapPickOriginMode(true);
    expect(getTravelSessionSnapshot().isPickingMapOrigin).toBe(true);

    selectManualMapOrigin({ lng: 120.473, lat: 23.556 });
    let snap = getTravelSessionSnapshot();
    expect(snap.isPickingMapOrigin).toBe(false);
    expect(snap.origin.kind).toBe('manual_map');

    setTravelMode('scooter');
    setScooterParkingId('moto-lot-east-gate');
    snap = getTravelSessionSnapshot();
    expect(snap.travelMode).toBe('scooter');
    expect(snap.scooterParkingId).toBe('moto-lot-east-gate');
    expect(localStorage.length).toBe(0);
  });

  it('ignores delayed GPS success callback after user switches to manual landmark or map origin', () => {
    vi.spyOn(routingClient, 'computeBatch').mockImplementation(
      async ({ origin, mode, scooterParkingId, targets }) => ({
        estimates: computeFallbackTravelEstimates(origin, mode, scooterParkingId, targets),
        graphStatus: 'ready',
        usedFallback: false,
      }),
    );

    syncRoutingTargets(dataset.restaurants);
    const library = landmarks.find((l) => l.id === 'landmark-ccu-library')!;
    let capturedOk: PositionCallback | null = null;

    Object.defineProperty(Navigator.prototype, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: (ok: PositionCallback) => {
          capturedOk = ok;
        },
      },
    });

    requestUserGpsLocation();
    expect(getTravelSessionSnapshot().gpsStatus).toBe('locating');

    // User immediately switches manually to Library before GPS resolves
    selectLandmarkOrigin(library);
    expect(getTravelSessionSnapshot().origin.label).toBe(library.name);

    // Delayed GPS success callback arrives late -> must be ignored cleanly
    capturedOk!({
      coords: {
        latitude: 23.562,
        longitude: 120.478,
        accuracy: 12,
        altitude: null,
        altitudeAccuracy: null,
        heading: null,
        speed: null,
        toJSON: () => ({}),
      },
      timestamp: Date.now(),
      toJSON: () => ({}),
    });

    const snap = getTravelSessionSnapshot();
    expect(snap.origin.kind).toBe('landmark');
    expect(snap.origin.label).toBe(library.name);
    expect(snap.gpsStatus).toBe('idle');
  });

  it('ignores delayed GPS error callback after user selects manual map point', () => {
    vi.spyOn(routingClient, 'computeBatch').mockImplementation(
      async ({ origin, mode, scooterParkingId, targets }) => ({
        estimates: computeFallbackTravelEstimates(origin, mode, scooterParkingId, targets),
        graphStatus: 'ready',
        usedFallback: false,
      }),
    );

    syncRoutingTargets(dataset.restaurants);
    let capturedErr: PositionErrorCallback | null = null;

    Object.defineProperty(Navigator.prototype, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: (_ok: PositionCallback, err: PositionErrorCallback) => {
          capturedErr = err;
        },
      },
    });

    requestUserGpsLocation();
    selectManualMapOrigin({ lng: 120.474, lat: 23.555 });
    expect(getTravelSessionSnapshot().origin.kind).toBe('manual_map');

    capturedErr!({
      code: 1,
      message: 'User denied Geolocation',
      PERMISSION_DENIED: 1,
      POSITION_UNAVAILABLE: 2,
      TIMEOUT: 3,
    });

    const snap = getTravelSessionSnapshot();
    expect(snap.origin.kind).toBe('manual_map');
    expect(snap.gpsStatus).toBe('idle');
    expect(snap.gpsMessage).toBeNull();
  });
});
