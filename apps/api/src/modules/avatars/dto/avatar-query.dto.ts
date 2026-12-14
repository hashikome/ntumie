import { Transform } from "class-transformer";
import { IsInt, IsOptional, Max, Min } from "class-validator";

export class AvatarQueryDto {
  @Transform(({ value }) =>
    typeof value === "string" && /^\d+$/.test(value) ? Number(value) : Number.NaN,
  )
  @IsInt()
  @Min(16)
  @Max(512)
  size: number = 64;
}

// The hub picture's seed as the page knew it: only part of the address, so a Shuffle is a new one.
export class HubAvatarQueryDto extends AvatarQueryDto {
  @IsOptional()
  @Transform(({ value }) =>
    typeof value === "string" && /^\d{1,9}$/.test(value) ? Number(value) : Number.NaN,
  )
  @IsInt()
  @Min(0)
  v?: number;
}
