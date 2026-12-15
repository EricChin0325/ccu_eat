import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import {
  AlertTriangle,
  ArrowLeft,
  Bike,
  CheckCircle2,
  ExternalLink,
  Footprints,
  Globe,
  MapPin,
  Navigation,
  Phone,
  RefreshCw,
  Route,
  ShieldAlert,
  ShoppingBag,
  Tag,
  Users,
  Wallet,
} from 'lucide-react';
import { Badge } from '@/shared/components/ui/badge';
import { Card } from '@/shared/components/ui/card';
import {
  formatDistanceLabel,
  formatDurationLabel,
  TRAVEL_MODE_LABELS,
} from '@/features/routing/formatters';
import { routingClient } from '@/features/routing/routingClient';
import {
  retryRoadGraph,
  syncRoutingTargets,
  useTravelSession,
} from '@/features/routing/travelSessionStore';
import {
  formatPriceRange,
  getEffectiveMealRange,
  getRestaurantBySlug,
  getRestaurantCuisineLabels,
  loadProductionRestaurants,
} from '@/features/restaurants/data/restaurantRepository';
import {
  CAMPUS_ZONE_LABELS,
  OPERATING_STATUS_LABELS,
  PRICE_SOURCE_LABELS,
  VERIFICATION_STATUS_LABELS,
  type Restaurant,
  type RestaurantPhoto,
  type TransportModeNote,
} from '@/features/restaurants/data/schema';
import { getFlavorLabel, getOccasionLabel } from '@/features/restaurants/data/tagDictionary';
import { evaluateDataFreshness } from '@/features/restaurants/domain/freshness';
import {
  buildGoogleMapsDirectionsUrl,
  buildGoogleMapsPlaceUrl,
} from '@/features/restaurants/domain/googleMapsLinks';
import {
  evaluateOpeningStatus,
  getOpeningBadgeVariant,
} from '@/features/restaurants/domain/openingHours';
import { MenuPhotoLightbox } from '@/features/restaurants/components/detail/MenuPhotoLightbox';
import { MenuSection } from '@/features/restaurants/components/detail/MenuSection';
import { OpeningHoursSection } from '@/features/restaurants/components/detail/OpeningHoursSection';
import { SafeRestaurantImage } from '@/features/restaurants/components/detail/SafeRestaurantImage';

interface RestaurantDetailPageProps {
  /** Optional override used exclusively by unit tests to exercise photo/stale edge cases */
  restaurantOverride?: Restaurant;
  now?: Date;
}

const TRANSPORT_ACCESSIBILITY_LABELS: Record<TransportModeNote['accessibility'], string> = {
  convenient: '便利',
  moderate: '普通',
  inconvenient: '較不便',
  unknown: '待實地補完',
};

function getGroupDiningText(restaurant: Restaurant): string {
  const status = restaurant.groupDining?.status;
  if (status === 'suitable') return restaurant.groupDining?.hint ?? '適合多人聚餐';
  if (status === 'limited') return restaurant.groupDining?.hint ?? '小團體尚可（座位有限）';
  if (status === 'unsuitable') return restaurant.groupDining?.hint ?? '偏向個人／小桌用餐';
  if (restaurant.groupDiningSuitable === true) return '適合多人聚餐';
  if (restaurant.groupDiningSuitable === false) return '偏向個人／小桌用餐';
  return '待實地確認座位配置';
}

