import type { ResolvedTheme } from '@/shared/hooks/useSystemTheme';

export interface MapVisualPalette {
  /** Unselected restaurant name color (editorial neutral ink) */
  titleColor: string;
  /** Unselected price color (subordinate weight & lower contrast than title) */
  priceColor: string;
  /** Selected restaurant name color (brand coral spotlight) */
  selectedTitleColor: string;
  /** Selected restaurant price color */
  selectedPriceColor: string;
  /** Crisp basemap-harmonized text halo */
  haloColor: string;
  /** Uniform small brand coral dot fill */
  dotFill: string;
  /** Dot outline stroke */
  dotStroke: string;
  /** Subtle stacked underlay dot for co-located / overlapping spots */
  stackDotFill: string;
  /** Stacked underlay dot outline */
  stackDotStroke: string;
  /** Delicate favorite halo ring fill & stroke */
  favoriteHaloFill: string;
  favoriteHaloStroke: string;
}

/**
 * Finalized Scheme B map visual hierarchy palette:
 * Neutral ink restaurant labels paired with brand-coral location dots and selected pin spotlight.
 */
export function getMapVisualPalette(theme: ResolvedTheme): MapVisualPalette {
  if (theme === 'dark') {
    return {
      titleColor: '#E5ECF5',
      priceColor: '#8B98AB',
      selectedTitleColor: '#FF9E94',
      selectedPriceColor: '#CFD8E4',
      haloColor: 'rgba(17, 22, 31, 0.93)',
      dotFill: '#FF7466',
      dotStroke: '#141A24',
      stackDotFill: '#D46C62',
      stackDotStroke: '#141A24',
      favoriteHaloFill: 'rgba(255, 116, 102, 0.22)',
      favoriteHaloStroke: 'rgba(255, 148, 136, 0.88)',
    };
  }

  return {
    titleColor: '#232B36',
    priceColor: '#687385',
    selectedTitleColor: '#B82C22',
    selectedPriceColor: '#475569',
    haloColor: 'rgba(246, 247, 249, 0.95)',
    dotFill: '#DF473D',
    dotStroke: '#FFFFFF',
    stackDotFill: '#DE857D',
    stackDotStroke: '#FFFFFF',
    favoriteHaloFill: 'rgba(223, 71, 61, 0.16)',
    favoriteHaloStroke: 'rgba(223, 71, 61, 0.82)',
  };
}
