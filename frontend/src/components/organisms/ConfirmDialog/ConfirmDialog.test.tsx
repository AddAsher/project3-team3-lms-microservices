import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ConfirmDialog } from './ConfirmDialog';
import type { ConfirmDialogProps } from './ConfirmDialog';

function Harness(props: Partial<ConfirmDialogProps>) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Deactivate Elena</button>
      <ConfirmDialog
        open={open}
        title="Deactivate Elena Novak?"
        message="She won't be able to log in."
        confirmLabel="Deactivate"
        confirmVariant="danger"
        onConfirm={jest.fn()}
        onCancel={() => setOpen(false)}
        {...props}
      />
    </>
  );
}

const openDialog = () => userEvent.click(screen.getByRole('button', { name: 'Deactivate Elena' }));

describe('ConfirmDialog', () => {
  test('renders nothing when closed', () => {
    render(<Harness />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  test('is an accessible modal that focuses Cancel and traps focus', async () => {
    render(<Harness />);
    await openDialog();
    const dialog = screen.getByRole('dialog', { name: 'Deactivate Elena Novak?' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAccessibleDescription("She won't be able to log in.");
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'Deactivate' })).toHaveFocus();
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Deactivate' })).toHaveClass('bg-red-600');
  });

  test('Escape closes it and returns focus to the opener', async () => {
    render(<Harness />);
    await openDialog();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Deactivate Elena' })).toHaveFocus();
  });

  test('Cancel and the backdrop close it', async () => {
    render(<Harness />);
    await openDialog();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await openDialog();
    await userEvent.click(screen.getByTestId('confirm-backdrop'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  test('confirm calls onConfirm', async () => {
    const onConfirm = jest.fn();
    render(<Harness onConfirm={onConfirm} />);
    await openDialog();
    await userEvent.click(screen.getByRole('button', { name: 'Deactivate' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  test('while busy: buttons disabled, spinner shown, Escape and backdrop ignored', async () => {
    const onCancel = jest.fn();
    render(<Harness busy onCancel={onCancel} confirmVariant={undefined} />);
    await openDialog();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Deactivate$/ })).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent('Working…');
    await userEvent.keyboard('{Escape}');
    await userEvent.click(screen.getByTestId('confirm-backdrop'));
    expect(onCancel).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /Deactivate$/ })).toHaveClass('bg-primary-600');
  });
});
