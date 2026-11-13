import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { DayProgress, dayProgress } from './day-progress';

describe('day progress meter', () => {
  it('counts completed against every appointment still expected, cancellations excluded', () => {
    expect(dayProgress({ total: 12, completed: 4, cancelled: 2 })).toEqual({ done: 4, expected: 10 });
    expect(dayProgress({ total: 3, completed: 0, cancelled: 3 })).toEqual({ done: 0, expected: 0 });
  });

  it('draws nothing when nothing is expected, and an empty track at zero', () => {
    const none = render(<DayProgress done={0} expected={0} label="0 sur 0" />);
    expect(none.container.innerHTML).toBe('');
    const zero = render(<DayProgress done={0} expected={5} label="0 terminé sur 5 attendus" />);
    expect(zero.container.querySelector('[aria-hidden] > div')).toBeNull();
    expect(zero.getByText('0 terminé sur 5 attendus')).toBeTruthy();
  });

  it('fills in proportion, never past the end, and keeps the bar out of the accessibility tree', () => {
    const { container } = render(<DayProgress done={3} expected={4} label="3 terminés sur 4 attendus" />);
    const bar = container.querySelector('[aria-hidden]');
    expect(bar?.getAttribute('title')).toBe('3 terminés sur 4 attendus');
    expect((bar?.firstElementChild as HTMLElement).style.width).toBe('75%');
    const over = render(<DayProgress done={6} expected={4} label="x" />);
    expect((over.container.querySelector('[aria-hidden] > div') as HTMLElement).style.width).toBe('100%');
  });
});
