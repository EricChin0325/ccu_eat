import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { HomePage } from './HomePage';

describe('HomePage (jsdom WebGL fallback & state preservation)', () => {
  it('gracefully falls back when WebGL is unavailable while keeping restaurant list fully usable', async () => {
    const user = userEvent.setup();

    render(
      <MemoryRouter>
        <HomePage theme="light" />
      </MemoryRouter>,
    );

    // jsdom has no WebGL context, so CampusMap must safely fall back without crashing
    expect(screen.getByTestId('map-fallback-overlay')).toBeInTheDocument();
    expect(screen.getByTestId('restaurant-list')).toBeInTheDocument();

    // Clicking a restaurant card opens QuickPreview and preserves selection across view modes
    await user.click(screen.getByTestId('restaurant-card-mock-ccu-001'));
    expect(screen.getByTestId('quick-preview-card')).toHaveTextContent('[測試] 模擬快餐便當 A');

    // Switch split -> list -> map -> split and confirm selection is preserved
    await user.click(screen.getByTestId('mode-btn-list'));
    expect(screen.getByTestId('home-page')).toHaveAttribute('data-view-mode', 'list');
    expect(screen.getByTestId('quick-preview-card')).toHaveTextContent('[測試] 模擬快餐便當 A');

    await user.click(screen.getByTestId('mode-btn-map'));
    expect(screen.getByTestId('home-page')).toHaveAttribute('data-view-mode', 'map');
    expect(screen.getByTestId('quick-preview-card')).toHaveTextContent('[測試] 模擬快餐便當 A');

    await user.click(screen.getByTestId('mode-btn-split'));
    expect(screen.getByTestId('restaurant-card-mock-ccu-001')).toHaveAttribute(
      'data-selected',
      'true',
    );
  });

  it('renders unknown/missing fields cleanly without fabricated values', async () => {
    const user = userEvent.setup();

    render(
      <MemoryRouter>
        <HomePage theme="dark" />
      </MemoryRouter>,
    );

    await user.click(screen.getByTestId('restaurant-card-mock-ccu-006'));
    const preview = screen.getByTestId('quick-preview-card');
    expect(preview).toHaveTextContent('價位待查證');
    expect(preview).toHaveTextContent('營業時間待查證');
    expect(preview).toHaveTextContent('地址待查證');
  });

  it('omits list-pane-header in mobile split mode to maximize map area, and shows it in fullscreen list mode', async () => {
    const user = userEvent.setup();

    render(
      <MemoryRouter>
        <HomePage theme="light" />
      </MemoryRouter>,
    );

    // Default jsdom matchMedia returns matches: false (< 1024px mobile viewport)
    expect(screen.queryByTestId('list-pane-header')).not.toBeInTheDocument();

    await user.click(screen.getByTestId('mode-btn-list'));
    expect(screen.getByTestId('list-pane-header')).toBeInTheDocument();
  });
});
