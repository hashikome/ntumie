import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import type { Profile, UsernameAvailability } from "@ntumie/types";
import { AuthUser } from "src/common/interfaces/auth-user.interface";
import { PrismaService } from "src/database/prisma.service";
import { User } from "src/generated/prisma/client";
import { appError } from "../../common/errors/app-exception";
import { currentHub } from "../hubs/current-hub";
import { handleChangeAvailableAt } from "../hubs/handle";
import { HubsService } from "../hubs/hubs.service";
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
    private readonly hubs: HubsService,
  ) {}

  async getMe(actor: AuthUser) {
    const user = await this.prisma.user.findUnique({ where: { id: actor.userId } });
    if (!user) {
      throw new NotFoundException("User not found");
    }
    return this.toProfile(user);
  }

  async usernameAvailability(actor: AuthUser, raw: string): Promise<UsernameAvailability> {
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

  handleAvailability(actor: AuthUser, handle: string) {
    return this.hubs.handleAvailability(actor.userId, handle);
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
        try {
          // IANA names/aliases, never a fixed numeric offset that ignores DST.
          if (!/^[A-Za-z_]+(?:\/[A-Za-z0-9_+.-]+)*$/.test(dto.timeZone)) throw new Error();
          data.timeZone = new Intl.DateTimeFormat("en", {
            timeZone: dto.timeZone,
          }).resolvedOptions().timeZone;
        } catch {
          throw new BadRequestException("Choose a valid timezone or Automatic.");
        }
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

    // The hub fields edit the person's current hub; the handle is validated and
    // uniqueness-checked there.
    if (dto.handle || dto.hubName !== undefined || dto.hubDescription !== undefined) {
      const hub = await currentHub(this.prisma, user.id);
      if (!hub) throw new NotFoundException("Hub not found");
      if (dto.handle) await this.hubs.updateHandle(hub.id, user.id, dto.handle);
      if (dto.hubName !== undefined) await this.hubs.updateName(hub.id, user.id, dto.hubName);
      if (dto.hubDescription !== undefined)
        await this.hubs.updateDescription(hub.id, user.id, dto.hubDescription);
    }

    const saved = await this.prisma.user.update({ where: { id: user.id }, data });
    return this.toProfile(saved);
  }

  private async toProfile(user: User): Promise<Profile> {
    const hub = await currentHub(this.prisma, user.id);
    return {
      id: user.id,
      username: user.username,
      displayName: user.name,
      timeZone: user.timeZone,
      handle: hub?.handle ?? null,
      handleChangeAvailableAt: handleChangeAvailableAt(hub?.handleChangedAt),
      hubId: hub?.id ?? null,
      hubName: hub?.name ?? null,
      hubCollectionCount: hub?.collectionCount ?? null,
      email: user.email,
      hubDescription: hub?.description ?? null,
      image: user.image,
      createdAt: user.createdAt.toISOString(),
      updatedAt: user.updatedAt.toISOString(),
    };
  }
}
