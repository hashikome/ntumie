import { Module } from "@nestjs/common";
import { AvatarsModule } from "../avatars/avatars.module";
import { CollectionsModule } from "../collections/collections.module";
import { UsersController } from "./users.controller";
import { UsersService } from "./users.service";

@Module({
  imports: [CollectionsModule, AvatarsModule],
  controllers: [UsersController],
  providers: [UsersService],
  exports: [UsersService],
})
export class UsersModule {}
