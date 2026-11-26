import 'server-only';

import { createHmac, timingSafeEqual } from 'node:crypto';

import { DOCUMENT_LINK_TTL_SECONDS, documentLinkPayload } from './domain';

/*
 * Signed, short-lived links to a prescription document (HMAC-SHA256). The link is bound to the
 * document, to the person it was made for and to an expiry. It is not a credential on its own: the
 * route that serves it also needs that person's signed-in session and the database re-checks the
 * permission, MFA and patient scope on every download. A link leaked or kept in a history stops working
 * after two minutes and for anyone else.
 */
const MIN_SECRET_LENGTH = 32;

export function documentLinkSecret(): string | null {
  const secret = process.env['DOCUMENT_URL_SECRET'] ?? '';
  return secret.length >= MIN_SECRET_LENGTH ? secret : null;
}

export function signDocumentLink(secret: string, id: string, userId: string, now = Date.now()): { path: string; expiresAt: number } {
  const exp = Math.floor(now / 1000) + DOCUMENT_LINK_TTL_SECONDS;
  const sig = createHmac('sha256', secret).update(documentLinkPayload(id, userId, exp)).digest('hex');
  return { path: `/api/prescriptions/${id}/document?u=${userId}&exp=${exp}&sig=${sig}`, expiresAt: exp };
}

export type LinkCheck = { ok: true } | { ok: false; reason: 'malformed' | 'expired' | 'signature' };

export function verifyDocumentLink(secret: string, input: { id: string; userId: string | null; exp: string | null; sig: string | null }, now = Date.now()): LinkCheck {
  const exp = Number(input.exp);
  if (!input.userId || !input.sig || !/^[0-9a-f]{64}$/.test(input.sig) || !Number.isInteger(exp)) return { ok: false, reason: 'malformed' };
  if (exp * 1000 < now) return { ok: false, reason: 'expired' };
  const expected = createHmac('sha256', secret).update(documentLinkPayload(input.id, input.userId, exp)).digest();
  const given = Buffer.from(input.sig, 'hex');
  return given.length === expected.length && timingSafeEqual(given, expected) ? { ok: true } : { ok: false, reason: 'signature' };
}