export function RestaurantDetailPage({ restaurantOverride, now }: RestaurantDetailPageProps) {
  const { slug } = useParams();
  const [activePhoto, setActivePhoto] = useState<RestaurantPhoto | null>(null);
  const [includeOriginInMaps, setIncludeOriginInMaps] = useState(false);

  const dataset = useMemo(() => loadProductionRestaurants(), []);
  const restaurant = useMemo(
    () => restaurantOverride ?? getRestaurantBySlug(dataset.restaurants, slug),
    [dataset.restaurants, restaurantOverride, slug],
  );
  const travelSession = useTravelSession();

  useEffect(() => {
    if (!restaurant) return undefined;
    const targets =
      restaurantOverride && !dataset.restaurants.some((r) => r.id === restaurantOverride.id)
        ? [...dataset.restaurants, restaurantOverride]
        : dataset.restaurants;
    if (routingClient.hasCachedGraph()) {
      syncRoutingTargets(targets);
      return undefined;
    }
    // Cold detail-route loads settle briefly before initiating Worker/JSON fetches so rapid
    // back/reload navigations in WebKit do not abort in-flight subresources with false CORS errors.
    const timerId = window.setTimeout(() => {
      syncRoutingTargets(targets);
    }, 600);
    return () => window.clearTimeout(timerId);
  }, [dataset.restaurants, restaurant, restaurantOverride]);

  const evaluationTime = useMemo(() => now ?? new Date(), [now]);

  if (!restaurant) {
    return (
      <div
        className="flex min-h-dvh flex-col items-center justify-center bg-canvas px-4 text-center text-ink"
        data-testid="restaurant-not-found"
      >
        <Card className="max-w-md p-6">
          <h1 className="text-lg font-semibold">找不到這間餐廳</h1>
          <p className="mt-2 text-sm text-ink-secondary">
            網址可能已變更，或這間餐廳尚未收錄至中正吃什麼的已查證清單。
          </p>
          <Link
            to="/"
            data-testid="not-found-home-link"
            className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-brand px-4 py-2 text-sm font-medium text-brand-fg transition-colors hover:bg-brand-hover"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>返回首頁地圖</span>
          </Link>
        </Card>
      </div>
    );
  }

  const zoneLabel = CAMPUS_ZONE_LABELS[restaurant.zone];
  const cuisineLabels = getRestaurantCuisineLabels(restaurant);
  const flavorLabels = (restaurant.tags?.flavors ?? []).map(getFlavorLabel);
  const occasionLabels = (restaurant.tags?.occasions ?? []).map(getOccasionLabel);
  const mealRange = getEffectiveMealRange(restaurant);

  const openingEvaluation = evaluateOpeningStatus(
    {
      operatingStatus: restaurant.operatingStatus,
      openingHours: restaurant.openingHours,
    },
    evaluationTime,
  );

  const freshnessReport = evaluateDataFreshness(restaurant, { now: evaluationTime });

  const isTravelUpdating =
    travelSession.isCalculating ||
    travelSession.estimatesConditionKey !== travelSession.conditionKey;
  const travelEstimate = isTravelUpdating ? undefined : travelSession.estimatesById[restaurant.id];
  const googleMapsPlace = buildGoogleMapsPlaceUrl(restaurant);
  const googleMapsTravelMode =
    travelSession.travelMode === 'walking'
      ? 'walking'
      : travelSession.travelMode === 'ebike'
        ? 'bicycling'
        : 'two-wheeler';
  const googleMapsDirections = buildGoogleMapsDirectionsUrl(restaurant, {
    explicitOrigin: includeOriginInMaps ? travelSession.origin.coordinates : undefined,
    travelMode: includeOriginInMaps ? googleMapsTravelMode : undefined,
  });
  const hasAnyTransportNote = Boolean(
    restaurant.transport?.walk?.note ||
    restaurant.transport?.ebike?.note ||
    restaurant.transport?.scooter?.note ||
    (restaurant.transport?.walk && restaurant.transport.walk.accessibility !== 'unknown') ||
    (restaurant.transport?.ebike && restaurant.transport.ebike.accessibility !== 'unknown') ||
    (restaurant.transport?.scooter && restaurant.transport.scooter.accessibility !== 'unknown'),
  );

  const verificationStatus = restaurant.provenance.verificationStatus ?? 'unverified';
  const verificationBadgeVariant =
    verificationStatus === 'field_verified'
      ? 'success'
      : verificationStatus === 'web_verified'
        ? 'neutral'
        : 'warning';

  const hasValidContactLinks = Boolean(
    restaurant.contact.phone || restaurant.contact.officialUrl || restaurant.contact.orderingUrl,
  );

  return (
    <div className="pb-safe min-h-dvh bg-canvas text-ink" data-testid="restaurant-detail-page">
      {/* Section A1: Sticky Apple-style Top Bar */}
      <header className="glass-surface pt-safe sticky top-0 z-20 border-b border-line-subtle">
        <div className="mx-auto flex h-14 max-w-4xl items-center justify-between gap-2 px-4">
          <Link
            to="/"
            data-testid="detail-back-link"
            className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium text-ink-secondary transition-colors hover:bg-subtle hover:text-ink"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>返回探索</span>
          </Link>

          <div className="flex items-center gap-1.5">
            {restaurant.isMockData && <Badge variant="warning">測試資料</Badge>}
            <Badge variant={verificationBadgeVariant} data-testid="detail-verification-badge">
              {VERIFICATION_STATUS_LABELS[verificationStatus]}
            </Badge>
          </div>
        </div>
      </header>

      <main className="mx-auto flex max-w-4xl flex-col gap-4 px-4 py-5 sm:py-6">
        {/* Section A2: Licensed Photo Gallery (or clean compact hero without giant empty box) */}
        {restaurant.photos.length > 0 && (
          <section aria-label="餐廳照片" data-testid="detail-photo-gallery">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {restaurant.photos.map((photo) => (
                <button
                  key={photo.id}
                  type="button"
                  onClick={() => setActivePhoto(photo)}
                  className="cursor-pointer overflow-hidden rounded-[var(--radius-lg)] border border-line-subtle text-left focus:outline-none focus:ring-2 focus:ring-brand"
                >
                  <SafeRestaurantImage src={photo.url} alt={photo.alt} />
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Section B: Basic Info & Evaluated Status Hero Card */}
        <Card className="p-5 sm:p-6" data-testid="detail-hero-card">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant="neutral">{zoneLabel}</Badge>
            <Badge variant={getOpeningBadgeVariant(openingEvaluation.state)}>
              {openingEvaluation.badgeLabel}
            </Badge>
            {restaurant.operatingStatus !== 'open' && (
              <Badge variant="warning">{OPERATING_STATUS_LABELS[restaurant.operatingStatus]}</Badge>
            )}
            {cuisineLabels.map((label) => (
              <Badge key={label} variant="outline">
                {label}
              </Badge>
            ))}
          </div>

          <h1 className="mt-3 text-2xl font-bold tracking-tight text-ink sm:text-[28px]">
            {restaurant.name}
          </h1>

          {restaurant.aliases.length > 0 && (
            <p className="mt-1 text-xs text-ink-muted">別稱：{restaurant.aliases.join('、')}</p>
          )}

          <p className="mt-2.5 text-sm text-ink-secondary">{openingEvaluation.detailText}</p>

          {restaurant.photos.length === 0 && (
            <p className="mt-3 rounded-[var(--radius-md)] bg-subtle/70 px-3 py-2 text-[11px] text-ink-muted">
              目前尚無經授權或團隊自拍之店面照片（本服務不使用未授權網路圖片或 AI 生成食物照）。
            </p>
          )}
        </Card>

        {/* Responsive two-column desktop grid, clean single-column mobile stack */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Primary Column (Pricing, Menu, Weekly Hours) */}
          <div className="flex flex-col gap-4 lg:col-span-7">
            {/* Section C: Pricing Summary */}
            <Card className="p-5" data-testid="detail-pricing-card">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Wallet className="h-4 w-4 text-ink-muted" />
                  <h2 className="text-[15px] font-semibold text-ink">消費與價位</h2>
                </div>
                {restaurant.pricing?.typicalMealRange?.updatedAt && (
                  <span className="text-[11px] text-ink-muted">
                    價位確認：{restaurant.pricing.typicalMealRange.updatedAt}
                  </span>
                )}
              </div>

              {mealRange ? (
                <div className="mt-3 flex flex-col gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xl font-bold text-ink tabular-nums">
                      {formatPriceRange(mealRange)}
                    </span>
                    <Badge variant="success" data-testid="detail-price-source-badge">
                      {PRICE_SOURCE_LABELS[mealRange.priceSource]}
                    </Badge>
                    <span className="text-xs text-ink-muted">一般單人店內消費區間</span>
                  </div>
                  {restaurant.pricing?.minItemPrice && (
                    <p className="text-xs text-ink-secondary">
                      店內最低餐點價格：約 ${restaurant.pricing.minItemPrice} 起
                    </p>
                  )}
                  {mealRange.basis && (
                    <p className="text-xs text-ink-muted">評估依據：{mealRange.basis}</p>
                  )}
                  {restaurant.pricing?.priceNote && (
                    <p className="rounded-[var(--radius-md)] bg-subtle px-3 py-2 text-xs text-ink-secondary">
                      {restaurant.pricing.priceNote}
                    </p>
                  )}
                </div>
              ) : (
                <div className="mt-2.5 flex flex-col gap-1.5" data-testid="detail-price-unknown">
                  <p className="text-sm font-medium text-ink">店內價格待更新</p>
                  <p className="text-xs text-ink-muted">
                    本服務僅顯示經查證之店內實際消費價格，不採用外送平台價格，待團隊實地核對門市菜單後補上。
                  </p>
                </div>
              )}
            </Card>

            {/* Sections D & E: Signature Dishes + Structured Menu & Zoomable Menu Photos */}
            <MenuSection
              menu={restaurant.menu}
              signatureDishes={restaurant.signatureDishes}
              onOpenPhoto={setActivePhoto}
            />

            {/* Section F: Full Weekly Opening Hours */}
            <OpeningHoursSection
              openingHours={restaurant.openingHours}
              hoursSummary={restaurant.hoursSummary}
              evaluation={openingEvaluation}
              now={evaluationTime}
            />
          </div>

          {/* Secondary Column (Location & Transport, Contact, Traits, Provenance) */}
          <div className="flex flex-col gap-4 lg:col-span-5">
            {/* Section H: Location, 3-Mode Transport Notes & External Map Navigation */}
            <Card className="p-5" data-testid="detail-location-card">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <MapPin className="h-4 w-4 text-ink-muted" />
                  <h2 className="text-[15px] font-semibold text-ink">位置與交通資訊</h2>
                </div>
                {restaurant.provenance.fieldSources?.address?.verificationStatus === 'conflict' && (
                  <Badge variant="warning" data-testid="detail-address-conflict-badge">
                    門牌待實地核對
                  </Badge>
                )}
              </div>

              <p className="mt-2.5 text-sm font-medium text-ink">
                {restaurant.address ?? '地址待查證'}
              </p>
              {restaurant.provenance.fieldSources?.address?.verificationStatus === 'conflict' &&
                restaurant.provenance.fieldSources.address.note && (
                  <p className="mt-1 text-xs text-warning">
                    {restaurant.provenance.fieldSources.address.note}
                  </p>
                )}
              <p className="mt-0.5 text-xs text-ink-muted">生活圈：{zoneLabel}</p>

              {isTravelUpdating ? (
                <div
                  data-testid="detail-travel-estimate"
                  data-calculating="true"
                  className="mt-3 rounded-[var(--radius-lg)] border border-line-subtle bg-subtle/60 p-3 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-ink">
                      <Route className="h-3.5 w-3.5 text-brand" />
                      <span>交通資訊計算中…</span>
                    </span>
                    <Badge variant="neutral">更新中</Badge>
                  </div>
                  <p className="mt-1.5 text-[11px] text-ink-secondary">
                    出發基準：
                    <strong className="font-semibold text-ink">{travelSession.origin.label}</strong>
                    {' · '}運具：{TRAVEL_MODE_LABELS[travelSession.travelMode]}
                  </p>
                </div>
              ) : (
                travelEstimate && (
                  <div
                    data-testid="detail-travel-estimate"
                    data-calculating="false"
                    className="mt-3 rounded-[var(--radius-lg)] border border-line-subtle bg-subtle/60 p-3 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-ink">
                        <Route className="h-3.5 w-3.5 text-brand" />
                        <span>
                          {travelEstimate.status === 'campus_walk_override' ||
                          travelEstimate.isCampusWalkOverride
                            ? '步行（校內禁行機車）'
                            : `${TRAVEL_MODE_LABELS[travelEstimate.mode]}估計`}
                          {' · '}
                          {travelEstimate.status === 'rough_estimate' ? '約 ' : ''}
                          {formatDistanceLabel(travelEstimate.distanceMeters)}（
                          {formatDurationLabel(travelEstimate.durationMinutes)}）
                        </span>
                      </span>
                      <Badge
                        variant={
                          travelEstimate.status === 'straight_line_only' ||
                          travelEstimate.status === 'rough_estimate' ||
                          travelEstimate.status === 'unreachable' ||
                          travelEstimate.status === 'prohibited' ||
                          travelEstimate.isAssumedParkingLot ||
                          travelEstimate.isPermitTierUnconfirmed
                            ? 'warning'
                            : 'neutral'
                        }
                      >
                        {travelEstimate.basisLabel}
                      </Badge>
                    </div>

                    <p className="mt-1.5 text-[11px] text-ink-secondary">
                      出發基準：
                      <strong className="font-semibold text-ink">
                        {travelSession.origin.label}
                      </strong>
                      {' · '}直線參考 {formatDistanceLabel(travelEstimate.straightLineMeters)}
                    </p>

                    {travelEstimate.detailNote && (
                      <p
                        data-testid="detail-travel-note"
                        className="mt-1.5 leading-relaxed text-[11px] text-ink-secondary"
                      >
                        {travelEstimate.detailNote}
                      </p>
                    )}

                    {travelEstimate.legs && (
                      <div
                        data-testid="detail-travel-legs"
                        className="mt-2 flex flex-wrap gap-1.5 text-[10.5px] text-ink-secondary"
                      >
                        <span className="rounded-md bg-elevated px-2 py-0.5 tabular-nums">
                          騎乘 {formatDistanceLabel(travelEstimate.legs.rideMeters)}（約{' '}
                          {Math.round(travelEstimate.legs.rideMinutes)} 分）
                        </span>
                        <span className="rounded-md bg-elevated px-2 py-0.5 tabular-nums">
                          步行轉乘 {formatDistanceLabel(travelEstimate.legs.walkMeters)}（約{' '}
                          {Math.round(travelEstimate.legs.walkMinutes)} 分）
                        </span>
                        <span className="rounded-md bg-elevated px-2 py-0.5 tabular-nums">
                          停取車緩衝 {Math.round(travelEstimate.legs.transferOverheadSeconds)} 秒
                        </span>
                      </div>
                    )}

                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                      <p
                        className="text-[10.5px] text-ink-muted"
                        data-testid="detail-travel-disclaimer"
                      >
                        {travelEstimate.status === 'rough_estimate' ||
                        travelEstimate.status === 'straight_line_only'
                          ? '目前未套用實際道路路網，僅依直線或曲折模型粗略推估，供行前參考。'
                          : '依本地靜態路網與基準均速模型推估，非即時交通路況，僅供行前參考。'}
                      </p>
                      {travelSession.graphStatus === 'failed' && (
                        <button
                          type="button"
                          onClick={retryRoadGraph}
                          data-testid="detail-retry-road-graph-btn"
                          className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border border-line bg-elevated px-2.5 py-0.5 text-[10.5px] font-medium text-ink transition-colors hover:bg-subtle"
                        >
                          <RefreshCw className="h-3 w-3" />
                          <span>重試載入路網</span>
                        </button>
                      )}
                    </div>
                  </div>
                )
              )}

              <div className="mt-3.5 flex flex-col gap-2">
                <label className="flex cursor-pointer items-start gap-2 rounded-[var(--radius-md)] border border-line-subtle bg-subtle/40 px-2.5 py-2 text-[11px] text-ink-secondary">
                  <input
                    type="checkbox"
                    checked={includeOriginInMaps}
                    onChange={(event) => setIncludeOriginInMaps(event.target.checked)}
                    data-testid="detail-include-origin-toggle"
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-[var(--brand-primary)]"
                  />
                  <span className="leading-relaxed">
                    帶入目前出發點（
                    <strong className="text-ink">{travelSession.origin.label}</strong>
                    ）開啟 Google Maps
                    導航（預設不傳送起點；外部導航路線不一定反映中正校內管制規定）
                  </span>
                </label>

                <a
                  href={googleMapsDirections.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="detail-directions-link"
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-full bg-brand px-4 py-2.5 text-xs font-semibold text-brand-fg transition-colors hover:bg-brand-hover"
                >
                  <Navigation className="h-3.5 w-3.5" />
                  <span>
                    {includeOriginInMaps
                      ? '帶入目前起點開啟 Google Maps 導航'
                      : googleMapsDirections.isCoordinateFallback
                        ? '以座標開啟 Google Maps 導航'
                        : '開始 Google Maps 導航'}
                  </span>
                  <ExternalLink className="h-3 w-3 opacity-85" />
                </a>

                <a
                  href={googleMapsPlace.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="detail-external-map-link"
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-full border border-line bg-canvas px-4 py-2 text-xs font-medium text-ink transition-colors hover:bg-subtle"
                >
                  <MapPin className="h-3.5 w-3.5 text-brand" />
                  <span>
                    {googleMapsPlace.isCoordinateFallback
                      ? '以座標查看 Google Maps 位置（商家頁待確認）'
                      : '在 Google Maps 查看商家'}
                  </span>
                  <ExternalLink className="h-3 w-3 text-ink-muted" />
                </a>

                {restaurant.contact.googleMapsVerificationStatus === 'needs_review' && (
                  <p className="text-[11px] text-warning" data-testid="detail-maps-review-note">
                    此店面 Google Maps 商家頁尚未完成實地核對，導航前建議確認店名與門牌。
                  </p>
                )}
              </div>

              <div className="mt-4 border-t border-line-subtle pt-3.5">
                <h3 className="text-xs font-semibold text-ink-muted">校園往返交通備註</h3>
                {hasAnyTransportNote ? (
                  <dl className="mt-2.5 flex flex-col gap-2 text-xs">
                    {[
                      {
                        key: 'walk',
                        label: '步行',
                        icon: Footprints,
                        data: restaurant.transport?.walk,
                      },
                      {
                        key: 'ebike',
                        label: '電動腳踏車',
                        icon: Bike,
                        data: restaurant.transport?.ebike,
                      },
                      {
                        key: 'scooter',
                        label: '機車',
                        icon: Bike,
                        data: restaurant.transport?.scooter,
                      },
                    ].map(({ key, label, icon: Icon, data }) => (
                      <div
                        key={key}
                        className="flex items-start gap-2 rounded-[var(--radius-md)] bg-subtle/60 px-3 py-2"
                      >
                        <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-muted" />
                        <div className="min-w-0 flex-1">
                          <dt className="font-medium text-ink">
                            {label}
                            {data && (
                              <span className="ml-1.5 font-normal text-ink-muted">
                                （{TRANSPORT_ACCESSIBILITY_LABELS[data.accessibility]}）
                              </span>
                            )}
                          </dt>
                          <dd className="mt-0.5 text-ink-secondary">
                            {data?.note ?? '尚無額外交通備註'}
                          </dd>
                        </div>
                      </div>
                    ))}
                  </dl>
                ) : (
                  <p className="mt-2 text-xs text-ink-muted">
                    步行、電動腳踏車與機車停車備註待實地補完（不推估未驗證之分鐘數或距離）。
                  </p>
                )}
              </div>
            </Card>

            {/* Section I: Contact & Official Links (strictly omit invalid/empty buttons) */}
            <Card className="p-5" data-testid="detail-contact-card">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Phone className="h-4 w-4 text-ink-muted" />
                  <h2 className="text-[15px] font-semibold text-ink">聯絡與點餐資訊</h2>
                </div>
                {restaurant.provenance.fieldSources?.contact?.verificationStatus === 'conflict' && (
                  <Badge variant="warning" data-testid="detail-contact-conflict-badge">
                    電話接聽待確認
                  </Badge>
                )}
              </div>

              {restaurant.provenance.fieldSources?.contact?.verificationStatus === 'conflict' &&
                restaurant.provenance.fieldSources.contact.note && (
                  <p className="mt-2 text-xs text-warning">
                    {restaurant.provenance.fieldSources.contact.note}
                  </p>
                )}

              {hasValidContactLinks ? (
                <div className="mt-3 flex flex-col gap-2">
                  {restaurant.contact.phone && (
                    <a
                      href={`tel:${restaurant.contact.phone.replace(/[^0-9+]/g, '')}`}
                      data-testid="detail-phone-link"
                      className="flex items-center justify-between rounded-[var(--radius-md)] border border-line-subtle bg-canvas px-3.5 py-2.5 text-sm font-medium text-ink transition-colors hover:bg-subtle"
                    >
                      <span className="inline-flex items-center gap-2">
                        <Phone className="h-4 w-4 text-brand" />
                        <span className="tabular-nums">{restaurant.contact.phone}</span>
                      </span>
                      <span className="text-xs text-ink-muted">撥打電話</span>
                    </a>
                  )}
                  {restaurant.contact.orderingUrl && (
                    <a
                      href={restaurant.contact.orderingUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-testid="detail-ordering-link"
                      className="flex items-center justify-between rounded-[var(--radius-md)] border border-line-subtle bg-canvas px-3.5 py-2.5 text-sm font-medium text-ink transition-colors hover:bg-subtle"
                    >
                      <span className="inline-flex items-center gap-2">
                        <ShoppingBag className="h-4 w-4 text-brand" />
                        <span>線上點餐／門市菜單</span>
                      </span>
                      <ExternalLink className="h-3.5 w-3.5 text-ink-muted" />
                    </a>
                  )}
                  {restaurant.contact.officialUrl && (
                    <a
                      href={restaurant.contact.officialUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-testid="detail-official-link"
                      className="flex items-center justify-between rounded-[var(--radius-md)] border border-line-subtle bg-canvas px-3.5 py-2.5 text-sm font-medium text-ink transition-colors hover:bg-subtle"
                    >
                      <span className="inline-flex items-center gap-2">
                        <Globe className="h-4 w-4 text-ink-muted" />
                        <span>官方資訊頁</span>
                      </span>
                      <ExternalLink className="h-3.5 w-3.5 text-ink-muted" />
                    </a>
                  )}
                </div>
              ) : (
                <p className="mt-2.5 text-xs text-ink-muted" data-testid="detail-contact-empty">
                  尚無已查證之聯絡電話或線上點餐連結。
                </p>
              )}
            </Card>

            {/* Section G: Traits, Flavors, Occasions & Group Dining */}
            <Card className="p-5" data-testid="detail-traits-card">
              <div className="flex items-center gap-2">
                <Tag className="h-4 w-4 text-ink-muted" />
                <h2 className="text-[15px] font-semibold text-ink">餐點特色與適合情境</h2>
              </div>

              <div className="mt-3 flex flex-col gap-3 text-xs">
                {occasionLabels.length > 0 && (
                  <div>
                    <p className="text-ink-muted">常見用餐時段與情境</p>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {occasionLabels.map((label) => (
                        <Badge key={label} variant="neutral">
                          {label}
                        </Badge>
                      ))}
                    </div>
                  </div>
                )}

                {flavorLabels.length > 0 && (
                  <div>
                    <p className="text-ink-muted">風味與飲食特色</p>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {flavorLabels.map((label) => (
                        <Badge key={label} variant="outline">
                          {label}
                        </Badge>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex items-start gap-2 border-t border-line-subtle pt-3">
                  <Users className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-muted" />
                  <div>
                    <p className="text-ink-muted">多人聚餐適性</p>
                    <p className="mt-0.5 text-ink">{getGroupDiningText(restaurant)}</p>
                  </div>
                </div>
              </div>
            </Card>

            {/* Section J: Data Provenance, Conflict Notes & 90-day Freshness Reminder */}
            <Card className="p-5" data-testid="detail-provenance-card">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-ink-muted" />
                <h2 className="text-[15px] font-semibold text-ink">資料來源與查證紀錄</h2>
              </div>

              {freshnessReport.isStale && freshnessReport.summary && (
                <div
                  role="note"
                  data-testid="detail-staleness-warning"
                  className="mt-3 flex items-start gap-2 rounded-[var(--radius-md)] border border-line bg-warning-bg px-3 py-2 text-xs text-warning"
                >
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{freshnessReport.summary}</span>
                </div>
              )}

              {restaurant.provenance.conflictNotes.length > 0 && (
                <div
                  role="note"
                  data-testid="detail-conflict-notes"
                  className="mt-3 flex items-start gap-2 rounded-[var(--radius-md)] bg-subtle px-3 py-2 text-xs text-ink-secondary"
                >
                  <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" />
                  <div>
                    <p className="font-medium text-ink">待實地覆核細節</p>
                    <ul className="mt-1 list-disc space-y-0.5 pl-4">
                      {restaurant.provenance.conflictNotes.map((note) => (
                        <li key={note}>{note}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}

              <dl className="mt-3 space-y-1.5 text-xs">
                <div className="flex justify-between gap-2">
                  <dt className="text-ink-muted">查證狀態</dt>
                  <dd className="font-medium text-ink">
                    {VERIFICATION_STATUS_LABELS[verificationStatus]}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-ink-muted">最後查證日期</dt>
                  <dd className="tabular-nums text-ink">
                    {restaurant.provenance.lastVerifiedAt ?? '尚未正式查證'}
                  </dd>
                </div>
              </dl>

              {restaurant.provenance.sources.length > 0 ? (
                <div className="mt-3 border-t border-line-subtle pt-3">
                  <p className="text-[11px] font-medium text-ink-muted">參考來源</p>
                  <ul className="mt-1.5 space-y-1 text-xs text-ink-secondary">
                    {restaurant.provenance.sources.map((src, idx) => (
                      <li
                        key={`${src.label}-${idx}`}
                        className="flex items-start justify-between gap-2"
                      >
                        {src.url ? (
                          <a
                            href={src.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-brand hover:underline"
                          >
                            <span>{src.label}</span>
                            <ExternalLink className="h-3 w-3 shrink-0" />
                          </a>
                        ) : (
                          <span>{src.label}</span>
                        )}
                        {src.checkedAt && (
                          <span className="shrink-0 text-[11px] text-ink-muted tabular-nums">
                            {src.checkedAt}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                <p className="mt-2.5 text-xs text-ink-muted">
                  來源：{restaurant.provenance.sourceLabel}
                </p>
              )}
            </Card>
          </div>
        </div>
      </main>

      <MenuPhotoLightbox photo={activePhoto} onClose={() => setActivePhoto(null)} />
    </div>
  );
}
