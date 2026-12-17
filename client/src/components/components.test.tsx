import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { DataTable, Modal, StatusDot, ToastProvider, useToast } from './index';

function ModalHarness() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Open</button>
      <Modal open={open} onClose={() => setOpen(false)} title="Example">
        <button>Inside</button>
      </Modal>
    </>
  );
}

describe('Modal', () => {
  it('opens, moves focus inside, closes on Escape and restores focus', async () => {
    render(<ModalHarness />);
    const opener = screen.getByRole('button', { name: 'Open' });
    await userEvent.click(opener);
    expect(screen.getByRole('dialog', { name: 'Example' })).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toContainElement(document.activeElement as HTMLElement);
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  it('keeps Tab focus inside the dialog', async () => {
    render(<ModalHarness />);
    await userEvent.click(screen.getByRole('button', { name: 'Open' }));
    for (let i = 0; i < 5; i++) {
      await userEvent.tab();
      expect(screen.getByRole('dialog')).toContainElement(document.activeElement as HTMLElement);
    }
  });
});

describe('StatusDot', () => {
  it('renders a text label with each status', () => {
    render(
      <>
        <StatusDot status="Paid" />
        <StatusDot status="Pending verification" />
        <StatusDot status="Unpaid" />
        <StatusDot status="Overdue" />
      </>,
    );
    for (const t of ['Paid', 'Pending verification', 'Unpaid', 'Overdue']) expect(screen.getByText(t)).toBeInTheDocument();
  });
});

describe('DataTable', () => {
  it('renders every row for both the table and the mobile list', () => {
    render(
      <DataTable
        caption="Things"
        rows={[{ id: 1, name: 'A' }, { id: 2, name: 'B' }]}
        rowKey={(r) => r.id}
        columns={[{ key: 'n', header: 'Name', primary: true, render: (r) => r.name }]}
      />,
    );
    expect(screen.getAllByText('A')).toHaveLength(2);
    expect(screen.getAllByText('B')).toHaveLength(2);
  });
});

function ToastHarness() {
  const toast = useToast();
  return <button onClick={() => toast.show('Eggs saved')}>Go</button>;
}

describe('Toast', () => {
  it('shows a message', async () => {
    render(
      <ToastProvider>
        <ToastHarness />
      </ToastProvider>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Go' }));
    expect(screen.getByText('Eggs saved')).toBeInTheDocument();
  });
});
