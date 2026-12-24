"use client";
import { useApiOrigin } from "./api-origin";
export function Avatar({
  userId,
  large = false,
  version,
}: {
  userId: string;
  large?: boolean;
  /** The picture's seed where the page knows it: a Shuffle is then a new address, drawn at once. */
  version?: number;
}) {
  const origin = useApiOrigin();
  return (
    // biome-ignore lint/performance/noImgElement: Backend avatar resolver owns image selection and fallback.
    <img
      className={`avatar${large ? " avatar-large" : ""}`}
      src={`${origin}/api/v1/users/${encodeURIComponent(userId)}/avatar${version ? `?v=${version}` : ""}`}
      width={large ? 64 : 36}
      height={large ? 64 : 36}
      alt=""
      aria-hidden="true"
    />
  );
}
