import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Button, Modal } from "./ui";

export interface ConfirmOptions {
  title: string;
  message: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Style the confirm button as destructive and focus Cancel first. */
  danger?: boolean;
}

interface PendingConfirm extends ConfirmOptions {
  resolve: (confirmed: boolean) => void;
}

/**
 * An in-app replacement for `window.confirm`. Render the returned element once
 * and await `confirm(...)`; it resolves to false when the dialog is dismissed.
 */
export function useConfirm(): [(options: ConfirmOptions) => Promise<boolean>, ReactNode] {
  const [pending, setPending] = useState<PendingConfirm | null>(null);
  const pendingRef = useRef<PendingConfirm | null>(null);
  pendingRef.current = pending;

  // Never leave a caller awaiting forever if the host unmounts mid-prompt.
  useEffect(() => () => pendingRef.current?.resolve(false), []);

  const confirm = useCallback(
    (options: ConfirmOptions) =>
      new Promise<boolean>((resolve) => {
        pendingRef.current?.resolve(false);
        setPending({ ...options, resolve });
      }),
    []
  );

  const settle = (confirmed: boolean) => {
    const current = pendingRef.current;
    if (!current) return;
    pendingRef.current = null;
    setPending(null);
    current.resolve(confirmed);
  };

  const element = (
    <Modal
      open={pending !== null}
      onClose={() => settle(false)}
      title={pending?.title}
      elevated
      dialogClassName="confirm-dialog"
      footer={
        pending ? (
          <>
            <Button variant="ghost" autoFocus={pending.danger} onClick={() => settle(false)}>
              {pending.cancelLabel ?? "Cancel"}
            </Button>
            <Button
              variant={pending.danger ? "danger" : "primary"}
              autoFocus={!pending.danger}
              onClick={() => settle(true)}
            >
              {pending.confirmLabel ?? "Confirm"}
            </Button>
          </>
        ) : null
      }
    >
      {pending ? <p className="confirm-dialog-message">{pending.message}</p> : null}
    </Modal>
  );

  return [confirm, element];
}
