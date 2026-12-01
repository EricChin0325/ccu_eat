import { useMemo } from 'react';
import { Link, useParams } from 'react-router';
import { ArrowLeft, Clock, MapPin, Navigation, Phone, ShieldAlert, Users } from 'lucide-react';
import { Badge } from '@/shared/components/ui/badge';
import { Card } from '@/shared/components/ui/card';
import {
  formatPriceRange,
  getRestaurantBySlug,
  loadPrototypeRestaurants,
} from '@/features/restaurants/data/restaurantRepository';
import { CAMPUS_ZONE_LABELS } from '@/features/restaurants/data/schema';

export function RestaurantDetailPage() {
  const { slug } = useParams();
  const dataset = useMemo(() => loadPrototypeRestaurants(), []);
  const restaurant = useMemo(
    () => getRestaurantBySlug(dataset.restaurants, slug),
    [dataset.restaurants, slug],
  );

  if (!restaurant) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center bg-canvas px-4 text-center text-ink">
        <Card className="max-w-md p-6">
          <h1 className="text-lg font-semibold">找不到這間餐廳</h1>
          <p className="mt-2 text-sm text-ink-secondary">
            連結可能已過期，或該筆測試餐廳資料尚未建立。
          </p>
          <Link
            to="/"
            className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-brand px-4 py-2 text-sm font-medium text-brand-fg hover:bg-brand-hover"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>返回首頁地圖</span>
          </Link>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-canvas text-ink pb-safe" data-testid="restaurant-detail-page">
      <header className="glass-surface pt-safe sticky top-0 z-20 border-b border-line-subtle">
        <div className="mx-auto flex h-14 max-w-3xl items-center justify-between px-4">
          <Link
            to="/"
            data-testid="detail-back-link"
            className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium text-ink-secondary transition-colors hover:bg-subtle hover:text-ink"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>返回探索</span>
          </Link>
          {restaurant.isMockData && <Badge variant="warning">測試資料（非真實店家）</Badge>}
        </div>
      </header>

      <main className="mx-auto flex max-w-3xl flex-col gap-4 px-4 py-6">
        {restaurant.isMockData && (
          <div
            role="note"
            className="flex items-start gap-2.5 rounded-[var(--radius-lg)] border border-line bg-warning-bg p-3.5 text-xs text-warning"
          >
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-semibold">技術可行性驗證用模擬資料</p>
              <p className="mt-0.5 opacity-90">
                本頁面用於驗證 SPA 獨立路由與欄位呈現（含缺漏未知值容錯），非真實營業餐廳。
              </p>
            </div>
          </div>
        )}

        <Card className="p-5">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="neutral">{CAMPUS_ZONE_LABELS[restaurant.zone]}</Badge>
            <Badge variant="outline">{formatPriceRange(restaurant.typicalMealPrice)}</Badge>
            {restaurant.cuisineTypes.map((cuisine) => (
              <Badge key={cuisine} variant="neutral">
                {cuisine}
              </Badge>
            ))}
          </div>

          <h1 className="mt-3 text-2xl font-bold tracking-tight text-ink">{restaurant.name}</h1>

          <dl className="mt-4 grid grid-cols-1 gap-3 border-t border-line-subtle pt-4 text-sm sm:grid-cols-2">
            <div className="flex items-start gap-2">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-ink-muted" />
              <div>
                <dt className="text-xs text-ink-muted">位置</dt>
                <dd className="text-ink">{restaurant.address ?? '待查證'}</dd>
              </div>
            </div>
            <div className="flex items-start gap-2">
              <Clock className="mt-0.5 h-4 w-4 shrink-0 text-ink-muted" />
              <div>
                <dt className="text-xs text-ink-muted">營業時間</dt>
                <dd className="text-ink">{restaurant.hoursSummary ?? '待查證'}</dd>
              </div>
            </div>
            <div className="flex items-start gap-2">
              <Navigation className="mt-0.5 h-4 w-4 shrink-0 text-ink-muted" />
              <div>
                <dt className="text-xs text-ink-muted">交通方式與時間</dt>
                <dd className="text-ink">{restaurant.travelSummary ?? '待查證'}</dd>
              </div>
            </div>
            <div className="flex items-start gap-2">
              <Phone className="mt-0.5 h-4 w-4 shrink-0 text-ink-muted" />
              <div>
                <dt className="text-xs text-ink-muted">聯絡電話</dt>
                <dd className="text-ink">{restaurant.contact.phone ?? '未提供／待查證'}</dd>
              </div>
            </div>
            <div className="flex items-start gap-2">
              <Users className="mt-0.5 h-4 w-4 shrink-0 text-ink-muted" />
              <div>
                <dt className="text-xs text-ink-muted">多人聚餐</dt>
                <dd className="text-ink">
                  {restaurant.groupDiningSuitable === null ||
                  restaurant.groupDiningSuitable === undefined
                    ? '待查證'
                    : restaurant.groupDiningSuitable
                      ? '適合多人聚餐'
                      : '偏向個人／小桌用餐'}
                </dd>
              </div>
            </div>
          </dl>
        </Card>

        <Card className="p-5">
          <h2 className="text-sm font-semibold text-ink">招牌與推薦餐點</h2>
          {restaurant.signatureDishes.length > 0 ? (
            <div className="mt-2.5 flex flex-wrap gap-2">
              {restaurant.signatureDishes.map((dish) => (
                <Badge key={dish} variant="brand">
                  {dish}
                </Badge>
              ))}
            </div>
          ) : (
            <p className="mt-2 text-xs text-ink-muted">尚無已查證之推薦餐點資訊。</p>
          )}

          <div className="mt-5 border-t border-line-subtle pt-4 text-xs text-ink-muted">
            <p>資料來源：{restaurant.provenance.sourceLabel}</p>
            <p className="mt-1">
              最後查證日期：{restaurant.provenance.lastVerifiedAt ?? '尚未正式查證'}
            </p>
          </div>
        </Card>
      </main>
    </div>
  );
}
