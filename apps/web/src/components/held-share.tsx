"use client";
import { useState } from "react";
import { Icon } from "./icon";
import { Toast } from "./toast";

/** Share on a collection the Ntumie team holds: it says why instead of opening (prototype). */
export function HeldShare() {
  const [said, setSaid] = useState(0);
  return (
    <>
      <button className="btn quiet share-btn" type="button" onClick={() => setSaid(said + 1)}>
        <Icon name="share" />
        <span className="share-label">Share</span>
      </button>
      {said > 0 && (
        <Toast
          key={said}
          tone="info"
          message="It's held by the Ntumie team, so it can't be shared until it's released."
        />
      )}
    </>
  );
}
