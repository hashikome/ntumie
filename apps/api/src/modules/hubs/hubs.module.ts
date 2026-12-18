import { Global, Module } from "@nestjs/common";
import { CollectionPolicyService } from "./collection-policy.service";
import { HubBlocksService } from "./hub-blocks.service";
import { HubLifecycleService } from "./hub-lifecycle.service";
import { HubPeopleService } from "./hub-people.service";
import { HubSubscriptionsService } from "./hub-subscriptions.service";
import { HubTransferService } from "./hub-transfer.service";
import { HubsService } from "./hubs.service";

// Global so collections, resources, tags, imports, and exports can all inject
// the hub authority services without repeating the import wiring.
@Global()
@Module({
  providers: [
    HubsService,
    HubPeopleService,
    HubSubscriptionsService,
    HubBlocksService,
    HubLifecycleService,
    HubTransferService,
    CollectionPolicyService,
  ],
  exports: [
    HubsService,
    HubPeopleService,
    HubSubscriptionsService,
    HubBlocksService,
    HubLifecycleService,
    HubTransferService,
    CollectionPolicyService,
  ],
})
export class HubsModule {}
