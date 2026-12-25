import { describe, expect, it } from "bun:test";
import { createHash } from "node:crypto";
import {
  avatarSpec,
  hash,
  hubPictureSeed,
  renderAvatarSvg,
  renderHubPictureSvg,
} from "./avatar-generator";

describe("a person's portrait", () => {
  it("draws the same Notionists portrait for a seed and another for another seed", () => {
    const first = renderAvatarSvg("user-1");
    expect(first).toBe(renderAvatarSvg("user-1"));
    expect(first).toContain("<dc:title>Notionists</dc:title>");
    expect(first).not.toBe(renderAvatarSvg("user-2"));
    expect(first).not.toContain("user-1");
  });

  it("changes only its dimensions with the size and never embeds a seed", () => {
    const seed = '<script>alert("seed")</script>';
    const original = renderAvatarSvg(seed);
    expect(renderAvatarSvg(seed, 128)).toBe(
      original.replace('width="64" height="64"', 'width="128" height="128"'),
    );
    expect(original).not.toContain("<script");
    expect(original).not.toContain("alert");
  });
});

describe("hub picture shapes", () => {
  it("uses every palette and shape with the approved inversion distribution", () => {
    const palettes = new Set<number>();
    const shapes = new Set<number>();
    const rotations = new Set<number>();
    let inverted = 0;
    // Reproducible pseudorandom seeds prevent flaky statistical assertions.
    for (let i = 0; i < 10000; i++) {
      const seed = createHash("sha256").update(`avatar-distribution-${i}`).digest("hex");
      palettes.add(hash(seed, 1) % 10);
      shapes.add(hash(seed, 2) % 12);
      rotations.add(avatarSpec(seed).rotation);
      if (hash(seed, 4) % 5 === 0) inverted++;
    }
    expect(palettes.size).toBe(10);
    expect(shapes.size).toBe(12);
    expect(rotations.size).toBe(4);
    expect(inverted).toBeGreaterThanOrEqual(1700);
    expect(inverted).toBeLessThanOrEqual(2300);
  });
});

describe("hub picture", () => {
  // The prototype's hubpic.js output for these seeds (its body inside the same 40-unit canvas).
  const id = "0193c3a2-0000-7000-8000-000000000001";
  const body = (svg: string) => svg.slice(svg.indexOf("<rect"), svg.lastIndexOf("</svg>"));
  it("draws the prototype's picture, square, from the id or the Shuffle seed", () => {
    expect(hubPictureSeed(id, 0)).toBe(id);
    expect(hubPictureSeed(id, 2)).toBe(`${id}#2`);
    const first = renderHubPictureSvg(hubPictureSeed(id, 0));
    expect(body(first)).toStartWith(
      '<rect width="40" height="40" fill="#D4537E"/><g transform="rotate(90 20 20)"><rect x="15" y="15"',
    );
    expect(first).not.toContain("clipPath");
    const shuffled = renderHubPictureSvg(hubPictureSeed(id, 2));
    expect(body(shuffled)).toStartWith(
      '<rect width="40" height="40" fill="#1D9E75"/><g transform="rotate(270 20 20)"><rect x="10" y="10"',
    );
    expect(shuffled).not.toContain(id);
  });
});
