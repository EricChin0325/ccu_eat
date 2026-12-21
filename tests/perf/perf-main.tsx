import { StrictMode, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import 'maplibre-gl/dist/maplibre-gl.css';
import '@/styles/globals.css';
import { CampusMap, type MapViewport } from '@/features/map/CampusMap';
import { CCU_DEFAULT_VIEWPORT } from '@/features/map/tileSource';
import type { Restaurant } from '@/features/restaurants/data/schema';

/**
 * Generates deterministic isolated synthetic test points around CCU for map stress testing ONLY.
 * Never imported into production app bundles or formal restaurant datasets.
 */
function generateSyntheticRestaurants(count: number): Restaurant[] {
  const items: Restaurant[] = [];
  const cols = Math.ceil(Math.sqrt(count));
  const startLng = 120.4675;
  const startLat = 23.5545;
  const stepLng = 0.00075;
  const stepLat = 0.00055;

  for (let i = 0; i < count; i += 1) {
    const row = Math.floor(i / cols);
    const col = i % cols;
    const minPrice = 60 + (i % 8) * 15;
    const maxPrice = minPrice + 40;
    items.push({
      id: `synth-${String(i + 1).padStart(3, '0')}`,
      slug: `synth-${i + 1}`,
      isMockData: true,
      name: `[合成壓測] 點位 ${i + 1}`,
      aliases: [],
      operatingStatus: 'unverified',
      zone: 'dachi',
      address: null,
      coordinates: {
        lng: Number((startLng + col * stepLng).toFixed(5)),
        lat: Number((startLat + row * stepLat).toFixed(5)),
      },
      contact: { phone: null, externalMapUrl: null },
      cuisineTypes: [],
      featureTags: ['合成壓力測試'],
      typicalMealPrice: { min: minPrice, max: maxPrice, currency: 'TWD' },
      hoursSummary: null,
      signatureDishes: [],
      groupDiningSuitable: null,
      servesLateNight: null,
      travelSummary: null,
      photos: [],
      provenance: {
        sourceLabel: '隔離效能壓力測試合成資料（非真實店家）',
        verificationStatus: 'unverified',
        lastVerifiedAt: null,
        sources: [],
        conflictNotes: [],
      },
    });
  }
  return items;
}

declare global {
  interface Window {
    __PERF_RENDER_COUNT__?: number;
  }
}

export function PerfHarnessApp() {
  const params = new URLSearchParams(window.location.search);
  const count = Math.max(1, Number(params.get('count') ?? '30'));
  const restaurantsRef = useRef<Restaurant[]>(generateSyntheticRestaurants(count));
  const viewportRef = useRef<MapViewport>(CCU_DEFAULT_VIEWPORT);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  window.__PERF_RENDER_COUNT__ = (window.__PERF_RENDER_COUNT__ ?? 0) + 1;

  return (
    <div style={{ width: '100vw', height: '100vh' }}>
      <CampusMap
        restaurants={restaurantsRef.current}
        landmarks={[]}
        selectedRestaurantId={selectedId}
        selectionOrigin={selectedId ? 'map' : null}
        onSelectRestaurant={(id) => setSelectedId(id)}
        theme="light"
        isVisible={true}
        isCompactAttribution={true}
        initialViewport={viewportRef.current}
        onViewportChange={(next) => {
          viewportRef.current = next;
        }}
        onSwitchToListMode={() => {}}
        origin={{
          kind: 'landmark',
          landmarkId: 'landmark-ccu-gate',
          label: '中正大學校門口',
          coordinates: { lng: 120.47186, lat: 23.55852 },
        }}
        travelMode="walking"
        scooterParkingId="auto_nearest_reference"
        gpsStatus="idle"
        gpsMessage={null}
        isPickingMapOrigin={false}
        isOutOfServiceArea={false}
        outOfAreaDismissed={false}
        onSelectTravelMode={() => {}}
        onSelectScooterParking={() => {}}
        onRequestGps={() => {}}
        onSelectLandmarkOrigin={() => {}}
        onSetMapPickOriginMode={() => {}}
        onPickMapOriginCoordinates={() => {}}
        onConfirmSwitchToGateOrigin={() => {}}
        onDismissOutOfArea={() => {}}
        onDismissGpsMessage={() => {}}
      />
    </div>
  );
}

const el = document.getElementById('perf-root');
if (el) {
  createRoot(el).render(
    <StrictMode>
      <PerfHarnessApp />
    </StrictMode>,
  );
}
