import type { NotificationSettings } from "@ntumie/types";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { FormNotice } from "../../../components/form-notice";
import { SettingsNotifications } from "../../../components/settings-notifications";
import { queryValue } from "../../../lib/http";
import { serverRead } from "../../../lib/server-api";

export const metadata: Metadata = { title: "Notifications" };
export const dynamic = "force-dynamic";

// Settings › Notifications: what reaches the person.
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const result = await serverRead<NotificationSettings>("/api/v1/notifications/settings");
  if (!result.ok && result.status === 401)
    redirect("/sign-in?returnTo=%2Fsettings%2Fnotifications");
  return (
    <>
      <FormNotice code={queryValue((await searchParams).notice)} />
      <h1 id="set-h">Notifications</h1>
      {result.ok ? (
        <SettingsNotifications settings={result.data} />
      ) : (
        <section className="card set-card">
          <p>
            We couldn't load your settings. <a href="/settings/notifications">Try again</a>
          </p>
        </section>
      )}
    </>
  );
}
