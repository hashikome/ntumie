import { createHash } from "node:crypto";
import { Injectable } from "@nestjs/common";
import { hubPictureSeed, renderAvatarSvg, renderHubPictureSvg } from "./avatar-generator";

@Injectable()
export class AvatarsService {
  render(seed: string, size: number) {
    return {
      svg: renderAvatarSvg(seed, size),
      etag: `"${createHash("sha256").update(`portrait-v1\0${seed}\0${size}`).digest("hex")}"`,
    };
  }

  renderHubPicture(hubId: string, pictureSeed: number, size: number) {
    const seed = hubPictureSeed(hubId, pictureSeed);
    return {
      svg: renderHubPictureSvg(seed, size),
      etag: `"${createHash("sha256").update(`hub-picture-v1\0${seed}\0${size}`).digest("hex")}"`,
    };
  }
}
