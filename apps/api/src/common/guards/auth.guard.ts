import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from "@nestjs/common";
import { Request } from "express";
import { AuthUser } from "src/common/interfaces/auth-user.interface";
import { markVerifiedReadViewer } from "src/common/verified-viewer";
import { PrismaService } from "src/database/prisma.service";
import { readSession, sessionToken } from "src/sessions/sessions";

/** The person a request's session cookie names. */
export async function resolveSessionUser(
  prisma: PrismaService,
  request: Request,
): Promise<AuthUser | null> {
  const token = sessionToken(request.headers.cookie);
  if (!token) return null;
  const session = await readSession(prisma, token);
  if (!session) return null;
  const user = { userId: session.userId, sessionId: session.sessionId };
  // readSession read the user row's account state just now. Only that fresh proof may be reused,
  // and only by reads (see common/verified-viewer.ts).
  if (request.method === "GET" || request.method === "HEAD") markVerifiedReadViewer(user);
  return user;
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const request = http.getRequest<Request & { user?: AuthUser }>();
    const user = await resolveSessionUser(this.prisma, request);
    if (!user) throw new UnauthorizedException();
    request.user = user;
    return true;
  }
}
