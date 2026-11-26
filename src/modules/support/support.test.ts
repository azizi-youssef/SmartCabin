import { describe, expect, it } from 'vitest';

import ar from '../../../messages/ar.json';
import fr from '../../../messages/fr.json';

import {
  activeTicketFilterCount, isActive, newTicketSchema, NO_TICKET_FILTERS, parseTicketFilters, statusMoves, supportHref, TICKET_CATEGORIES,
  TICKET_PRIORITIES, TICKET_STATUSES,
} from './domain';

describe('support status moves', () => {
  it('lets a ticket move anywhere active, reopen from resolved, and never leave closed', () => {
    expect(statusMoves('open')).toEqual(['in_progress', 'waiting_clinic', 'resolved', 'closed']);
    expect(statusMoves('waiting_clinic')).toContain('in_progress');
    expect(statusMoves('resolved')).toEqual(['open', 'closed']);
    expect(statusMoves('closed')).toEqual([]);
    for (const s of TICKET_STATUSES) expect(statusMoves(s)).not.toContain(s);
    expect(TICKET_STATUSES.filter(isActive)).toEqual(['open', 'in_progress', 'waiting_clinic']);
  });
});

describe('support list filters', () => {
  it('opens on the active tickets and keeps filters in the address', () => {
    expect(parseTicketFilters({})).toEqual(NO_TICKET_FILTERS);
    expect(supportHref(NO_TICKET_FILTERS)).toBe('/platform/support');
    const f = parseTicketFilters({ q: ' facture  ', statut: 'tous', priorite: 'urgent', assigne: 'me', page: '2' });
    expect(f).toEqual({ q: 'facture', status: null, priority: 'urgent', assignee: 'me', page: 2 });
    expect(supportHref(f)).toBe('/platform/support?q=facture&statut=tous&priorite=urgent&assigne=me');
    expect(supportHref(f, { page: 2 })).toBe('/platform/support?q=facture&statut=tous&priorite=urgent&assigne=me&page=2');
    expect(activeTicketFilterCount(NO_TICKET_FILTERS)).toBe(0);
    expect(activeTicketFilterCount(f)).toBe(4);
  });

  it('ignores invalid values', () => {
    expect(parseTicketFilters({ statut: 'nope', priorite: 'critical', assigne: 'bob', page: '0' })).toEqual(NO_TICKET_FILTERS);
  });
});

describe('new ticket form', () => {
  it('needs a subject of 3 to 120 characters, a known category and a message of at most 2,000', () => {
    const ok = { subject: 'Facture bloquée', category: 'billing', body: 'Bonjour' } as const;
    expect(newTicketSchema.safeParse(ok).success).toBe(true);
    expect(newTicketSchema.safeParse({ ...ok, subject: 'ab' }).success).toBe(false);
    expect(newTicketSchema.safeParse({ ...ok, category: 'gossip' }).success).toBe(false);
    expect(newTicketSchema.safeParse({ ...ok, body: '   ' }).success).toBe(false);
    expect(newTicketSchema.safeParse({ ...ok, body: 'x'.repeat(2001) }).success).toBe(false);
  });
});

describe('support wording', () => {
  it.each([['fr', fr], ['ar', ar]] as const)('has every status, priority and category in %s, and the clinic wording for each status', (_name, messages) => {
    const s = messages.support;
    for (const status of TICKET_STATUSES) {
      expect(s.status[status], status).toBeTruthy();
      expect(s.clinicStatus[status], status).toBeTruthy();
    }
    for (const p of TICKET_PRIORITIES) expect(s.priority[p], p).toBeTruthy();
    for (const c of TICKET_CATEGORIES) expect(s.categories[c], c).toBeTruthy();
  });

  it('never shows the clinic a priority, an assignee or an internal note in its own wording', () => {
    // The clinic sees its own status vocabulary: nothing says "internal", "priority" or who handles it.
    for (const text of Object.values(fr.support.clinicStatus)) expect(text).not.toMatch(/interne|priorité|assign/i);
  });
});
