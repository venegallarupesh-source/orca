import { useState } from 'react';
import { Waves } from 'lucide-react';

interface ResilientImageProps {
  src: string;
  alt: string;
  className?: string;
  aspectClassName?: string;
  priority?: boolean;
}

export function ResilientImage({
  src,
  alt,
  className = '',
  aspectClassName = 'aspect-[4/3]',
  priority = false,
}: ResilientImageProps) {
  const [hasError, setHasError] = useState(false);

  if (hasError) {
    return (
      <div
        role="img"
        aria-label={alt}
        className={`ocean-fallback-surface flex flex-col items-center justify-center p-6 text-center text-white/85 ${aspectClassName} ${className}`}
      >
        <Waves className="h-9 w-9 text-[#38BDF8]/80 mb-3" strokeWidth={1.6} aria-hidden="true" />
        <p className="text-sm font-medium max-w-[26ch] leading-relaxed">{alt}</p>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      loading={priority ? 'eager' : 'lazy'}
      onError={() => setHasError(true)}
      className={`object-cover ${className}`}
    />
  );
}
