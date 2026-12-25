import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { officialIds } from "../../operations/official-guides";
import { AvatarsService } from "./avatars.service";
import { NTUMIE_MARK } from "./ntumie-mark";

describe("the ntumie. hub's picture", () => {
  it("is the web's own icon", () => {
    const icon = readFileSync(join(__dirname, "../../../../web/src/app/icon.svg"), "utf8");
    expect(NTUMIE_MARK).toBe(icon.trim());
  });

  it("is served for the official hub, sized, and only for it", () => {
    const avatars = new AvatarsService();
    const official = avatars.renderHubPicture(officialIds.hub, 3, 96).svg;
    expect(official).toContain('width="96" height="96"');
    expect(official).toContain('fill="#1f3fbf"');
    const other = avatars.renderHubPicture("019af0a0-0000-7000-8000-0000000000ff", 0, 96).svg;
    expect(other).not.toContain('fill="#1f3fbf"');
  });
});
