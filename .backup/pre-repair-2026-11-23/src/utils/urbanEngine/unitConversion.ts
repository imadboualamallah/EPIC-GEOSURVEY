/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type UrbanUnit =
  | 'm²'
  | 'ha'
  | 'km²'
  | 'm'
  | 'km'
  | 'habitants'
  | 'logements'
  | 'places'
  | '%'
  | 'm²/habitant'
  | 'logements/ha'
  | 'habitants/ha';

export const SQM_PER_HA = 10_000;
export const SQM_PER_KM2 = 1_000_000;
export const HA_PER_KM2 = 100;
export const M_PER_KM = 1_000;

export function m2ToHa(m2: number): number {
  if (!Number.isFinite(m2)) return 0;
  return Number((m2 / SQM_PER_HA).toFixed(4));
}

export function haToM2(ha: number): number {
  if (!Number.isFinite(ha)) return 0;
  return Number((ha * SQM_PER_HA).toFixed(2));
}

export function m2ToKm2(m2: number): number {
  if (!Number.isFinite(m2)) return 0;
  return Number((m2 / SQM_PER_KM2).toFixed(6));
}

export function km2ToHa(km2: number): number {
  if (!Number.isFinite(km2)) return 0;
  return Number((km2 * HA_PER_KM2).toFixed(4));
}

export function mToKm(m: number): number {
  if (!Number.isFinite(m)) return 0;
  return Number((m / M_PER_KM).toFixed(3));
}

export function kmToM(km: number): number {
  if (!Number.isFinite(km)) return 0;
  return Number((km * M_PER_KM).toFixed(2));
}

export function convertUnit(value: number, from: UrbanUnit, to: UrbanUnit): number {
  if (!Number.isFinite(value)) return 0;
  if (from === to) return value;

  // Area conversions
  const areaToM2: Partial<Record<UrbanUnit, number>> = {
    'm²': 1,
    ha: SQM_PER_HA,
    'km²': SQM_PER_KM2,
  };
  if (areaToM2[from] && areaToM2[to]) {
    const inM2 = value * areaToM2[from]!;
    return Number((inM2 / areaToM2[to]!).toFixed(6));
  }

  // Length conversions
  const lenToM: Partial<Record<UrbanUnit, number>> = {
    m: 1,
    km: M_PER_KM,
  };
  if (lenToM[from] && lenToM[to]) {
    const inM = value * lenToM[from]!;
    return Number((inM / lenToM[to]!).toFixed(6));
  }

  throw new Error(`Unsupported unit conversion: ${from} -> ${to}`);
}

export function formatUrbanValue(value: number | null | undefined, unit: UrbanUnit | string, decimals = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return 'Non défini';
  }
  const formatted = Number.isInteger(value)
    ? value.toLocaleString('fr-FR')
    : value.toLocaleString('fr-FR', { minimumFractionDigits: 0, maximumFractionDigits: decimals });
  return `${formatted} ${unit}`;
}
