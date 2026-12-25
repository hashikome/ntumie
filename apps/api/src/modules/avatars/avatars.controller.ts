import {
  BadRequestException,
  Controller,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import { ApiProduces, ApiTags } from "@nestjs/swagger";
import type { Request, Response } from "express";
import { PrismaService } from "../../database/prisma.service";
import { AvatarsService } from "./avatars.service";
import { AvatarQueryDto, HubAvatarQueryDto } from "./dto/avatar-query.dto";
import { UserAvatarService } from "./user-avatar.service";

@ApiTags("avatars")
@Controller("api/v1/portraits")
export class AvatarsController {
  constructor(private readonly avatars: AvatarsService) {}

  @Get(".svg")
  emptySeed() {
    throw new BadRequestException();
  }

  @Get(":seed.svg")
  @ApiProduces("image/svg+xml")
  get(
    @Param("seed") seed: string,
    @Query() query: AvatarQueryDto,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(seed)) throw new BadRequestException();
    const { svg, etag } = this.avatars.render(seed, query.size);
    return sendSvg(req, res, svg, etag, "public, max-age=31536000, immutable");
  }
}

// A hub's generated picture, drawn from its id or Shuffle's seed (nothing is uploaded). Every view
// revalidates: Shuffle changes the picture behind this same address, and the seed is in the ETag;
// pages that know the seed add it as `v`, so a new one is a new address.
@ApiTags("avatars")
@Controller("api/v1/hubs")
export class HubAvatarController {
  constructor(
    private readonly avatars: AvatarsService,
    private readonly prisma: PrismaService,
  ) {}

  @Get(":hubId/avatar")
  @ApiProduces("image/svg+xml")
  async get(
    @Param("hubId", new ParseUUIDPipe()) hubId: string,
    @Query() query: HubAvatarQueryDto,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const hub = await this.prisma.hub.findUnique({
      where: { id: hubId.toLowerCase() },
      select: { id: true, pictureSeed: true },
    });
    if (!hub) throw new NotFoundException();
    const { svg, etag } = this.avatars.renderHubPicture(hub.id, hub.pictureSeed, query.size);
    return sendSvg(req, res, svg, etag, "public, no-cache");
  }
}

function sendSvg(req: Request, res: Response, svg: string, etag: string, cache: string) {
  res.set({
    "Content-Type": "image/svg+xml; charset=utf-8",
    "Cache-Control": cache,
    ETag: etag,
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox",
  });
  // GET/HEAD use weak comparison; clients may send a list or wildcard.
  const matches = req
    .get("if-none-match")
    ?.split(",")
    .some((candidate) => {
      const value = candidate.trim();
      return value === "*" || value.replace(/^W\//, "") === etag;
    });
  return matches ? res.status(304).end() : res.status(200).send(svg);
}

@ApiTags("avatars")
@Controller("api/v1/users")
export class UserAvatarController {
  constructor(private readonly avatars: UserAvatarService) {}

  @Get(":id/avatar")
  async get(@Param("id", new ParseUUIDPipe()) id: string, @Res() res: Response) {
    res.set({
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    });
    const avatar = await this.avatars.resolve(id.toLowerCase());
    if ("location" in avatar) return res.redirect(302, avatar.location);
    return res.type(avatar.contentType).send(avatar.body);
  }
}
