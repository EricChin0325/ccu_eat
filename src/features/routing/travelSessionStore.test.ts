import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  loadCampusLandmarks,
  loadProductionRestaurants,
} from '../restaurants/data/restaurantRepository.ts';
import { resetHomeViewSnapshot } from '../map/homeViewState.ts';
import { computeFallbackTravelEstimates } from './fallbackEstimator.ts';
import { routingClient } from './routingClient.ts';
import {
  buildTravelConditionKey,
  dismissOutOfAreaPrompt,
  getMatchingTravelEstimates,
  getTravelSessionSnapshot,
  requestInitialGpsLocationIfNeeded,
  requestUserGpsLocation,
  resetTravelSessionStore,
  retryRoadGraph,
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

  it('defaults to the dorm and clears direct departure when the origin returns to campus', () => {
    setTravelMode('scooter');
    expect(getTravelSessionSnapshot().scooterParkingId).toBe('moto-lot-undergrad-dorm');
    selectManualMapOrigin({ lng: 120.473, lat: 23.556 });
    setScooterParkingId('auto_nearest_reference');
    expect(getTravelSessionSnapshot().scooterParkingId).toBe('auto_nearest_reference');
    selectLandmarkOrigin(landmarks.find((l) => l.id === 'landmark-ccu-library')!);
    const snap = getTravelSessionSnapshot();
    expect(snap.scooterParkingId).toBe('moto-lot-undergrad-dorm');
    expect(snap.conditionKey).toBe(
      buildTravelConditionKey(snap.origin, 'scooter', 'moto-lot-undergrad-dorm'),
    );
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
    expect(snap.gpsMessage).toContain('未授權定位權限');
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

  it('enforces conditionKey identity across origin, mode, and parking switches so stale estimates never masquerade under new conditions', async () => {
    const library = landmarks.find((l) => l.id === 'landmark-ccu-library')!;
    const pendingResolvers: Array<
      (val: Awaited<ReturnType<typeof routingClient.computeBatch>>) => void
    > = [];

    vi.spyOn(routingClient, 'computeBatch').mockImplementation(
      () =>
        new Promise((res) => {
          pendingResolvers.push(res);
        }),
    );

    syncRoutingTargets(dataset.restaurants);
    // Initial cold mount produces rough estimates stamped with CURRENT walking/gate key
    let snap = getTravelSessionSnapshot();
    const walkingKey = buildTravelConditionKey(snap.origin, 'walking', 'auto_nearest_reference');
    expect(snap.conditionKey).toBe(walkingKey);
    expect(snap.estimatesConditionKey).toBe(walkingKey);
    expect(Object.keys(getMatchingTravelEstimates(snap)).length).toBe(58);

    // Resolve warm graph for walking/gate
    const walkingGraphResult = computeFallbackTravelEstimates(
      snap.origin.coordinates,
      'walking',
      'auto_nearest_reference',
      dataset.restaurants.map((r) => ({ id: r.id, coordinates: r.coordinates })),
    );
    pendingResolvers[0]!({
      estimates: walkingGraphResult,
      graphStatus: 'ready',
      usedFallback: false,
    });
    await Promise.resolve();
    await Promise.resolve();

    // Now switch mode -> scooter & origin -> library rapidly while async calculation is pending!
    setTravelMode('scooter');
    snap = getTravelSessionSnapshot();
    expect(snap.travelMode).toBe('scooter');
    expect(snap.isCalculating).toBe(true);
    expect(snap.estimatesConditionKey).toBeNull();
    // Stale walking estimates MUST NOT leak under scooter mode!
    expect(getMatchingTravelEstimates(snap)).toEqual({});

    selectLandmarkOrigin(library);
    snap = getTravelSessionSnapshot();
    expect(snap.origin.label).toBe(library.name);
    expect(getMatchingTravelEstimates(snap)).toEqual({});

    setScooterParkingId('moto-lot-east-gate');
    snap = getTravelSessionSnapshot();
    const finalKey = buildTravelConditionKey(snap.origin, 'scooter', 'moto-lot-east-gate');
    expect(snap.conditionKey).toBe(finalKey);
    expect(getMatchingTravelEstimates(snap)).toEqual({});

    // Delayed intermediate resolver (`ebike/scooter auto`) MUST be ignored
    const staleScooterAuto = computeFallbackTravelEstimates(
      snap.origin.coordinates,
      'scooter',
      'auto_nearest_reference',
      dataset.restaurants.map((r) => ({ id: r.id, coordinates: r.coordinates })),
    );
    pendingResolvers[1]!({
      estimates: staleScooterAuto,
      graphStatus: 'ready',
      usedFallback: false,
    });
    pendingResolvers[2]!({
      estimates: staleScooterAuto,
      graphStatus: 'ready',
      usedFallback: false,
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(getTravelSessionSnapshot().estimatesConditionKey).toBeNull();
    expect(getMatchingTravelEstimates(getTravelSessionSnapshot())).toEqual({});

    // Latest resolver (`library + scooter + east-gate`) commits cleanly with matching conditionKey
    const latestEastEstimates = computeFallbackTravelEstimates(
      snap.origin.coordinates,
      'scooter',
      'moto-lot-east-gate',
      dataset.restaurants.map((r) => ({ id: r.id, coordinates: r.coordinates })),
    );
    pendingResolvers[3]!({
      estimates: latestEastEstimates,
      graphStatus: 'ready',
      usedFallback: false,
    });
    await Promise.resolve();
    await Promise.resolve();

    snap = getTravelSessionSnapshot();
    expect(snap.isCalculating).toBe(false);
    expect(snap.estimatesConditionKey).toBe(finalKey);
    const matching = getMatchingTravelEstimates(snap);
    expect(Object.keys(matching)).toHaveLength(58);
    expect(matching[dataset.restaurants[0]!.id]?.conditionKey).toBe(finalKey);
  });

  describe('GPS-01 & QA/UX regression matrix (G1–G6, Slow 4G mid-load switch, road-graph retry)', () => {
    const mockPosition = (lat: number, lng: number, accuracy = 15): GeolocationPosition => ({
      coords: {
        latitude: lat,
        longitude: lng,
        accuracy,
        altitude: null,
        altitudeAccuracy: null,
        heading: null,
        speed: null,
        toJSON: () => ({}),
      },
      timestamp: Date.now(),
      toJSON: () => ({}),
    });

    const mockGeoError = (code: 1 | 2 | 3): GeolocationPositionError => ({
      code,
      message: code === 1 ? 'Denied' : code === 3 ? 'Timeout' : 'Unavailable',
      PERMISSION_DENIED: 1,
      POSITION_UNAVAILABLE: 2,
      TIMEOUT: 3,
    });

    it('G1: entering map-pick while GPS is pending invalidates stale GPS success and preserves map-pick mode, origin, and estimates', async () => {
      vi.spyOn(routingClient, 'computeBatch').mockImplementation(
        async ({ origin, mode, scooterParkingId, targets }) => ({
          estimates: computeFallbackTravelEstimates(origin, mode, scooterParkingId, targets),
          graphStatus: 'ready',
          usedFallback: false,
        }),
      );

      syncRoutingTargets(dataset.restaurants);
      await Promise.resolve();
      await Promise.resolve();

      const beforeSnap = getTravelSessionSnapshot();
      const firstId = dataset.restaurants[0]!.id;
      const beforeEstimate = beforeSnap.estimatesById[firstId];
      expect(beforeSnap.origin.label).toBe('中正大學校門口');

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

      setMapPickOriginMode(true);
      let snap = getTravelSessionSnapshot();
      expect(snap.isPickingMapOrigin).toBe(true);
      expect(snap.gpsStatus).toBe('idle');
      expect(snap.gpsMessage).toBeNull();

      // Delayed GPS returns a valid in-service coordinate (e.g., Library area)
      capturedOk!(mockPosition(23.5628, 120.4748, 12));
      await Promise.resolve();

      snap = getTravelSessionSnapshot();
      expect(snap.isPickingMapOrigin).toBe(true);
      expect(snap.origin.kind).toBe('landmark');
      expect(snap.origin.label).toBe('中正大學校門口');
      expect(snap.gpsStatus).toBe('idle');
      expect(snap.estimatesById[firstId]).toEqual(beforeEstimate);
    });

    it('G2: entering map-pick while GPS is pending ignores stale denied/timeout errors and still allows manual map drop', () => {
      vi.spyOn(routingClient, 'computeBatch').mockImplementation(
        async ({ origin, mode, scooterParkingId, targets }) => ({
          estimates: computeFallbackTravelEstimates(origin, mode, scooterParkingId, targets),
          graphStatus: 'ready',
          usedFallback: false,
        }),
      );

      for (const code of [1, 3] as const) {
        resetTravelSessionStore();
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
        setMapPickOriginMode(true);
        capturedErr!(mockGeoError(code));

        let snap = getTravelSessionSnapshot();
        expect(snap.isPickingMapOrigin).toBe(true);
        expect(snap.gpsStatus).toBe('idle');
        expect(snap.gpsMessage).toBeNull();

        selectManualMapOrigin({ lng: 120.4732, lat: 23.5568 });
        snap = getTravelSessionSnapshot();
        expect(snap.isPickingMapOrigin).toBe(false);
        expect(snap.origin.kind).toBe('manual_map');
      }
    });

    it('G3: cancelling map-pick after superseding a pending GPS request returns to last confirmed origin and does NOT resurrect old GPS', () => {
      vi.spyOn(routingClient, 'computeBatch').mockImplementation(
        async ({ origin, mode, scooterParkingId, targets }) => ({
          estimates: computeFallbackTravelEstimates(origin, mode, scooterParkingId, targets),
          graphStatus: 'ready',
          usedFallback: false,
        }),
      );

      syncRoutingTargets(dataset.restaurants);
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
      setMapPickOriginMode(true);
      setMapPickOriginMode(false);
      capturedOk!(mockPosition(23.5628, 120.4748, 12));

      const snap = getTravelSessionSnapshot();
      expect(snap.isPickingMapOrigin).toBe(false);
      expect(snap.origin.kind).toBe('landmark');
      expect(snap.origin.label).toBe('中正大學校門口');
      expect(snap.gpsStatus).toBe('idle');
    });

    it('G4: pending GPS overridden by manual drop, landmark selection, or default gate keeps each explicit origin intact', async () => {
      vi.spyOn(routingClient, 'computeBatch').mockImplementation(
        async ({ origin, mode, scooterParkingId, targets }) => ({
          estimates: computeFallbackTravelEstimates(origin, mode, scooterParkingId, targets),
          graphStatus: 'ready',
          usedFallback: false,
        }),
      );

      const library = landmarks.find((l) => l.id === 'landmark-ccu-library')!;
      const scenarios: Array<{
        name: string;
        action: () => void;
        expectedKind: 'manual_map' | 'landmark';
        expectedLabel: string;
      }> = [
        {
          name: 'manual_map',
          action: () => selectManualMapOrigin({ lng: 120.4735, lat: 23.5562 }),
          expectedKind: 'manual_map',
          expectedLabel: '地圖自訂起點',
        },
        {
          name: 'landmark',
          action: () => selectLandmarkOrigin(library),
          expectedKind: 'landmark',
          expectedLabel: library.name,
        },
        {
          name: 'default_gate',
          action: () => {
            selectLandmarkOrigin(library);
            selectDefaultGateOrigin();
          },
          expectedKind: 'landmark',
          expectedLabel: '中正大學校門口',
        },
      ];

      for (const s of scenarios) {
        resetTravelSessionStore();
        syncRoutingTargets(dataset.restaurants);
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
        s.action();
        capturedOk!(mockPosition(23.564, 120.475, 10));
        await Promise.resolve();
        await Promise.resolve();

        const snap = getTravelSessionSnapshot();
        expect(snap.origin.kind, s.name).toBe(s.expectedKind);
        expect(snap.origin.label, s.name).toBe(s.expectedLabel);
        expect(snap.estimatesConditionKey, s.name).toBe(snap.conditionKey);
      }
    });

    it('G5: GPS A -> map-pick -> explicit new GPS B -> B resolves first, A resolves second -> only B takes effect', async () => {
      vi.spyOn(routingClient, 'computeBatch').mockImplementation(
        async ({ origin, mode, scooterParkingId, targets }) => ({
          estimates: computeFallbackTravelEstimates(origin, mode, scooterParkingId, targets),
          graphStatus: 'ready',
          usedFallback: false,
        }),
      );

      syncRoutingTargets(dataset.restaurants);
      const callbacks: PositionCallback[] = [];
      Object.defineProperty(Navigator.prototype, 'geolocation', {
        configurable: true,
        value: {
          getCurrentPosition: (ok: PositionCallback) => {
            callbacks.push(ok);
          },
        },
      });

      // Request A
      requestUserGpsLocation();
      // Enter manual map pick (supersedes A)
      setMapPickOriginMode(true);
      // User explicitly requests GPS again (B)
      requestUserGpsLocation();
      expect(callbacks).toHaveLength(2);
      expect(getTravelSessionSnapshot().isPickingMapOrigin).toBe(false);
      expect(getTravelSessionSnapshot().gpsStatus).toBe('locating');

      // B resolves first (near Dachi)
      callbacks[1]!(mockPosition(23.5558, 120.4728, 14));
      await Promise.resolve();
      // Stale A resolves second (near Library)
      callbacks[0]!(mockPosition(23.563, 120.475, 10));
      await Promise.resolve();

      const snap = getTravelSessionSnapshot();
      expect(snap.origin.kind).toBe('gps');
      expect(snap.origin.coordinates.lat).toBeCloseTo(23.5558, 4);
      expect(snap.origin.coordinates.lng).toBeCloseTo(120.4728, 4);
      expect(snap.gpsStatus).toBe('active');
      expect(snap.gpsMessage).toBeNull();
    });

    it('G6: handles normal GPS success, low-accuracy warning, timeout/denied preserving origin, and clean retry', () => {
      vi.spyOn(routingClient, 'computeBatch').mockImplementation(
        async ({ origin, mode, scooterParkingId, targets }) => ({
          estimates: computeFallbackTravelEstimates(origin, mode, scooterParkingId, targets),
          graphStatus: 'ready',
          usedFallback: false,
        }),
      );

      syncRoutingTargets(dataset.restaurants);

      // Low accuracy (> 150m)
      Object.defineProperty(Navigator.prototype, 'geolocation', {
        configurable: true,
        value: {
          getCurrentPosition: (ok: PositionCallback) => ok(mockPosition(23.559, 120.472, 220)),
        },
      });
      requestUserGpsLocation();
      let snap = getTravelSessionSnapshot();
      expect(snap.origin.kind).toBe('gps');
      expect(snap.gpsStatus).toBe('low_accuracy');
      expect(snap.gpsMessage).toContain('220');

      // Timeout preserves existing origin
      Object.defineProperty(Navigator.prototype, 'geolocation', {
        configurable: true,
        value: {
          getCurrentPosition: (_ok: PositionCallback, err: PositionErrorCallback) =>
            err(mockGeoError(3)),
        },
      });
      requestUserGpsLocation();
      snap = getTravelSessionSnapshot();
      expect(snap.gpsStatus).toBe('timeout');
      expect(snap.gpsMessage).toContain('逾時');
      expect(snap.origin.kind).toBe('gps');

      // Retry succeeds with accurate GPS
      Object.defineProperty(Navigator.prototype, 'geolocation', {
        configurable: true,
        value: {
          getCurrentPosition: (ok: PositionCallback) => ok(mockPosition(23.5588, 120.4721, 12)),
        },
      });
      requestUserGpsLocation();
      snap = getTravelSessionSnapshot();
      expect(snap.gpsStatus).toBe('active');
      expect(snap.gpsMessage).toBeNull();
      expect(snap.origin.label).toBe('目前位置');
    });

    it('Slow 4G cold switch & road-graph retry: mid-load switches never leak stale numbers and retry upgrades cleanly to road_network', async () => {
      const library = landmarks.find((l) => l.id === 'landmark-ccu-library')!;
      const resolvers: Array<
        (val: Awaited<ReturnType<typeof routingClient.computeBatch>>) => void
      > = [];

      vi.spyOn(routingClient, 'computeBatch').mockImplementation(
        () =>
          new Promise((res) => {
            resolvers.push(res);
          }),
      );

      syncRoutingTargets(dataset.restaurants);
      // Cold load is still pending; user switches to Library + ebike mid-load
      selectLandmarkOrigin(library);
      setTravelMode('ebike');

      let snap = getTravelSessionSnapshot();
      expect(snap.graphStatus).toBe('loading');
      expect(snap.isCalculating).toBe(true);
      expect(snap.usedFallback).toBe(true);
      expect(snap.estimatesConditionKey).toBe(snap.conditionKey);
      const firstId = dataset.restaurants[0]!.id;
      // Provisional rough estimate matches NEW condition (ebike from library), NOT old walking/gate!
      expect(snap.estimatesById[firstId]?.mode).toBe('ebike');
      expect(snap.estimatesById[firstId]?.status).toBe('rough_estimate');

      // First (stale gate/walking) reply arrives -> must be discarded
      resolvers[0]!({
        estimates: computeFallbackTravelEstimates(
          landmarks[0]!.coordinates,
          'walking',
          'auto_nearest_reference',
          dataset.restaurants.map((r) => ({ id: r.id, coordinates: r.coordinates })),
        ),
        graphStatus: 'ready',
        usedFallback: false,
      });
      await Promise.resolve();
      await Promise.resolve();
      expect(getTravelSessionSnapshot().isCalculating).toBe(true);

      // Latest reply fails (road graph fetch aborted) -> settles in failed fallback mode
      resolvers[resolvers.length - 1]!({
        estimates: computeFallbackTravelEstimates(
          library.coordinates,
          'ebike',
          'auto_nearest_reference',
          dataset.restaurants.map((r) => ({ id: r.id, coordinates: r.coordinates })),
        ),
        graphStatus: 'failed',
        usedFallback: true,
      });
      await Promise.resolve();
      await Promise.resolve();

      snap = getTravelSessionSnapshot();
      expect(snap.graphStatus).toBe('failed');
      expect(snap.usedFallback).toBe(true);
      expect(snap.origin.label).toBe(library.name);

      // Now user clicks retryRoadGraph() -> recovers cleanly to real road_network without stale origin!
      retryRoadGraph();
      expect(getTravelSessionSnapshot().graphStatus).toBe('loading');
      const recoveredEstimates = computeFallbackTravelEstimates(
        library.coordinates,
        'ebike',
        'auto_nearest_reference',
        dataset.restaurants.map((r) => ({ id: r.id, coordinates: r.coordinates })),
      );
      recoveredEstimates[firstId] = {
        ...recoveredEstimates[firstId]!,
        status: 'road_network',
        basisLabel: '依道路路網計算',
      };
      resolvers[resolvers.length - 1]!({
        estimates: recoveredEstimates,
        graphStatus: 'ready',
        usedFallback: false,
      });
      await Promise.resolve();
      await Promise.resolve();

      snap = getTravelSessionSnapshot();
      expect(snap.graphStatus).toBe('ready');
      expect(snap.usedFallback).toBe(false);
      expect(snap.isCalculating).toBe(false);
      expect(snap.origin.label).toBe(library.name);
      expect(snap.estimatesById[firstId]?.status).toBe('road_network');
    });
  });

  describe('Task 004 Rev 4 — Auto-Prompt GPS on First Entry (Once per Session)', () => {
    it('requests GPS once quietly on initial entry, stays quiet while locating, and does not re-trigger on repeat calls', () => {
      vi.spyOn(routingClient, 'computeBatch').mockImplementation(
        async ({ origin, mode, scooterParkingId, targets }) => ({
          estimates: computeFallbackTravelEstimates(origin, mode, scooterParkingId, targets),
          graphStatus: 'ready',
          usedFallback: false,
        }),
      );
      syncRoutingTargets(dataset.restaurants);

      let geoCalls = 0;
      let pendingOk: PositionCallback | null = null;
      Object.defineProperty(Navigator.prototype, 'geolocation', {
        configurable: true,
        value: {
          getCurrentPosition: (ok: PositionCallback) => {
            geoCalls += 1;
            pendingOk = ok;
          },
        },
      });

      requestInitialGpsLocationIfNeeded();
      expect(geoCalls).toBe(1);
      // Quiet locating on auto entry: no intrusive toast banner while locating
      expect(getTravelSessionSnapshot().gpsStatus).toBe('locating');
      expect(getTravelSessionSnapshot().gpsMessage).toBeNull();

      // Calling again (e.g., returning from detail page) must NOT re-prompt
      requestInitialGpsLocationIfNeeded();
      expect(geoCalls).toBe(1);

      pendingOk!({
        coords: {
          latitude: 23.5625,
          longitude: 120.4748,
          accuracy: 18,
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
      expect(snap.gpsStatus).toBe('active');
      expect(snap.origin.kind).toBe('gps');
      expect(snap.origin.label).toBe('目前位置');
      // Privacy guarantee: GPS coordinates never persisted to localStorage
      expect(localStorage.length).toBe(0);
    });

    it('falls back calmly to CCU Main Gate when auto-GPS is denied and respects manual override before auto-GPS settles', () => {
      vi.spyOn(routingClient, 'computeBatch').mockImplementation(
        async ({ origin, mode, scooterParkingId, targets }) => ({
          estimates: computeFallbackTravelEstimates(origin, mode, scooterParkingId, targets),
          graphStatus: 'ready',
          usedFallback: false,
        }),
      );
      syncRoutingTargets(dataset.restaurants);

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

      requestInitialGpsLocationIfNeeded();
      const deniedSnap = getTravelSessionSnapshot();
      expect(deniedSnap.gpsStatus).toBe('denied');
      expect(deniedSnap.origin.kind).toBe('landmark');
      if (deniedSnap.origin.kind === 'landmark') {
        expect(deniedSnap.origin.landmarkId).toBe('landmark-ccu-gate');
      }
      expect(deniedSnap.gpsMessage).toContain('校門口');

      // Reset and test manual landmark selection overriding in-flight auto-GPS
      resetTravelSessionStore();
      syncRoutingTargets(dataset.restaurants);
      const library = landmarks.find((l) => l.id === 'landmark-ccu-library')!;
      let pendingOk: PositionCallback | null = null;
      Object.defineProperty(Navigator.prototype, 'geolocation', {
        configurable: true,
        value: {
          getCurrentPosition: (ok: PositionCallback) => {
            pendingOk = ok;
          },
        },
      });

      requestInitialGpsLocationIfNeeded();
      selectLandmarkOrigin(library);
      pendingOk!({
        coords: {
          latitude: 23.5625,
          longitude: 120.4748,
          accuracy: 15,
          altitude: null,
          altitudeAccuracy: null,
          heading: null,
          speed: null,
          toJSON: () => ({}),
        },
        timestamp: Date.now(),
        toJSON: () => ({}),
      });

      const finalSnap = getTravelSessionSnapshot();
      expect(finalSnap.origin.kind).toBe('landmark');
      expect(finalSnap.origin.label).toBe(library.name);
    });
  });
});
