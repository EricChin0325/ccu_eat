import { getHomeViewSnapshot } from '@/features/map/homeViewState';
import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import {
  AlertTriangle,
  ArrowLeft,
  Bike,
  CheckCircle2,
  ChevronDown,
  ExternalLink,
  Footprints,
  Globe,
  Heart,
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
import { cn } from '@/shared/lib/cn';
import { toggleFavoriteRestaurant, usePreferences } from '@/features/preferences/preferencesStore';
import {
  formatDistanceLabel,
  formatDurationLabel,
  TRAVEL_MODE_LABELS,
} from '@/features/routing/formatters';
import { routingClient } from '@/features/routing/routingClient';
import {
  applyInitialPreferenceDefaults,
  retryRoadGraph,
  syncRoutingTargets,
  useTravelSession,
} from '@/features/routing/travelSessionStore';
import {
  formatRestaurantPrice,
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
import {
  getFlavorLabel,
  getOccasionLabel,
  getFeatureLabel,
} from '@/features/restaurants/data/tagDictionary';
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
  unknown: '待補完',
};

function getGroupDiningText(restaurant: Restaurant): string | null {
  const status = restaurant.groupDining?.status;
  if (status === 'suitable') return restaurant.groupDining?.hint ?? '適合多人聚餐';
  if (status === 'limited') return restaurant.groupDining?.hint ?? '小團體尚可（座位有限）';
  if (status === 'unsuitable') return restaurant.groupDining?.hint ?? '偏向個人／小桌用餐';
  if (restaurant.groupDiningSuitable === true) return '適合多人聚餐';
  if (restaurant.groupDiningSuitable === false) return '偏向個人／小桌用餐';
  return null;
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
  const preferences = usePreferences();
  const travelSession = useTravelSession();

  useEffect(() => {
    applyInitialPreferenceDefaults({
      preferredTravelMode: preferences.preferredTravelMode,
      preferredScooterParkingId: preferences.preferredScooterParkingId,
      preferredDefaultLandmarkId: preferences.preferredDefaultLandmarkId,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once on cold detail mount
  }, []);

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

  const isFavorited = preferences.favorites.includes(restaurant.id);
  const zoneLabel = CAMPUS_ZONE_LABELS[restaurant.zone];
  const cuisineLabels = getRestaurantCuisineLabels(restaurant);
  const flavorLabels = (restaurant.tags?.flavors ?? []).map(getFlavorLabel);
  const featureLabels = (restaurant.tags?.features ?? []).map(getFeatureLabel);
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

  const groupDiningText = getGroupDiningText(restaurant);
  const hasAnyTraits =
    featureLabels.length > 0 ||
    occasionLabels.length > 0 ||
    flavorLabels.length > 0 ||
    Boolean(groupDiningText);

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

          <div className="flex items-center gap-2">
            {restaurant.isMockData && <Badge variant="warning">測試資料</Badge>}
            <button
              type="button"
              onClick={() => toggleFavoriteRestaurant(restaurant.id)}
              aria-pressed={isFavorited}
              aria-label={isFavorited ? `取消收藏 ${restaurant.name}` : `收藏 ${restaurant.name}`}
              data-testid="detail-favorite-btn"
              className={cn(
                'inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors',
                isFavorited
                  ? 'border-brand/40 bg-brand-soft text-brand'
                  : 'border-line-subtle bg-elevated text-ink-secondary hover:bg-subtle hover:text-ink',
              )}
            >
              <Heart className={cn('h-3.5 w-3.5', isFavorited && 'fill-current')} />
              <span>{isFavorited ? '已收藏' : '收藏'}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto flex max-w-4xl flex-col gap-4 px-4 py-5 sm:py-6">
        {/* Section A2: Licensed Photo Gallery */}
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

          <h1 className="mt-2.5 text-2xl font-bold tracking-tight text-ink sm:text-[28px]">
            {restaurant.name}
          </h1>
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
                  <h2 className="text-[15px] font-semibold text-ink">價位</h2>
                </div>
                {restaurant.pricing?.typicalMealRange?.updatedAt && (
                  <span className="text-[11px] text-ink-muted tabular-nums">
                    更新 {restaurant.pricing.typicalMealRange.updatedAt}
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
                    <span className="text-xs text-ink-muted">
                      {restaurant.pricing?.consumptionType === 'drink'
                        ? '單杯飲品參考'
                        : restaurant.pricing?.consumptionType === 'dessert'
                          ? '單份甜點參考'
                          : '一般單人消費參考'}
                    </span>
                  </div>
                  {restaurant.pricing?.minItemPrice && (
                    <p className="text-xs text-ink-secondary">
                      最低餐點約 ${restaurant.pricing.minItemPrice} 起
                    </p>
                  )}
                  {mealRange.basis && <p className="text-xs text-ink-muted">{mealRange.basis}</p>}
                  {restaurant.pricing?.priceNote &&
                    restaurant.pricing.priceNote !== mealRange.basis && (
                      <p className="rounded-[var(--radius-md)] bg-subtle px-3 py-2 text-xs text-ink-secondary">
                        {restaurant.pricing.priceNote}
                      </p>
                    )}
                </div>
              ) : (
                <div className="mt-2.5" data-testid="detail-price-unknown">
                  {restaurant.pricing?.priceNote && (
                    <p className="mb-2 text-sm text-ink-secondary">
                      {restaurant.pricing.priceNote}
                    </p>
                  )}
                  <p className="text-sm font-medium text-ink">
                    {formatRestaurantPrice(restaurant)}
                  </p>
                </div>
              )}
            </Card>

            {/* Sections D & E: Signature Dishes + Structured Menu & Zoomable Menu Photos */}
            <MenuSection
              menu={restaurant.menu}
              query={getHomeViewSnapshot().searchState.query}
              link={
                restaurant.contact.orderingUrl ??
                (restaurant.slug === 'simple-fit-ccu' ? restaurant.contact.officialUrl : null)
              }
              onOpenPhoto={setActivePhoto}
            />

            {/* Section F: Full Weekly Opening Hours */}
            {restaurant.slug === 'zaosan-ccu' && restaurant.contact.officialUrl && (
              <a
                className="block rounded-xl border border-line-subtle bg-elevated p-4 text-sm font-medium text-ink underline"
                href={restaurant.contact.officialUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                早叄 08:00–14:30，公休日請查看 Instagram 公告 ↗
              </a>
            )}
            <OpeningHoursSection
              openingHours={restaurant.openingHours}
              hoursSummary={restaurant.hoursSummary}
              evaluation={openingEvaluation}
              now={evaluationTime}
            />
          </div>

          {/* Secondary Column (Location & Transport, Contact, Traits, Provenance) */}
          <div className="flex flex-col gap-4 lg:col-span-5">
            {/* Section H: Location, Live Routing Estimate & External Map Navigation */}
            <Card className="p-5" data-testid="detail-location-card">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <MapPin className="h-4 w-4 text-ink-muted" />
                  <h2 className="text-[15px] font-semibold text-ink">位置與交通</h2>
                </div>
                {restaurant.provenance.fieldSources?.address?.verificationStatus === 'conflict' && (
                  <Badge variant="warning" data-testid="detail-address-conflict-badge">
                    門牌待實地核對
                  </Badge>
                )}
              </div>

              <p className="mt-2.5 text-sm font-medium text-ink">
                {restaurant.address ?? '地址待確認'}
              </p>
              {restaurant.provenance.fieldSources?.address?.verificationStatus === 'conflict' &&
                restaurant.provenance.fieldSources.address.note && (
                  <p className="mt-1 text-xs text-warning">
                    {restaurant.provenance.fieldSources.address.note}
                  </p>
                )}
              <p className="mt-0.5 text-xs text-ink-muted">{zoneLabel}</p>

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
                    出發：
                    <strong className="font-semibold text-ink">{travelSession.origin.label}</strong>
                    {' · '}
                    {TRAVEL_MODE_LABELS[travelSession.travelMode]}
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
                            : TRAVEL_MODE_LABELS[travelEstimate.mode]}
                          {' · '}
                          {travelEstimate.status === 'rough_estimate' ? '約 ' : ''}
                          {formatDistanceLabel(travelEstimate.distanceMeters)}（
                          {formatDurationLabel(travelEstimate.durationMinutes)}）
                        </span>
                      </span>
                      {(travelEstimate.status !== 'road_network' ||
                        travelEstimate.isAssumedParkingLot ||
                        travelEstimate.isPermitTierUnconfirmed) && (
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
                      )}
                    </div>

                    {(travelEstimate.status === 'rough_estimate' ||
                      travelEstimate.status === 'straight_line_only' ||
                      travelEstimate.status === 'unreachable') && (
                      <p className="mt-1.5 text-[11px] text-ink-secondary">
                        直線距離 {formatDistanceLabel(travelEstimate.straightLineMeters)}
                      </p>
                    )}

                    {travelEstimate.detailNote && travelEstimate.status !== 'road_network' && (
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
                          步行 {formatDistanceLabel(travelEstimate.legs.walkMeters)}（約{' '}
                          {Math.round(travelEstimate.legs.walkMinutes)} 分）
                        </span>
                        <span className="rounded-md bg-elevated px-2 py-0.5 tabular-nums">
                          停取車 {Math.round(travelEstimate.legs.transferOverheadSeconds)} 秒
                        </span>
                      </div>
                    )}

                    {(travelEstimate.status === 'rough_estimate' ||
                      travelEstimate.status === 'straight_line_only' ||
                      travelSession.graphStatus === 'failed') && (
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                        {(travelEstimate.status === 'rough_estimate' ||
                          travelEstimate.status === 'straight_line_only') && (
                          <p
                            className="text-[10.5px] text-ink-muted"
                            data-testid="detail-travel-disclaimer"
                          >
                            未套用實際道路路網，僅供行前粗略參考。
                          </p>
                        )}
                        {travelSession.graphStatus === 'failed' && (
                          <button
                            type="button"
                            onClick={retryRoadGraph}
                            data-testid="detail-retry-road-graph-btn"
                            className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border border-line bg-elevated px-2.5 py-0.5 text-[10.5px] font-medium text-ink transition-colors hover:bg-subtle"
                          >
                            <RefreshCw className="h-3 w-3" />
                            <span>重試</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )
              )}

              <div className="mt-3.5 flex flex-col gap-2">
                <label className="flex cursor-pointer items-center gap-2 rounded-[var(--radius-md)] border border-line-subtle bg-subtle/40 px-2.5 py-2 text-xs text-ink-secondary">
                  <input
                    type="checkbox"
                    checked={includeOriginInMaps}
                    onChange={(event) => setIncludeOriginInMaps(event.target.checked)}
                    data-testid="detail-include-origin-toggle"
                    className="h-3.5 w-3.5 shrink-0 accent-[var(--brand-primary)]"
                  />
                  <span className="leading-snug">
                    導航時帶入目前出發點（
                    <strong className="text-ink">{travelSession.origin.label}</strong>）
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
                      ? '帶入起點開啟 Google Maps 導航'
                      : googleMapsDirections.isCoordinateFallback
                        ? '以座標開啟 Google Maps 導航'
                        : '開啟 Google Maps 導航'}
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
                      ? '在 Google Maps 查看座標位置'
                      : '在 Google Maps 查看商家'}
                  </span>
                  <ExternalLink className="h-3 w-3 text-ink-muted" />
                </a>

                {restaurant.contact.googleMapsVerificationStatus === 'needs_review' && (
                  <p className="text-[11px] text-warning" data-testid="detail-maps-review-note">
                    商家頁待核對，導航前建議確認店名與門牌。
                  </p>
                )}
              </div>

              {hasAnyTransportNote && (
                <div className="mt-4 border-t border-line-subtle pt-3.5">
                  <h3 className="text-xs font-semibold text-ink-muted">交通與停車備註</h3>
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
                        label: '電動自行車',
                        icon: Bike,
                        data: restaurant.transport?.ebike,
                      },
                      {
                        key: 'scooter',
                        label: '機車',
                        icon: Bike,
                        data: restaurant.transport?.scooter,
                      },
                    ]
                      .filter(
                        ({ data }) =>
                          Boolean(data?.note) || (data && data.accessibility !== 'unknown'),
                      )
                      .map(({ key, label, icon: Icon, data }) => (
                        <div
                          key={key}
                          className="flex items-start gap-2 rounded-[var(--radius-md)] bg-subtle/60 px-3 py-2"
                        >
                          <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-muted" />
                          <div className="min-w-0 flex-1">
                            <dt className="font-medium text-ink">
                              {label}
                              {data && data.accessibility !== 'unknown' && (
                                <span className="ml-1.5 font-normal text-ink-muted">
                                  （{TRANSPORT_ACCESSIBILITY_LABELS[data.accessibility]}）
                                </span>
                              )}
                            </dt>
                            {data?.note && (
                              <dd className="mt-0.5 text-ink-secondary">{data.note}</dd>
                            )}
                          </div>
                        </div>
                      ))}
                  </dl>
                </div>
              )}
            </Card>

            {/* Section I: Contact & Official Links (strictly omit invalid/empty buttons) */}
            <Card className="p-5" data-testid="detail-contact-card">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Phone className="h-4 w-4 text-ink-muted" />
                  <h2 className="text-[15px] font-semibold text-ink">聯絡與點餐</h2>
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
                  尚未收錄聯絡電話或線上點餐連結。
                </p>
              )}
            </Card>

            {/* Section G: Traits, Flavors, Occasions & Group Dining */}
            {hasAnyTraits && (
              <Card className="p-5" data-testid="detail-traits-card">
                <div className="flex items-center gap-2">
                  <Tag className="h-4 w-4 text-ink-muted" />
                  <h2 className="text-[15px] font-semibold text-ink">特色與用餐情境</h2>
                </div>

                <div className="mt-3 flex flex-col gap-3 text-xs">
                  {featureLabels.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {featureLabels.map((label) => (
                        <Badge key={label} variant="neutral">
                          {label}
                        </Badge>
                      ))}
                    </div>
                  )}
                  {occasionLabels.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {occasionLabels.map((label) => (
                        <Badge key={label} variant="neutral">
                          {label}
                        </Badge>
                      ))}
                    </div>
                  )}

                  {flavorLabels.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {flavorLabels.map((label) => (
                        <Badge key={label} variant="outline">
                          {label}
                        </Badge>
                      ))}
                    </div>
                  )}

                  {groupDiningText && (
                    <div className="flex items-center gap-2 border-t border-line-subtle pt-2.5 text-ink-secondary">
                      <Users className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
                      <span>{groupDiningText}</span>
                    </div>
                  )}
                </div>
              </Card>
            )}

            {/* Section J: Compact Collapsible Data Provenance & Freshness Notice */}
            <Card className="p-4" data-testid="detail-provenance-card">
              {freshnessReport.isStale && freshnessReport.summary && (
                <div
                  role="note"
                  data-testid="detail-staleness-warning"
                  className="mb-3 flex items-start gap-2 rounded-[var(--radius-md)] border border-line bg-warning-bg px-3 py-2 text-xs text-warning"
                >
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{freshnessReport.summary}</span>
                </div>
              )}

              <details className="group">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-xs text-ink-secondary select-none hover:text-ink">
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <CheckCircle2 className="h-3.5 w-3.5 text-ink-muted" />
                    <span>資料來源與更新紀錄</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-[11px] text-ink-muted tabular-nums">
                    <span>{restaurant.provenance.lastVerifiedAt ?? '待更新'}</span>
                    <ChevronDown className="h-3.5 w-3.5 transition-transform group-open:rotate-180" />
                  </span>
                </summary>

                <div className="mt-3 border-t border-line-subtle pt-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-ink-muted">查證狀態</span>
                    <Badge
                      variant={verificationBadgeVariant}
                      data-testid="detail-verification-badge"
                    >
                      {VERIFICATION_STATUS_LABELS[verificationStatus]}
                    </Badge>
                  </div>

                  {restaurant.provenance.conflictNotes.length > 0 && (
                    <div
                      role="note"
                      data-testid="detail-conflict-notes"
                      className="mt-2.5 flex items-start gap-2 rounded-[var(--radius-md)] bg-subtle px-3 py-2 text-xs text-ink-secondary"
                    >
                      <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" />
                      <div>
                        <p className="font-medium text-ink">待核對項目</p>
                        <ul className="mt-1 list-disc space-y-0.5 pl-4">
                          {restaurant.provenance.conflictNotes.map((note) => (
                            <li key={note}>{note}</li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  )}

                  {restaurant.provenance.sources.length > 0 ? (
                    <ul className="mt-2.5 space-y-1.5 text-ink-secondary">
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
                  ) : (
                    <p className="mt-2 text-ink-muted">來源：{restaurant.provenance.sourceLabel}</p>
                  )}
                </div>
              </details>
            </Card>
          </div>
        </div>
      </main>

      <MenuPhotoLightbox
        gallery={restaurant.menu?.menuPhotos ?? []}
        photo={activePhoto}
        onClose={() => setActivePhoto(null)}
      />
    </div>
  );
}
