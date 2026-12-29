import { describe, expect, it } from 'vitest';
import { addCalendarDays, HEATING_PLAN_CATALOG, normalizeE164, remainingDays, validCpf } from '../src/lib/heating-domain';

describe('regras de Aquecimento', () => {
  it('mantém os três planos e os preços contratados', () => { expect(HEATING_PLAN_CATALOG.map(p => [p.days, p.priceCents])).toEqual([[3,1500],[7,2500],[30,4000]]); });
  it('normaliza telefone conforme país e rejeita telefone inválido', () => { expect(normalizeE164('11987654321','BR')).toBe('+5511987654321'); expect(normalizeE164('123','BR')).toBeNull(); });
  it('calcula dias restantes e soma dias corridos', () => { const now = new Date('2026-01-01T00:00:00Z'); expect(remainingDays(new Date('2026-01-03T00:00:00Z'),now)).toBe(2); expect(addCalendarDays(now,3).toISOString()).toBe('2026-01-04T00:00:00.000Z'); });
  it('valida CPF com dígitos verificadores', () => { expect(validCpf('529.982.247-25')).toBe(true); expect(validCpf('111.111.111-11')).toBe(false); });
});
