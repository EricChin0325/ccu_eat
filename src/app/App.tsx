import { Route, Routes } from 'react-router';
import { useSystemTheme } from '@/shared/hooks/useSystemTheme';

export function App() {
  const theme = useSystemTheme();

  return (
    <div data-app-theme={theme} className="min-h-dvh bg-canvas text-ink">
      <Routes>
        <Route
          path="/"
          element={
            <main className="mx-auto flex max-w-2xl flex-col gap-3 p-6">
              <h1 className="text-2xl font-semibold tracking-tight">中正吃什麼？｜CCU Eats</h1>
              <p className="text-sm text-ink-secondary">專案基礎骨架已完成初始化。</p>
            </main>
          }
        />
      </Routes>
    </div>
  );
}
