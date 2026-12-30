import { Package } from 'lucide-react';
import { useEffect, useState } from 'react';

interface CatalogueImageProps {
  src: string | null;
  alt: string;
  categoryLabel?: string;
  className?: string;
}

export function CatalogueImage({ src, alt, categoryLabel, className = '' }: CatalogueImageProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <div
        className={`flex aspect-[4/3] w-full flex-col items-center justify-center gap-xs rounded-control border border-border bg-surface-subtle px-sm text-center text-ink-subtle ${className}`}
        aria-label={`${alt} placeholder`}
      >
        <Package className="h-7 w-7" aria-hidden="true" />
        {categoryLabel ? (
          <span className="text-label-sm font-medium text-ink-muted">{categoryLabel}</span>
        ) : null}
      </div>
    );
  }

  return (
    <div className={`aspect-[4/3] w-full overflow-hidden rounded-control border border-border bg-surface-subtle ${className}`}>
      <img
        src={src}
        alt={alt}
        className="h-full w-full object-cover"
        loading="lazy"
        onError={() => setFailed(true)}
      />
    </div>
  );
}
