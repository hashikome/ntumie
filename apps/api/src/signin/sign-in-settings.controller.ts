import { Body, Controller, Get, HttpCode, Post, Req, Res, UseGuards } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import type { Request, Response } from "express";
import { Authority } from "../common/authority.interceptor";
import { CurrentUser } from "../common/decorators/current-user.decorator";
import { AuthGuard } from "../common/guards/auth.guard";
import type { AuthUser } from "../common/interfaces/auth-user.interface";
import { apiOk } from "../common/utils/response.util";
import { clearSessionCookie } from "../sessions/sessions";
import {
  AuthenticatorBeginDto,
  ChangeNamesDto,
  CodeDto,
  EmailCodeDto,
  EmailDto,
  NewPasskeyDto,
  PasskeyDto,
  PasskeyIdDto,
  PasswordDto,
} from "./dto";
import { SignInSettingsService } from "./sign-in-settings.service";
import { visitorOf } from "./visitor";

/**
 * Settings › Sign-in and security, and leaving, each step one POST from the web's forms. Calls to
 * auth run outside the authority lock (a slow service never holds it); the service takes the lock
 * for its own writes, with the session rechecked.
 */
@ApiTags("settings")
@Controller("api/v1/me")
@UseGuards(AuthGuard)
@Authority("owns-transaction")
export class SignInSettingsController {
  constructor(private readonly settings: SignInSettingsService) {}

  @Get("sign-in")
  async view(@CurrentUser() user: AuthUser, @Req() req: Request) {
    return apiOk(await this.settings.view(user, visitorOf(req)));
  }

  // Confirm it's you
  @Post("sign-in/confirm/start")
  @HttpCode(200)
  async confirmStart(@CurrentUser() user: AuthUser, @Req() req: Request) {
    return apiOk(await this.settings.confirmStart(user, visitorOf(req)));
  }
  @Post("sign-in/confirm/passkey/options")
  @HttpCode(200)
  async confirmPasskeyOptions(@CurrentUser() user: AuthUser, @Req() req: Request) {
    return apiOk(await this.settings.confirmPasskeyOptions(user, visitorOf(req)));
  }
  @Post("sign-in/confirm/passkey")
  @HttpCode(200)
  async confirmPasskey(
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
    @Body() body: PasskeyDto,
  ) {
    return apiOk(await this.settings.confirmPasskey(user, visitorOf(req), body.credential));
  }
  @Post("sign-in/confirm/totp")
  @HttpCode(200)
  async confirmTotp(@CurrentUser() user: AuthUser, @Req() req: Request, @Body() body: CodeDto) {
    return apiOk(await this.settings.confirmTotp(user, visitorOf(req), body.code.trim()));
  }
  @Post("sign-in/confirm/password")
  @HttpCode(200)
  async confirmPassword(
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
    @Body() body: PasswordDto,
  ) {
    return apiOk(await this.settings.confirmPassword(user, visitorOf(req), body.password));
  }
  @Post("sign-in/confirm/resend")
  @HttpCode(200)
  async confirmResend(@CurrentUser() user: AuthUser, @Req() req: Request) {
    return apiOk(await this.settings.confirmResend(user, visitorOf(req)));
  }
  @Post("sign-in/confirm/code")
  @HttpCode(200)
  async confirmCode(@CurrentUser() user: AuthUser, @Req() req: Request, @Body() body: CodeDto) {
    return apiOk(await this.settings.confirmCode(user, visitorOf(req), body.code.trim()));
  }

  // Changes
  @Post("sign-in/name")
  @HttpCode(200)
  async name(@CurrentUser() user: AuthUser, @Req() req: Request, @Body() body: ChangeNamesDto) {
    const names = { givenName: body.givenName.trim(), familyName: body.familyName.trim() };
    await this.settings.setName(user, visitorOf(req), names);
    return apiOk(names);
  }
  @Post("sign-in/email")
  @HttpCode(200)
  async email(@CurrentUser() user: AuthUser, @Req() req: Request, @Body() body: EmailDto) {
    return apiOk(await this.settings.emailChange(user, visitorOf(req), body.email));
  }
  @Post("sign-in/email/confirm")
  @HttpCode(200)
  async emailConfirm(
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
    @Body() body: EmailCodeDto,
  ) {
    return apiOk(
      await this.settings.emailConfirm(user, visitorOf(req), body.email, body.code.trim()),
    );
  }
  @Post("sign-in/passkeys/options")
  @HttpCode(200)
  async passkeyOptions(@CurrentUser() user: AuthUser, @Req() req: Request) {
    return apiOk(await this.settings.passkeyOptions(user, visitorOf(req)));
  }
  @Post("sign-in/passkeys")
  @HttpCode(200)
  async passkeyAdd(
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
    @Body() body: NewPasskeyDto,
  ) {
    await this.settings.passkeyAdd(user, visitorOf(req), body.credential, body.name.trim());
    return apiOk({});
  }
  @Post("sign-in/passkeys/remove")
  @HttpCode(200)
  async passkeyRemove(
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
    @Body() body: PasskeyIdDto,
  ) {
    await this.settings.passkeyRemove(user, visitorOf(req), body.id);
    return apiOk({});
  }
  @Post("sign-in/password")
  @HttpCode(200)
  async password(@CurrentUser() user: AuthUser, @Req() req: Request, @Body() body: PasswordDto) {
    await this.settings.setPassword(user, visitorOf(req), body.password);
    return apiOk({});
  }
  @Post("sign-in/authenticator/options")
  @HttpCode(200)
  async authenticatorOptions(
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
    @Body() body: AuthenticatorBeginDto,
  ) {
    return apiOk(
      await this.settings.authenticatorOptions(
        user,
        visitorOf(req),
        body.currentCode?.trim() ?? null,
      ),
    );
  }
  @Post("sign-in/authenticator")
  @HttpCode(200)
  async authenticatorAdd(
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
    @Body() body: CodeDto,
  ) {
    await this.settings.authenticatorAdd(user, visitorOf(req), body.code.trim());
    return apiOk({});
  }
  @Post("sign-in/authenticator/remove")
  @HttpCode(200)
  async authenticatorRemove(@CurrentUser() user: AuthUser, @Req() req: Request) {
    await this.settings.authenticatorRemove(user, visitorOf(req));
    return apiOk({});
  }

  // Leaving
  @Get("leave")
  async leaveBlockers(@CurrentUser() user: AuthUser) {
    return apiOk(await this.settings.leaveBlockers(user));
  }
  @Post("leave")
  @HttpCode(200)
  async leave(
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const left = await this.settings.leave(user, visitorOf(req));
    res.append("Set-Cookie", clearSessionCookie());
    return apiOk(left);
  }
}
