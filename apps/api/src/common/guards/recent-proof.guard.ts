import { CanActivate, ExecutionContext, Injectable } from "@nestjs/common";
import { Request } from "express";
import { AuthUser } from "src/common/interfaces/auth-user.interface";
import { PrismaService } from "src/database/prisma.service";
import { requireRecentProof } from "src/sessions/proof";

/**
 * After AuthGuard: the route's action asks Confirm it's you first, so a session that hasn't proved
 * its person in the last 10 minutes is refused with `confirm_required`.
 */
@Injectable()
export class RecentProofGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    if (!request.user) return false;
    await requireRecentProof(this.prisma, request.user);
    return true;
  }
}
