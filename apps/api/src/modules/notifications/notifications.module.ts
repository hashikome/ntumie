import { Module } from "@nestjs/common";
import { HubsModule } from "../hubs/hubs.module";
import { NotificationsController } from "./notifications.controller";
import { NotificationsService } from "./notifications.service";
import { WhatsNewController } from "./whats-new.controller";
import { WhatsNewService } from "./whats-new.service";

@Module({
  imports: [HubsModule],
  controllers: [NotificationsController, WhatsNewController],
  providers: [NotificationsService, WhatsNewService],
  exports: [NotificationsService],
})
export class NotificationsModule {}
