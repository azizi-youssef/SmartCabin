import { cn } from '@/shared/lib/cn';

/**
 * How a dense metric strip fills its rows when the count does not divide them: the incomplete last
 * row is shared out (two columns on a phone, six "half-thirds" from `sm`), so no cell sits next to an
 * empty one. From `xl` the cells are one row. Full class names, so Tailwind can see them. Shared by the
 * strip and its placeholder, which must have the same geometry.
 */
export function denseSpan(index: number, count: number): string {
  const last = index === count - 1;
  const phone = count % 2 === 1 && last ? 'max-sm:col-span-2' : '';
  const remainder = count % 3;
  const tablet =
    remainder === 1 && last ? 'sm:max-xl:col-span-6'
    : remainder === 2 && index >= count - 2 ? 'sm:max-xl:col-span-3'
    : 'sm:max-xl:col-span-2';
  return cn(phone, tablet);
}
