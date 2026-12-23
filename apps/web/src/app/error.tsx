"use client";
import { Feedback } from "../components/feedback";
import { unreadSessionFailure } from "../lib/http";
export default function ErrorPage({ error }: { error: Error & { digest?: string } }) {
  return <Feedback error={unreadSessionFailure(error.digest)} />;
}
