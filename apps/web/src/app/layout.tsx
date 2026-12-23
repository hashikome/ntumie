import { webServerConfig } from "@ntumie/config/web-server";
import type { Metadata } from "next";
import localFont from "next/font/local";
import { type ReactNode, Suspense } from "react";
import { Analytics } from "../components/analytics";
import { ApiOriginProvider } from "../components/api-origin";
import { AppNavigation } from "../components/app-navigation";
import { Bar } from "../components/bar";
import { FlashToast } from "../components/flash-toast";
import { FocusMode } from "../components/focus-mode";
import { PageTrail } from "../components/page-trail";
import { ReportNotice } from "../components/report-popup";
import { ResourceNavigationProvider } from "../components/resource-navigation";
import { RouteCodePreload } from "../components/route-code-preload";
import { TimeZoneProvider } from "../components/time-zone";
import { readResourceNewTab } from "../lib/device-preferences";
import { routeChunksUrl } from "../lib/route-chunks-server";
import { readOwnProfile, readSession } from "../lib/session";
import { readTheme } from "../lib/theme";
import "./globals.css";

// Self-hosted brand face (OFL-1.1, see src/fonts/OFL.txt): the product looks the
// same on every OS and makes no third-party font request.
const brandFont = localFont({
  src: "../fonts/schibsted-grotesk-latin-wght-normal.woff2",
  weight: "400 900",
  variable: "--font-brand",
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: "Ntumie", template: "%s · Ntumie" },
  description: "Useful links, collected and shared.",
  referrer: "strict-origin",
  robots: { index: false, follow: false },
};
export default async function Layout({
  children,
  modal,
  bar,
  foot,
}: {
  children: ReactNode;
  modal: ReactNode;
  bar: ReactNode;
  foot: ReactNode;
}) {
  const [session, profile, savedTheme, resourceNewTab] = await Promise.all([
    readSession(),
    readOwnProfile(),
    readTheme(),
    readResourceNewTab(),
  ]);
  const { authOrigin, publicOrigin, analyticsToken } = webServerConfig();
  return (
    <html
      lang="en"
      data-api-origin={authOrigin}
      data-theme={savedTheme}
      data-session={session?.userId ?? ""}
      className={brandFont.variable}
    >
      <body>
        {analyticsToken && <Analytics token={analyticsToken} />}
        <Suspense>
          <PageTrail />
        </Suspense>
        <ApiOriginProvider origin={authOrigin}>
          <ResourceNavigationProvider initialNewTab={resourceNewTab} publicOrigin={publicOrigin}>
            <TimeZoneProvider
              key={session?.userId ?? "reader"}
              initialTimeZone={session ? (profile?.timeZone ?? null) : null}
            >
              <a className="skip-link" href="#main">
                Skip to content
              </a>
              <Bar session={session} page={bar} />
              {/* biome-ignore lint/a11y/noNoninteractiveTabindex: Main is the keyboard skip-link target. */}
              <main id="main" aria-label="Main content" tabIndex={0} className="shell">
                <FocusMode />
                <AppNavigation theme={savedTheme} />
                <RouteCodePreload manifest={routeChunksUrl()} />
                {children}
                {modal}
                <Suspense>
                  <ReportNotice />
                </Suspense>
                <FlashToast />
              </main>
              {foot}
            </TimeZoneProvider>
          </ResourceNavigationProvider>
        </ApiOriginProvider>
      </body>
    </html>
  );
}
