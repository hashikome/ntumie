import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import type { Profile, ProfilePictureRequest, UsernameAvailability } from "@ntumie/types";
import { AuthUser } from "src/common/interfaces/auth-user.interface";
import { ianaZone } from "src/common/utils/time-zone";
import { PrismaService } from "src/database/prisma.service";
import { User } from "src/generated/prisma/client";
import { appError } from "../../common/errors/app-exception";
import { GravatarService } from "../avatars/gravatar.service";
import { hubsToHandOver } from "../hubs/hubs.service";
import { UpdateUserDto } from "./dto/update-user.dto";
import {
  hasValidUsernameFormat,
  isReservedUsername,
  normalizeUsername,
  suggestUsername,
  usernameOwner,
} from "./username";

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly gravatar: GravatarService,
  ) {}

  async getMe(actor: AuthUser) {
    const user = await this.prisma.user.findUnique({ where: { id: actor.userId } });
    if (!user) {
      throw new NotFoundException("User not found");
    }
    return this.toProfile(user);
  }

  private async usernameAvailability(actor: AuthUser, raw: string): Promise<UsernameAvailability> {
    const username = normalizeUsername(raw);
    if (!hasValidUsernameFormat(username)) {
      const suggestion = await suggestUsername(this.prisma, username, actor.userId);
      return { username, status: "invalid", ...(suggestion ? { suggestion } : {}) };
    }
    if (isReservedUsername(username)) return { username, status: "reserved" };
    const person = await usernameOwner(this.prisma, username);
    return {
      username,
      status: !person ? "available" : person.id === actor.userId ? "current" : "taken",
    };
  }

  async updateMe(actor: AuthUser, dto: UpdateUserDto) {
    const user = await this.prisma.user.findUnique({ where: { id: actor.userId } });
    if (!user) {
      throw new NotFoundException("User not found");
    }

    const data: {
      name?: string;
      username?: string;
      timeZone?: string | null;
    } = {};
    if (dto.timeZone !== undefined) {
      if (dto.timeZone === null) data.timeZone = null;
      else {
        const zone = ianaZone(dto.timeZone);
        if (!zone) throw new BadRequestException("Choose a valid timezone or Automatic.");
        data.timeZone = zone;
      }
    }
    if (dto.username !== undefined && dto.username !== user.username) {
      const available = await this.usernameAvailability(actor, dto.username);
      if (available.status === "invalid") throw appError("username_invalid");
      if (available.status === "reserved") throw appError("username_reserved");
      if (available.status === "taken") throw appError("username_unavailable");
      data.username = available.username;
    }

    if (dto.displayName !== undefined && dto.displayName !== user.name) {
      data.name = dto.displayName;
    }

    const saved = await this.prisma.user.update({ where: { id: user.id }, data });
    return this.toProfile(saved);
  }

  /** Shuffle draws the next portrait; "gravatar" goes back to the person's Gravatar (seed 0). */
  async picture(actor: AuthUser, use: ProfilePictureRequest["use"]) {
    const saved = await this.prisma.user.update({
      where: { id: actor.userId },
      data: { pictureSeed: use === "shuffle" ? { increment: 1 } : 0 },
    });
    return this.toProfile(saved);
  }

  private async toProfile(user: User): Promise<Profile> {
    return {
      id: user.id,
      username: user.username,
      displayName: user.name,
      timeZone: user.timeZone,
      email: user.email,
      image: user.image,
      pictureSeed: user.pictureSeed,
      // Asked only once they've shuffled: it decides whether Account offers their Gravatar back.
      gravatar:
        user.pictureSeed > 0 &&
        user.emailVerified &&
        user.accountState === "active" &&
        Boolean(await this.gravatar.resolve(user.email)),
      handOver: await hubsToHandOver(this.prisma, user.id),
      createdAt: user.createdAt.toISOString(),
      updatedAt: user.updatedAt.toISOString(),
    };
  }
}
