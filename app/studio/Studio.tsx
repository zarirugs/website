"use client";

import { ArrowDown, ArrowRight, Check, ImagePlus, LockKeyhole, UploadCloud } from "lucide-react";
import Link from "next/link";
import Script from "next/script";
import { useEffect, useRef, useState, type FormEvent } from "react";
import RugImage from "@/components/store/RugImage";
import { formatPrice } from "@/lib/store/shop-catalog";
import { preparePhoto } from "@/lib/studio/image";
import type { Recommendation, StudioResult } from "@/lib/studio/ranking";
import type { Technique } from "@/lib/studio/schema";
import styles from "./studio.module.css";

const options = [
  { value: "any", name: "Let Zari decide", detail: "Consider all techniques" },
  { value: "hand_tufted", name: "Hand-tufted", detail: "Expressive designs" },
  { value: "hand_knotted", name: "Hand-knotted", detail: "Intricate detail" },
] as const;
const craftsmanship = { hand_knotted: "Hand-knotted", hand_tufted: "Hand-tufted", handwoven: "Handwoven", flatweave: "Flatweave" };
const loading = ["Understanding your space…", "Exploring colours and textures…", "Finding rugs that belong in your home…"];
const editorial = "/images/shop/rugs/zr-009-lifestyle-s1-810.webp";

type Turnstile = {
  render: (element: HTMLElement, options: Record<string, unknown>) => string;
  reset: (id: string) => void;
  remove: (id: string) => void;
};
const turnstileApi = () => (window as Window & { turnstile?: Turnstile }).turnstile;

function FallbackLinks() {
  return <div className={styles.fallbackLinks}>
    <Link href="/shop">Browse curated rugs <ArrowRight size={15} /></Link>
    <Link href="/bespoke">Speak with the atelier <ArrowRight size={15} /></Link>
  </div>;
}

function RecommendationCard({ rug }: { rug: Recommendation }) {
  return <article className={styles.card}>
    <Link className={styles.cardImage} href={rug.product_url} aria-label={`View ${rug.product_name}`}>
      <RugImage src={rug.image_url} alt={rug.product_name} sizes="(min-width: 1000px) 31vw, (min-width: 620px) 46vw, 92vw" />
    </Link>
    <div className={styles.cardBody}>
      <p className={styles.cardLabel}>{rug.label}</p>
      <h3>{rug.product_name}</h3>
      <p className={styles.cardDetails}>{craftsmanship[rug.technique]} <span aria-hidden="true">·</span> {rug.price_from && "From "}{formatPrice(rug.price === null ? null : Math.round(rug.price * 100))}</p>
      <p className={styles.reason}>{rug.reason}</p>
      <Link className={styles.productLink} href={rug.product_url}>View product <ArrowRight size={16} /></Link>
    </div>
  </article>;
}

