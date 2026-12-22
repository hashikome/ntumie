import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { APP_INTERCEPTOR } from "@nestjs/core";
import { AuthorityInterceptor } from "./common/authority.interceptor";
import { RequestBudgetMaintenance } from "./common/request-budget-maintenance";
import { validateEnv } from "./config/env.validation";
import { PrismaModule } from "./database/prisma.module";
import { AnalyticsModule } from "./modules/analytics/analytics.module";
import { AvatarsModule } from "./modules/avatars/avatars.module";
import { CollectionsModule } from "./modules/collections/collections.module";
import { CommentsModule } from "./modules/comments/comments.module";
import { ExportsModule } from "./modules/exports/exports.module";
import { HealthModule } from "./modules/health/health.module";
import { HubsModule } from "./modules/hubs/hubs.module";
import { ImportsModule } from "./modules/imports/imports.module";
import { InterestModule } from "./modules/interest/interest.module";
import { InvitationsModule } from "./modules/invitations/invitations.module";
import { OperationsModule } from "./modules/operations/operations.module";
import { RecoveryModule } from "./modules/recovery/recovery.controller";
import { ReportsModule } from "./modules/reports/reports.module";
import { ResourcesModule } from "./modules/resources/resources.module";
import { SearchModule } from "./modules/search/search.module";
import { SharingModule } from "./modules/sharing/sharing.module";
import { SupportModule } from "./modules/support/support.module";
import { UsersModule } from "./modules/users/users.module";
import { OfficialHubStartup } from "./operations/official-hub";
import { SignInModule } from "./signin/sign-in.module";

@Module({
  providers: [
    RequestBudgetMaintenance,
    OfficialHubStartup,
    { provide: APP_INTERCEPTOR, useClass: AuthorityInterceptor },
  ],
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    PrismaModule,
    SignInModule,
    AvatarsModule,
    AnalyticsModule,
    HubsModule,
    UsersModule,
    OperationsModule,
    CollectionsModule,
    InvitationsModule,
    SearchModule,
    ResourcesModule,
    RecoveryModule,
    SharingModule,
    CommentsModule,
    ImportsModule,
    InterestModule,
    ReportsModule,
    SupportModule,
    ExportsModule,
    HealthModule,
  ],
})
export class AppModule {}
