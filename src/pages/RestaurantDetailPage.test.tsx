import { waitFor } from '@testing-library/react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  getRestaurantBySlug,
  loadCampusLandmarks,
  loadProductionRestaurants,
} from '@/features/restaurants/data/restaurantRepository';
import { computeFallbackTravelEstimates } from '@/features/routing/fallbackEstimator';
import { routingClient } from '@/features/routing/routingClient';
import {
  resetTravelSessionStore,
  selectLandmarkOrigin,
  setTravelMode,
  syncRoutingTargets,
} from '@/features/routing/travelSessionStore';
import { RestaurantDetailPage } from './RestaurantDetailPage';

function renderDetailAt(path: string, now?: Date) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/restaurant/:slug" element={<RestaurantDetailPage now={now} />} />
        <Route path="/" element={<div data-testid="home-stub">Home</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('RestaurantDetailPage', () => {
  it('renders a verified restaurant (A-bao) without delivery prices while keeping dish names, updated hours, phone, and provenance', () => {
    renderDetailAt('/restaurant/abao-ccu', new Date('2026-12-01T09:00:00+08:00'));

    expect(screen.getByTestId('restaurant-detail-page')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('A-bao 阿寶早午餐');
    // Team review resolved closing time to 16:00.
    expect(screen.getByTestId('opening-status-badge')).toHaveTextContent(/^營業中$/);
    // In-Store Actual Price Policy: delivery prices removed from public UI; shows 店內價格待更新
    expect(screen.getByTestId('detail-pricing-card')).toHaveTextContent('$75–$120');
    expect(screen.getByTestId('detail-pricing-card')).not.toHaveTextContent('$55–$110');
    expect(screen.getByTestId('detail-menu-section')).toHaveTextContent('泡菜蛋餅');
    expect(screen.getByTestId('detail-menu-section')).not.toHaveTextContent('$55');
    expect(screen.getByTestId('detail-menu-section')).toHaveTextContent('$50');
    expect(screen.getByTestId('detail-phone-link')).toHaveAttribute('href', 'tel:052720677');
    expect(screen.getByTestId('detail-ordering-link')).toBeInTheDocument();
    expect(screen.getByTestId('detail-directions-link')).toHaveAttribute('target', '_blank');
    expect(screen.getByTestId('detail-external-map-link')).toHaveAttribute('target', '_blank');
    expect(screen.getByTestId('detail-provenance-card')).toHaveTextContent('2026-12-01');
  });

  it('renders verified in-store pricing and spec/addon menu options cleanly when provided', () => {
    const { restaurants } = loadProductionRestaurants();
    const base = getRestaurantBySlug(restaurants, 'abao-ccu')!;
    const withVerifiedInStorePrice = {
      ...base,
      pricing: {
        currency: 'TWD' as const,
        minItemPrice: 35,
        typicalMealRange: {
          min: 60,
          max: 95,
          isEstimated: false,
          priceSource: 'field_menu_photo' as const,
          basis: '實地拍攝門市菜單，一般學生點蛋餅加飲品約 $60–$95',
          updatedAt: '2026-12-02',
          verificationStatus: 'field_verified' as const,
        },
      },
      menu: {
        ...base.menu!,
        items: [
          {
            id: 'abao-egg-roll',
            name: '泡菜蛋餅',
            category: '蛋餅類',
            price: 45,
            priceSource: 'field_menu_photo' as const,
            options: [
              { name: '大份', optionType: 'spec' as const, absolutePrice: 60, priceDelta: null },
              { name: '加起司', optionType: 'addon' as const, absolutePrice: null, priceDelta: 15 },
            ],
            isSignature: true,
            isRecommended: false,
          },
        ],
      },
    };

    render(
      <MemoryRouter initialEntries={['/restaurant/abao-ccu']}>
        <Routes>
          <Route
            path="/restaurant/:slug"
            element={
              <RestaurantDetailPage
                restaurantOverride={withVerifiedInStorePrice}
                now={new Date('2026-12-02T09:00:00+08:00')}
              />
            }
          />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByTestId('detail-pricing-card')).toHaveTextContent('$60–$95');
    expect(screen.getByTestId('detail-price-source-badge')).toHaveTextContent(/^參考價$/);
    expect(screen.getByTestId('detail-pricing-card')).not.toHaveTextContent(
      /一般單人消費參考|蛋餅加飲品/,
    );
    expect(screen.getByTestId('detail-menu-section')).toHaveTextContent('$45');
    expect(screen.getByTestId('detail-menu-section')).toHaveTextContent('大份 $60');
    expect(screen.getByTestId('detail-menu-section')).toHaveTextContent('加起司 +$15');
  });

  it('renders partial/missing fields (麥香堡早午餐) honestly without $0, dead phone buttons, or fake hours', () => {
    renderDetailAt('/restaurant/maixiangbao-ccu', new Date('2026-12-01T12:00:00+08:00'));

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('麥香堡早午餐');
    expect(screen.getByTestId('opening-status-badge')).toHaveTextContent(/^營業中$/);
    expect(screen.getByTestId('detail-pricing-card')).toHaveTextContent('$50–$100');
    expect(screen.getByTestId('detail-phone-link')).toHaveAttribute('href', 'tel:052723486');
    expect(screen.getByTestId('detail-menu-section')).toHaveTextContent('印尼炒麵');
    expect(screen.getByTestId('restaurant-detail-page')).not.toHaveTextContent('$0');
  });

  it('does not invent a phone for a shop without one', () => {
    renderDetailAt('/restaurant/nanfang-ccu', new Date());
    expect(screen.queryByTestId('detail-phone-link')).not.toBeInTheDocument();
    expect(screen.getByTestId('detail-contact-empty')).toBeInTheDocument();
  });

  it('keeps missing menus explicit', () => {
    const base = loadProductionRestaurants().restaurants[0]!;
    render(
      <MemoryRouter>
        <RestaurantDetailPage restaurantOverride={{ ...base, menu: null, pricing: null }} />
      </MemoryRouter>,
    );
    expect(screen.getByTestId('detail-price-unknown')).toBeInTheDocument();
    expect(screen.getByTestId('detail-menu-empty')).toBeInTheDocument();
  });
  it('renders cross-midnight late-night restaurant (財哥鹹酥雞) as open at 01:15 on Monday early morning with doorplate/contact conflict badges', () => {
    // 2026-11-30 is Monday 01:15 -> Sunday 18:00–02:00 is still open!
    renderDetailAt('/restaurant/caige-fried-chicken', new Date('2026-11-30T01:15:00+08:00'));

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('財哥鹹酥雞');
    expect(screen.getByTestId('opening-status-badge')).toHaveTextContent(/^營業中$/);
    expect(screen.getByTestId('detail-opening-hours')).toHaveTextContent('18:00–隔日 02:00');
    expect(screen.getByTestId('restaurant-detail-page')).toHaveTextContent('升學一街20號');
    expect(screen.getByTestId('detail-phone-link')).toHaveAttribute('href', 'tel:0939747293');
  });

  it('opens and zooms menu photo lightbox and gracefully handles image load failure + staleness reminder', async () => {
    const user = userEvent.setup();
    const { restaurants } = loadProductionRestaurants();
    const base = getRestaurantBySlug(restaurants, 'abao-ccu')!;

    const withPhotosAndOldDate = {
      ...base,
      provenance: {
        ...base.provenance,
        lastVerifiedAt: '2026-01-01',
      },
      menu: {
        ...base.menu!,
        menuPhotos: [
          {
            id: 'test-menu-1',
            url: '/images/test-menu.webp',
            type: 'menu' as const,
            alt: '測試菜單照片',
            source: '單元測試',
            licenseStatus: 'self_captured' as const,
            capturedAt: '2026-01-01',
          },
        ],
      },
    };

    render(
      <MemoryRouter initialEntries={['/restaurant/abao-ccu']}>
        <Routes>
          <Route
            path="/restaurant/:slug"
            element={
              <RestaurantDetailPage
                restaurantOverride={withPhotosAndOldDate}
                now={new Date('2026-12-01T09:00:00+08:00')}
              />
            }
          />
        </Routes>
      </MemoryRouter>,
    );

    // 90-day staleness reminder appears
    expect(screen.getByTestId('detail-staleness-warning')).toHaveTextContent('90 天');

    // Clicking menu photo opens lightbox & zoom toggle works
    await user.click(screen.getByTestId('menu-photo-btn-test-menu-1'));
    expect(screen.getByTestId('photo-lightbox')).toBeInTheDocument();
    await user.click(screen.getByLabelText('放大檢視圖片'));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await user.click(screen.getByLabelText('關閉圖片檢視'));
    await waitFor(() => expect(screen.queryByTestId('photo-lightbox')).not.toBeInTheDocument());

    // Image error fallback renders neutral placeholder
    const thumbImg = screen.getByTestId('menu-photo-btn-test-menu-1').querySelector('img');
    expect(thumbImg).not.toBeNull();
    fireEvent.error(thumbImg!);
    expect(screen.getByTestId('image-error-placeholder')).toBeInTheDocument();
  });

  it('renders friendly 404 screen for unknown slug', () => {
    renderDetailAt('/restaurant/non-existent-slug-xyz');
    expect(screen.getByTestId('restaurant-not-found')).toBeInTheDocument();
    expect(screen.getByTestId('not-found-home-link')).toHaveAttribute('href', '/');
  });

  describe('Task 004 condition consistency & fallback labeling', () => {
    afterEach(() => {
      resetTravelSessionStore();
      vi.restoreAllMocks();
    });

    it('replaces stale estimates with updating indicator while recomputing and marks fallback campus override honestly', async () => {
      const { restaurants } = loadProductionRestaurants();
      const louisa = restaurants.find((r) => r.id === 'ccu-campus-louisa')!;
      const landmarks = loadCampusLandmarks();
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

      syncRoutingTargets(restaurants);
      renderDetailAt(`/restaurant/${louisa.slug}`);

      // Switch origin to library & scooter while Worker promise is unresolved
      await act(async () => {
        selectLandmarkOrigin(library);
        setTravelMode('scooter');
      });

      const travelBox = screen.getByTestId('detail-travel-estimate');
      expect(travelBox).toHaveAttribute('data-calculating', 'true');
      expect(travelBox).toHaveTextContent('交通資訊計算中');
      expect(travelBox).toHaveTextContent('圖書資訊大樓');
      expect(travelBox).toHaveTextContent('機車');

      // Resolve with rough fallback -> Library to Louisa must clearly mark 步行（校內禁行機車） & 粗略估算
      const fallbackRes = computeFallbackTravelEstimates(
        library.coordinates,
        'scooter',
        'auto_nearest_reference',
        restaurants.map((r) => ({ id: r.id, coordinates: r.coordinates })),
      );
      await act(async () => {
        resolvers[resolvers.length - 1]!({
          estimates: fallbackRes,
          graphStatus: 'failed',
          usedFallback: true,
        });
      });

      const settledBox = screen.getByTestId('detail-travel-estimate');
      expect(settledBox).toHaveAttribute('data-calculating', 'false');
      expect(settledBox).toHaveTextContent('步行（校內禁行機車）');
      expect(settledBox).toHaveTextContent('粗略估算（校內改計步行）');
      expect(screen.getByTestId('detail-travel-disclaimer')).toHaveTextContent(
        '未套用實際道路路網',
      );
      expect(screen.getByTestId('detail-retry-road-graph-btn')).toBeInTheDocument();
    });
  });
});

it.each([
  ['123-breakfast-ccu', '已確認', '55–$85', '三杯雞刈包'],
  ['nanfang-ccu', '2024 年 6 月', '65–$75', '牛肉炒麵'],
  ['jin21-ccu', '已確認', '200–$230', '素食南瓜鍋'],
  ['pinwei-ccu', '原味燴飯', '70–$90', '蒜香蝦仁蛋炒飯'],
  ['igabi-ccu', '韓式', '115–$180', '韓式炸雞飯'],
])('shows the reviewed menu and price scope for %s', (slug, note, range, dish) => {
  renderDetailAt('/restaurant/' + slug, new Date());
  expect(screen.getByTestId('detail-pricing-card')).toHaveTextContent(range);
  expect(screen.getByTestId('detail-menu-section')).toHaveTextContent(note);
  expect(screen.getByTestId('detail-menu-section')).toHaveTextContent(dish);
  expect(screen.getByTestId('detail-price-source-badge')).toBeInTheDocument();
});

it.each([
  ['chiviens-ccu', '2025-10'],
  ['lamorning-ccu', '近兩年'],
])('shows only the photo date for %s', (slug, date) => {
  renderDetailAt('/restaurant/' + slug, new Date());
  const photos = screen.getAllByTestId(/^menu-photo-btn-/);
  expect(photos[0]?.textContent).toBe(date);
});
