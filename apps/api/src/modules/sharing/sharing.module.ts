import { Module } from "@nestjs/common";
import { CollectionsModule } from "../collections/collections.module";
import { HubsModule } from "../hubs/hubs.module";
import { OperationsModule } from "../operations/operations.module";
import { SharingController } from "./sharing.controller";
import { SharingService } from "./sharing.service";

@Module({
  imports: [CollectionsModule, HubsModule, OperationsModule],
  controllers: [SharingController],
  providers: [SharingService],
})
export class SharingModule {}
