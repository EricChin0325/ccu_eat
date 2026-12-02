import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetHomeViewSnapshot } from '@/features/map/homeViewState';
import { HomePage } from './HomePage';
import { RestaurantDetailPage } from './RestaurantDetailPage';

describe('HomePage (production data, lazy WebGL fallback, bottom sheet & state preservation)', () => {
  beforeEach(() => {
    resetHomeViewSnapshot();
  });

  it('gracefully falls back when WebGL is unavailable while preserving selection across mobile bottom sheet modes', async () => {
    const user = userEvent.setup();

    render(
      <MemoryRouter>
        <HomePage theme="light" />
      </MemoryRouter>,
    );

    // Lazy CampusMap resolves and falls back cleanly in jsdom (no WebGL context)
    expect(await screen.findByTestId('map-fallback-overlay')).toBeInTheDocument();
    expect(screen.getByTestId('mobile-bottom-sheet')).toHaveAttribute('data-sheet-mode', 'split');
    expect(screen.getByTestId('restaurant-list')).toBeInTheDocument();

    // Production dataset shows zero mock-data badges
    expect(screen.queryByText('測試原型')).not.toBeInTheDocument();

    // Clicking a verified real restaurant opens QuickPreview with concise displayName (no branch suffix)
    await user.click(screen.getByTestId('restaurant-card-ccu-dachi-chiviens'));
    expect(screen.getByTestId('quick-preview-card')).toHaveTextContent('食凡');
    expect(screen.getByTestId('quick-preview-card')).not.toHaveTextContent('（起點店）');

    const handle = screen.getByTestId('sheet-drag-handle');

    // Keyboard ArrowUp: split -> list
    fireEvent.keyDown(handle, { key: 'ArrowUp' });
    expect(screen.getByTestId('home-page')).toHaveAttribute('data-view-mode', 'list');
    expect(screen.getByTestId('quick-preview-card')).toHaveTextContent('食凡');

    // Keyboard ArrowDown twice: list -> split -> map
    fireEvent.keyDown(handle, { key: 'ArrowDown' });
    expect(screen.getByTestId('home-page')).toHaveAttribute('data-view-mode', 'split');
    fireEvent.keyDown(handle, { key: 'ArrowDown' });
    expect(screen.getByTestId('home-page')).toHaveAttribute('data-view-mode', 'map');
    expect(screen.getByTestId('quick-preview-card')).toHaveTextContent('食凡');

    // ArrowUp: map -> split keeps selection highlighted
    fireEvent.keyDown(handle, { key: 'ArrowUp' });
    expect(screen.getByTestId('restaurant-card-ccu-dachi-chiviens')).toHaveAttribute(
      'data-selected',
      'true',
    );
  });

  it('renders unknown/missing fields cleanly on real restaurants without fabricated values', async () => {
    const user = userEvent.setup();

    render(
      <MemoryRouter>
        <HomePage theme="dark" />
      </MemoryRouter>,
    );

    await user.click(screen.getByTestId('restaurant-card-ccu-xiaochi-maixiangbao'));
    const preview = screen.getByTestId('quick-preview-card');
    expect(preview).toHaveTextContent('麥香堡早午餐');
    expect(preview).toHaveTextContent('店內價格待更新');
    expect(preview).toHaveTextContent('營業時間待查證');
  });

  it('preserves selected restaurant and sheet mode when navigating to RestaurantDetailPage and returning', async () => {
    const user = userEvent.setup();

    render(
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route path="/" element={<HomePage theme="light" />} />
          <Route path="/restaurant/:slug" element={<RestaurantDetailPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByTestId('map-fallback-overlay');

    // Select A-bao and expand to list mode (QuickPreview shows concise displayName)
    await user.click(screen.getByTestId('restaurant-card-ccu-zhongchi-abao'));
    expect(screen.getByTestId('quick-preview-card')).toHaveTextContent('A-bao 阿寶早午餐');
    expect(screen.getByTestId('quick-preview-card')).not.toHaveTextContent('（民雄中正大學店）');
    fireEvent.keyDown(screen.getByTestId('sheet-drag-handle'), { key: 'ArrowUp' });
    expect(screen.getByTestId('home-page')).toHaveAttribute('data-view-mode', 'list');

    // Navigate to detail page -> DetailPage MUST display full official name including branch!
    await user.click(screen.getByTestId('quick-preview-detail-link'));
    expect(screen.getByTestId('restaurant-detail-page')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'A-bao 阿寶早午餐（民雄中正大學店）',
    );

    // Return to HomePage -> viewMode ('list') and selected restaurant ('abao') are preserved!
    await user.click(screen.getByTestId('detail-back-link'));
    expect(screen.getByTestId('home-page')).toHaveAttribute('data-view-mode', 'list');
    expect(screen.getByTestId('quick-preview-card')).toHaveTextContent('A-bao 阿寶早午餐');
  });

  it('omits list-pane-header in mobile split mode and shows it when expanded to list mode', () => {
    render(
      <MemoryRouter>
        <HomePage theme="light" />
      </MemoryRouter>,
    );

    expect(screen.queryByTestId('list-pane-header')).not.toBeInTheDocument();

    fireEvent.keyDown(screen.getByTestId('sheet-drag-handle'), { key: 'ArrowUp' });
    expect(screen.getByTestId('list-pane-header')).toBeInTheDocument();
  });

  it('hides collapsed mobile list body and never scrolls <main> when selecting in map mode', () => {
    const { container } = render(
      <MemoryRouter>
        <HomePage theme="dark" />
      </MemoryRouter>,
    );

    const handle = screen.getByTestId('sheet-drag-handle');
    fireEvent.keyDown(handle, { key: 'ArrowDown' });
    expect(screen.getByTestId('home-page')).toHaveAttribute('data-view-mode', 'map');

    const listPane = screen.getByTestId('list-pane');
    expect(listPane).toHaveAttribute('data-scroll-container', 'true');
    expect(listPane).toHaveAttribute('aria-hidden', 'true');
    expect(listPane.style.maxHeight).toBe('0px');

    const mainEl = container.querySelector('main');
    expect(mainEl).not.toBeNull();
    expect(mainEl!.className).toContain('overflow-clip');
    expect(mainEl!.scrollTop).toBe(0);
  });
});
