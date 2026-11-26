import { expect, test } from '@playwright/test';

import { base32Decode, msLeftInStep, totp } from './helpers/totp';

// RFC 6238, appendix B (HMAC-SHA1, secret "12345678901234567890", 8 digits).
const RFC_SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

test.describe('TOTP helper (RFC 6238)', () => {
  test('decodes base32', () => {
    expect(base32Decode(RFC_SECRET).toString('ascii')).toBe('12345678901234567890');
    // 16 base32 characters are 10 bytes; case, spaces, dashes and padding are ignored.
    expect(base32Decode('gezd gnbv-gy3t qojq====').toString('ascii')).toBe('1234567890');
  });

  test('matches the RFC test vectors', () => {
    const at = (seconds: number, digits: number) => totp(RFC_SECRET, seconds * 1000, digits);
    expect(at(59, 8)).toBe('94287082');
    expect(at(1111111109, 8)).toBe('07081804');
    expect(at(1234567890, 8)).toBe('89005924');
    expect(at(2000000000, 8)).toBe('69279037');
    expect(at(59, 6)).toBe('287082');
  });

  test('keeps leading zeros and counts down the step', () => {
    expect(totp(RFC_SECRET, 1111111109 * 1000)).toBe('081804');
    expect(msLeftInStep(0)).toBe(30_000);
    expect(msLeftInStep(29_999)).toBe(1);
  });

  test('refuses a secret that is not base32', () => {
    expect(() => base32Decode('not*base32')).toThrow(/base32/);
  });
});
