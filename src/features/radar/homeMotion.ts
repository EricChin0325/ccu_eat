// Animate only the chrome. Individual translate leaves the sheet's drag
// transform, the open recommendation drawer and their scroll positions intact.
export function slideHome(home: HTMLElement) {
  const animations: Animation[] = [];
  const slide = (selector: string, translate: string) => {
    for (const node of Array.from(home.querySelectorAll<HTMLElement>(selector))) {
      if (!node.getClientRects().length) continue;
      const animation = node.animate(
        [
          { translate: '0 0', opacity: getComputedStyle(node).opacity },
          { translate, opacity: 0 },
        ],
        { duration: 390, easing: 'cubic-bezier(.33,0,.2,1)', fill: 'both' },
      );
      animations.push(animation);
    }
  };
  slide(':scope > [role=search]', '0 -110%');
  slide(':scope > [data-testid=what-to-eat-section]', '0 -65dvh');
  slide(
    '[data-testid=mobile-bottom-sheet],[data-testid=mobile-quick-preview-container]',
    '0 100dvh',
  );
  slide('[data-testid=list-pane],[data-testid=desktop-drawer-toggle]', '-105% 0');
  slide('[data-map-status] > :not(.maplibregl-map)', '0 -110%');
  slide('[data-campus-pane] > div:not([data-map-status]), .maplibregl-ctrl-group', '0 140%');
  return {
    restore: () => animations.forEach((a) => a.reverse()),
    release: () => animations.forEach((a) => a.cancel()),
  };
}
