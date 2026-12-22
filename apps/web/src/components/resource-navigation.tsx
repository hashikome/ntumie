"use client";
import { createContext, type ReactNode, useContext, useState } from "react";
import { sendLinkClick } from "../lib/reading";

const ResourceNavigation = createContext({
  newTab: true,
  publicOrigin: "",
  setNewTab: (_enabled: boolean) => {},
});

export function ResourceNavigationProvider({
  initialNewTab,
  publicOrigin,
  children,
}: {
  initialNewTab: boolean;
  publicOrigin: string;
  children: ReactNode;
}) {
  const [newTab, setNewTab] = useState(initialNewTab);
  return (
    <ResourceNavigation.Provider value={{ newTab, publicOrigin, setNewTab }}>
      {children}
    </ResourceNavigation.Provider>
  );
}

export function useResourceNavigation() {
  return useContext(ResourceNavigation);
}

// A collection's link: direct (no redirect through Ntumie), with a click counted for its hub's
// Analytics as the reader opens it.
export function ResourceLink({
  href,
  children,
  className,
  resourceId,
  token,
}: {
  href: string;
  children: string;
  className?: string;
  resourceId: string;
  token?: string;
}) {
  const { newTab, publicOrigin } = useResourceNavigation();
  const opensNewTab =
    newTab && !!publicOrigin && new URL(href, publicOrigin).origin !== new URL(publicOrigin).origin;
  return (
    <a
      className={className}
      href={href}
      target={opensNewTab ? "_blank" : undefined}
      rel="noopener noreferrer"
      referrerPolicy="no-referrer"
      title={opensNewTab ? "Opens in a new tab" : undefined}
      aria-label={opensNewTab ? `${children} (opens in a new tab)` : undefined}
      onClick={() => sendLinkClick(resourceId, token)}
      onAuxClick={(event) => {
        if (event.button === 1) sendLinkClick(resourceId, token);
      }}
    >
      {children}
    </a>
  );
}
