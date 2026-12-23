import { Module } from "@nestjs/common";
import { ExportsController } from "./exports.controller";
import { ExportsService } from "./exports.service";

// A collection's document and small hub exports are made in the request; bigger hub exports are
// prepared by the worker (export-jobs.ts) and kept in export_jobs for 7 days.
@Module({
  controllers: [ExportsController],
  providers: [ExportsService],
  exports: [ExportsService],
})
export class ExportsModule {}
