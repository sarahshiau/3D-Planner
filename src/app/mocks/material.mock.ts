import { MaterialApiDto } from '../models/material.model';

/**
 * Seed data for Material/Obstacle management.
 * Source: legacy backend getObstacle response (default + customized).
 */
const emptyCoeffs = {
  relativePermittivityA: null,
  relativePermittivityB: null,
  conductivityC: null,
  conductivityD: null,
  frequencyMinGhz: null,
  frequencyMaxGhz: null,
  isOutdoor: false,
} as const;

export const MATERIAL_MOCK: MaterialApiDto[] = [
  { id: 1, name: 'Wood', decayCoefficient: 3, property: 'default', ...emptyCoeffs, relativePermittivityA: 1.99, relativePermittivityB: 0, conductivityC: 0.0047, conductivityD: 1.0718, frequencyMinGhz: 0.001, frequencyMaxGhz: 100 },
  { id: 2, name: 'Reinforced concrete', decayCoefficient: 15, property: 'default', ...emptyCoeffs },
  { id: 3, name: 'Metal grid', decayCoefficient: 7, property: 'default', ...emptyCoeffs },
  { id: 4, name: 'Glass', decayCoefficient: 3, property: 'default', ...emptyCoeffs, relativePermittivityA: 5.31, relativePermittivityB: 0, conductivityC: 0.0326, conductivityD: 0.8095, frequencyMinGhz: 1, frequencyMaxGhz: 10 },
  { id: 5, name: 'Light metal wall', decayCoefficient: 20, property: 'default', ...emptyCoeffs },
  { id: 6, name: 'Fireproof', decayCoefficient: 3, property: 'default', ...emptyCoeffs },
  { id: 7, name: 'White brick', decayCoefficient: 10, property: 'default', ...emptyCoeffs },
  { id: 8, name: 'Fire and sound proof', decayCoefficient: 12, property: 'default', ...emptyCoeffs },
  { id: 9, name: 'Flameproof partition', decayCoefficient: 3, property: 'default', ...emptyCoeffs },
  {
    id: 10,
    name: 'Flameproof and soundploof partition',
    decayCoefficient: 12,
    property: 'default',
    ...emptyCoeffs,
  },
  { id: 11, name: 'Cabinet', decayCoefficient: 7, property: 'default', ...emptyCoeffs },

  { id: 76, name: '304牆壁_殼', decayCoefficient: 10.8, property: 'customized', ...emptyCoeffs },
  { id: 77, name: '304牆壁', decayCoefficient: 6.5, property: 'customized', ...emptyCoeffs },
  { id: 78, name: '隔板', decayCoefficient: 0.1, property: 'customized', ...emptyCoeffs },
  { id: 79, name: '機房門_殼', decayCoefficient: 25.8, property: 'customized', ...emptyCoeffs },
  { id: 80, name: '小機房柱子_殼', decayCoefficient: 14, property: 'customized', ...emptyCoeffs },
  { id: 81, name: '機房機櫃_殼', decayCoefficient: 0.4, property: 'customized', ...emptyCoeffs },

  { id: 138, name: '水泥牆', decayCoefficient: 99, property: 'customized', ...emptyCoeffs },
  { id: 139, name: '311機櫃', decayCoefficient: 7, property: 'customized', ...emptyCoeffs },
  { id: 140, name: '311白隔間', decayCoefficient: 8, property: 'customized', ...emptyCoeffs },
  { id: 141, name: '311隔板', decayCoefficient: 22, property: 'customized', ...emptyCoeffs },
  { id: 142, name: '311白隔間門', decayCoefficient: 8, property: 'customized', ...emptyCoeffs },
  { id: 143, name: '311窗戶', decayCoefficient: 2, property: 'customized', ...emptyCoeffs },

  { id: 167, name: '311白隔間_1', decayCoefficient: 9, property: 'customized', ...emptyCoeffs },
  { id: 168, name: '311隔板_1', decayCoefficient: 22, property: 'customized', ...emptyCoeffs },
];
