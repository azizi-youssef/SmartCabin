import { describe, expect, it } from 'vitest';

import { changeRatio, csvCell, csvLine, exportHref, financeHref, NO_PAYMENT_FILTERS, parsePaymentFilters } from './finance-filters';

describe('payment filters', () => {
  it('ignores invalid values, swaps reversed dates and keeps the rest in the address', () => {
    const f = parsePaymentFilters({ q: '  Al   Amal ', type: 'gift', mode: 'cash', du: '2026-03-10', au: '2026-02-01', page: 'x' });
    expect(f).toEqual({ q: 'Al Amal', kind: null, method: 'cash', from: '2026-02-01', to: '2026-03-10', page: 1 });
    expect(financeHref(f)).toBe('/platform/finance?q=Al+Amal&mode=cash&du=2026-02-01&au=2026-03-10');
    expect(financeHref(NO_PAYMENT_FILTERS)).toBe('/platform/finance');
    expect(financeHref(f, { page: 3 })).toContain('page=3');
    expect(parsePaymentFilters({ du: '2026-02-30' }).from).toBeNull();
  });

  it('exports the whole selection, never a page', () => {
    const f = { ...parsePaymentFilters({ type: 'refund', page: '4' }) };
    expect(exportHref(f)).toBe('/api/platform/payments?type=refund');
    expect(exportHref(NO_PAYMENT_FILTERS)).toBe('/api/platform/payments');
  });
});

describe('money helpers', () => {
  it('compares to a previous figure, null without a positive base', () => {
    expect(changeRatio('1250.00', '1000.00')).toBe(0.25);
    expect(changeRatio('500.00', '1000.00')).toBe(-0.5);
    expect(changeRatio('500.00', '0.00')).toBeNull();
  });
});

describe('CSV', () => {
  it('quotes separators and quotes, and neutralizes spreadsheet formulas', () => {
    expect(csvCell('Cabinet Al Amal')).toBe('Cabinet Al Amal');
    expect(csvCell('Dr "Karim", Nador')).toBe('"Dr ""Karim"", Nador"');
    expect(csvCell('=HYPERLINK("http://x")')).toBe(`"'=HYPERLINK(""http://x"")"`);
    expect(csvCell('+1+1')).toBe("\"'+1+1\"");
    expect(csvCell('@SUM(A1)')).toBe("\"'@SUM(A1)\"");
    expect(csvCell('-5+2')).toBe("\"'-5+2\"");
    // Real numbers stay numbers, signed refunds included.
    expect(csvCell('-150.00')).toBe('-150.00');
    expect(csvCell(400.5)).toBe('400.5');
    expect(csvCell(null)).toBe('');
    expect(csvLine(['2026-11-26', 'Clinique; test', null, 'x'])).toBe('2026-11-26,"Clinique; test",,x');
  });
});
