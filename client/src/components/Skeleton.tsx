interface SkeletonProps {
  className?: string;
}

/** Flat bordered placeholder block with a gentle pulse disabled under prefers-reduced-motion. */
export function Skeleton({ className = '' }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={`animate-pulse rounded-control border border-border bg-surface-subtle motion-reduce:animate-none ${className}`}
    />
  );
}
