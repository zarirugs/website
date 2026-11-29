"use client";

import { useState } from "react";
import { requestJson } from "@/lib/client/api";
import layout from "@/components/workspace.module.css";
import styles from "./instagram.module.css";

export default function PublishAction({ postId }: { postId?: string }) {
  const [pending, setPending] = useState(false);
  const [queued, setQueued] = useState(false);
  const [error, setError] = useState("");

  async function start() {
    setPending(true);
    setError("");
    try {
      await requestJson<{ runId: number | null }>("/api/instagram/publish", {
        method: "POST",
        body: JSON.stringify(postId ? { action: "retry", postId } : { action: "check" }),
      });
      setQueued(true);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not request the workflow.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className={styles.publishAction}>
      <button
        type="button"
        className={layout.secondaryButton}
        onClick={() => void start()}
        disabled={pending || queued}
      >
        {pending ? "Starting…" : postId ? "Retry publish" : "Check connection"}
      </button>
      {queued && (
        <p role="status">
          {postId ? "Publish retry requested." : "Connection check requested."}{" "}
          <a href="#activity-heading">Recent workflow runs</a>
        </p>
      )}
      {error && <p className={styles.publishError} role="alert">{error}</p>}
    </div>
  );
}
