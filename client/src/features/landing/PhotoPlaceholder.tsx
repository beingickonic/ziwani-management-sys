import { ImageIcon } from 'lucide-react';

/** Stands in for real farm photographs, which have not been supplied yet. */
export function PhotoPlaceholder({ caption }: { caption: string }) {
  return (
    <div
      role="img"
      aria-label={`Photo placeholder: ${caption}`}
      className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-sm rounded-panel border border-border bg-surface-subtle px-lg text-center"
    >
      <ImageIcon size={28} aria-hidden="true" className="text-ink-subtle" />
      <p className="text-body-md text-ink-muted">Farm photo to be added</p>
      <p className="text-label-sm text-ink-subtle">{caption}</p>
    </div>
  );
}
