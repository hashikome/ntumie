import type { CurrentHubRequest } from "@ntumie/types";
import { IsUUID } from "class-validator";

export class CurrentHubDto implements CurrentHubRequest {
  @IsUUID()
  hubId: string;
}
