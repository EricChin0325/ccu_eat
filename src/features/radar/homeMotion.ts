// Animate only the chrome. Individual translate leaves the sheet's drag
// transform, the open recommendation drawer and their scroll positions intact.
export function slideHome(home: HTMLElement) {
  const chromeAnimations: Animation[] = [];
  const bottomSheetAnimations: Animation[] = [];

  const slide = (selector: string, translate: string, targetBucket: Animation[]) => {
    for (const node of Array.from(home.querySelectorAll<HTMLElement>(selector))) {
      if (!node.getClientRects().length) continue;
      const animation = node.animate(
        [
          { translate: '0 0', opacity: getComputedStyle(node).opacity },
          { translate, opacity: 0 },
        ],
        { duration: 390, easing: 'cubic-bezier(.33,0,.2,1)', fill: 'both' },
      );
      targetBucket.push(animation);
    }
  };

  slide(':scope > [role=search]', '0 -110%', chromeAnimations);
  slide(':scope > [data-testid=what-to-eat-section]', '0 -65dvh', chromeAnimations);
  slide(
    '[data-testid=mobile-bottom-sheet],[data-testid=mobile-quick-preview-container]',
    '0 100dvh',
    bottomSheetAnimations,
  );
  slide('[data-testid=list-pane],[data-testid=desktop-drawer-toggle]', '-105% 0', chromeAnimations);
  slide('[data-map-status] > :not(.maplibregl-map)', '0 -110%', chromeAnimations);
  slide(
    '[data-campus-pane] > div:not([data-map-status]), .maplibregl-ctrl-group',
    '0 140%',
    chromeAnimations,
  );

  return {
    restore: (options?: { keepBottomSheetHidden?: boolean }) => {
      chromeAnimations.forEach((a) => a.reverse());
      if (!options?.keepBottomSheetHidden) {
        bottomSheetAnimations.forEach((a) => a.reverse());
      }
    },
    release: () => {
      chromeAnimations.forEach((a) => a.cancel());
      bottomSheetAnimations.forEach((a) => a.cancel());
    },
  };
}
