import type { BadgeTone } from '@/shared/ui/badge';

import type { TicketPriority, TicketStatus } from './domain';

/** Badge tones of the support vocabularies (status + color, never color alone: the label is always shown). */
export const STATUS_TONE: Record<TicketStatus, BadgeTone> = {
  open: 'info',
  in_progress: 'accent',
  waiting_clinic: 'warning',
  resolved: 'success',
  closed: 'neutral',
};

export const PRIORITY_TONE: Record<TicketPriority, BadgeTone> = {
  low: 'neutral',
  normal: 'info',
  high: 'warning',
  urgent: 'danger',
};
