export type BrandPhotoName = 'hero-pasture-houses' | 'records-layer-house' | 'sales-packing-broilers';

export function BrandPhoto({
  name,
  alt,
  width,
  height,
  eager = false,
  has1600 = true,
  sizes = '(max-width: 1023px) calc(100vw - 32px), 560px',
}: {
  name: BrandPhotoName;
  alt: string;
  width: number;
  height: number;
  eager?: boolean;
  has1600?: boolean;
  sizes?: string;
}) {
  const webpSrcSet = has1600
    ? `/brand/${name}-640.webp 640w, /brand/${name}-1024.webp 1024w, /brand/${name}-1600.webp 1600w`
    : `/brand/${name}-640.webp 640w, /brand/${name}-1024.webp 932w`;

  return (
    <picture>
      <source type="image/webp" srcSet={webpSrcSet} sizes={sizes} />
      <img
        src={`/brand/${name}-1024.jpg`}
        alt={alt}
        width={width}
        height={height}
        loading={eager ? 'eager' : 'lazy'}
        fetchPriority={eager ? 'high' : undefined}
        decoding={eager ? 'sync' : 'async'}
        className="block h-auto w-full rounded-[8px] object-cover"
      />
    </picture>
  );
}
