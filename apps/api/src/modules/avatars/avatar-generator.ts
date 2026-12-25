import { createAvatar } from "@dicebear/core";
import * as notionists from "@dicebear/notionists";

const PALETTE: ReadonlyArray<readonly [string, string]> = [
  ["#D4537E", "#F4C0D1"],
  ["#7F77DD", "#CECBF6"],
  ["#1D9E75", "#9FE1CB"],
  ["#D85A30", "#F5C4B3"],
  ["#378ADD", "#B5D4F4"],
  ["#BA7517", "#FAC775"],
  ["#639922", "#C0DD97"],
  ["#993556", "#ED93B1"],
  ["#534AB7", "#AFA9EC"],
  ["#0F6E56", "#5DCAA5"],
];

// Each shape is 4 rows of a 4x4 grid; '1' = filled cell.
const SHAPES: ReadonlyArray<readonly string[]> = [
  ["1000", "1100", "1110", "1111"], // stairs
  ["0110", "0110", "1111", "1111"], // tower
  ["0110", "1111", "1111", "0110"], // plus
  ["1111", "1111", "0110", "0110"], // T
  ["1100", "1100", "1111", "1111"], // L
  ["1111", "1111", "1001", "1001"], // bridge
  ["1100", "1100", "0011", "0011"], // checker
  ["1100", "1110", "0111", "0011"], // diagonal band
  ["0000", "0110", "1111", "1111"], // hill
  ["1010", "1010", "1010", "1111"], // comb
  ["1111", "1001", "1001", "1111"], // ring
  ["1111", "1100", "1100", "1100"], // corner
];

/** FNV-1a with a salt, then a murmur3-style finalizer. Returns an unsigned 32-bit int. */
export function hash(seed: string, salt: number): number {
  let x = 2166136261 ^ salt;
  for (const ch of seed) {
    x ^= ch.charCodeAt(0);
    x = Math.imul(x, 16777619);
  }
  x ^= x >>> 16;
  x = Math.imul(x, 2246822507);
  x ^= x >>> 13;
  x = Math.imul(x, 3266489909);
  x ^= x >>> 16;
  return x >>> 0;
}

export interface AvatarSpec {
  background: string;
  foreground: string;
  shape: readonly string[];
  rotation: 0 | 90 | 180 | 270;
}

export function avatarSpec(seed: string): AvatarSpec {
  const [deep, light] = PALETTE[hash(seed, 1) % PALETTE.length];
  const shape = SHAPES[hash(seed, 2) % SHAPES.length];
  const rotation = ((hash(seed, 3) % 4) * 90) as AvatarSpec["rotation"];
  const inverted = hash(seed, 4) % 5 === 0; // ~20% get light bg + deep shape
  return {
    background: inverted ? light : deep,
    foreground: inverted ? deep : light,
    shape,
    rotation,
  };
}

// The shape's filled cells on the 40-unit canvas.
function cells({ foreground, shape }: AvatarSpec): string {
  let out = "";
  shape.forEach((row, y) => {
    [...row].forEach((v, x) => {
      if (v === "1") {
        out += `<rect x="${10 + x * 5}" y="${10 + y * 5}" width="5.05" height="5.05" fill="${foreground}"/>`;
      }
    });
  });
  return out;
}

// A person's portraits' backgrounds: the prototype's samples (img/person-*.svg).
const PORTRAIT_BACKGROUNDS = [
  "cdebee",
  "cfe0f5",
  "d4ecd9",
  "d6e4f7",
  "dcd6f7",
  "e9e2c4",
  "f3d3e6",
  "f4d6c6",
  "f7dcc8",
];

/**
 * A person's generated portrait (prototype app.js `portrait`): DiceBear's Notionists (CC0), drawn
 * from their id or Shuffle's seed, in a circle. Hubs keep the shapes below, so a hub never looks like
 * a person.
 */
export function renderAvatarSvg(seed: string, size = 64): string {
  return createAvatar(notionists, {
    seed,
    size,
    radius: 50,
    backgroundColor: PORTRAIT_BACKGROUNDS,
  }).toString();
}

/** A hub's generated picture is drawn from its id, or from "<id>#<n>" once Shuffle drew the nth. */
export const hubPictureSeed = (hubId: string, pictureSeed: number) =>
  pictureSeed ? `${hubId}#${pictureSeed}` : hubId;

/**
 * A hub's generated picture (DESIGN.md, Avatars; prototype hubpic.js): a palette, shapes and a hash,
 * square, so a hub never looks like a person. Pages round its corners.
 */
export function renderHubPictureSvg(seed: string, size = 64): string {
  const spec = avatarSpec(seed);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40" width="${size}" height="${size}" role="img" aria-label="Hub picture">` +
    `<rect width="40" height="40" fill="${spec.background}"/>` +
    `<g transform="rotate(${spec.rotation} 20 20)">${cells(spec)}</g>` +
    `</svg>`
  );
}
