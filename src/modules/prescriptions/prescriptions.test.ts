import { inflateSync } from 'node:zlib';

import { PDFDocument } from 'pdf-lib';
import { describe, expect, it, vi } from 'vitest';

import ar from '../../../messages/ar.json';
import fr from '../../../messages/fr.json';

vi.mock('server-only', () => ({}));

import { EMPTY_ITEM, hasUnsupportedText, isPdfSafe, itemsToSend, missingForSigning, pdfText, readyToSign, type PrescriptionItemInput } from './domain';
import type { PrescriptionFile } from './file';
import { PDF_NOTICE, buildPrescriptionPdf } from './pdf';
import { signDocumentLink, verifyDocumentLink } from './signed-link';

const ITEM: PrescriptionItemInput = { name: 'Paracétamol', strength: '1 g', form: 'comprimé', dosage: '1 comprimé', frequency: '3 fois par jour', duration: '5 jours', instructions: 'Après les repas' };

describe('what a prescription still lacks before signing', () => {
  it('needs one named line, each with dose, frequency and duration', () => {
    expect(readyToSign([ITEM])).toBe(true);
    expect(missingForSigning([]).empty).toBe(true);
    expect(missingForSigning([{ ...EMPTY_ITEM }]).empty).toBe(true);
    expect(missingForSigning([{ ...ITEM, dosage: '', duration: ' ' }]).lines).toEqual([{ index: 0, fields: ['dosage', 'duration'] }]);
    // A blank row is not a line: the indexes count the named ones.
    expect(missingForSigning([{ ...EMPTY_ITEM }, { ...ITEM, frequency: '' }]).lines).toEqual([{ index: 0, fields: ['frequency'] }]);
    expect(itemsToSend([{ ...EMPTY_ITEM }, { ...ITEM, name: '  Amoxicilline  ' }]).map((i) => i.name)).toEqual(['Amoxicilline']);
  });
});

describe('PDF text', () => {
  it('knows what the standard font can draw, and never drops a letter silently', () => {
    expect(isPdfSafe('Paracétamol 500 mg — œdème « » € ’')).toBe(true);
    expect(isPdfSafe('باراسيتامول')).toBe(false);
    expect(pdfText('Dose : 2 \t comprimés\r')).toBe('Dose : 2   comprimés ');
    expect(pdfText('باراسيتامول')).toBe('???????????');
    expect(hasUnsupportedText({ instructions: '', items: [ITEM] })).toBe(false);
    expect(hasUnsupportedText({ instructions: 'شرب الماء', items: [ITEM] })).toBe(true);
    expect(hasUnsupportedText({ instructions: '', items: [{ ...ITEM, name: 'دواء' }] })).toBe(true);
  });
});

const FILE: PrescriptionFile = {
  prescription: {
    id: '11111111-1111-4111-8111-111111111111', root_id: '11111111-1111-4111-8111-111111111111', version: 2, previous_id: '22222222-2222-4222-8222-222222222222',
    superseded_by: null, number: 'ORD-2026-00042', status: 'signed', instructions: 'Boire beaucoup d’eau.\nRevoir dans une semaine.', content_hash: 'a'.repeat(64),
    created_at: '2026-11-26T09:00:00Z', signed_at: '2026-11-26T09:30:00Z', cancelled_at: null, cancel_reason: null, archived_at: null, appointment_id: null,
    has_document: false, is_mine: true,
  },
  items: Array.from({ length: 12 }, (_, i) => ({
    position: i + 1, name: `Médicament numéro ${i + 1}`, strength: '500 mg', form: 'comprimé', dosage: '1 comprimé', frequency: '3 fois par jour',
    duration: '7 jours', instructions: 'À prendre pendant le repas, avec un grand verre d’eau, sans interruption même si les symptômes disparaissent avant la fin.',
  })),
  clinic: { display_name: 'Cabinet Démo Al Amal', legal_name: 'Al Amal SARL', ice: '001234567000089', address_line: '12 bd Mohammed V', city: 'Nador', phone: '+212536000000', email: 'contact@amal.example.test', timezone: 'Africa/Casablanca', slug: 'amal' },
  doctor: { id: '33333333-3333-4333-8333-333333333333', full_name: 'Amal Karimi', full_name_ar: 'أمل كريمي', inpe: '12345678', specialty_fr: 'Médecine générale', specialty_ar: 'طب عام' },
  patient: { id: '44444444-4444-4444-8444-444444444444', file_number: 'P-000123', first_name: 'Youssef', last_name: 'Bennani', first_name_ar: null, last_name_ar: null, date_of_birth: '1988-05-04', sex: 'male' },
  versions: [],
};

