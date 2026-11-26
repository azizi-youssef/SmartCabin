import { NextResponse, type NextRequest } from 'next/server';

import { searchSubscriptionPayments } from '@/modules/platform/finance';
import { csvLine, EXPORT_MAX_ROWS, EXPORT_PAGE_SIZE, parsePaymentFilters } from '@/modules/platform/finance-filters';

/**
 * CSV export of the subscription payments list (same filters as /platform/finance). The session is
 * the caller's own: every row comes through platform_search_subscription_payments, which requires a
 * platform admin with MFA, so this handler has no authorization of its own to forget. Organization
 * data and amounts only. Cells that a spreadsheet would run as a formula are neutralized.
 */
export const dynamic = 'force-dynamic';

const HEADERS = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' };
const COLUMNS = ['date', 'clinique', 'formule', 'type', 'montant_mad', 'mode', 'reference', 'rembourse_mad', 'note', 'saisi_par'];

export async function GET(request: NextRequest) {
  const filters = parsePaymentFilters(Object.fromEntries(request.nextUrl.searchParams));
  const lines = [csvLine(COLUMNS)];
  let total = Infinity;
  for (let offset = 0; offset < Math.min(total, EXPORT_MAX_ROWS); offset += EXPORT_PAGE_SIZE) {
    const page = await searchSubscriptionPayments(filters, EXPORT_PAGE_SIZE, offset);
    if (page.status === 'unavailable') return NextResponse.json({ error: 'UNAVAILABLE' }, { status: 503, headers: HEADERS });
    if (page.status === 'error') {
      const forbidden = page.code === 'FORBIDDEN' || page.code === 'MFA_REQUIRED' || page.code === 'UNAUTHENTICATED';
      return NextResponse.json({ error: page.code }, { status: forbidden ? 403 : 500, headers: HEADERS });
    }
    total = page.data.total;
    for (const p of page.data.rows) {
      lines.push(csvLine([
        p.paidOn, p.clinicName, p.planCode, p.kind, p.kind === 'refund' ? `-${p.amountMad}` : p.amountMad, p.method, p.reference,
        p.refundedMad, p.note, p.recordedBy,
      ]));
    }
    if (page.data.rows.length < EXPORT_PAGE_SIZE) break;
  }
  const stamp = new Date().toISOString().slice(0, 10);
  // A BOM so Excel reads the accents as UTF-8.
  return new NextResponse(`﻿${lines.join('\r\n')}\r\n`, {
    headers: { ...HEADERS, 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="paiements-abonnements-${stamp}.csv"` },
  });
}
