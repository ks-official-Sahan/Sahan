"use client";

import Image, { type ImageProps } from "next/image";
import React from "react";

import { hasLocalCopy, localLoader, tinyCopy } from "@/lib/image-loader.mjs";
import { cn } from "@/lib/utils";

type PhotoProps = Omit<ImageProps, "src" | "loader" | "placeholder" | "blurDataURL"> & {
  src: string;
  /** Shown blurred until the photo arrives: a data: URL, or the URL of a small copy. Cloudinary sources have one already. */
  preview?: string;
};

// Every photo on the site: a grey box, then a blurred preview, then the photo.
// The first two are backgrounds of the image itself, so they show before any
// script runs and the photo paints over them. The loader picks the source:
// Cloudinary where the photo is there, else this site's own copy.
const PhotoFrame = ({ src, alt, preview = tinyCopy(src), className, style, onLoad, onError, ...props }: PhotoProps) => {
  const [ready, setReady] = React.useState(false);
  const [local, setLocal] = React.useState(false);
  const inline = preview?.startsWith("data:");

  return (
    <Image
      // A new image for the second try: after an error next/image drops the preview.
      key={local ? "local" : "cdn"}
      {...props}
      src={src}
      alt={alt}
      {...(local ? { loader: localLoader } : {})}
      {...(inline ? { placeholder: "blur" as const, blurDataURL: preview } : {})}
      // Both go once the photo is in, or they would show through a transparent one.
      className={cn(className, !ready && "bg-foreground/[0.08]")}
      style={!ready && preview && !inline ? { ...style, backgroundImage: `url("${preview}")`, backgroundSize: style?.objectFit ?? "cover", backgroundPosition: style?.objectPosition ?? "center", backgroundRepeat: "no-repeat" } : style}
      onLoad={(event) => {
        setReady(true);
        onLoad?.(event);
      }}
      // Only where there is another copy: with a handler, next/image asks for every photo again after hydration.
      onError={!local && hasLocalCopy(src) ? () => setLocal(true) : onError}
    />
  );
};

/** Keyed by source, so a new photo in the same place starts from its own preview. */
const Photo = (props: PhotoProps) => <PhotoFrame key={props.src} {...props} />;

export default Photo;
