"use client";

import Link from "next/link";
import { type FormEvent, useState } from "react";
import { requestJson } from "@/lib/client/api";
import styles from "./auth.module.css";

type Mode = "forgot" | "reset" | "change";

const details = {
  forgot: {
    endpoint: "/api/auth/forgot-password",
    submit: "Email me a reset link",
    complete: "If this email is registered and can receive reset links, check your inbox and spam folder.",
  },
  reset: {
    endpoint: "/api/auth/reset-password",
    submit: "Reset password",
    complete: "Password reset. Sign in with your new password.",
  },
  change: {
    endpoint: "/api/auth/change-password",
    submit: "Change password",
    complete: "Password changed. Sign in with your new password.",
  },
};

export default function PasswordForm({ mode }: { mode: Mode }) {
  const [pending, setPending] = useState(false);
  const [complete, setComplete] = useState(false);
  const [error, setError] = useState("");
  const { endpoint, submit, complete: confirmation } = details[mode];

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const password = data.get("password");
    if (mode !== "forgot" && password !== data.get("confirmPassword")) {
      setError("The passwords do not match.");
      return;
    }

    const payload = mode === "forgot"
      ? { email: data.get("email") }
      : mode === "change"
        ? { password, currentPassword: data.get("currentPassword") }
        : { password, token: window.location.hash.slice(1) };
    setPending(true);
    setError("");
    try {
      await requestJson(endpoint, { method: "POST", body: JSON.stringify(payload) });
      if (mode === "reset") window.history.replaceState(null, "", "/reset-password");
      setComplete(true);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Unable to complete your request. Please try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      {complete ? <p className={styles.intro} role="status">{confirmation}</p> : (
        <form className={styles.form} onSubmit={save} aria-busy={pending}>
          <fieldset className={styles.fields} disabled={pending}>
            {mode === "forgot" ? (
              <label>Email<input name="email" type="email" autoComplete="email" maxLength={254} required /></label>
            ) : (
              <>
                {mode === "change" && (
                  <label>Current password<input name="currentPassword" type="password" autoComplete="current-password" required /></label>
                )}
                <label>New password<input name="password" type="password" autoComplete="new-password" minLength={12} maxLength={128} required /></label>
                <label>Confirm new password<input name="confirmPassword" type="password" autoComplete="new-password" minLength={12} maxLength={128} required /></label>
              </>
            )}
          </fieldset>
          {error && <p className={styles.message} role="alert">{error}</p>}
          <button className={styles.submit} disabled={pending}>{pending ? "Please wait…" : submit}</button>
        </form>
      )}
      {mode === "reset" && !complete && (
        <p className={styles.footer}><Link href="/forgot-password">Request a new reset link</Link></p>
      )}
      {mode === "change" && !complete
        ? <p className={styles.footer}><Link href="/dashboard">Back to dashboard</Link></p>
        : <p className={styles.footer}><Link href="/login" prefetch={false}>Back to sign in</Link></p>}
    </>
  );
}
