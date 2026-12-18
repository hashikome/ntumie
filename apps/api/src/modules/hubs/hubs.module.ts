import { Global, Module } from "@nestjs/common";
import { CollectionPolicyService } from "./collection-policy.service";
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
    HubLifecycleService,
    HubTransferService,
    CollectionPolicyService,
  ],
  exports: [
    HubsService,
    HubPeopleService,
    HubSubscriptionsService,
    HubLifecycleService,
    HubTransferService,
    CollectionPolicyService,
  ],
})
export class HubsModule {}
