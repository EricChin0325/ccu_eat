import { Navigate, Route, Routes } from 'react-router';
import { useSystemTheme } from '@/shared/hooks/useSystemTheme';
import { HomePage } from '@/pages/HomePage';
import { RestaurantDetailPage } from '@/pages/RestaurantDetailPage';

export function App() {
  const theme = useSystemTheme();

  return (
    <div data-app-theme={theme} className="min-h-dvh bg-canvas text-ink">
      <Routes>
        <Route path="/" element={<HomePage theme={theme} />} />
        <Route path="/restaurant/:slug" element={<RestaurantDetailPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </div>
  );
}
