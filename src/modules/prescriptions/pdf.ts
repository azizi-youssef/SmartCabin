import { degrees, PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from 'pdf-lib';

import { pdfText } from './domain';
import type { PrescriptionFile } from './file';

/*
 * The prescription document (A4, French, Latin text only: the standard Helvetica font). Clinic identity,
 * doctor identity, patient identity, date, the medication lines, the doctor's additional instructions, a
 * box for the doctor's handwritten signature and stamp, and an integrity reference.
 *
 * What the document does NOT claim: it is not a qualified electronic signature. The text says so, and
 * leaves the signature to the doctor's hand. A cancelled or replaced prescription is stamped "ANNULÉE"
 * when it is served (the stored copy of the signed document is never rewritten).
 */
const A4 = { width: 595.28, height: 841.89 } as const;
const MARGIN = 48;
const INK = rgb(0.07, 0.1, 0.13);
const MUTED = rgb(0.38, 0.43, 0.48);
const LINE = rgb(0.82, 0.85, 0.88);
const ACCENT = rgb(0.06, 0.45, 0.4);
const DANGER = rgb(0.72, 0.16, 0.16);

export const PDF_NOTICE =
  'Document établi électroniquement par le médecin. Il ne constitue pas une signature électronique qualifiée : ' +
  'la signature manuscrite et le cachet du médecin restent nécessaires à sa présentation.';

function formatDate(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone, numberingSystem: 'latn' }).format(new Date(iso));
}

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const out: string[] = [];
  for (const paragraph of pdfText(text).split('\n')) {
    let line = '';
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      // A word longer than the line is cut where it no longer fits.
      let rest = word;
      while (font.widthOfTextAtSize(rest, size) > width) {
        let cut = rest.length - 1;
        while (cut > 1 && font.widthOfTextAtSize(rest.slice(0, cut), size) > width) cut -= 1;
        if (line) {
          out.push(line);
          line = '';
        }
        out.push(rest.slice(0, cut));
        rest = rest.slice(cut);
      }
      const next = line ? `${line} ${rest}` : rest;
      if (font.widthOfTextAtSize(next, size) <= width) line = next;
      else {
        out.push(line);
        line = rest;
      }
    }
    out.push(line);
  }
  return out;
}

export interface PdfOptions {
  /** Stamp the document "ANNULÉE": a cancelled prescription must not look valid. */
  voided?: boolean;
}

