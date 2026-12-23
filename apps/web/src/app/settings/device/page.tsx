import type { Metadata } from "next";
import SettingsDevice from "../../../components/settings-device";
import { queryValue } from "../../../lib/http";
import { requireSession } from "../../../lib/session";
import { readTheme } from "../../../lib/theme";

export const metadata: Metadata = { title: "On this device" };

// Settings › On this device: choices kept in this browser only.
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [query, , theme] = await Promise.all([
    searchParams,
    requireSession("/settings/device"),
    readTheme(),
  ]);
  return (
    <>
      <h1 id="set-h">On this device</h1>
      <section className="card set-card">
        <SettingsDevice theme={theme} notice={queryValue(query.notice)} />
      </section>
    </>
  );
}
