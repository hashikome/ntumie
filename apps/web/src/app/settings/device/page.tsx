import type { Metadata } from "next";
import SettingsDevice from "../../../components/settings-device";
import { requireSession } from "../../../lib/session";
import { readTheme } from "../../../lib/theme";

export const metadata: Metadata = { title: "On this device" };

// Settings › On this device: choices kept in this browser only.
export default async function Page() {
  const [, theme] = await Promise.all([requireSession("/settings/device"), readTheme()]);
  return (
    <>
      <h1 id="set-h">On this device</h1>
      <SettingsDevice theme={theme} />
    </>
  );
}
