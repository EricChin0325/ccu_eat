import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, it } from 'vitest';
import {
  getRestaurantBySlug,
  loadProductionRestaurants,
} from '@/features/restaurants/data/restaurantRepository';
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
  it('renders a rich verified restaurant (A-bao) with explicit delivery-reference pricing, conflict hours notice, menu items, phone, and provenance', () => {
    renderDetailAt('/restaurant/abao-ccu', new Date('2026-12-01T09:00:00+08:00'));

    expect(screen.getByTestId('restaurant-detail-page')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('A-bao 阿寶早午餐');
    // Closing time differs across sources (15:30 vs 16:00) -> honestly flagged as 時段待核對
    expect(screen.getByTestId('opening-status-badge')).toHaveTextContent('時段待核對');
    expect(screen.getByTestId('detail-pricing-card')).toHaveTextContent('$55–$110');
    expect(screen.getByTestId('detail-price-delivery-badge')).toHaveTextContent('外送平台參考價');
    expect(screen.getByTestId('menu-delivery-ref-badge')).toHaveTextContent('外送參考價目');
    expect(screen.getByTestId('detail-menu-section')).toHaveTextContent('泡菜蛋餅');
    expect(screen.getByTestId('detail-phone-link')).toHaveAttribute('href', 'tel:052720677');
    expect(screen.getByTestId('detail-ordering-link')).toBeInTheDocument();
    expect(screen.getByTestId('detail-external-map-link')).toHaveAttribute('target', '_blank');
    expect(screen.getByTestId('detail-provenance-card')).toHaveTextContent('2026-12-01');
  });

  it('renders partial/missing fields (麥香堡早午餐) honestly without $0, dead phone buttons, or fake hours', () => {
    renderDetailAt('/restaurant/maixiangbao-ccu', new Date('2026-12-01T12:00:00+08:00'));

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('麥香堡早午餐');
    expect(screen.getByTestId('opening-status-badge')).toHaveTextContent('營業時間待查證');
    expect(screen.getByTestId('detail-price-unknown')).toHaveTextContent('待實地查證');
    expect(screen.queryByTestId('detail-phone-link')).not.toBeInTheDocument();
    expect(screen.getByTestId('detail-contact-empty')).toBeInTheDocument();
    expect(screen.getByTestId('detail-menu-empty')).toBeInTheDocument();
    expect(screen.getByTestId('restaurant-detail-page')).not.toHaveTextContent('$0');
  });

  it('renders cross-midnight late-night restaurant (財哥鹹酥雞) as open at 01:15 on Monday early morning with doorplate/contact conflict badges', () => {
    // 2026-11-30 is Monday 01:15 -> Sunday 18:00–02:00 is still open!
    renderDetailAt('/restaurant/caige-fried-chicken', new Date('2026-11-30T01:15:00+08:00'));

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('財哥鹹酥雞');
    expect(screen.getByTestId('opening-status-badge')).toHaveTextContent('推算營業中');
    expect(screen.getByTestId('detail-opening-hours')).toHaveTextContent('18:00–隔日 02:00');
    expect(screen.getByTestId('detail-address-conflict-badge')).toHaveTextContent('門牌待實地核對');
    expect(screen.getByTestId('detail-contact-conflict-badge')).toHaveTextContent('電話接聽待確認');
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
    await user.click(screen.getByTestId('lightbox-zoom-toggle'));
    expect(screen.getByRole('dialog').querySelector('img')).toHaveAttribute('data-zoomed', 'true');
    await user.click(screen.getByTestId('lightbox-close'));
    expect(screen.queryByTestId('photo-lightbox')).not.toBeInTheDocument();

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
});
