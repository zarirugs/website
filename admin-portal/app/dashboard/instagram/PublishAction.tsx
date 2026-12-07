"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { requestJson } from "@/lib/client/api";
import layout from "@/components/workspace.module.css";
import type { Platform } from "@/lib/server/instagram-cloudflare";
import styles from "./instagram.module.css";

export default function PublishAction({ postId, action = "retry", platform = "instagram" }: {
  postId?: string;
  action?: "check" | "retry" | "cancel";
  platform?: Platform;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [queued, setQueued] = useState(false);
  const [error, setError] = useState("");
  const label = action === "cancel" ? "Cancel schedule"
    : action === "check" ? `Check ${platform === "facebook" ? "Facebook" : "Instagram"} connection` : postId ? "Retry publish" : "Retry due post";
  const confirmation = action === "cancel" ? "Schedule cancelled."
    : action === "check" ? "Connection check requested." : "Publish retry requested.";

  async function start() {
    if (action === "cancel" && !window.confirm("Cancel this schedule? The post will be removed from the publishing queue.")) return;
    setPending(true);
    setError("");
    try {
      await requestJson<{ accepted: boolean }>("/api/instagram/publish", {
        method: "POST",
        body: JSON.stringify({ action, postId, destination: platform }),
      });
      setQueued(true);
      router.refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not reach the publisher.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className={styles.publishAction}>
      <button
        type="button"
        className={action === "cancel" ? layout.dangerButton : layout.secondaryButton}
        onClick={() => void start()}
        disabled={pending || queued}
      >
        {pending ? (action === "cancel" ? "Cancelling…" : "Starting…") : label}
      </button>
      {queued && (
        <p role="status">
          {confirmation}{" "}
          <a href="#activity-heading">Publishing activity</a>
        </p>
      )}
      {error && <p className={styles.publishError} role="alert">{error}</p>}
    </div>
  );
}
