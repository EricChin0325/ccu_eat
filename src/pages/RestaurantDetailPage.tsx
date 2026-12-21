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
import { useLocale } from '@/shared/i18n/language';
import { useMessages } from '@/shared/i18n/messages';
import {
  formatLocalizedAddress,
  getLocalizedCoreTagLabel,
  getLocalizedOriginLabel,
  getLocalizedZoneShortLabel,
  localizeOpeningEvaluation,
} from '@/shared/i18n/restaurantLocale';
import type { ResolvedLocale } from '@/shared/i18n/types';
import { cn } from '@/shared/lib/cn';
import { toggleFavoriteRestaurant, usePreferences } from '@/features/preferences/preferencesStore';
import {
  formatDistanceLabel,
  formatDurationLabel,
  getLocalizedTravelModeLabel,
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
  getRestaurantDisplayName,
  loadProductionRestaurants,
} from '@/features/restaurants/data/restaurantRepository';
import {
  OPERATING_STATUS_LABELS,
  VERIFICATION_STATUS_LABELS,
  type OperatingStatus,
  type Restaurant,
  type RestaurantPhoto,
  type TransportModeNote,
  type VerificationStatus,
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

const TRANSPORT_ACCESSIBILITY_LABELS_ZH: Record<TransportModeNote['accessibility'], string> = {
  convenient: '便利',
  moderate: '普通',
  inconvenient: '較不便',
  unknown: '待補完',
};

const TRANSPORT_ACCESSIBILITY_LABELS_EN: Record<TransportModeNote['accessibility'], string> = {
  convenient: 'Convenient',
  moderate: 'Moderate',
  inconvenient: 'Less convenient',
  unknown: 'TBD',
};

const OPERATING_STATUS_LABELS_EN: Record<OperatingStatus, string> = {
  open: 'Operating',
  temporarily_closed: 'Temporarily Closed',
  permanently_closed: 'Permanently Closed',
  unverified: 'Status TBD',
};

const VERIFICATION_STATUS_LABELS_EN: Record<VerificationStatus, string> = {
  field_verified: 'Field Verified',
  web_verified: 'Web Verified',
  unverified: 'Unverified',
  conflict: 'Needs Review',
};

function getGroupDiningText(restaurant: Restaurant, locale: ResolvedLocale): string | null {
  const status = restaurant.groupDining?.status;
  if (locale === 'en') {
    if (status === 'suitable' || restaurant.groupDiningSuitable === true) {
      return 'Good for group dining';
    }
    if (status === 'limited') {
      return 'Small groups OK (limited seating)';
    }
    if (status === 'unsuitable' || restaurant.groupDiningSuitable === false) {
      return 'Best for solo or small tables';
    }
    return null;
  }
  if (status === 'suitable') return restaurant.groupDining?.hint ?? '適合多人聚餐';
  if (status === 'limited') return restaurant.groupDining?.hint ?? '小團體尚可（座位有限）';
  if (status === 'unsuitable') return restaurant.groupDining?.hint ?? '偏向個人／小桌用餐';
  if (restaurant.groupDiningSuitable === true) return '適合多人聚餐';
  if (restaurant.groupDiningSuitable === false) return '偏向個人／小桌用餐';
  return null;
}

export function RestaurantDetailPage({ restaurantOverride, now }: RestaurantDetailPageProps) {
  const locale = useLocale();
  const msg = useMessages();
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
          <h1 className="text-lg font-semibold">{msg.detail.notFoundTitle}</h1>
          <p className="mt-2 text-sm text-ink-secondary">{msg.detail.notFoundDesc}</p>
          <Link
            to="/"
            data-testid="not-found-home-link"
            className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-brand px-4 py-2 text-sm font-medium text-brand-fg transition-colors hover:bg-brand-hover"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>{msg.detail.backToMap}</span>
          </Link>
        </Card>
      </div>
    );
  }

  const displayName =
    locale === 'en' ? getRestaurantDisplayName(restaurant, 'en') : restaurant.name;
  const showChineseSignboard = locale === 'en' && displayName !== restaurant.name;
  const isFavorited = preferences.favorites.includes(restaurant.id);
  const zoneLabel = getLocalizedZoneShortLabel(restaurant.zone, locale);
  const cuisineLabels = getRestaurantCuisineLabels(restaurant, locale);
  const flavorLabels = (restaurant.tags?.flavors ?? []).map((id) =>
    getLocalizedCoreTagLabel('flavor', id, getFlavorLabel(id), locale),
  );
  const featureLabels = (restaurant.tags?.features ?? []).map((id) =>
    getLocalizedCoreTagLabel('feature', id, getFeatureLabel(id), locale),
  );
  const occasionLabels = (restaurant.tags?.occasions ?? []).map((id) =>
    getLocalizedCoreTagLabel('occasion', id, getOccasionLabel(id), locale),
  );
  const mealRange = getEffectiveMealRange(restaurant);

  const openingEvaluation = localizeOpeningEvaluation(
    evaluateOpeningStatus(
      {
        operatingStatus: restaurant.operatingStatus,
        openingHours: restaurant.openingHours,
      },
      evaluationTime,
    ),
    locale,
  );

  const freshnessReport = evaluateDataFreshness(restaurant, { now: evaluationTime });

  const isTravelUpdating =
    travelSession.isCalculating ||
    travelSession.estimatesConditionKey !== travelSession.conditionKey;
  const travelEstimate = isTravelUpdating ? undefined : travelSession.estimatesById[restaurant.id];
  const localizedOriginLabel = getLocalizedOriginLabel(travelSession.origin, locale);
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

  const groupDiningText = getGroupDiningText(restaurant, locale);
  const hasAnyTraits =
    featureLabels.length > 0 ||
    occasionLabels.length > 0 ||
    flavorLabels.length > 0 ||
    Boolean(groupDiningText);

  const addressText =
    formatLocalizedAddress(restaurant.address, locale) ?? msg.detail.addressPending;
  const transportAccLabels =
    locale === 'en' ? TRANSPORT_ACCESSIBILITY_LABELS_EN : TRANSPORT_ACCESSIBILITY_LABELS_ZH;

  const localizedBasisBadge = (() => {
    if (!travelEstimate) return '';
    if (locale !== 'en') return travelEstimate.basisLabel;
    switch (travelEstimate.status) {
      case 'road_network':
        return travelEstimate.includesDismountSegment ? msg.routing.pushingBadge : '';
      case 'campus_walk_override':
        return 'Campus Walk';
      case 'multimodal_parking':
        return msg.routing.transferBadge;
      case 'rough_estimate':
        return msg.routing.roughBadge;
      case 'straight_line_only':
        return msg.routing.straightBadge;
      case 'prohibited':
        return msg.routing.prohibitedBadge;
      case 'unreachable':
        return msg.routing.unreachableBadge;
      default:
        return travelEstimate.basisLabel;
    }
  })();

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
            <span>{locale === 'en' ? 'Back to Map' : '返回探索'}</span>
          </Link>

          <div className="flex items-center gap-2">
            {restaurant.isMockData && <Badge variant="warning">{msg.app.mockBadge}</Badge>}
            <button
              type="button"
              onClick={() => toggleFavoriteRestaurant(restaurant.id)}
              aria-pressed={isFavorited}
              aria-label={
                isFavorited
                  ? msg.list.favoriteRemoveAria(displayName)
                  : msg.list.favoriteAddAria(displayName)
              }
              data-testid="detail-favorite-btn"
              className={cn(
                'inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors',
                isFavorited
                  ? 'border-brand/40 bg-brand-soft text-brand'
                  : 'border-line-subtle bg-elevated text-ink-secondary hover:bg-subtle hover:text-ink',
              )}
            >
              <Heart className={cn('h-3.5 w-3.5', isFavorited && 'fill-current')} />
              <span>{isFavorited ? msg.detail.favoriteSaved : msg.detail.favoriteAdd}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto flex max-w-4xl flex-col gap-4 px-4 py-5 sm:py-6">
        {/* Section A2: Licensed Photo Gallery */}
        {restaurant.photos.length > 0 && (
          <section
            aria-label={locale === 'en' ? 'Restaurant photos' : '餐廳照片'}
            data-testid="detail-photo-gallery"
          >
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
              <Badge variant="warning">
                {locale === 'en'
                  ? OPERATING_STATUS_LABELS_EN[restaurant.operatingStatus]
                  : OPERATING_STATUS_LABELS[restaurant.operatingStatus]}
              </Badge>
            )}
            {cuisineLabels.map((label) => (
              <Badge key={label} variant="outline">
                {label}
              </Badge>
            ))}
          </div>

          <h1 className="mt-2.5 text-2xl font-bold tracking-tight text-ink sm:text-[28px]">
            {displayName}
          </h1>
          {showChineseSignboard && (
            <p data-testid="detail-chinese-signboard" className="mt-1 text-sm text-ink-secondary">
              <span className="text-ink-muted">{msg.detail.originalSignboardLabel}: </span>
              <span className="font-medium text-ink">{restaurant.name}</span>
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
                  <h2 className="text-[15px] font-semibold text-ink">
                    {locale === 'en' ? msg.detail.priceSectionTitle : '價位'}
                  </h2>
                </div>
                {restaurant.pricing?.typicalMealRange?.updatedAt && (
                  <span className="text-[11px] text-ink-muted tabular-nums">
                    {locale === 'en' ? 'Updated' : '更新'}{' '}
                    {restaurant.pricing.typicalMealRange.updatedAt}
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
                      {locale === 'en' ? msg.detail.priceVerifiedBadge : '參考價'}
                    </Badge>
                  </div>
                </div>
              ) : (
                <div className="mt-2.5" data-testid="detail-price-unknown">
                  <p className="text-sm font-medium text-ink">
                    {formatRestaurantPrice(restaurant, undefined, locale)}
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
                {locale === 'en'
                  ? 'ZaoSan 08:00–14:30 — check Instagram for rest days ↗'
                  : '早叄 08:00–14:30，公休日請查看 Instagram 公告 ↗'}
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
                  <h2 className="text-[15px] font-semibold text-ink">
                    {msg.detail.locationSectionTitle}
                  </h2>
                </div>
                {restaurant.provenance.fieldSources?.address?.verificationStatus === 'conflict' && (
                  <Badge variant="warning" data-testid="detail-address-conflict-badge">
                    {locale === 'en' ? 'Address Needs Check' : '門牌待實地核對'}
                  </Badge>
                )}
              </div>

              <p className="mt-2.5 text-sm font-medium text-ink">{addressText}</p>
              {locale === 'en' && restaurant.address && addressText !== restaurant.address && (
                <p className="mt-0.5 text-xs text-ink-muted">{restaurant.address}</p>
              )}
              {restaurant.provenance.fieldSources?.address?.verificationStatus === 'conflict' &&
                restaurant.provenance.fieldSources.address.note &&
                locale !== 'en' && (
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
                      <span>{msg.detail.travelUpdating}</span>
                    </span>
                    <Badge variant="neutral">{msg.quickPreview.updating}</Badge>
                  </div>
                  <p className="mt-1.5 text-[11px] text-ink-secondary">
                    {locale === 'en' ? 'From: ' : '出發：'}
                    <strong className="font-semibold text-ink">{localizedOriginLabel}</strong>
                    {' · '}
                    {getLocalizedTravelModeLabel(travelSession.travelMode, locale)}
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
                            ? locale === 'en'
                              ? 'Walking (no scooters on campus)'
                              : '步行（校內禁行機車）'
                            : getLocalizedTravelModeLabel(travelEstimate.mode, locale)}
                          {' · '}
                          {travelEstimate.status === 'rough_estimate'
                            ? locale === 'en'
                              ? '~'
                              : '約 '
                            : ''}
                          {formatDistanceLabel(travelEstimate.distanceMeters, locale)}
                          {locale === 'en' ? ' (' : '（'}
                          {formatDurationLabel(travelEstimate.durationMinutes, locale)}
                          {locale === 'en' ? ')' : '）'}
                        </span>
                      </span>
                      {(travelEstimate.status !== 'road_network' ||
                        travelEstimate.isAssumedParkingLot ||
                        travelEstimate.isPermitTierUnconfirmed) &&
                        localizedBasisBadge && (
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
                            {localizedBasisBadge}
                          </Badge>
                        )}
                    </div>

                    {(travelEstimate.status === 'rough_estimate' ||
                      travelEstimate.status === 'straight_line_only' ||
                      travelEstimate.status === 'unreachable') && (
                      <p className="mt-1.5 text-[11px] text-ink-secondary">
                        {locale === 'en' ? 'Straight-line: ' : '直線距離 '}
                        {formatDistanceLabel(travelEstimate.straightLineMeters, locale)}
                      </p>
                    )}

                    {travelEstimate.detailNote &&
                      travelEstimate.status !== 'road_network' &&
                      locale !== 'en' && (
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
                          {locale === 'en' ? 'Ride' : '騎乘'}{' '}
                          {formatDistanceLabel(travelEstimate.legs.rideMeters, locale)}
                          {locale === 'en'
                            ? ` (~${Math.round(travelEstimate.legs.rideMinutes)} min)`
                            : `（約 ${Math.round(travelEstimate.legs.rideMinutes)} 分）`}
                        </span>
                        <span className="rounded-md bg-elevated px-2 py-0.5 tabular-nums">
                          {locale === 'en' ? 'Walk' : '步行'}{' '}
                          {formatDistanceLabel(travelEstimate.legs.walkMeters, locale)}
                          {locale === 'en'
                            ? ` (~${Math.round(travelEstimate.legs.walkMinutes)} min)`
                            : `（約 ${Math.round(travelEstimate.legs.walkMinutes)} 分）`}
                        </span>
                        <span className="rounded-md bg-elevated px-2 py-0.5 tabular-nums">
                          {locale === 'en' ? 'Park/pickup' : '停取車'}{' '}
                          {Math.round(travelEstimate.legs.transferOverheadSeconds)}
                          {locale === 'en' ? 's' : ' 秒'}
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
                            {locale === 'en'
                              ? 'Road network not applied — rough pre-trip reference only.'
                              : '未套用實際道路路網，僅供行前粗略參考。'}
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
                            <span>{msg.list.retryRouteBtn}</span>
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
                    {locale === 'en' ? (
                      <>
                        Start directions from{' '}
                        <strong className="text-ink">{localizedOriginLabel}</strong>
                      </>
                    ) : (
                      <>
                        導航時帶入目前出發點（
                        <strong className="text-ink">{localizedOriginLabel}</strong>）
                      </>
                    )}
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
                    {locale === 'en'
                      ? msg.detail.googleMapsNav
                      : includeOriginInMaps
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
                    {locale === 'en'
                      ? msg.detail.openInGoogleMaps
                      : googleMapsPlace.isCoordinateFallback
                        ? '在 Google Maps 查看座標位置'
                        : '在 Google Maps 查看商家'}
                  </span>
                  <ExternalLink className="h-3 w-3 text-ink-muted" />
                </a>

                {restaurant.contact.googleMapsVerificationStatus === 'needs_review' && (
                  <p className="text-[11px] text-warning" data-testid="detail-maps-review-note">
                    {msg.detail.mapsReviewNote}
                  </p>
                )}
              </div>

              {hasAnyTransportNote && (
                <div className="mt-4 border-t border-line-subtle pt-3.5">
                  <h3 className="text-xs font-semibold text-ink-muted">
                    {locale === 'en' ? 'Access & Parking Notes' : '交通與停車備註'}
                  </h3>
                  <dl className="mt-2.5 flex flex-col gap-2 text-xs">
                    {[
                      {
                        key: 'walk',
                        label: getLocalizedTravelModeLabel('walking', locale),
                        icon: Footprints,
                        data: restaurant.transport?.walk,
                      },
                      {
                        key: 'ebike',
                        label: getLocalizedTravelModeLabel('ebike', locale),
                        icon: Bike,
                        data: restaurant.transport?.ebike,
                      },
                      {
                        key: 'scooter',
                        label: getLocalizedTravelModeLabel('scooter', locale),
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
                                  {locale === 'en'
                                    ? `(${transportAccLabels[data.accessibility]})`
                                    : `（${transportAccLabels[data.accessibility]}）`}
                                </span>
                              )}
                            </dt>
                            {data?.note && locale !== 'en' && (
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
                  <h2 className="text-[15px] font-semibold text-ink">
                    {msg.detail.contactSectionTitle}
                  </h2>
                </div>
                {restaurant.provenance.fieldSources?.contact?.verificationStatus === 'conflict' && (
                  <Badge variant="warning" data-testid="detail-contact-conflict-badge">
                    {locale === 'en' ? 'Phone Unconfirmed' : '電話接聽待確認'}
                  </Badge>
                )}
              </div>

              {restaurant.provenance.fieldSources?.contact?.verificationStatus === 'conflict' &&
                restaurant.provenance.fieldSources.contact.note &&
                locale !== 'en' && (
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
                      <span className="text-xs text-ink-muted">
                        {locale === 'en' ? 'Call' : '撥打電話'}
                      </span>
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
                        <span>
                          {locale === 'en' ? 'Online Order / Store Menu' : '線上點餐／門市菜單'}
                        </span>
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
                        <span>{msg.detail.officialLabel}</span>
                      </span>
                      <ExternalLink className="h-3.5 w-3.5 text-ink-muted" />
                    </a>
                  )}
                </div>
              ) : (
                <p className="mt-2.5 text-xs text-ink-muted" data-testid="detail-contact-empty">
                  {msg.detail.contactEmpty}
                </p>
              )}
            </Card>

            {/* Section G: Traits, Flavors, Occasions & Group Dining */}
            {hasAnyTraits && (
              <Card className="p-5" data-testid="detail-traits-card">
                <div className="flex items-center gap-2">
                  <Tag className="h-4 w-4 text-ink-muted" />
                  <h2 className="text-[15px] font-semibold text-ink">
                    {msg.detail.traitsSectionTitle}
                  </h2>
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
                  <span>
                    {locale === 'en' ? msg.detail.stalenessWarning : freshnessReport.summary}
                  </span>
                </div>
              )}

              <details className="group">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-xs text-ink-secondary select-none hover:text-ink">
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <CheckCircle2 className="h-3.5 w-3.5 text-ink-muted" />
                    <span>{msg.detail.provenanceTitle}</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-[11px] text-ink-muted tabular-nums">
                    <span>
                      {restaurant.provenance.lastVerifiedAt ??
                        (locale === 'en' ? 'Pending' : '待更新')}
                    </span>
                    <ChevronDown className="h-3.5 w-3.5 transition-transform group-open:rotate-180" />
                  </span>
                </summary>

                <div className="mt-3 border-t border-line-subtle pt-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-ink-muted">
                      {locale === 'en' ? 'Verification' : '查證狀態'}
                    </span>
                    <Badge
                      variant={verificationBadgeVariant}
                      data-testid="detail-verification-badge"
                    >
                      {locale === 'en'
                        ? VERIFICATION_STATUS_LABELS_EN[verificationStatus]
                        : VERIFICATION_STATUS_LABELS[verificationStatus]}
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
                        <p className="font-medium text-ink">{msg.detail.conflictNotesTitle}</p>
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
                    <p className="mt-2 text-ink-muted">
                      {locale === 'en' ? 'Source: ' : '來源：'}
                      {restaurant.provenance.sourceLabel}
                    </p>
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
