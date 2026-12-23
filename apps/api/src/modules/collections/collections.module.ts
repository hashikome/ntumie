import { Module } from "@nestjs/common";
import { ResourcesModule } from "../resources/resources.module";
import { CaptureController } from "./capture.controller";
import { CaptureService } from "./capture.service";
import { CollectionsController } from "./collections.controller";
import { CollectionsService } from "./collections.service";
import { DiscoverController } from "./discover.controller";
import { DiscoverService } from "./discover.service";
import { HubManageService } from "./hub-manage.service";
import { HubsController } from "./hubs.controller";
import { MeController } from "./me.controller";
import { StartHubService } from "./start-hub.service";

@Module({
  imports: [ResourcesModule],
  controllers: [
    CaptureController,
    CollectionsController,
    DiscoverController,
    HubsController,
    MeController,
  ],
  providers: [
    CollectionsService,
    CaptureService,
    StartHubService,
    HubManageService,
    DiscoverService,
  ],
  exports: [CollectionsService],
})
export class CollectionsModule {}
