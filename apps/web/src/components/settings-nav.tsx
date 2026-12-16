"use client";

import { usePathname } from "next/navigation";
import { Icon, type IconName } from "./icon";
import { ScrollRow } from "./scroll-row";

// Settings' side list (prototype settings.js SECTIONS): one list, one look, each page a row of the
// home's list. Leave Ntumie opens from Account, so it holds Account's place. A phone shows the row of
// tabs that scrolls sideways.
const pages: [string, string, IconName][] = [
  ["/settings/account", "Account", "person"],
  ["/settings/security", "Sign-in and security", "lock"],
  ["/settings/notifications", "Notifications", "bell"],
  ["/settings/device", "On this device", "gear"],
];

export function SettingsNav() {
  const path = usePathname();
  const current = path === "/settings/leave" ? "/settings/account" : path;
  return (
    <ScrollRow className="home-list">
      <nav className="home-nav" aria-label="Settings" data-row>
        {pages.map(([href, label, icon]) => (
          <a key={href} href={href} aria-current={href === current ? "page" : undefined}>
            <Icon name={icon} />
            <span>{label}</span>
          </a>
        ))}
      </nav>
    </ScrollRow>
  );
}
