import { Module } from "@nestjs/common";
import { AuthGuard } from "src/common/guards/auth.guard";
import { ReportsController } from "./reports.controller";
import { ReportsService } from "./reports.service";

@Module({ controllers: [ReportsController], providers: [ReportsService, AuthGuard] })
export class ReportsModule {}
