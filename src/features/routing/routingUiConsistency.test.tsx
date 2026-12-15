import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { QuickPreviewCard } from '../restaurants/components/QuickPreviewCard';
import { RestaurantList } from '../restaurants/components/RestaurantList';
import {
  loadCampusLandmarks,
  loadProductionRestaurants,
} from '../restaurants/data/restaurantRepository';
import { computeFallbackTravelEstimates } from './fallbackEstimator';

describe('Task 004 UI Condition Consistency — RestaurantList & QuickPreviewCard', () => {
  const { restaurants } = loadProductionRestaurants();
  const landmarks = loadCampusLandmarks();
  const library = landmarks.find((l) => l.id === 'landmark-ccu-library')!;
  const shifan = restaurants.find((r) => r.id === 'ccu-dachi-chiviens')!;
  const louisa = restaurants.find((r) => r.id === 'ccu-campus-louisa')!;

  it('hides stale numbers in both RestaurantList and QuickPreviewCard while keeping cards mounted during recalculation', () => {
    const staleWalkingEstimate = {
      restaurantId: shifan.id,
      mode: 'walking' as const,
      status: 'road_network' as const,
      distanceMeters: 453,
      durationMinutes: 6,
      straightLineMeters: 424,
      basisLabel: '依道路路網計算',
    };

    render(
      <MemoryRouter>
        <RestaurantList
          restaurants={[shifan]}
          selectedRestaurantId={shifan.id}
          onSelectRestaurant={() => {}}
          estimatesById={{ [shifan.id]: staleWalkingEstimate }}
          originLabel="圖書資訊大樓"
          isCalculating={true}
        />
        <QuickPreviewCard
          restaurant={shifan}
          estimate={staleWalkingEstimate}
          originLabel="圖書資訊大樓"
          isCalculating={true}
          onClose={() => {}}
        />
      </MemoryRouter>,
    );

    expect(screen.getByTestId('restaurant-list-origin-basis')).toHaveTextContent('圖書資訊大樓');
    expect(screen.getByTestId('restaurant-list-origin-basis')).toHaveTextContent('路網更新中');

    const cardTravel = screen.getByTestId(`restaurant-card-travel-${shifan.id}`);
    expect(cardTravel).toHaveTextContent('交通資訊計算中');
    expect(cardTravel).not.toHaveTextContent('453 m');
    expect(cardTravel).not.toHaveTextContent('6 分');

    const previewTravel = screen.getByTestId('quick-preview-travel');
    expect(previewTravel).toHaveTextContent('交通資訊計算中');
    expect(previewTravel).toHaveTextContent('自 圖書資訊大樓');
    expect(previewTravel).not.toHaveTextContent('453 m');
  });

  it('renders fallback campus walk override honestly as 粗略估算（校內改計步行） in cards and quick preview, plus honest 粗略估算模式 basis bar & retry button on graph failure', () => {
    const fb = computeFallbackTravelEstimates(
      library.coordinates,
      'scooter',
      'auto_nearest_reference',
      [{ id: louisa.id, coordinates: louisa.coordinates }],
    );
    const onRetry = vi.fn();

    render(
      <MemoryRouter>
        <RestaurantList
          restaurants={[louisa]}
          selectedRestaurantId={louisa.id}
          onSelectRestaurant={() => {}}
          estimatesById={fb}
          originLabel={library.name}
          isCalculating={false}
          usedFallback={true}
          graphStatus="failed"
          onRetryRoadGraph={onRetry}
        />
        <QuickPreviewCard
          restaurant={louisa}
          estimate={fb[louisa.id]}
          originLabel={library.name}
          isCalculating={false}
          onClose={() => {}}
        />
      </MemoryRouter>,
    );

    const basisBar = screen.getByTestId('restaurant-list-origin-basis');
    expect(basisBar).toHaveTextContent('粗略估算模式');
    expect(basisBar).not.toHaveTextContent('靜態路網參考');
    const retryBtn = screen.getByTestId('retry-road-graph-btn');
    fireEvent.click(retryBtn);
    expect(onRetry).toHaveBeenCalledTimes(1);

    expect(screen.getByTestId(`restaurant-card-travel-${louisa.id}`)).toHaveTextContent(
      '粗略估算（校內改計步行）',
    );
    expect(screen.getByTestId(`restaurant-card-travel-${louisa.id}`)).toHaveTextContent('約 ');
    expect(screen.getByTestId(`restaurant-card-travel-${louisa.id}`)).not.toHaveTextContent('機車');
    expect(screen.getByTestId('quick-preview-travel')).toHaveTextContent(
      '粗略估算（校內改計步行）',
    );
  });
});
