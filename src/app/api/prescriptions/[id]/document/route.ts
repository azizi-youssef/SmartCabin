import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { prescriptionDocument } from '@/modules/prescriptions/documents';
import { documentLinkSecret, verifyDocumentLink } from '@/modules/prescriptions/signed-link';
import { getSessionState } from '@/shared/lib/auth/session';

/**
 * A prescription's PDF behind a signed, two-minute link (see signed-link.ts). Three things must hold:
 * the signature is valid and not expired, the link was made for the person who is signed in right now,
 * and the database lets that person read the prescription (permission, MFA, scope). Nothing is cached.
 */
export const dynamic = 'force-dynamic';

const HEADERS = {
  'Cache-Control': 'private, no-store, max-age=0',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex',
  'Referrer-Policy': 'no-referrer',
};
const refuse = (status: number, error: string) => NextResponse.json({ error }, { status, headers: HEADERS });

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return refuse(404, 'NOT_FOUND');
  const secret = documentLinkSecret();
  if (!secret) return refuse(503, 'UNAVAILABLE');
  const query = request.nextUrl.searchParams;
  const link = verifyDocumentLink(secret, { id, userId: query.get('u'), exp: query.get('exp'), sig: query.get('sig') });
  if (!link.ok) return refuse(link.reason === 'expired' ? 410 : 403, link.reason === 'expired' ? 'LINK_EXPIRED' : 'FORBIDDEN');

  const state = await getSessionState();
  if (state.status === 'unavailable') return refuse(503, 'UNAVAILABLE');
  if (state.status === 'anonymous') return refuse(401, 'UNAUTHENTICATED');
  if (state.session.userId !== query.get('u')) return refuse(403, 'FORBIDDEN');

  const made = await prescriptionDocument(id);
  if (!made.ok) {
    const status = made.code === 'NOT_FOUND' ? 404 : made.code === 'FORBIDDEN' || made.code === 'MFA_REQUIRED' ? 403 : made.code === 'UNAVAILABLE' ? 503 : 409;
    return refuse(status, made.code);
  }
  return new NextResponse(Buffer.from(made.bytes), {
    headers: { ...HEADERS, 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="ordonnance-${made.number}.pdf"` },
  });
}
