import { describe, expect, it } from 'vitest';

import { denseSpan } from './metric-grid';

/** Spans per breakpoint for a strip of `count` cells: phone (2 columns) and tablet (6 columns, `sm` to `xl`). */
function spans(count: number) {
  return Array.from({ length: count }, (_, i) => {
    const classes = denseSpan(i, count).split(' ').filter(Boolean);
    const phone = classes.includes('max-sm:col-span-2') ? 2 : 1;
    const tablet = Number(/sm:max-xl:col-span-(\d)/.exec(classes.join(' '))?.[1] ?? 1);
    return { phone, tablet };
  });
}

describe('denseSpan (no cell next to an empty one)', () => {
  for (const count of [2, 3, 4, 5, 6, 7]) {
    it(`fills every row of a strip of ${count}`, () => {
      const cells = spans(count);
      // Phone: rows of two columns. Tablet: rows of six "half-thirds". Both always complete.
      expect(cells.reduce((sum, c) => sum + c.phone, 0) % 2, `phone: ${count} cells`).toBe(0);
      expect(cells.reduce((sum, c) => sum + c.tablet, 0) % 6, `tablet: ${count} cells`).toBe(0);
    });
  }

  it('the five cells of the dashboard: 2+2+1 span 2 on a phone, and 2+2+2 then 3+3 on a tablet', () => {
    const cells = spans(5);
    expect(cells.map((c) => c.phone)).toEqual([1, 1, 1, 1, 2]);
    expect(cells.map((c) => c.tablet)).toEqual([2, 2, 2, 3, 3]);
  });
});
