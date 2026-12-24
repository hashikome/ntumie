import "server-only";
import { cookies } from "next/headers";
import type { Theme } from "../components/settings-device";
import { serverCookie } from "./cookies";

export async function readTheme(): Promise<Theme> {
  const value = (await cookies()).get("appearance")?.value;
  // Light-first: Light unless Dark or System was chosen.
  return value === "dark" || value === "system" ? value : "light";
}

export function appearanceCookie(theme: Theme) {
  return serverCookie("appearance", theme, 31536000);
}
