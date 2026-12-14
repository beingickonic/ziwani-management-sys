import { Package } from 'lucide-react';
import { useEffect, useState } from 'react';

interface CatalogueImageProps {
  src: string | null;
  alt: string;
  className?: string;
}

export function CatalogueImage({ src, alt, className = '' }: CatalogueImageProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <div
        className={`flex aspect-[4/3] w-full items-center justify-center rounded-control border border-border bg-surface-subtle text-ink-subtle ${className}`}
        aria-label={`${alt} placeholder`}
      >
        <Package className="h-8 w-8" aria-hidden="true" />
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
