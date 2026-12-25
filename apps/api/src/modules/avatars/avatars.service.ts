import { createHash } from "node:crypto";
import { Injectable } from "@nestjs/common";
import { officialIds } from "../../operations/official-guides";
import { hubPictureSeed, renderAvatarSvg, renderHubPictureSvg } from "./avatar-generator";
import { ntumieMark } from "./ntumie-mark";

@Injectable()
export class AvatarsService {
  render(seed: string, size: number) {
    return {
      svg: renderAvatarSvg(seed, size),
      etag: `"${createHash("sha256").update(`portrait-v1\0${seed}\0${size}`).digest("hex")}"`,
    };
  }

  renderHubPicture(hubId: string, pictureSeed: number, size: number) {
    if (hubId === officialIds.hub)
      return {
        svg: ntumieMark(size),
        etag: `"${createHash("sha256").update(`ntumie-mark-v1\0${size}`).digest("hex")}"`,
      };
    const seed = hubPictureSeed(hubId, pictureSeed);
    return {
      svg: renderHubPictureSvg(seed, size),
      etag: `"${createHash("sha256").update(`hub-picture-v1\0${seed}\0${size}`).digest("hex")}"`,
    };
  }
}
