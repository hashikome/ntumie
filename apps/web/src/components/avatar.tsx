"use client";
import { useApiOrigin } from "./api-origin";

/** What Settings › Account announces as `profile:updated` after a save, for the bar to redraw. */
export type ProfileUpdated = { name?: string; pictureSeed?: number };
export const announceProfile = (detail: ProfileUpdated) =>
  window.dispatchEvent(new CustomEvent<ProfileUpdated>("profile:updated", { detail }));
export function Avatar({
  userId,
  large = false,
  version,
}: {
  userId: string;
  large?: boolean;
  /**
   * The picture's seed where the page knows it (0 included): a Shuffle is then a new address, drawn
   * at once. A page reuses an image it already loaded at the same address, whatever its headers say.
   */
  version?: number;
}) {
  const origin = useApiOrigin();
  return (
    // biome-ignore lint/performance/noImgElement: Backend avatar resolver owns image selection and fallback.
    <img
      className={`avatar${large ? " avatar-large" : ""}`}
      src={`${origin}/api/v1/users/${encodeURIComponent(userId)}/avatar${version === undefined ? "" : `?v=${version}`}`}
      width={large ? 64 : 36}
      height={large ? 64 : 36}
      alt=""
      aria-hidden="true"
    />
  );
}
