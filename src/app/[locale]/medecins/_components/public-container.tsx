import type { ComponentPropsWithoutRef } from 'react';

import { cn } from '@/shared/lib/cn';

/**
 * The one width of the public directory pages: header, hero and content share it, so their edges line
 * up. At most 1280 px (`max-w-7xl`), with a gutter of 16 px on phones, 24 px from `sm` and 32 px from
 * `lg`. The first version capped every part at `max-w-5xl` (1024 px), on its own, in four places.
 */
export function PublicContainer({
  as: Tag = 'div',
  className,
  ...props
}: { as?: 'div' | 'main' } & ComponentPropsWithoutRef<'div'>) {
  return <Tag className={cn('mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8', className)} {...props} />;
}
