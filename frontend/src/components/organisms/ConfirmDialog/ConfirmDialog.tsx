import { useId, useRef } from 'react';
import type { ReactNode } from 'react';
import { useFocusTrap } from '../../../hooks/useFocusTrap';
import { Button, Spinner } from '../../atoms';
import type { ButtonVariant } from '../../atoms';

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  /** Explains what will happen. */
  message: ReactNode;
  /** Text of the confirm button, e.g. "Deactivate". */
  confirmLabel: string;
  /** `danger` for destructive actions. Defaults to `primary`. */
  confirmVariant?: Extract<ButtonVariant, 'primary' | 'danger'>;
  /** Disables both buttons and shows a spinner while the action runs. */
  busy?: boolean;
  onConfirm: () => void;
  /** Called by Cancel, Escape and a backdrop click. */
  onCancel: () => void;
}

/** Small accessible modal: focus is trapped inside, Cancel is focused first, Escape cancels. */
export const ConfirmDialog = ({
  open,
  title,
  message,
  confirmLabel,
  confirmVariant = 'primary',
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) => {
  const panelRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const messageId = useId();
  useFocusTrap(panelRef, open, {
    onEscape: busy ? undefined : onCancel,
    initialFocusRef: cancelRef,
  });

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        data-testid="confirm-backdrop"
        aria-hidden="true"
        className="absolute inset-0 bg-gray-900/40"
        onClick={busy ? undefined : onCancel}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={messageId}
        className="relative w-full max-w-md rounded-card bg-surface p-6 shadow-card"
      >
        <h2 id={titleId} className="text-lg font-semibold text-gray-900">
          {title}
        </h2>
        <div id={messageId} className="mt-2 text-sm text-gray-600">
          {message}
        </div>
        <div className="mt-6 flex justify-end gap-3">
          <Button ref={cancelRef} variant="secondary" onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
          <Button variant={confirmVariant} onClick={onConfirm} disabled={busy}>
            {busy && <Spinner size="sm" inverse label="Working…" />}
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
};
