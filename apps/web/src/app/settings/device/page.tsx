import type { Metadata } from "next";
import { redirect } from "next/navigation";
import SettingsDevice from "../../../components/settings-device";
import { queryValue } from "../../../lib/http";
import { readSession } from "../../../lib/session";
import { readTheme } from "../../../lib/theme";

export const metadata: Metadata = { title: "On this device" };

// Settings › On this device: choices kept in this browser only.
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [query, session, theme] = await Promise.all([searchParams, readSession(), readTheme()]);
  if (!session) redirect("/sign-in?returnTo=%2Fsettings%2Fdevice");
  return (
    <>
      <h1 id="set-h">On this device</h1>
      <section className="card set-card">
        <SettingsDevice theme={theme} notice={queryValue(query.notice)} />
      </section>
    </>
  );
}
