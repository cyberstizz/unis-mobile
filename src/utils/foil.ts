// src/utils/foil.ts — the foil tiers (mobile copy of the data half of web
// src/utils/foil.js; the light itself moves in components/FoilCard.tsx).
//   Chrome  Day       a cool silver sweep
//   Prism   Week      a rainbow that slides as you drag
//   Gold    Month, Quarter, Half-Year   a warm gold sweep
//   Cosmos  Year      rainbow plus stars
export type FoilTier = 'chrome' | 'prism' | 'gold' | 'cosmos';

export const FOIL_TIERS: Record<FoilTier, { name: string; ink: string }> = {
  chrome: { name: 'Chrome', ink: '#d9e1ee' },
  prism: { name: 'Prism', ink: '#c7b8ff' },
  gold: { name: 'Gold', ink: '#f3d27a' },
  cosmos: { name: 'Cosmos', ink: '#9fe7ff' },
};

/** Which foil an award gets, from its interval ('Daily', 'weekly', …). */
export function tierForInterval(interval?: string | null): FoilTier {
  switch (String(interval || '').toLowerCase()) {
    case 'weekly': case 'week': return 'prism';
    case 'monthly': case 'month':
    case 'quarterly': case 'quarter':
    case 'midterm': return 'gold';
    case 'annual': case 'year': return 'cosmos';
    default: return 'chrome';
  }
}

/** Where the light rests when nobody touches the card. */
export const REST = { x: 0.3, y: 0.35 };
