import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetHomeViewSnapshot } from '@/features/map/homeViewState';
import { HomePage } from './HomePage';
import { RestaurantDetailPage } from './RestaurantDetailPage';

function dispatchTransformTransitionEnd(element: HTMLElement) {
  const event = new Event('transitionend', { bubbles: true });
  Object.defineProperty(event, 'propertyName', { value: 'transform' });
  fireEvent(element, event);
}

describe('HomePage (production data, lazy WebGL fallback, bottom sheet temporary hide & state preservation)', () => {
  beforeEach(() => {
    resetHomeViewSnapshot();
  });

  it('gracefully falls back when WebGL is unavailable, supports 3-mode sheet keyboard switching, and temporarily hides sheet while QuickPreview is open', async () => {
    const user = userEvent.setup();

    render(
      <MemoryRouter>
        <HomePage theme="light" />
      </MemoryRouter>,
    );

    // Lazy CampusMap resolves and falls back cleanly in jsdom (no WebGL context)
    expect(await screen.findByTestId('map-fallback-overlay')).toBeInTheDocument();
    const sheet = screen.getByTestId('mobile-bottom-sheet');
    expect(sheet).toHaveAttribute('data-sheet-mode', 'split');
    expect(sheet).toHaveAttribute('data-sheet-hidden', 'false');
    expect(screen.getByTestId('restaurant-list')).toBeInTheDocument();

    // Production dataset shows zero mock-data badges
    expect(screen.queryByText('測試原型')).not.toBeInTheDocument();

    const handle = screen.getByTestId('sheet-drag-handle');

    // Keyboard ArrowUp: split -> list
    fireEvent.keyDown(handle, { key: 'ArrowUp' });
    expect(screen.getByTestId('home-page')).toHaveAttribute('data-view-mode', 'list');

    // Keyboard ArrowDown twice: list -> split -> map
    fireEvent.keyDown(handle, { key: 'ArrowDown' });
    expect(screen.getByTestId('home-page')).toHaveAttribute('data-view-mode', 'split');
    fireEvent.keyDown(handle, { key: 'ArrowDown' });
    expect(screen.getByTestId('home-page')).toHaveAttribute('data-view-mode', 'map');

    // ArrowUp: map -> split
    fireEvent.keyDown(handle, { key: 'ArrowUp' });
    expect(screen.getByTestId('home-page')).toHaveAttribute('data-view-mode', 'split');

    // Selecting a verified real restaurant starts `opening` transition & temporarily hides Bottom Sheet
    await user.click(screen.getByTestId('restaurant-card-ccu-dachi-chiviens'));
    const previewContainer = screen.getByTestId('mobile-quick-preview-container');
    expect(previewContainer).toHaveAttribute('data-preview-phase', 'opening');
    expect(screen.getByTestId('quick-preview-card')).toHaveTextContent('食凡');
    expect(screen.getByTestId('quick-preview-card')).not.toHaveTextContent('（起點店）');
    expect(sheet).toHaveAttribute('data-sheet-hidden', 'true');
    expect(sheet).toHaveAttribute('aria-hidden', 'true');
    expect(sheet.className).toContain('pointer-events-none');
    expect(handle).toHaveAttribute('tabindex', '-1');
    // Underlying viewMode stays 'split' (not permanently mutated)
    expect(screen.getByTestId('home-page')).toHaveAttribute('data-view-mode', 'split');

    // Closing QuickPreview keeps the card mounted in `closing` phase while sliding down & restoring sheet
    await user.click(screen.getByTestId('quick-preview-close'));
    expect(screen.getByTestId('mobile-quick-preview-container')).toHaveAttribute(
      'data-preview-phase',
      'closing',
    );
    expect(screen.getByTestId('quick-preview-card')).toBeInTheDocument();
    expect(sheet).toHaveAttribute('data-sheet-hidden', 'false');
    expect(sheet).toHaveAttribute('aria-hidden', 'false');
    expect(sheet).toHaveAttribute('data-sheet-mode', 'split');
    expect(handle).toHaveAttribute('tabindex', '0');

    // Once Bottom Sheet restore transform transition ends, QuickPreview cleanly unmounts (`closed`)
    dispatchTransformTransitionEnd(sheet);
    expect(screen.queryByTestId('quick-preview-card')).not.toBeInTheDocument();
  });

  it('restores exact pre-selection Bottom Sheet mode (map / split / list) and scrollTop after closing QuickPreview and handles rapid mid-animation interruptions', async () => {
    const user = userEvent.setup();

    render(
      <MemoryRouter>
        <HomePage theme="light" />
      </MemoryRouter>,
    );

    await screen.findByTestId('map-fallback-overlay');
    const sheet = screen.getByTestId('mobile-bottom-sheet');
    const handle = screen.getByTestId('sheet-drag-handle');
    const listPane = screen.getByTestId('list-pane');

    // 1. From `list` mode with scrolled scrollTop=240 -> select -> interrupt close mid-flight -> close -> restores `list` & scrollTop=240
    fireEvent.keyDown(handle, { key: 'ArrowUp' });
    expect(sheet).toHaveAttribute('data-sheet-mode', 'list');
    listPane.scrollTop = 240;
    fireEvent.scroll(listPane);

    await user.click(screen.getByTestId('restaurant-card-ccu-zhongchi-abao'));
    expect(sheet).toHaveAttribute('data-sheet-hidden', 'true');
    expect(screen.getByTestId('quick-preview-card')).toHaveTextContent('A-bao 阿寶早午餐');

    // Close mid-opening -> enters `closing` (sheet restores to `list` & scrollTop=240)
    await user.click(screen.getByTestId('quick-preview-close'));
    expect(screen.getByTestId('mobile-quick-preview-container')).toHaveAttribute(
      'data-preview-phase',
      'closing',
    );
    expect(sheet).toHaveAttribute('data-sheet-hidden', 'false');
    expect(sheet).toHaveAttribute('data-sheet-mode', 'list');
    expect(listPane.scrollTop).toBe(240);

    // Re-select another restaurant WHILE STILL `closing` -> reverses seamlessly to `opening` without unmounting!
    await user.click(screen.getByTestId('restaurant-card-ccu-dachi-8way'));
    expect(sheet).toHaveAttribute('data-sheet-hidden', 'true');
    expect(screen.getByTestId('mobile-quick-preview-container')).toHaveAttribute(
      'data-preview-phase',
      'opening',
    );
    expect(screen.getByTestId('quick-preview-card')).toHaveTextContent('八方雲集');

    // Close and finish transitionend -> cleanly unmounts and preserves `list` & scrollTop=240
    await user.click(screen.getByTestId('quick-preview-close'));
    dispatchTransformTransitionEnd(sheet);
    expect(screen.queryByTestId('quick-preview-card')).not.toBeInTheDocument();
    expect(sheet).toHaveAttribute('data-sheet-hidden', 'false');
    expect(sheet).toHaveAttribute('data-sheet-mode', 'list');
    expect(listPane.scrollTop).toBe(240);

    // 2. From `map` mode -> close preview must restore `map` (never reset to default `split`)
    fireEvent.keyDown(handle, { key: 'ArrowDown' });
    fireEvent.keyDown(handle, { key: 'ArrowDown' });
    expect(sheet).toHaveAttribute('data-sheet-mode', 'map');
    // Simulate map-origin restaurant click while sheet is in map mode
    fireEvent.click(screen.getByTestId('restaurant-card-ccu-dachi-chiviens'));
    expect(sheet).toHaveAttribute('data-sheet-hidden', 'true');
    await user.click(screen.getByTestId('quick-preview-close'));
    dispatchTransformTransitionEnd(sheet);
    expect(screen.queryByTestId('quick-preview-card')).not.toBeInTheDocument();
    expect(sheet).toHaveAttribute('data-sheet-hidden', 'false');
    expect(sheet).toHaveAttribute('data-sheet-mode', 'map');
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

  it('preserves pre-selection sheet mode, scrollTop, and hidden non-overlapping state across DetailPage navigation and return', async () => {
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

    // Expand to `list` mode, scroll down to 180px, then select A-bao -> sheet temporarily hides
    fireEvent.keyDown(screen.getByTestId('sheet-drag-handle'), { key: 'ArrowUp' });
    expect(screen.getByTestId('home-page')).toHaveAttribute('data-view-mode', 'list');
    const listPaneBefore = screen.getByTestId('list-pane');
    listPaneBefore.scrollTop = 180;
    fireEvent.scroll(listPaneBefore);

    await user.click(screen.getByTestId('restaurant-card-ccu-zhongchi-abao'));
    expect(screen.getByTestId('quick-preview-card')).toHaveTextContent('A-bao 阿寶早午餐');
    expect(screen.getByTestId('quick-preview-card')).not.toHaveTextContent('（民雄中正大學店）');
    expect(screen.getByTestId('mobile-bottom-sheet')).toHaveAttribute('data-sheet-hidden', 'true');

    // Navigate to detail page -> DetailPage MUST display full official name including branch!
    await user.click(screen.getByTestId('quick-preview-detail-link'));
    expect(screen.getByTestId('restaurant-detail-page')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'A-bao 阿寶早午餐（民雄中正大學店）',
    );

    // Return to HomePage -> QuickPreview starts settled `open` (zero re-animation!) & sheet stays cleanly hidden
    await user.click(screen.getByTestId('detail-back-link'));
    expect(screen.getByTestId('home-page')).toHaveAttribute('data-view-mode', 'list');
    expect(screen.getByTestId('mobile-quick-preview-container')).toHaveAttribute(
      'data-preview-phase',
      'open',
    );
    expect(screen.getByTestId('quick-preview-card')).toHaveTextContent('A-bao 阿寶早午餐');
    expect(screen.getByTestId('mobile-bottom-sheet')).toHaveAttribute('data-sheet-hidden', 'true');

    // Closing QuickPreview after returning restores `list` mode AND exact scrollTop=180!
    await user.click(screen.getByTestId('quick-preview-close'));
    const restoredSheet = screen.getByTestId('mobile-bottom-sheet');
    expect(restoredSheet).toHaveAttribute('data-sheet-hidden', 'false');
    expect(restoredSheet).toHaveAttribute('data-sheet-mode', 'list');
    expect(screen.getByTestId('list-pane').scrollTop).toBe(180);
    dispatchTransformTransitionEnd(restoredSheet);
    expect(screen.queryByTestId('quick-preview-card')).not.toBeInTheDocument();
  });

  it('allows direct navigation to DetailPage from list card detail link without forcing QuickPreview', async () => {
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
    await user.click(screen.getByTestId('restaurant-card-detail-ccu-dachi-chiviens'));
    expect(screen.getByTestId('restaurant-detail-page')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('食凡（起點店）');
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