export default function Studio({ maxEdge, siteKey, demo = false }: { maxEdge: number; siteKey?: string; demo?: boolean }) {
  const [photo, setPhoto] = useState<{ blob: Blob; url: string; name: string } | null>(null);
  const [technique, setTechnique] = useState<Technique>("any");
  const [result, setResult] = useState<StudioResult | null>(null);
  const [error, setError] = useState("");
  const [fallback, setFallback] = useState(false);
  const [busy, setBusy] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [messageIndex, setMessageIndex] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [token, setToken] = useState("");
  const [widgetReady, setWidgetReady] = useState(false);
  const [widgetError, setWidgetError] = useState(false);
  const upload = useRef<HTMLInputElement>(null);
  const resultsHeading = useRef<HTMLHeadingElement>(null);
  const challenge = useRef<HTMLDivElement>(null);
  const widget = useRef<string | null>(null);
  const photoSequence = useRef(0);
  const requestInFlight = useRef(false);
  const requestController = useRef<AbortController | null>(null);
  const initialAnalysis = result?.analysis_id;

  useEffect(() => {
    const url = photo?.url;
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [photo]);
  useEffect(() => () => { requestController.current?.abort(); }, []);
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(() => setMessageIndex((current) => Math.min(current + 1, loading.length - 1)), 2100);
    return () => clearInterval(timer);
  }, [busy]);

  useEffect(() => {
    const api = turnstileApi();
    if (!siteKey || !widgetReady || !api || !challenge.current) return;
    const id = api.render(challenge.current, {
      sitekey: siteKey, action: "studio_recommend", appearance: "interaction-only", size: "flexible",
      callback: (value: string) => { setToken(value); setWidgetError(false); },
      "expired-callback": () => setToken(""),
      "error-callback": () => { setToken(""); setWidgetError(true); },
    });
    widget.current = id;
    return () => { api.remove(id); widget.current = null; };
  }, [siteKey, widgetReady]);

  function resetChallenge() {
    if (widget.current) {
      setToken("");
      turnstileApi()?.reset(widget.current);
    }
  }

  async function selectPhoto(file?: File) {
    if (!file || requestInFlight.current) return;
    const sequence = ++photoSequence.current;
    setError("");
    setFallback(false);
    setPreparing(true);
    try {
      const blob = await preparePhoto(file, maxEdge);
      if (sequence !== photoSequence.current) return;
      setPhoto({ blob, url: URL.createObjectURL(blob), name: file.name });
      setResult(null);
    } catch (failure) {
      if (sequence === photoSequence.current) setError(failure instanceof Error ? failure.message : "Choose a different room photo.");
    } finally {
      if (sequence === photoSequence.current) setPreparing(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (preparing || requestInFlight.current) return;
    if (!photo) {
      setError("Choose a photo of your room first.");
      upload.current?.focus();
      return;
    }
    if (!initialAnalysis && siteKey && !token) {
      setError(widgetError ? "The security check couldn’t load. Please try again." : "Please complete the security check.");
      if (widgetError) resetChallenge();
      return;
    }
    if (!siteKey && !demo && !initialAnalysis) {
      setFallback(true);
      setError("Room styling is temporarily unavailable.");
      return;
    }
    requestInFlight.current = true;
    const controller = new AbortController();
    requestController.current = controller;
    const timeout = setTimeout(() => controller.abort(), 28_000);
    setBusy(true);
    setError("");
    setFallback(false);
    setMessageIndex(0);
    try {
      const response = await fetch(initialAnalysis ? "/api/studio/refine" : "/api/studio/recommend", {
        method: "POST", signal: controller.signal, credentials: "same-origin",
        headers: { "X-Studio-Technique": technique, "Content-Type": initialAnalysis ? "application/json" : "image/jpeg",
          ...(!initialAnalysis && token ? { "X-Studio-Turnstile": token } : {}) },
        body: initialAnalysis ? JSON.stringify({ analysis_id: initialAnalysis }) : photo.blob,
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        const showFallback = response.status >= 500 && data.code !== "malformed";
        setFallback(showFallback);
        if (data.code === "expired") setResult(null);
        throw new Error(data.code === "expired" ? "This room session expired. Find rugs again to refresh it." :
          data.error || "Room styling is temporarily unavailable.");
      }
      setResult(await response.json());
      requestAnimationFrame(() => {
        resultsHeading.current?.focus({ preventScroll: true });
        resultsHeading.current?.scrollIntoView({ block: "start" });
      });
    } catch (failure) {
      if (controller.signal.aborted) setFallback(true);
      setError(controller.signal.aborted ? "The request timed out. Please try again." :
        failure instanceof Error ? failure.message : "Room styling is temporarily unavailable.");
    } finally {
      clearTimeout(timeout);
      requestInFlight.current = false;
      requestController.current = null;
      setBusy(false);
      if (!initialAnalysis) resetChallenge();
    }
  }

  return <main id="main-content" className={styles.page}>
    <div className={styles.wrap}>
      <Link href="/shop" className={styles.back}>← Back to the collection</Link>
      <div className={styles.studio}>
        <section className={styles.intro} aria-labelledby="studio-title">
          <p className={styles.eyebrow}>Zari Studio</p>
          <h1 id="studio-title"><span>Your room.</span>{" "}<span>Your style.</span>{" "}<em>Your rug.</em></h1>
          <p className={styles.subtitle}>One photograph. Three handpicked rugs. Chosen for your home.</p>
          <div className={styles.editorial}><RugImage src={editorial} alt="An olive green ZARI rug anchoring a warmly furnished living room" eager sizes="(min-width: 900px) 49vw, 94vw" /></div>
        </section>

        <form className={styles.form} onSubmit={submit} aria-busy={busy || preparing}>
          <fieldset disabled={busy}>
            <legend>Room photograph</legend>
            <div className={`${styles.drop} ${dragging ? styles.dragging : ""} ${photo ? styles.hasPhoto : ""}`}
              onDragOver={(event) => { event.preventDefault(); if (!busy) setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={(event) => { event.preventDefault(); setDragging(false); void selectPhoto(event.dataTransfer.files[0]); }}>
              <input ref={upload} id="studio-photo" aria-label="Choose a room photo" aria-describedby="studio-photo-note" type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                onChange={(event) => { void selectPhoto(event.currentTarget.files?.[0]); event.currentTarget.value = ""; }} />
              <label htmlFor="studio-photo">
                {photo ? <>
                  {/* This is a local object URL created from the selected photograph. */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={photo.url} alt="Your uploaded room" className={styles.thumbnail} />
                  <span><strong>{photo.name}</strong><small>Change photograph</small></span>
                </> : <>
                  <UploadCloud className={styles.uploadIcon} size={30} strokeWidth={1.25} aria-hidden="true" />
                  <span><strong>Choose a room photo</strong><small>or drag it here</small></span>
                </>}
              </label>
            </div>
            <p id="studio-photo-note" className={styles.helper}>JPEG, PNG or WebP, up to 15 MB. Include the floor and main furniture.</p>
          </fieldset>
          <fieldset disabled={busy || preparing}>
            <legend>Craftsmanship preference</legend>
            <div className={styles.options}>{options.map((option) => <label key={option.value} className={styles.option}>
              <input type="radio" name="technique" value={option.value} checked={technique === option.value} onChange={() => setTechnique(option.value)} />
              <span className={styles.optionRadio} aria-hidden="true">{technique === option.value && <Check size={11} strokeWidth={2.5} />}</span>
              <span><strong>{option.name}</strong><small>{option.detail}</small></span>
            </label>)}</div>
          </fieldset>
          {siteKey && <>
            <Script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit" onReady={() => setWidgetReady(true)} onError={() => setWidgetError(true)} />
            <div ref={challenge} className={styles.challenge} hidden={Boolean(initialAnalysis)} />
          </>}
          <button className={styles.submit} type="submit" disabled={busy || preparing}>
            {busy ? loading[messageIndex] : preparing ? "Preparing your photo…" : initialAnalysis ? "Update recommendations" : "Find my rugs"}
            {busy || preparing ? <span className={styles.spinner} aria-hidden="true" /> : <ArrowRight size={19} aria-hidden="true" />}
          </button>
          <p className="sr-only" role="status">{busy ? loading[messageIndex] : preparing ? "Preparing your photo" : ""}</p>
          <p className={styles.privacy}><LockKeyhole size={14} aria-hidden="true" /> <span>Your photo is processed for recommendations and isn’t stored. <Link href="/privacy#zari-studio">Privacy details</Link></span></p>
          {demo && <p className={styles.demo}>Demo mode uses a sample room analysis and simulated availability.</p>}
          {error && <p className={styles.error} role="alert">{error}</p>}
          {fallback && <div className={styles.fallback}><p>Explore the collection or ask the ZARI atelier for personal guidance.</p><FallbackLinks /></div>}
        </form>
      </div>

      {photo && result && <section className={styles.results} aria-labelledby="studio-results">
        <div className={styles.resultHeader}>
          <div>
            <p className={styles.eyebrow}>Zari Studio <ArrowDown size={13} aria-hidden="true" /></p>
            <h2 id="studio-results" ref={resultsHeading} tabIndex={-1}>{result.recommendations.length ? (result.demo ? "Sample rug recommendations" : "Rugs for your room") : "A little more guidance"}</h2>
            {!result.recommendations.length && <p>We couldn’t find a suitable piece for this room and craftsmanship choice. Try another technique or speak with the atelier.</p>}
          </div>
          <figure>
            {/* The customer's local preview is never served from a public URL. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={photo.url} alt="Your room photograph" />
            <figcaption><ImagePlus size={14} aria-hidden="true" /> Your room</figcaption>
          </figure>
        </div>
        {result.recommendations.length > 0 ? <div className={styles.cards}>{result.recommendations.map((rug) => <RecommendationCard key={rug.product_id} rug={rug} />)}</div> : <FallbackLinks />}
      </section>}
    </div>
  </main>;
}
