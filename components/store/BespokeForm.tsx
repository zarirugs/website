"use client";

import { useState, type FormEvent } from "react";
import { site } from "@/lib/data/site";

export default function BespokeForm({ piece, reference }: { piece: string; reference: string }) {
  const [opened, setOpened] = useState(false);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const body = [
      ["Piece", form.get("piece")], ["Reference", reference], ["Name", form.get("name")], ["Email", form.get("email")],
      ["Room dimensions", form.get("room")], ["Target rug dimensions", form.get("rug")], ["Notes", form.get("notes")],
    ].filter(([, value]) => value).map(([label, value]) => `${label}: ${value}`).join("\n");
    window.location.href = `mailto:${site.email}?subject=${encodeURIComponent("Bespoke rug enquiry")}&body=${encodeURIComponent(body)}`;
    setOpened(true);
  }

  const input = "mt-2 w-full border border-neutral-300 p-3";
  return <form onSubmit={submit} className="grid gap-5 text-sm">
    <label>Piece or design reference<input className={input} name="piece" maxLength={100} defaultValue={piece} /></label>
    <div className="grid gap-5 sm:grid-cols-2">
      <label>Room dimensions<input className={input} name="room" placeholder="For example, 4 m × 5 m" maxLength={100} /></label>
      <label>Target rug dimensions<input className={input} name="rug" placeholder="For example, 8 ft × 10 ft" maxLength={100} required /></label>
      <label>Name<input className={input} name="name" autoComplete="name" required maxLength={100} /></label>
      <label>Email<input className={input} type="email" name="email" autoComplete="email" required maxLength={254} /></label>
    </div>
    <label>Notes<textarea className={input} name="notes" rows={3} maxLength={850} /></label>
    <button className="justify-self-start bg-neutral-950 px-6 py-3.5 text-white">Open email draft</button>
    <p className="text-neutral-600" role="status">{opened ? "Send the draft from your email app. You can attach reference photos there." : "Add reference photos directly to the email draft."}</p>
  </form>;
}
