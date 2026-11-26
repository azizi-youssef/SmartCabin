import type { BadgeTone } from '@/shared/ui/badge';

import type { PrescriptionStatus } from './domain';

/** Badge tones of the prescription statuses (the label is always shown with it). */
export const STATUS_TONE: Record<PrescriptionStatus, BadgeTone> = {
  draft: 'warning',
  signed: 'success',
  cancelled: 'danger',
  archived: 'neutral',
};
