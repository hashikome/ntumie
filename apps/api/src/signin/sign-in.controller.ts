import { Body, Controller, Header, HttpCode, Post, Req, Res } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { cookieValue, SIGN_IN_COOKIE, sessionToken } from "@ntumie/config/cookies";
import type { Request, Response } from "express";
import { appError } from "src/common/errors/app-exception";
import { verifiedWebReadSource } from "src/common/middleware/web-read-source";
import { apiOk } from "src/common/utils/response.util";
import { readSecret } from "src/config/secret";
import { PrismaService } from "src/database/prisma.service";
import {
  clearSessionCookie,
  endSession,
  readSession,
  SESSION_MS,
  sessionCookie,
  signInCookie,
} from "src/sessions/sessions";
import type { Visitor } from "./client";
import {
  CodeDto,
  EmailDto,
  NamesDto,
  PasskeyDto,
  PasswordDto,
  ResetCheckDto,
  ResetCompleteDto,
  SetupPasswordDto,
} from "./dto";
import {
  FLOW_SECONDS,
  type FlowState,
  type Outcome,
  openFlow,
  SignInService,
  sealFlow,
} from "./sign-in.service";

/** The visitor the web's server saw (its signed form source), for auth's per-visitor limits. */
function visitorOf(request: Request): Visitor {
  const ip =
    verifiedWebReadSource(
      request.get("x-web-form-source"),
      readSecret("WEB_SOURCE_SECRET"),
      Date.now(),
      "form",
    ) ??
    request.ip ??
    request.socket.remoteAddress ??
    "unknown";
  return {
    ip,
    agent: (request.get("x-visitor-agent") ?? request.get("user-agent") ?? "").slice(0, 512),
  };
}

/**
 * Signing in, creating an account and resetting a password, each step one POST from the web's
 * forms. The sign-in under way travels sealed in the `signin` cookie; at `done` the session cookie
 * replaces it.
 */
@ApiTags("auth")
@Controller("api/v1/auth")
export class SignInController {
  constructor(
    private readonly signIn: SignInService,
    private readonly prisma: PrismaService,
  ) {}

  private flowOf(request: Request): FlowState {
    const flow = openFlow(cookieValue(request.headers.cookie, SIGN_IN_COOKIE));
    if (!flow) throw appError("sign_in_flow_expired");
    return flow;
  }

  /** The outcome's cookies set, and its answer returned. */
  private answer(response: Response, outcome: Outcome) {
    if (outcome.session) {
      response.append("Set-Cookie", sessionCookie(outcome.session.token, SESSION_MS));
      response.append("Set-Cookie", signInCookie("", 0));
    } else if (outcome.flow) {
      response.append("Set-Cookie", signInCookie(sealFlow(outcome.flow), FLOW_SECONDS));
    }
    return apiOk(outcome.answer);
  }

  @Post("sign-in")
  @HttpCode(200)
  @Header("Cache-Control", "private, no-store")
  @ApiOperation({ summary: "Start signing in with an email address" })
  async start(
    @Body() body: EmailDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.answer(res, await this.signIn.signIn(visitorOf(req), body.email));
  }

  @Post("password")
  @HttpCode(200)
  @Header("Cache-Control", "private, no-store")
  async password(
    @Body() body: PasswordDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.answer(
      res,
      await this.signIn.password(visitorOf(req), this.flowOf(req), body.password),
    );
  }

  @Post("totp")
  @HttpCode(200)
  @Header("Cache-Control", "private, no-store")
  async totp(
    @Body() body: CodeDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.answer(
      res,
      await this.signIn.totp(visitorOf(req), this.flowOf(req), body.code.trim()),
    );
  }

  @Post("passkey/options")
  @HttpCode(200)
  @Header("Cache-Control", "private, no-store")
  async passkeyOptions(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.answer(res, await this.signIn.passkeyOptions(visitorOf(req), this.flowOf(req)));
  }

  @Post("passkey")
  @HttpCode(200)
  @Header("Cache-Control", "private, no-store")
  async passkey(
    @Body() body: PasskeyDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.answer(
      res,
      await this.signIn.passkey(visitorOf(req), this.flowOf(req), body.credential),
    );
  }

  @Post("sign-up")
  @HttpCode(200)
  @Header("Cache-Control", "private, no-store")
  @ApiOperation({ summary: "Create an account: auth emails a code to the address" })
  async signUp(
    @Body() body: EmailDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.answer(res, await this.signIn.signUp(visitorOf(req), body.email));
  }

  @Post("code/resend")
  @HttpCode(200)
  @Header("Cache-Control", "private, no-store")
  async resend(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.answer(res, await this.signIn.resendCode(visitorOf(req), this.flowOf(req)));
  }

  @Post("code")
  @HttpCode(200)
  @Header("Cache-Control", "private, no-store")
  async code(
    @Body() body: CodeDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.answer(
      res,
      await this.signIn.code(visitorOf(req), this.flowOf(req), body.code.trim()),
    );
  }

  @Post("setup/password")
  @HttpCode(200)
  @Header("Cache-Control", "private, no-store")
  async setupPassword(
    @Body() body: SetupPasswordDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const names = { givenName: body.givenName.trim(), familyName: body.familyName.trim() };
    return this.answer(
      res,
      await this.signIn.setupPassword(visitorOf(req), this.flowOf(req), names, body.password),
    );
  }

  @Post("setup/passkey/options")
  @HttpCode(200)
  @Header("Cache-Control", "private, no-store")
  async setupPasskeyOptions(
    @Body() body: NamesDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const names = { givenName: body.givenName.trim(), familyName: body.familyName.trim() };
    return this.answer(
      res,
      await this.signIn.setupPasskeyOptions(visitorOf(req), this.flowOf(req), names),
    );
  }

  @Post("setup/passkey")
  @HttpCode(200)
  @Header("Cache-Control", "private, no-store")
  async setupPasskey(
    @Body() body: PasskeyDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.answer(
      res,
      await this.signIn.setupPasskey(visitorOf(req), this.flowOf(req), body.credential, body.name),
    );
  }

  @Post("reset")
  @HttpCode(200)
  @Header("Cache-Control", "private, no-store")
  @ApiOperation({ summary: "Email a password reset link (the same answer for every address)" })
  async reset(@Body() body: EmailDto, @Req() req: Request) {
    return apiOk(await this.signIn.resetRequest(visitorOf(req), body.email));
  }

  @Post("reset/check")
  @HttpCode(200)
  @Header("Cache-Control", "private, no-store")
  async resetCheck(@Body() body: ResetCheckDto, @Req() req: Request) {
    return apiOk(await this.signIn.resetCheck(visitorOf(req), body.token));
  }

  @Post("reset/complete")
  @HttpCode(200)
  @Header("Cache-Control", "private, no-store")
  async resetComplete(
    @Body() body: ResetCompleteDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.answer(
      res,
      await this.signIn.resetComplete(visitorOf(req), body.token, body.password),
    );
  }

  /** Ends this session, and auth's with it. Answers the same with no session. */
  @Post("sign-out")
  @HttpCode(200)
  @Header("Cache-Control", "private, no-store")
  async signOut(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const token = sessionToken(req.headers.cookie);
    const session = token ? await readSession(this.prisma, token) : null;
    if (session) {
      const authSession = await endSession(this.prisma, session.sessionId);
      if (authSession) await this.signIn.endAuthSession(authSession, visitorOf(req));
    }
    res.append("Set-Cookie", clearSessionCookie());
    res.append("Set-Cookie", signInCookie("", 0));
    return apiOk({ signedOut: true });
  }
}
