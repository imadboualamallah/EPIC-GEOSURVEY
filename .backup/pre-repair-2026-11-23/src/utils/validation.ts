/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Language } from '../i18n/translations.ts';

export function isValidEmail(email: string): boolean {
  if (!email.trim()) return true; // optional unless explicitly required
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export function isValidPhone(phone: string): boolean {
  if (!phone.trim()) return true;
  const digits = phone.replace(/[\s()+-]/g, '');
  return digits.length >= 8;
}

export function isValidDateRange(startDate?: string, endDate?: string): boolean {
  if (!startDate || !endDate) return true;
  return endDate >= startDate;
}

export function isValidTimeRange(startTime?: string, endTime?: string): boolean {
  if (!startTime || !endTime) return true;
  return endTime > startTime;
}

export function msg(
  lang: Language,
  ar: string,
  fr: string,
  en?: string
): string {
  if (lang === 'ar') return ar;
  if (lang === 'fr') return fr;
  return en || fr;
}
