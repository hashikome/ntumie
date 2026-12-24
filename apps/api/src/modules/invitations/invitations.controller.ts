import { Body, Controller, HttpCode, Post, UseGuards } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { appError } from "../../common/errors/app-exception";
import { AuthGuard } from "../../common/guards/auth.guard";
import type { AuthUser } from "../../common/interfaces/auth-user.interface";
import { apiOk } from "../../common/utils/response.util";
import { PrismaService } from "../../database/prisma.service";
import { invitationDigest } from "../../operations/invitations";
import { acceptTeamInvitation, previewTeamInvitation } from "../../operations/team-invitations";
import { AcceptInvitationDto } from "../collections/dto/create-share.dto";
import { hashHubToken } from "../hubs/hub-email-link";
import { HubPeopleService } from "../hubs/hub-people.service";
import { HubTransferService } from "../hubs/hub-transfer.service";

/**
 * The card every invitation's email opens (`/invitations/accept`): the team's, a hub's and a hub's
 * transfer. A collection's opens on the collection instead (`/c/invite`).
 */
@ApiTags("invitations")
@Controller("api/v1/invitations")
export class InvitationsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly people: HubPeopleService,
    private readonly transfers: HubTransferService,
  ) {}

  // Read-only, for anyone holding the emailed token: what the card shows. An open invitation
  // answers; one that was accepted says so (it works once); every other token is the same not found.
  @Post("preview")
  @HttpCode(200)
  async preview(@Body() dto: AcceptInvitationDto) {
    const found =
      (await previewTeamInvitation(this.prisma, dto.token)) ??
      (await this.people.preview(dto.token)) ??
      (await this.transfers.preview(dto.token));
    if (found) return apiOk(found);
    if (await this.accepted(dto.token)) throw appError("invitation_accepted");
    throw appError("not_found");
  }

  /** A hub invitation or handover kept as accepted, or a team invitation marked so. */
  private async accepted(token: string) {
    const [hub, team] = await Promise.all([
      this.prisma.acceptedInvitation.findUnique({
        where: { tokenHash: hashHubToken(token) },
        select: { tokenHash: true },
      }),
      this.prisma.serviceInvitation.findFirst({
        where: { tokenHash: invitationDigest(token), state: "accepted" },
        select: { id: true },
      }),
    ]);
    return Boolean(hub || team);
  }

  // The invited address's own session accepts a team invitation; Ntumie gives the role.
  @UseGuards(AuthGuard)
  @Post("team/accept")
  @HttpCode(200)
  async acceptTeam(@CurrentUser() user: AuthUser, @Body() dto: AcceptInvitationDto) {
    return apiOk(await acceptTeamInvitation(this.prisma, user.userId, dto.token));
  }
}
