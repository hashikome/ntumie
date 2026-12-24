import { Body, Controller, Get, HttpCode, Patch, Post, UseGuards } from "@nestjs/common";
import { ApiCookieAuth, ApiTags } from "@nestjs/swagger";
import { CurrentUser } from "src/common/decorators/current-user.decorator";
import { AuthGuard } from "src/common/guards/auth.guard";
import type { AuthUser } from "src/common/interfaces/auth-user.interface";
import { apiOk } from "src/common/utils/response.util";
import { ProfilePictureDto, UpdateUserDto } from "./dto/update-user.dto";
import { UsersService } from "./users.service";

@ApiTags("profile")
@ApiCookieAuth("session")
@UseGuards(AuthGuard)
@Controller("api/v1/profile")
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  async getMe(@CurrentUser() user: AuthUser) {
    return apiOk(await this.usersService.getMe(user));
  }

  @Patch()
  async updateMe(@CurrentUser() user: AuthUser, @Body() dto: UpdateUserDto) {
    return apiOk(await this.usersService.updateMe(user, dto));
  }

  // Account › Your picture: Shuffle, or back to their Gravatar.
  @Post("picture")
  @HttpCode(200)
  async picture(@CurrentUser() user: AuthUser, @Body() dto: ProfilePictureDto) {
    return apiOk(await this.usersService.picture(user, dto.use));
  }
}
