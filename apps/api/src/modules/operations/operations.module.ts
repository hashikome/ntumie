import { Module } from "@nestjs/common";
import { HubsModule } from "../hubs/hubs.module";
import { NotificationsModule } from "../notifications/notifications.module";
import { AdministrationController } from "./administration.controller";
import { AdministrationService } from "./administration.service";
import { ManagedAuditController } from "./managed-audit.controller";
import { OperationsController } from "./operations.controller";
import { OperationsService } from "./operations.service";
import { SessionController } from "./session.controller";
@Module({
  imports: [HubsModule, NotificationsModule],
  controllers: [
    OperationsController,
    ManagedAuditController,
    SessionController,
    AdministrationController,
  ],
  providers: [OperationsService, AdministrationService],
  exports: [OperationsService],
})
export class OperationsModule {}
