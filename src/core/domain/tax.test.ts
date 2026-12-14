import { describe, expect, it } from 'vitest';
import { calculateTax } from './tax';

describe('calculateTax', () => {
  it('extrae IVA 16% de un precio con impuestos incluidos', () => {
    const result = calculateTax(11_600, 1, {
      ivaBasisPoints: 1_600,
      iepsBasisPoints: 0,
      iepsFixedCentsPerUnit: 0,
      pricesIncludeTax: true,
    });

    expect(result).toEqual({
      baseCents: 10_000,
      ivaCents: 1_600,
      iepsCents: 0,
      totalCents: 11_600,
      ivaExempt: false,
    });
  });

  it('trata IVA 0% como tasa cero sin marcar exento', () => {
    const result = calculateTax(1_200, 1, {
      ivaBasisPoints: 0,
      iepsBasisPoints: 0,
      iepsFixedCentsPerUnit: 0,
      pricesIncludeTax: true,
    });

    expect(result.ivaCents).toBe(0);
    expect(result.ivaExempt).toBe(true);
    expect(result.baseCents).toBe(1_200);
  });

  it('marca IVA exento cuando la tasa es -1', () => {
    const result = calculateTax(1_200, 1, {
      ivaBasisPoints: -1,
      iepsBasisPoints: 0,
      iepsFixedCentsPerUnit: 0,
      pricesIncludeTax: true,
    });

    expect(result.ivaExempt).toBe(true);
    expect(result.ivaCents).toBe(0);
    expect(result.totalCents).toBe(1_200);
  });

  it('calcula IEPS porcentual antes del IVA sobre un precio incluido', () => {
    const result = calculateTax(1_900, 1, {
      ivaBasisPoints: 1_600,
      iepsBasisPoints: 800,
      iepsFixedCentsPerUnit: 0,
      pricesIncludeTax: true,
    });

    expect(result.baseCents + result.iepsCents + result.ivaCents).toBe(1_900);
    expect(result.baseCents).toBe(1_517);
    expect(result.iepsCents).toBe(121);
    expect(result.ivaCents).toBe(262);
  });

  it('calcula IEPS en cuota fija por unidad', () => {
    const result = calculateTax(4_200, 1, {
      ivaBasisPoints: 1_600,
      iepsBasisPoints: 0,
      iepsFixedCentsPerUnit: 322,
      pricesIncludeTax: true,
    });

    expect(result).toEqual({
      baseCents: 3_299,
      ivaCents: 579,
      iepsCents: 322,
      totalCents: 4_200,
      ivaExempt: false,
    });
  });

  it('calcula una línea a granel de 0.250 kg', () => {
    const result = calculateTax(823, 0.25, {
      ivaBasisPoints: 0,
      iepsBasisPoints: 0,
      iepsFixedCentsPerUnit: 0,
      pricesIncludeTax: true,
    });

    expect(result.totalCents).toBe(823);
    expect(result.baseCents).toBe(823);
  });

  it('calcula precios sin impuestos incluidos', () => {
    const result = calculateTax(10_000, 1, {
      ivaBasisPoints: 1_600,
      iepsBasisPoints: 0,
      iepsFixedCentsPerUnit: 0,
      pricesIncludeTax: false,
    });

    expect(result.baseCents).toBe(10_000);
    expect(result.ivaCents).toBe(1_600);
    expect(result.totalCents).toBe(11_600);
  });

  it('rechaza una cuota fija de IEPS mayor al precio', () => {
    expect(() =>
      calculateTax(100, 1, {
        ivaBasisPoints: 1_600,
        iepsBasisPoints: 0,
        iepsFixedCentsPerUnit: 500,
        pricesIncludeTax: true,
      }),
    ).toThrowError(/cuota fija de IEPS/);
  });

  it('rechaza cantidades no positivas', () => {
    expect(() =>
      calculateTax(100, 0, {
        ivaBasisPoints: 1_600,
        iepsBasisPoints: 0,
        iepsFixedCentsPerUnit: 0,
        pricesIncludeTax: true,
      }),
    ).toThrowError(/cantidad/i);
  });
});
