import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { HomePage } from './HomePage';

describe('HomePage (jsdom WebGL fallback, bottom sheet modes & state preservation)', () => {
  it('gracefully falls back when WebGL is unavailable while preserving selection across mobile bottom sheet modes', async () => {
    const user = userEvent.setup();

    render(
      <MemoryRouter>
        <HomePage theme="light" />
      </MemoryRouter>,
    );

    // jsdom has no WebGL context, so CampusMap safely falls back without crashing
    expect(screen.getByTestId('map-fallback-overlay')).toBeInTheDocument();
    expect(screen.getByTestId('mobile-bottom-sheet')).toHaveAttribute('data-sheet-mode', 'split');
    expect(screen.getByTestId('restaurant-list')).toBeInTheDocument();

    // Clicking a restaurant card opens QuickPreview and preserves selection across sheet transitions
    await user.click(screen.getByTestId('restaurant-card-mock-ccu-001'));
    expect(screen.getByTestId('quick-preview-card')).toHaveTextContent('[測試] 模擬快餐便當 A');

    const handle = screen.getByTestId('sheet-drag-handle');

    // Keyboard ArrowUp: split -> list
    fireEvent.keyDown(handle, { key: 'ArrowUp' });
    expect(screen.getByTestId('home-page')).toHaveAttribute('data-view-mode', 'list');
    expect(screen.getByTestId('quick-preview-card')).toHaveTextContent('[測試] 模擬快餐便當 A');

    // Keyboard ArrowDown twice: list -> split -> map
    fireEvent.keyDown(handle, { key: 'ArrowDown' });
    expect(screen.getByTestId('home-page')).toHaveAttribute('data-view-mode', 'split');
    fireEvent.keyDown(handle, { key: 'ArrowDown' });
    expect(screen.getByTestId('home-page')).toHaveAttribute('data-view-mode', 'map');
    expect(screen.getByTestId('quick-preview-card')).toHaveTextContent('[測試] 模擬快餐便當 A');

    // ArrowUp: map -> split keeps selection highlighted
    fireEvent.keyDown(handle, { key: 'ArrowUp' });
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

  it('omits list-pane-header in mobile split mode and shows it when expanded to list mode', () => {
    render(
      <MemoryRouter>
        <HomePage theme="light" />
      </MemoryRouter>,
    );

    // Default jsdom matchMedia returns matches: false (< 1024px mobile viewport)
    expect(screen.queryByTestId('list-pane-header')).not.toBeInTheDocument();

    fireEvent.keyDown(screen.getByTestId('sheet-drag-handle'), { key: 'ArrowUp' });
    expect(screen.getByTestId('list-pane-header')).toBeInTheDocument();
  });
});
