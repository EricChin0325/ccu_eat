import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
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
    // Wait for the real lazy chunk before checking the fallback DOM on a cold Vite cache.
    await act(async () => {
      await vi.dynamicImportSettled();
    });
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
    expect(preview).toHaveTextContent('$50–$120');
    expect(preview).not.toHaveTextContent('營業時間待查證');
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

  it('removes the standalone visual brand banner while keeping sr-only H1 and supports IME-safe text search + clear', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <MemoryRouter>
        <HomePage theme="light" />
      </MemoryRouter>,
    );

    await screen.findByTestId('map-fallback-overlay');

    // No standalone visual <header> brand banner on HomePage; H1 is screen-reader-only
    expect(container.querySelector('header')).toBeNull();
    const h1 = screen.getByRole('heading', { level: 1 });
    expect(h1.className).toContain('sr-only');
    expect(screen.getByTestId('home-page')).toHaveAttribute('data-filtered-count', '58');

    const input = screen.getByTestId('search-input');

    // During IME composition, intermediate phonetic text must NOT filter prematurely
    fireEvent.compositionStart(input);
    fireEvent.change(input, { target: { value: 'ㄚㄅㄠ' } });
    expect(screen.getByTestId('home-page')).toHaveAttribute('data-filtered-count', '58');

    // On compositionEnd, committed keyword filters cleanly
    fireEvent.compositionEnd(input, { target: { value: '阿寶' } });
    expect(screen.getByTestId('home-page')).toHaveAttribute('data-filtered-count', '1');
    expect(screen.getByTestId('restaurant-card-ccu-zhongchi-abao')).toBeInTheDocument();

    // Clear button restores all 58 restaurants
    await user.click(screen.getByTestId('search-clear-btn'));
    expect(screen.getByTestId('home-page')).toHaveAttribute('data-filtered-count', '58');

    // Verify strict 5-pill order (食物種類 → 預算 → 營業中 → 免費續 → 其他特色) and NO standalone home quick sort button
    const quickBar = screen.getByTestId('quick-filter-bar');
    const quickButtons = Array.from(quickBar.querySelectorAll('button')).map((btn) =>
      btn.getAttribute('data-testid'),
    );
    expect(quickButtons).toEqual([
      'quick-filter-cuisine',
      'quick-filter-budget',
      'quick-filter-open-now',
      'quick-filter-free-refill',
      'quick-filter-other-features',
    ]);
    expect(screen.queryByTestId('quick-filter-sort')).not.toBeInTheDocument();
    expect(screen.getByTestId('quick-filter-open-now')).toHaveTextContent('營業中');
    expect(screen.getByTestId('quick-filter-open-now')).not.toHaveTextContent('目前營業中');

    // Opening budget popover MUST NOT auto-apply a finite budget; slider only renders after click (50–300, step 10)
    expect(screen.queryByTestId('quick-budget-slider')).not.toBeInTheDocument();
    await user.click(screen.getByTestId('quick-filter-budget'));
    const quickSlider = screen.getByTestId('quick-budget-slider');
    expect(quickSlider).toHaveAttribute('min', '50');
    expect(quickSlider).toHaveAttribute('max', '300');
    expect(quickSlider).toHaveAttribute('step', '10');
    expect(quickSlider).toHaveAttribute('data-unlimited', 'true');
    expect(screen.getByTestId('home-page')).toHaveAttribute('data-filtered-count', '58');

    // Sliding to 160 applies immediately and updates button text to "$160 內"
    fireEvent.change(quickSlider, { target: { value: '160' } });
    expect(screen.getByTestId('quick-filter-budget')).toHaveTextContent('$160 內');
    expect(screen.getByTestId('home-page')).toHaveAttribute('data-filtered-count', '46');

    // Stepper +10 / -10 and quick tick jump ($250) work smoothly on 10-TWD grid
    await user.click(screen.getByTestId('quick-budget-inc-btn'));
    expect(screen.getByTestId('quick-filter-budget')).toHaveTextContent('$170 內');
    await user.click(screen.getByTestId('quick-budget-dec-btn'));
    expect(screen.getByTestId('quick-filter-budget')).toHaveTextContent('$160 內');
    await user.click(screen.getByTestId('quick-budget-tick-250'));
    expect(screen.getByTestId('quick-filter-budget')).toHaveTextContent('$250 內');

    // Clicking 不限預算 resets immediately back to 35
    await user.click(screen.getByTestId('quick-budget-unlimited-btn'));
    expect(screen.getByTestId('quick-filter-budget')).toHaveTextContent('預算');
    expect(screen.getByTestId('home-page')).toHaveAttribute('data-filtered-count', '58');

    // Verify 免費續 (4) & 其他特色 (5) popovers
    await user.click(screen.getByTestId('quick-filter-free-refill'));
    expect(screen.getByTestId('quick-refill-free_rice_refill')).toBeInTheDocument();
    expect(screen.getByTestId('quick-refill-free_noodle_refill')).toBeInTheDocument();
    expect(screen.getByTestId('quick-refill-free_soup_refill')).toBeInTheDocument();
    expect(screen.getByTestId('quick-refill-free_drink')).toBeInTheDocument();

    await user.click(screen.getByTestId('quick-filter-other-features'));
    expect(screen.getByTestId('quick-other-large_portion')).toBeInTheDocument();
    expect(screen.getByTestId('quick-other-vegetarian_friendly')).toBeInTheDocument();
    expect(screen.getByTestId('quick-other-off_peak')).toBeInTheDocument();
    expect(screen.getByTestId('quick-other-late_night')).toBeInTheDocument();
    expect(screen.getByTestId('quick-other-group_dining')).toBeInTheDocument();
    expect(screen.queryByTestId('quick-other-open_during_vacations')).not.toBeInTheDocument();
  });

  it('keeps FilterModal draft isolated until Apply (budget slider + unified feature groups), discards on Close, and clears selection if filtered out', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <HomePage theme="light" />
      </MemoryRouter>,
    );

    await screen.findByTestId('map-fallback-overlay');

    // Select 食凡 first
    await user.click(screen.getByTestId('restaurant-card-ccu-dachi-chiviens'));
    expect(screen.getByTestId('quick-preview-card')).toHaveTextContent('食凡');

    // Open Filter Modal -> verify consistent 免費續 (4) & 其他特色 (5) sections + budget slider
    await user.click(screen.getByTestId('open-filter-modal-btn'));
    const modal = screen.getByTestId('filter-modal');
    expect(modal).toBeInTheDocument();
    expect(
      screen.getByTestId('filter-section-free-refill').querySelectorAll('button'),
    ).toHaveLength(4);
    expect(
      screen.getByTestId('filter-section-other-features').querySelectorAll('button'),
    ).toHaveLength(5);

    // Adjust budget slider to $150 in draft -> live preview drops to 46, while HomePage still shows 58.
    const modalSlider = screen.getByTestId('filter-budget-slider');
    expect(modalSlider).toHaveAttribute('data-unlimited', 'true');
    fireEvent.change(modalSlider, { target: { value: '150' } });
    expect(screen.getByTestId('filter-budget-value-label')).toHaveTextContent('$150 元以內');
    expect(screen.getByTestId('filter-modal-apply-btn')).toHaveTextContent('套用篩選（46 間）');
    await user.click(screen.getByTestId('strict-budget'));
    expect(screen.getByTestId('filter-modal-apply-btn')).toHaveTextContent('套用篩選（34 間）');
    expect(screen.getByTestId('home-page')).toHaveAttribute('data-filtered-count', '58');

    // Clear All in draft only clears draft (preview back to 58, slider back to unlimited)
    await user.click(screen.getByTestId('filter-modal-clear-btn'));
    expect(screen.getByTestId('filter-modal-apply-btn')).toHaveTextContent('套用篩選（58 間）');
    expect(screen.getByTestId('filter-budget-value-label')).toHaveTextContent('不限預算');

    // Pick 早餐／早午餐 in draft, then cancel via Close button -> HomePage stays 58
    await user.click(screen.getByTestId('filter-cuisine-parent-breakfast'));
    await user.click(screen.getByTestId('filter-modal-close-btn'));
    dispatchTransformTransitionEnd(modal);
    expect(screen.queryByTestId('filter-modal')).not.toBeInTheDocument();
    expect(screen.getByTestId('home-page')).toHaveAttribute('data-filtered-count', '58');

    // Re-open, slide budget to $50 and Apply -> HomePage drops to 0, quick budget button syncs to "$50 內",
    // honest empty state appears, AND previously selected 食凡 preview cleanly closes!
    await user.click(screen.getByTestId('open-filter-modal-btn'));
    const reopenedModal = screen.getByTestId('filter-modal');
    fireEvent.change(screen.getByTestId('filter-budget-slider'), { target: { value: '50' } });
    await user.click(screen.getByTestId('filter-tag-feature-free_noodle_refill'));
    await user.click(screen.getByTestId('filter-modal-apply-btn'));
    dispatchTransformTransitionEnd(reopenedModal);

    expect(screen.getByTestId('home-page')).toHaveAttribute('data-filtered-count', '0');
    expect(screen.getByTestId('quick-filter-budget')).toHaveTextContent('$50 內');
    expect(screen.getByTestId('active-filter-badge')).toHaveTextContent('2');
    const emptyBox = screen.getByTestId('restaurant-list-empty');
    expect(emptyBox).toHaveAttribute('data-empty-reason', 'combined_filters_empty');
    expect(emptyBox).toHaveTextContent('目前條件組合');

    // Clicking relax button restores all 58 without manual reload
    await user.click(screen.getByTestId('empty-relax-action-btn'));
    expect(screen.getByTestId('home-page')).toHaveAttribute('data-filtered-count', '58');
    expect(screen.getByTestId('quick-filter-budget')).toHaveTextContent('預算');
  });

  it('preserves search query, quick filter cuisine selection, and FilterModal sort order across DetailPage navigation and return', async () => {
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

    // Apply quick cuisine filter (早餐／早午餐) + keyword "阿寶" + sort price_asc inside FilterModal
    await user.click(screen.getByTestId('quick-filter-cuisine'));
    await user.click(screen.getByTestId('quick-cuisine-parent-breakfast'));
    await user.type(screen.getByTestId('search-input'), '阿寶');
    await user.click(screen.getByTestId('open-filter-modal-btn'));
    const modal = screen.getByTestId('filter-modal');
    await user.click(screen.getByTestId('filter-sort-price_asc'));
    await user.click(screen.getByTestId('filter-modal-apply-btn'));
    dispatchTransformTransitionEnd(modal);

    expect(screen.getByTestId('home-page')).toHaveAttribute('data-filtered-count', '1');
    expect(screen.getByTestId('active-filter-badge')).toHaveTextContent('2');

    // Open DetailPage directly from filtered card
    await user.click(screen.getByTestId('restaurant-card-detail-ccu-zhongchi-abao'));
    expect(screen.getByTestId('restaurant-detail-page')).toBeInTheDocument();

    // Return to HomePage -> query, cuisine filter, sort order, and filtered count MUST all remain!
    await user.click(screen.getByTestId('detail-back-link'));
    expect(screen.getByTestId('home-page')).toHaveAttribute('data-filtered-count', '1');
    expect(screen.getByTestId('search-input')).toHaveValue('阿寶');
    expect(screen.getByTestId('active-filter-badge')).toHaveTextContent('2');

    // Reopen FilterModal -> sort selection `price_asc` is preserved!
    await user.click(screen.getByTestId('open-filter-modal-btn'));
    expect(screen.getByTestId('filter-sort-price_asc')).toHaveAttribute('aria-pressed', 'true');
  });

  it('flushes final dragged budget value cleanly even if popover closes mid-drag before pointerup', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <HomePage theme="light" />
      </MemoryRouter>,
    );

    await screen.findByTestId('map-fallback-overlay');

    await user.click(screen.getByTestId('quick-filter-budget'));
    const slider = screen.getByTestId('quick-budget-slider');

    // Simulate rapid drag followed immediately by Escape closing popover BEFORE pointerup
    fireEvent.pointerDown(slider);
    fireEvent.change(slider, { target: { value: '190' } });
    fireEvent.keyDown(document, { key: 'Escape' });

    expect(screen.queryByTestId('quick-filter-popover')).not.toBeInTheDocument();
    expect(screen.getByTestId('quick-filter-budget')).toHaveTextContent('$190 內');
    expect(screen.getByTestId('home-page')).toHaveAttribute('data-filtered-count', '47');
  });
});
