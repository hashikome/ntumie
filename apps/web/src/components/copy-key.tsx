"use client";
import { useState } from "react";
import { Icon } from "./icon";

/** Copy key beside an authenticator's setup key: "Copied" once it's on the clipboard. */
export function CopyKey({ secret }: { secret: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      className="btn sm quiet"
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(secret);
          setCopied(true);
        } catch {
          setCopied(false);
        }
      }}
    >
      {copied ? (
        <>
          <Icon name="check" />
          Copied
        </>
      ) : (
        "Copy key"
      )}
    </button>
  );
}
