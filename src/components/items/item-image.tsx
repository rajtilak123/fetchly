'use client';

import { useEffect, useState } from 'react';
import { ImageOff, Lock } from 'lucide-react';

interface ItemImageProps {
  itemId: string;
  alt: string;
  hasImage: boolean;
  canViewImage: boolean;
  className?: string;
}

/**
 * Fetches an authenticated, short-lived 60-second signed URL when authorized.
 * Displays a privacy lock state for found-item photographs prior to verification.
 */
export function ItemImage({
  itemId,
  alt,
  hasImage,
  canViewImage,
  className = 'h-56 w-full',
}: ItemImageProps) {
  const [signedUrl, setSignedUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [locked, setLocked] = useState(!canViewImage);

  useEffect(() => {
    setLocked(!canViewImage);
    setSignedUrl(null);
    if (!hasImage || !canViewImage) return;

    let cancelled = false;
    setLoading(true);

    fetch(`/api/items/${itemId}/image`)
      .then(async (res) => {
        if (cancelled) return;
        if (res.status === 403) {
          setLocked(true);
          return;
        }
        if (!res.ok) return;
        const data = (await res.json()) as { signedUrl?: string };
        if (!cancelled && data.signedUrl) {
          setSignedUrl(data.signedUrl);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [itemId, hasImage, canViewImage]);

  if (!hasImage) {
    return (
      <div
        className={`flex flex-col items-center justify-center rounded-md border border-dashed border-[#D9D0C1] bg-[#F5F1E8]/60 px-4 text-center text-xs text-[#20201D]/60 ${className}`}
      >
        <ImageOff className="mb-1.5 h-5 w-5 text-[#20201D]/45" aria-hidden="true" />
        No photograph attached
      </div>
    );
  }

  if (locked) {
    return (
      <div
        className={`flex flex-col items-center justify-center rounded-md border border-[#D9D0C1] bg-[#F5F1E8] px-4 text-center ${className}`}
      >
        <Lock className="mb-2 h-5 w-5 text-[#20201D]/70" aria-hidden="true" />
        <p className="text-xs font-semibold text-[#20201D]">Found Photo Protected</p>
        <p className="mt-1 max-w-xs text-[11px] text-[#20201D]/65">
          Unlocked via a 60-second signed URL only after ownership verification passes and recovery is active.
        </p>
      </div>
    );
  }

  if (loading) {
    return (
      <div
        className={`flex items-center justify-center rounded-md border border-[#D9D0C1] bg-[#F5F1E8]/50 text-xs text-[#20201D]/60 ${className}`}
      >
        Loading private image...
      </div>
    );
  }

  if (!signedUrl) {
    return (
      <div
        className={`flex items-center justify-center rounded-md border border-[#D9D0C1] bg-[#F5F1E8]/50 text-xs text-[#20201D]/60 ${className}`}
      >
        Image unavailable
      </div>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={signedUrl}
      alt={alt}
      className={`rounded-md border border-[#D9D0C1] bg-[#F5F1E8] object-cover ${className}`}
    />
  );
}