export async function buildPrescriptionPdf(file: PrescriptionFile, options: PdfOptions = {}): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const rx = file.prescription;
  const tz = file.clinic.timezone;
  const contentWidth = A4.width - MARGIN * 2;
  pdf.setTitle(`Ordonnance ${rx.number ?? ''}`.trim());
  pdf.setProducer('SmartCabin');
  pdf.setCreator('SmartCabin');
  pdf.setSubject('Ordonnance');

  let page: PDFPage = pdf.addPage([A4.width, A4.height]);
  let y = A4.height - MARGIN;

  const text = (value: string, x: number, size: number, font = regular, color = INK) => {
    page.drawText(pdfText(value), { x, y, size, font, color });
  };
  const newPage = () => {
    page = pdf.addPage([A4.width, A4.height]);
    y = A4.height - MARGIN;
    text(`Ordonnance ${rx.number ?? ''} (suite)`, MARGIN, 9, regular, MUTED);
    y -= 22;
  };
  const room = (needed: number) => {
    if (y - needed < MARGIN + 60) newPage();
  };
  const rule = () => {
    page.drawLine({ start: { x: MARGIN, y }, end: { x: A4.width - MARGIN, y }, thickness: 0.6, color: LINE });
  };
  const paragraph = (value: string, x: number, size: number, font = regular, color = INK, width = contentWidth - (x - MARGIN), gap = size * 1.35) => {
    for (const line of wrap(value, font, size, width)) {
      room(gap);
      text(line, x, size, font, color);
      y -= gap;
    }
  };

  // ---- Header: clinic on the left, title and number on the right
  const c = file.clinic;
  const headerTop = y;
  text(c.display_name, MARGIN, 15, bold);
  y -= 18;
  const clinicLines = [
    c.legal_name && c.legal_name !== c.display_name ? c.legal_name : null,
    [c.address_line, c.city].filter(Boolean).join(', '),
    [c.phone ? `Tél. ${c.phone}` : null, c.email].filter(Boolean).join('   '),
    c.ice ? `ICE ${c.ice}` : null,
  ].filter((v): v is string => Boolean(v));
  for (const line of clinicLines) {
    text(line, MARGIN, 9.5, regular, MUTED);
    y -= 12.5;
  }
  const after = y;
  y = headerTop;
  const title = 'ORDONNANCE';
  page.drawText(title, { x: A4.width - MARGIN - bold.widthOfTextAtSize(title, 17), y, size: 17, font: bold, color: ACCENT });
  y -= 18;
  const meta = [
    rx.number ? `N° ${rx.number}` : 'Brouillon',
    rx.version > 1 ? `Version ${rx.version}` : null,
    `Date : ${formatDate(rx.signed_at ?? rx.created_at, tz)}`,
  ].filter((v): v is string => Boolean(v));
  for (const line of meta) {
    page.drawText(line, { x: A4.width - MARGIN - regular.widthOfTextAtSize(line, 10), y, size: 10, font: regular, color: INK });
    y -= 13;
  }
  y = Math.min(after, y) - 8;
  rule();
  y -= 20;

  // ---- Doctor and patient
  const d = file.doctor;
  const p = file.patient;
  const blockTop = y;
  text('Médecin prescripteur', MARGIN, 8.5, bold, MUTED);
  y -= 14;
  text(`Dr ${d.full_name}`, MARGIN, 11.5, bold);
  y -= 14;
  for (const line of [d.specialty_fr, d.inpe ? `INPE ${d.inpe}` : null].filter((v): v is string => Boolean(v))) {
    text(line, MARGIN, 9.5, regular, MUTED);
    y -= 12.5;
  }
  const doctorEnd = y;
  y = blockTop;
  const col2 = MARGIN + contentWidth / 2 + 10;
  text('Patient', col2, 8.5, bold, MUTED);
  y -= 14;
  text(`${p.first_name} ${p.last_name}`, col2, 11.5, bold);
  y -= 14;
  const dob = p.date_of_birth ? `Né(e) le ${formatDate(`${p.date_of_birth}T12:00:00Z`, 'UTC')}` : null;
  for (const line of [dob, `Dossier ${p.file_number}`].filter((v): v is string => Boolean(v))) {
    text(line, col2, 9.5, regular, MUTED);
    y -= 12.5;
  }
  y = Math.min(doctorEnd, y) - 10;
  rule();
  y -= 22;

  // ---- Medications
  if (file.items.length === 0) {
    text('Aucun médicament.', MARGIN, 10, regular, MUTED);
    y -= 16;
  }
  file.items.forEach((item, index) => {
    room(54);
    const label = `${index + 1}.`;
    text(label, MARGIN, 11, bold, ACCENT);
    const nameLine = [item.name, item.strength, item.form].filter(Boolean).join('  ·  ');
    paragraph(nameLine, MARGIN + 20, 11.5, bold, INK, contentWidth - 20, 15);
    const posology = [item.dosage, item.frequency].filter(Boolean).join(', ');
    if (posology) paragraph(`Posologie : ${posology}`, MARGIN + 20, 10, regular, INK, contentWidth - 20, 13.5);
    if (item.duration) paragraph(`Durée : ${item.duration}`, MARGIN + 20, 10, regular, INK, contentWidth - 20, 13.5);
    if (item.instructions) paragraph(`Conseils : ${item.instructions}`, MARGIN + 20, 9.5, regular, MUTED, contentWidth - 20, 13);
    y -= 8;
  });

  if (rx.instructions) {
    room(40);
    y -= 4;
    rule();
    y -= 16;
    text('Instructions complémentaires', MARGIN, 9, bold, MUTED);
    y -= 14;
    paragraph(rx.instructions, MARGIN, 10, regular, INK, contentWidth, 13.5);
  }

  // ---- Signature box and notices (kept together on the last page)
  room(150);
  y -= 16;
  const boxWidth = 210;
  const boxHeight = 78;
  page.drawRectangle({ x: A4.width - MARGIN - boxWidth, y: y - boxHeight, width: boxWidth, height: boxHeight, borderColor: LINE, borderWidth: 0.8 });
  page.drawText('Signature et cachet du médecin', { x: A4.width - MARGIN - boxWidth + 8, y: y - 13, size: 8.5, font: bold, color: MUTED });
  y -= boxHeight + 16;
  paragraph(PDF_NOTICE, MARGIN, 8, regular, MUTED, contentWidth, 10.5);
  if (rx.content_hash) {
    y -= 2;
    paragraph(`Référence d'intégrité (SHA-256) : ${rx.content_hash.slice(0, 32)}…  ·  établi avec SmartCabin`, MARGIN, 7.5, regular, MUTED, contentWidth, 10);
  }

  // ---- Page numbers, and the cancelled stamp
  const pages = pdf.getPages();
  pages.forEach((pg, i) => {
    const label = `Page ${i + 1}/${pages.length}`;
    pg.drawText(label, { x: A4.width / 2 - regular.widthOfTextAtSize(label, 8) / 2, y: 24, size: 8, font: regular, color: MUTED });
    if (options.voided) {
      pg.drawText('ANNULÉE', { x: 110, y: 300, size: 96, font: bold, color: DANGER, opacity: 0.22, rotate: degrees(35) });
    }
  });

  return pdf.save();
}
