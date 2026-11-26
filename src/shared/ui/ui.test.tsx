import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { ConfirmDialog } from './confirm-dialog';
import { DataTable, TableSkeleton, type Column } from './data-table';
import { Field } from './field';
import { Input } from './form-controls';
import { MetricStrip, PageHeader } from './layout';
import { HeaderSkeleton, PageSkeleton } from './page-skeleton';
import { EmptyState } from './states';

// The locale-aware Link adds the /fr or /ar prefix in the app; here it only has to be a link.
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} data-locale-link="" {...rest}>
      {children}
    </a>
  ),
}));

describe('Field', () => {
  it('wires label, hint, error and ARIA attributes to the control', () => {
    render(
      <Field id="name" label="Nom" hint="Indice" error="Champ obligatoire." required>
        <Input />
      </Field>,
    );
    const input = screen.getByLabelText(/Nom/);
    expect(input).toHaveAttribute('id', 'name');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAttribute('aria-required', 'true');
    expect(input).toHaveAttribute('aria-describedby', 'name-error');
    expect(screen.getByRole('alert')).toHaveTextContent('Champ obligatoire.');
    // The hint is replaced by the error, not stacked under it.
    expect(screen.queryByText('Indice')).not.toBeInTheDocument();
  });
});

describe('DataTable', () => {
  type Row = { id: string; name: string };
  const columns: Column<Row>[] = [
    { id: 'name', header: 'Patient', cell: (r) => r.name },
    { id: 'n', header: 'N°', align: 'end', cell: (r) => r.id },
  ];

  it('renders an accessible table with a caption and logical alignment', () => {
    render(<DataTable caption="Rendez-vous" columns={columns} rows={[{ id: '1', name: 'A' }, { id: '2', name: 'B' }]} getRowId={(r) => r.id} />);
    const table = screen.getByRole('table', { name: 'Rendez-vous' });
    expect(within(table).getAllByRole('row')).toHaveLength(3);
    expect(within(table).getByRole('columnheader', { name: 'N°' })).toHaveClass('text-end');
  });

  it('renders the empty state instead of an empty table', () => {
    render(<DataTable caption="Rendez-vous" columns={columns} rows={[]} getRowId={(r) => r.id} empty={<EmptyState title="Aucun rendez-vous" />} />);
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Aucun rendez-vous');
  });
});

describe('MetricStrip', () => {
  it('renders labels and values as a description list', () => {
    render(<MetricStrip label="Activité" metrics={[{ id: 'a', label: 'Terminés', value: '4' }, { id: 'b', label: 'Absences', value: '—' }]} />);
    const list = screen.getByLabelText('Activité');
    expect(within(list).getByText('Terminés')).toBeInTheDocument();
    expect(within(list).getByText('—')).toBeInTheDocument();
  });

  it('links a metric through the locale-aware Link, never a bare path that needs a redirect', () => {
    render(<MetricStrip label="Activité" metrics={[{ id: 'a', label: 'Factures', value: '2', href: '/w/demo/billing' }]} />);
    const link = screen.getByRole('link', { name: /Factures/ });
    expect(link).toHaveAttribute('href', '/w/demo/billing');
    expect(link).toHaveAttribute('data-locale-link');
  });
});

