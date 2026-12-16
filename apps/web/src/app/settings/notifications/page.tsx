import type { Metadata } from "next";
import { redirect } from "next/navigation";
import SettingsNotifications from "../../../components/settings-notifications";
import { readSession } from "../../../lib/session";

export const metadata: Metadata = { title: "Notifications" };

// Settings › Notifications: what reaches the person (slice 6 brings its switches).
export default async function Page() {
  if (!(await readSession())) redirect("/sign-in?returnTo=%2Fsettings%2Fnotifications");
  return (
    <>
      <h1 id="set-h">Notifications</h1>
      <section className="card set-card">
        <SettingsNotifications />
      </section>
    </>
  );
}
