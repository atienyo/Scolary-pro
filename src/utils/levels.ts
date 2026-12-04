import { ClassFeePlan, OptionalFeeAmounts, SchoolLevel } from '../types';

// Cycles scolaires gérés, de la maternelle au lycée (ordre d'affichage)
export interface SchoolLevelInfo {
  value: SchoolLevel;
  label: string;        // « Primaire »
  range: string;        // « CP1 à CM2 »
  examples: string;     // exemples de classes pour les formulaires
  defaultTuition: number; // scolarité proposée à la création d'une classe (FCFA)
  color: string;
  background: string;
}

export const SCHOOL_LEVELS: SchoolLevelInfo[] = [
  {
    value: 'MATERNELLE',
    label: 'Maternelle',
    range: 'Petite à Grande section',
    examples: 'Petite section, Moyenne section, Grande section',
    defaultTuition: 200000,
    color: '#be185d',
    background: '#fdf2f8',
  },
  {
    value: 'PRIMAIRE',
    label: 'Primaire',
    range: 'CP1 à CM2',
    examples: 'CP1, CP2, CE1, CE2, CM1, CM2',
    defaultTuition: 250000,
    color: '#b45309',
    background: '#fffbeb',
  },
  {
    value: 'COLLEGE',
    label: 'Collège',
    range: '6ème à 3ème',
    examples: '6ème A, 5ème B, 4ème, 3ème',
    defaultTuition: 340000,
    color: '#1d4ed8',
    background: '#eff6ff',
  },
  {
    value: 'LYCEE',
    label: 'Lycée',
    range: '2nde à Terminale',
    examples: '2nde C, 1ère D, Terminale A2',
    defaultTuition: 430000,
    color: '#15803d',
    background: '#f0fdf4',
  },
];

export function getLevelInfo(level: SchoolLevel | string | undefined | null): SchoolLevelInfo {
  return SCHOOL_LEVELS.find((l) => l.value === level) || SCHOOL_LEVELS[2];
}

export function getLevelLabel(level: SchoolLevel | string | undefined | null): string {
  return getLevelInfo(level).label;
}

// Montants par défaut des frais annexes (FCFA), utilisés tant que la classe n'a pas les siens
export const DEFAULT_OPTIONAL_FEE_AMOUNTS: Required<OptionalFeeAmounts> = {
  uniform: 25000,
  canteen: 90000,
  transport: 75000,
};

// Montants des frais annexes d'une classe : ceux définis par l'école, sinon les valeurs par défaut
export function getOptionalFeeAmounts(plan: Pick<ClassFeePlan, 'optionalFeeAmounts'> | null | undefined): Required<OptionalFeeAmounts> {
  const custom = plan?.optionalFeeAmounts || {};
  const pick = (value: unknown, fallback: number) => {
    const n = Number(value);
    return Number.isFinite(n) && n >= 0 ? n : fallback;
  };
  return {
    uniform: pick(custom.uniform, DEFAULT_OPTIONAL_FEE_AMOUNTS.uniform),
    canteen: pick(custom.canteen, DEFAULT_OPTIONAL_FEE_AMOUNTS.canteen),
    transport: pick(custom.transport, DEFAULT_OPTIONAL_FEE_AMOUNTS.transport),
  };
}

// Année de début de l'année scolaire en cours (septembre à août)
export function currentAcademicStartYear(now: Date = new Date()): number {
  return now.getMonth() >= 7 ? now.getFullYear() : now.getFullYear() - 1;
}
