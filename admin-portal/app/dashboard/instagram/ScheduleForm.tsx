"use client";

import { type FormEvent, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { requestJson } from "@/lib/client/api";
import layout from "@/components/workspace.module.css";
import styles from "./instagram.module.css";

type ScheduledPost = {
  id: string;
  title: string;
  caption: string;
  mediaUrl: string;
  mediaType: string;
  contentCategory?: string;
  publishAt: string;
};

const indiaTime = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

export default function ScheduleForm({ post }: { post?: ScheduledPost }) {
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<{ error: boolean; text: string }>();
  const [draftMediaUrl, setDraftMediaUrl] = useState<string>();
  const [date, time] = post ? indiaTime.format(new Date(post.publishAt)).split(" ") : ["", "19:30"];

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setPending(true);
    setFeedback(undefined);
    try {
      const publishAt = `${form.get("date")}T${form.get("time")}`;
      const title = form.get("title");
      const file = form.get("file");
      const mediaType = form.get("mediaType");
      let mediaUrl = String(form.get("mediaUrl") ?? "").trim();
      if (file instanceof File && file.size) {
        const expected = mediaType === "REELS" ? "video/mp4" : "image/jpeg";
        if (file.type !== expected) throw new Error(mediaType === "REELS" ? "Choose an MP4 for a Reel." : "Choose a JPEG for a photo.");
        const upload = new FormData();
        upload.set("file", file);
        upload.set("title", String(title));
        const result = await requestJson<{ mediaUrl: string }>("/api/instagram/media", { method: "POST", body: upload });
        mediaUrl = result.mediaUrl;
        setDraftMediaUrl(mediaUrl);
        if (fileInput.current) fileInput.current.value = "";
      }
      const payload = { action: post ? "edit" : "schedule", postId: post?.id, title, publishAt, mediaUrl, mediaType,
        category: form.get("category"), caption: form.get("caption") };
      await requestJson("/api/instagram/publish", { method: "POST", body: JSON.stringify(payload) });
      setFeedback({ error: false, text: post ? "Schedule updated." : "Post approved and scheduled." });
      if (!post) formElement.reset();
      setDraftMediaUrl(post ? mediaUrl : undefined);
      router.refresh();
    } catch (error) {
      setFeedback({ error: true, text: error instanceof Error ? error.message : "Could not save the schedule." });
    } finally {
      setPending(false);
    }
  }

  return (
    <details className={styles.schedule}>
      <summary>{post ? "Edit schedule" : "Schedule a post"}</summary>
      <form onSubmit={(event) => void submit(event)}>
        <fieldset disabled={pending} className={styles.scheduleFields}>
          <label className={layout.field}>Post title<input name="title" defaultValue={post?.title} maxLength={120} required /></label>
          <label className={layout.field}>Type
            <select name="mediaType" defaultValue={post?.mediaType ?? "REELS"}><option value="REELS">Reel</option><option value="IMAGE">Photo</option></select>
          </label>
          <label className={layout.field}>Category
            <select name="category" defaultValue={post?.contentCategory ?? "education"}><option value="education">Education</option><option value="trend">Trend</option></select>
          </label>
          <label className={layout.field}>{post ? "Replace media" : "Upload media"}
            <input ref={fileInput} name="file" type="file" accept="video/mp4,image/jpeg" />
          </label>
          <label className={layout.field}>ZARI media URL
            <input name="mediaUrl" type="url" maxLength={500} value={draftMediaUrl ?? post?.mediaUrl ?? ""}
              onChange={(event) => setDraftMediaUrl(event.target.value)} />
          </label>
          <label className={layout.field}>Caption<textarea name="caption" defaultValue={post?.caption} required maxLength={2200} rows={4} /></label>
          <label className={layout.field}>Date in India<input name="date" type="date" defaultValue={date} required /></label>
          <label className={layout.field}>Time in IST<input name="time" type="time" defaultValue={time} required /></label>
        </fieldset>
        <button type="submit" disabled={pending} className={layout.secondaryButton}>
          {pending ? "Saving…" : post ? "Save changes" : "Approve and schedule"}
        </button>
        {feedback && <p role={feedback.error ? "alert" : "status"} className={feedback.error ? styles.publishError : undefined}>{feedback.text}</p>}
      </form>
    </details>
  );
}
