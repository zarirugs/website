"use client";

import { type FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { requestJson } from "@/lib/client/api";
import layout from "@/components/workspace.module.css";
import styles from "./instagram.module.css";

export default function ScheduleForm({ postId }: { postId?: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<{ error: boolean; text: string }>();
  const [uploadedUrl, setUploadedUrl] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setPending(true);
    setFeedback(undefined);
    try {
      const publishAt = `${form.get("date")}T${form.get("time")}`;
      let payload: Record<string, unknown> = { action: "reschedule", postId, publishAt };
      if (!postId) {
        const title = form.get("title");
        const file = form.get("file");
        const mediaType = form.get("mediaType");
        let mediaUrl = typeof form.get("mediaUrl") === "string" ? String(form.get("mediaUrl")).trim() : "";
        if (file instanceof File && file.size && !mediaUrl) {
          const expected = mediaType === "REELS" ? "video/mp4" : "image/jpeg";
          if (file.type !== expected) throw new Error(mediaType === "REELS" ? "Choose an MP4 for a Reel." : "Choose a JPEG for a photo.");
          const upload = new FormData();
          upload.set("file", file);
          upload.set("title", String(title));
          const result = await requestJson<{ mediaUrl: string }>("/api/instagram/media", { method: "POST", body: upload });
          mediaUrl = result.mediaUrl;
          setUploadedUrl(mediaUrl);
        }
        payload = { action: "schedule", title, publishAt, mediaUrl, mediaType,
          category: form.get("category"), caption: form.get("caption") };
      }
      await requestJson("/api/instagram/publish", { method: "POST", body: JSON.stringify(payload) });
      setFeedback({ error: false, text: postId ? "Post rescheduled." : "Post approved and scheduled." });
      if (!postId) {
        formElement.reset();
        setUploadedUrl("");
      }
      router.refresh();
    } catch (error) {
      setFeedback({ error: true, text: error instanceof Error ? error.message : "Could not save the schedule." });
    } finally {
      setPending(false);
    }
  }

  return (
    <details className={styles.schedule}>
      <summary>{postId ? "Reschedule" : "Schedule a post"}</summary>
      <form onSubmit={(event) => void submit(event)}>
        <fieldset disabled={pending} className={styles.scheduleFields}>
          {!postId && (
            <>
              <label className={layout.field}>Post title<input name="title" maxLength={120} required /></label>
              <label className={layout.field}>Type
                <select name="mediaType" defaultValue="REELS"><option value="REELS">Reel</option><option value="IMAGE">Photo</option></select>
              </label>
              <label className={layout.field}>Category
                <select name="category" defaultValue="education"><option value="education">Education</option><option value="trend">Trend</option></select>
              </label>
              <label className={layout.field}>Upload media<input name="file" type="file" accept="video/mp4,image/jpeg" /></label>
              <label className={layout.field} key={uploadedUrl}>Or enter a ZARI media URL
                <input name="mediaUrl" type="url" maxLength={500} defaultValue={uploadedUrl} />
              </label>
              <label className={layout.field}>Caption<textarea name="caption" required maxLength={2200} rows={4} /></label>
            </>
          )}
          <label className={layout.field}>Date in India<input name="date" type="date" required /></label>
          <label className={layout.field}>Time in IST<input name="time" type="time" defaultValue="19:30" required /></label>
        </fieldset>
        <button type="submit" disabled={pending} className={layout.secondaryButton}>
          {pending ? "Saving…" : postId ? "Save new time" : "Approve and schedule"}
        </button>
        {feedback && <p role={feedback.error ? "alert" : "status"} className={feedback.error ? styles.publishError : undefined}>{feedback.text}</p>}
      </form>
    </details>
  );
}
