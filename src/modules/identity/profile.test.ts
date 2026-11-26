import { describe, expect, it } from 'vitest';

import { phoneToStore, profileSchema } from './profile';

describe('profile form rules', () => {
  const ok = { fullName: 'Admin Plateforme', phone: '', locale: 'fr' } as const;

  it('accepts a name of 2 to 120 characters, an optional phone and fr or ar', () => {
    expect(profileSchema.safeParse(ok).success).toBe(true);
    expect(profileSchema.safeParse({ ...ok, locale: 'ar', phone: '06 12 34 56 78' }).success).toBe(true);
    expect(profileSchema.safeParse({ ...ok, fullName: ' A ' }).success).toBe(false);
    expect(profileSchema.safeParse({ ...ok, fullName: 'x'.repeat(121) }).success).toBe(false);
    expect(profileSchema.safeParse({ ...ok, locale: 'en' }).success).toBe(false);
    expect(profileSchema.safeParse({ ...ok, phone: '12345' }).success).toBe(false);
  });

  it('stores the phone in E.164, or nothing', () => {
    expect(phoneToStore('06 12 34 56 78')).toBe('+212612345678');
    expect(phoneToStore('+33 6 12 34 56 78')).toBe('+33612345678');
    expect(phoneToStore('   ')).toBeNull();
  });
});
