import { X } from 'lucide-react';
import { useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '../lib/cn';
import { IconButton } from './IconButton';
import { useDialog } from './useDialog';

interface DrawerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  /** "bottom" is a sheet on phones. "right" is a side panel. */
  side?: 'right' | 'bottom';
}

export function Drawer({ open, onClose, title, children, side = 'right' }: DrawerProps) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useDialog(open, onClose, ref);
  if (!open) return null;

  return createPortal(
    <div className="fixed inset-0 z-50">
      <div className="absolute inset-0 bg-ink/50" aria-hidden="true" onClick={onClose} />
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={cn(
          'absolute flex flex-col bg-white border-border',
          side === 'right' ? 'right-0 top-0 h-full w-full max-w-sm border-l' : 'inset-x-0 bottom-0 max-h-[85vh] rounded-t-panel border-t',
        )}
      >
        <header className="flex items-center justify-between border-b border-border px-lg py-md">
          <h2 id={titleId} className="text-section-title text-ink">
            {title}
          </h2>
          <IconButton icon={X} label="Close" bordered={false} onClick={onClose} />
        </header>
        <div className="overflow-y-auto">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
