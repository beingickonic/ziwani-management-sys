import { X } from 'lucide-react';
import { useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { IconButton } from './IconButton';
import { useDialog } from './useDialog';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
}

export function Modal({ open, onClose, title, description, children, footer }: ModalProps) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descId = useId();
  useDialog(open, onClose, ref);
  if (!open) return null;

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-lg">
      <div className="absolute inset-0 bg-ink/50" aria-hidden="true" onClick={onClose} />
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descId : undefined}
        tabIndex={-1}
        className="relative flex max-h-[90vh] w-full flex-col rounded-t-panel border border-border bg-white sm:max-w-lg sm:rounded-panel"
      >
        <header className="flex items-start justify-between gap-md border-b border-border px-lg py-md">
          <div>
            <h2 id={titleId} className="text-section-title text-ink">
              {title}
            </h2>
            {description ? (
              <p id={descId} className="mt-xs text-body-md text-ink-muted">
                {description}
              </p>
            ) : null}
          </div>
          <IconButton icon={X} label="Close" bordered={false} onClick={onClose} />
        </header>
        <div className="overflow-y-auto px-lg py-lg">{children}</div>
        {footer ? <footer className="flex justify-end gap-sm border-t border-border px-lg py-md">{footer}</footer> : null}
      </div>
    </div>,
    document.body,
  );
}
