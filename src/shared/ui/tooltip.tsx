'use client';

import { Tooltip as TooltipPrimitive } from 'radix-ui';
import type { ComponentProps, ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';

/**
 * A short explanation shown on hover and on keyboard focus of its trigger (the child, which must be
 * focusable: a button, a link or an element with tabIndex 0). It never holds anything that is needed to
 * use the page: the same words must be reachable without it (screen-reader text, a visible label).
 */
export function Tooltip({
  content,
  children,
  side = 'bottom',
  className,
}: {
  content: ReactNode;
  children: ReactNode;
  side?: ComponentProps<typeof TooltipPrimitive.Content>['side'];
  className?: string;
}) {
  return (
    <TooltipPrimitive.Provider delayDuration={150}>
      <TooltipPrimitive.Root>
        <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
        <TooltipPrimitive.Portal>
          <TooltipPrimitive.Content
            side={side}
            sideOffset={6}
            collisionPadding={12}
            className={cn('z-50 max-w-xs rounded-md bg-primary px-3 py-2 text-small text-primary-fg shadow-popover', className)}
          >
            {content}
            <TooltipPrimitive.Arrow aria-hidden className="fill-primary" />
          </TooltipPrimitive.Content>
        </TooltipPrimitive.Portal>
      </TooltipPrimitive.Root>
    </TooltipPrimitive.Provider>
  );
}
