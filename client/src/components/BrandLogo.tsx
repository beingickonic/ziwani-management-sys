export function BrandLogo({
  variant,
  height = 40,
  alt = 'Ziwani Management',
  className = '',
}: {
  variant: 'color' | 'white';
  height?: number;
  alt?: string;
  className?: string;
}) {
  const width = Math.round((height * 405) / 80);
  const base = variant === 'color' ? 'logo-color' : 'logo-white';

  return (
    <picture>
      <source
        type="image/webp"
        srcSet={`/brand/${base}-80.webp 1x, /brand/${base}-120.webp 2x, /brand/${base}-160.webp 3x`}
      />
      <img
        src={`/brand/${base}-80.png`}
        srcSet={`/brand/${base}-80.png 1x, /brand/${base}-120.png 2x, /brand/${base}-160.png 3x`}
        alt={alt}
        width={width}
        height={height}
        className={`block h-auto w-auto shrink-0 ${className}`}
        style={{ height: `${height}px`, width: `${width}px` }}
      />
    </picture>
  );
}

export function BrandMark({
  variant,
  height = 28,
  alt = 'Ziwani Management',
  className = '',
}: {
  variant: 'color' | 'white';
  height?: number;
  alt?: string;
  className?: string;
}) {
  const width = Math.round((height * 50) / 64);
  const base = variant === 'color' ? 'mark-color' : 'mark-white';

  return (
    <picture>
      <source
        type="image/webp"
        srcSet={`/brand/${base}-64.webp 2x, /brand/${base}-128.webp 3x`}
      />
      <img
        src={`/brand/${base}-64.png`}
        srcSet={`/brand/${base}-64.png 2x, /brand/${base}-128.png 3x`}
        alt={alt}
        width={width}
        height={height}
        className={`block shrink-0 ${className}`}
        style={{ height: `${height}px`, width: `${width}px` }}
      />
    </picture>
  );
}