describe('MetricStrip, dense (the dashboard day row)', () => {
  const metrics = [
    { id: 'a', label: 'Rendez-vous du jour', value: '0', hint: 'dont 1 en retard' },
    { id: 'b', label: 'À venir', value: '0' },
  ];

  it('shows the figure at the metric size and keeps one line under every figure, empty or not', () => {
    render(<MetricStrip dense label="Activité du jour" metrics={metrics} />);
    const list = screen.getByLabelText('Activité du jour');
    const figures = [...list.querySelectorAll('dd.text-metric')];
    expect(figures).toHaveLength(2);
    const lines = [...list.querySelectorAll('dd.min-h-4')];
    expect(lines).toHaveLength(2);
    expect(lines[0]).toHaveTextContent('dont 1 en retard');
    expect(lines[1]).toBeEmptyDOMElement();
  });

  it('lets a zero recede, but never a figure that carries a tone', () => {
    render(
      <MetricStrip
        dense
        label="Activité du jour"
        metrics={[
          { id: 'a', label: 'À venir', value: '0', quiet: true },
          { id: 'b', label: 'En clinique', value: '3' },
          { id: 'c', label: 'Terminés', value: '2', tone: 'success' },
          { id: 'd', label: 'Annulés', value: '1', quiet: true, tone: 'danger' },
        ]}
      />,
    );
    const figure = (label: string) => screen.getByText(label).closest('div')!.querySelector('dd.text-metric')!;
    expect(figure('À venir')).toHaveClass('text-ink-subtle');
    expect(figure('En clinique')).toHaveClass('text-ink');
    expect(figure('Terminés')).toHaveClass('text-success');
    expect(figure('Annulés')).toHaveClass('text-danger');
  });

  it('draws the dense strip like the other surfaces of the page (8 px, no shadow), and the regular strip as before', () => {
    const { rerender } = render(<MetricStrip dense label="Activité du jour" metrics={metrics} />);
    expect(screen.getByLabelText('Activité du jour')).toHaveClass('rounded-lg');
    expect(screen.getByLabelText('Activité du jour')).not.toHaveClass('shadow-xs');
    rerender(<MetricStrip label="Activité du jour" metrics={metrics} />);
    expect(screen.getByLabelText('Activité du jour')).toHaveClass('rounded-xl', 'shadow-xs');
  });

  it('leaves the regular strip as it was (analytics, doctor console)', () => {
    render(<MetricStrip label="Activité" metrics={metrics} />);
    const list = screen.getByLabelText('Activité');
    expect(list.querySelector('dd.text-metric')).toBeNull();
    expect(list.querySelector('dd.text-display')).not.toBeNull();
    // No reserved line when there is no hint.
    expect(list.querySelectorAll('dd.min-h-4')).toHaveLength(0);
  });
});

describe('PageHeader badge', () => {
  it('puts the badge beside the title, outside the heading, and hides the meta line where asked', () => {
    const { container } = render(<PageHeader title="Tableau de bord" meta="mardi 24 novembre" metaClassName="md:hidden" badge={<span>Périmètre : mes rendez-vous</span>} />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/^Tableau de bord$/);
    expect(screen.getByText('Périmètre : mes rendez-vous')).toBeInTheDocument();
    expect(container.querySelector('[class~="md:hidden"]')).toHaveTextContent('mardi 24 novembre');
  });

  it('renders the plain heading when there is no badge', () => {
    render(<PageHeader title="Patients" />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Patients');
  });
});

describe('Page placeholders', () => {
  it('announce one loading region and keep their parts out of the accessibility tree', () => {
    render(
      <PageSkeleton label="Chargement…">
        <HeaderSkeleton actions={1} />
        <TableSkeleton columns={3} rows={2} toolbar={['w-40']} />
      </PageSkeleton>,
    );
    const region = screen.getByRole('status', { name: 'Chargement…' });
    expect(region).toHaveAttribute('aria-busy', 'true');
    // The table inside has no label of its own, so it adds no second status region.
    expect(screen.getAllByRole('status')).toHaveLength(1);
  });

  it('keeps a labelled table skeleton as its own status region', () => {
    render(<TableSkeleton columns={2} rows={1} label="Chargement des factures" />);
    expect(screen.getByRole('status', { name: 'Chargement des factures' })).toBeInTheDocument();
  });
});

describe('ConfirmDialog', () => {
  function setup(onConfirm: () => Promise<string | void>) {
    render(
      <ConfirmDialog
        trigger={<button type="button">Annuler le rendez-vous</button>}
        title="Annuler ce rendez-vous ?"
        description="Le créneau sera libéré."
        confirmLabel="Confirmer l'annulation"
        cancelLabel="Garder"
        tone="danger"
        onConfirm={onConfirm}
      />,
    );
  }

  it('runs the action and closes on success', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn(async () => undefined);
    setup(onConfirm);
    await user.click(screen.getByRole('button', { name: 'Annuler le rendez-vous' }));
    expect(screen.getByRole('alertdialog', { name: 'Annuler ce rendez-vous ?' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: "Confirmer l'annulation" }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('stays open and shows the error when the action fails', async () => {
    const user = userEvent.setup();
    setup(async () => 'Ce créneau n’est plus disponible.');
    await user.click(screen.getByRole('button', { name: 'Annuler le rendez-vous' }));
    await user.click(screen.getByRole('button', { name: "Confirmer l'annulation" }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Ce créneau n’est plus disponible.');
  });

  it('can be dismissed without acting', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn(async () => undefined);
    setup(onConfirm);
    await user.click(screen.getByRole('button', { name: 'Annuler le rendez-vous' }));
    await user.click(screen.getByRole('button', { name: 'Garder' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
