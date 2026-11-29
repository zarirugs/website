"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { requestJson } from "@/lib/client/api";
import layout from "@/components/workspace.module.css";
import styles from "./instagram.module.css";

export default function PublishAction({ postId, action = "retry" }: { postId?: string; action?: "check" | "retry" }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [queued, setQueued] = useState(false);
  const [error, setError] = useState("");

  async function start() {
    setPending(true);
    setError("");
    try {
      await requestJson<{ accepted: boolean }>("/api/instagram/publish", {
        method: "POST",
        body: JSON.stringify({ action, postId }),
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
        className={layout.secondaryButton}
        onClick={() => void start()}
        disabled={pending || queued}
      >
        {pending ? "Starting…" : action === "check" ? "Check connection" : postId ? "Retry publish" : "Retry due post"}
      </button>
      {queued && (
        <p role="status">
          {action === "check" ? "Connection check requested." : "Publish retry requested."}{" "}
          <a href="#activity-heading">Publishing activity</a>
        </p>
      )}
      {error && <p className={styles.publishError} role="alert">{error}</p>}
    </div>
  );
}
