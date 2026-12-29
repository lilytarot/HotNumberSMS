import { getCountries, getCountryCallingCode, parsePhoneNumberFromString } from 'libphonenumber-js';

export const HEATING_PLAN_CATALOG = [
  { id: '3d', name: '3 dias', days: 3, priceCents: 1500 },
  { id: '7d', name: '7 dias', days: 7, priceCents: 2500 },
  { id: '30d', name: '30 dias', days: 30, priceCents: 4000 },
] as const;

const regionNames = new Intl.DisplayNames(['pt-BR'], { type: 'region' });

export function listPhoneCountries() {
  return getCountries().map((code) => ({ code, name: regionNames.of(code) || code, callingCode: getCountryCallingCode(code) }))
    .filter((country) => /^[A-Z]{2}$/.test(country.code))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

export function normalizeE164(input: unknown, countryCode: unknown): string | null {
  if (typeof input !== 'string') return null;
  const region = typeof countryCode === 'string' && /^[A-Z]{2}$/.test(countryCode.toUpperCase()) ? countryCode.toUpperCase() : undefined;
  const parsed = parsePhoneNumberFromString(input, region as never);
  return parsed?.isValid() ? parsed.number : null;
}

export function countryNamePtBR(code: string) {
  return regionNames.of(code.toUpperCase()) || code.toUpperCase();
}

export function remainingDays(expiresAt: Date | null, now = new Date()) {
  if (!expiresAt) return 0;
  return Math.max(0, Math.ceil((expiresAt.getTime() - now.getTime()) / 86_400_000));
}

export function addCalendarDays(date: Date, days: number) {
  const result = new Date(date);
  result.setUTCDate(result.getUTCDate() + days);
  return result;
}

export function validCpf(value: string) {
  const cpf = value.replace(/\D/g, '');
  if (!/^\d{11}$/.test(cpf) || /^(\d)\1{10}$/.test(cpf)) return false;
  for (let length = 9; length <= 10; length++) {
    let sum = 0;
    for (let index = 0; index < length; index++) sum += Number(cpf[index]) * (length + 1 - index);
    const digit = (sum * 10) % 11 % 10;
    if (digit !== Number(cpf[length])) return false;
  }
  return true;
}

export const CONSENT_TEXT = 'Autorizo o recebimento de mensagens contratadas da HotNumber neste número durante a vigência do plano. Posso solicitar o cancelamento a qualquer momento respondendo SAIR.';
