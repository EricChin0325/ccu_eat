import { renderHook, act } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useSystemTheme } from './useSystemTheme';

describe('useSystemTheme', () => {
  it('follows prefers-color-scheme and updates when OS theme changes', () => {
    let listener: ((event: MediaQueryListEvent) => void) | null = null;
    const matchMediaMock = vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      addEventListener: (_event: string, cb: (event: MediaQueryListEvent) => void) => {
        listener = cb;
      },
      removeEventListener: vi.fn(),
    }));
    vi.stubGlobal('matchMedia', matchMediaMock);

    const { result } = renderHook(() => useSystemTheme());
    expect(result.current).toBe('light');
    expect(document.documentElement.dataset.theme).toBe('light');

    act(() => {
      listener?.({ matches: true } as MediaQueryListEvent);
    });

    expect(result.current).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');

    vi.unstubAllGlobals();
  });
});