describe('the prescription PDF', () => {
  it('is a real, readable A4 PDF with the identities, and says it is not a qualified signature', async () => {
    const bytes = await buildPrescriptionPdf(FILE);
    expect(Buffer.from(bytes).subarray(0, 5).toString('latin1')).toBe('%PDF-');
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getTitle()).toBe('Ordonnance ORD-2026-00042');
    // Twelve long lines overflow one page: the document continues on a second page, all of A4.
    expect(pdf.getPageCount()).toBeGreaterThanOrEqual(2);
    for (const page of pdf.getPages()) expect(page.getSize()).toEqual({ width: 595.28, height: 841.89 });
    expect(PDF_NOTICE).toMatch(/pas une signature électronique qualifiée/);
    // The same data gives the same document layout (no clock or randomness in the pages).
    const again = await PDFDocument.load(await buildPrescriptionPdf(FILE));
    expect(again.getPageCount()).toBe(pdf.getPageCount());
  });

  it('draws the text of the prescription (Latin) in the page content', async () => {
    // The content streams are deflated: inflate them, then look for the text as pdf-lib writes it (hex, one byte per Latin-1 character).
    const bytes = Buffer.from(await buildPrescriptionPdf({ ...FILE, items: FILE.items.slice(0, 1) }));
    const streams = [...bytes.toString('latin1').matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)].flatMap((m) => {
      try {
        return [inflateSync(Buffer.from(m[1] ?? '', 'latin1')).toString('latin1').toUpperCase()];
      } catch {
        return [];
      }
    });
    const drawn = streams.join('\n');
    const hex = (s: string) => Buffer.from(s, 'latin1').toString('hex').toUpperCase();
    for (const needle of ['ORD-2026-00042', 'Cabinet Démo Al Amal', 'Youssef Bennani', 'Médicament numéro 1', 'Signature et cachet du médecin']) {
      expect(drawn.includes(hex(needle)), needle).toBe(true);
    }
  });

  it('survives text the font cannot draw, an empty prescription and a cancelled stamp', async () => {
    const odd = { ...FILE, items: [{ ...FILE.items[0]!, name: 'باراسيتامول', instructions: 'x'.repeat(900) }], prescription: { ...FILE.prescription, instructions: 'شرب الماء' } };
    expect((await PDFDocument.load(await buildPrescriptionPdf(odd))).getPageCount()).toBeGreaterThanOrEqual(1);
    expect((await PDFDocument.load(await buildPrescriptionPdf({ ...FILE, items: [] }))).getPageCount()).toBe(1);
    const stamped = await buildPrescriptionPdf({ ...FILE, items: FILE.items.slice(0, 2) }, { voided: true });
    const plain = await buildPrescriptionPdf({ ...FILE, items: FILE.items.slice(0, 2) });
    expect(Buffer.compare(Buffer.from(stamped), Buffer.from(plain))).not.toBe(0);
    expect(stamped.byteLength).toBeGreaterThan(plain.byteLength);
  });
});

describe('signed document links', () => {
  const secret = 's'.repeat(40);
  const id = '11111111-1111-4111-8111-111111111111';
  const user = '55555555-5555-4555-8555-555555555555';
  const parts = (path: string) => {
    const q = new URL(path, 'http://x').searchParams;
    return { id, userId: q.get('u'), exp: q.get('exp'), sig: q.get('sig') };
  };

  it('accepts a fresh link for the same document and person, for two minutes', () => {
    const now = Date.UTC(2026, 10, 26, 10, 0, 0);
    const { path, expiresAt } = signDocumentLink(secret, id, user, now);
    expect(expiresAt).toBe(Math.floor(now / 1000) + 120);
    expect(path).toMatch(new RegExp(`^/api/prescriptions/${id}/document\\?u=${user}&exp=\\d+&sig=[0-9a-f]{64}$`));
    expect(verifyDocumentLink(secret, parts(path), now + 119_000)).toEqual({ ok: true });
    expect(verifyDocumentLink(secret, parts(path), now + 121_000)).toEqual({ ok: false, reason: 'expired' });
  });

  it('refuses another document, another person, another secret, a changed expiry and garbage', () => {
    const now = Date.UTC(2026, 10, 26, 10, 0, 0);
    const p = parts(signDocumentLink(secret, id, user, now).path);
    expect(verifyDocumentLink(secret, { ...p, id: '99999999-9999-4999-8999-999999999999' }, now)).toEqual({ ok: false, reason: 'signature' });
    expect(verifyDocumentLink(secret, { ...p, userId: '66666666-6666-4666-8666-666666666666' }, now)).toEqual({ ok: false, reason: 'signature' });
    expect(verifyDocumentLink('t'.repeat(40), p, now)).toEqual({ ok: false, reason: 'signature' });
    expect(verifyDocumentLink(secret, { ...p, exp: String(Number(p.exp) + 3600) }, now)).toEqual({ ok: false, reason: 'signature' });
    expect(verifyDocumentLink(secret, { ...p, sig: 'zz' }, now)).toEqual({ ok: false, reason: 'malformed' });
    expect(verifyDocumentLink(secret, { ...p, userId: null }, now)).toEqual({ ok: false, reason: 'malformed' });
    expect(verifyDocumentLink(secret, { ...p, exp: 'abc' }, now)).toEqual({ ok: false, reason: 'malformed' });
  });
});

describe('prescription wording', () => {
  it.each([['fr', fr], ['ar', ar]] as const)('has the four statuses and the tabs in %s', (_n, m) => {
    for (const s of ['draft', 'signed', 'cancelled', 'archived'] as const) expect(m.prescriptions.status[s]).toBeTruthy();
    expect(m.patientTabs.prescriptions).toBeTruthy();
  });

  it('never calls the document a qualified electronic signature', () => {
    expect(fr.prescriptions.notLegalSignature).toMatch(/ne constitue pas une signature électronique qualifiée/);
    expect(JSON.stringify(fr.prescriptions)).not.toMatch(/signature (électronique )?(légale|qualifiée valide|certifiée)/i);
  });
});
