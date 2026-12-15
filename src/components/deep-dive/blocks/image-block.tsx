"use client";

import { useState } from "react";
import { ImageOff } from "lucide-react";

interface ImageBlockProps {
  storageKey: string;
  resolvedUrl: string | null;
  alt: string;
  width?: number;
  height?: number;
  unavailableLabel: string;
}

export function ImageBlock({
  storageKey,
  resolvedUrl,
  alt,
  width,
  height,
  unavailableLabel,
}: ImageBlockProps) {
  const [loadFailed, setLoadFailed] = useState(false);

  if (!resolvedUrl || loadFailed) {
    return (
      <figure
        data-storage-key={storageKey}
        className="rounded-lg border border-border bg-muted p-6 text-center"
      >
        <div className="mx-auto flex max-w-md flex-col items-center gap-2 text-muted-foreground">
          <ImageOff className="h-6 w-6 text-fg-tertiary" aria-hidden="true" />
          <p className="text-body-sm font-medium text-foreground">{alt}</p>
          <p className="text-caption text-fg-tertiary">{unavailableLabel}</p>
        </div>
      </figure>
    );
  }

  return (
    <figure data-storage-key={storageKey} className="overflow-hidden rounded-lg border border-border bg-surface">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={resolvedUrl}
        alt={alt}
        width={width}
        height={height}
        loading="lazy"
        onError={() => setLoadFailed(true)}
        className="h-auto w-full object-cover"
      />
    </figure>
  );
}
