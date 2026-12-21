import { Navigate, Route, Routes } from 'react-router';
import { useSystemTheme } from '@/shared/hooks/useSystemTheme';
import { LocaleProvider, useSystemLanguage } from '@/shared/i18n/language';
import { usePreferences } from '@/features/preferences/preferencesStore';
import { HomePage } from '@/pages/HomePage';
import { RestaurantDetailPage } from '@/pages/RestaurantDetailPage';

export function App() {
  const preferences = usePreferences();
  const theme = useSystemTheme(preferences.themeOverride);
  const locale = useSystemLanguage(preferences.languageOverride);

  return (
    <LocaleProvider locale={locale}>
      <div data-app-theme={theme} data-app-locale={locale} className="min-h-dvh bg-canvas text-ink">
        <Routes>
          <Route path="/" element={<HomePage theme={theme} />} />
          <Route path="/restaurant/:slug" element={<RestaurantDetailPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </div>
    </LocaleProvider>
  );
}
