"use client";

import { useEffect, useRef, useState } from "react";
import { useStore } from "@/components/store/StoreProvider";

export function useWishlist() {
  const { user, ready } = useStore();
  const [list, setList] = useState<{ customer: string; skus: string[] }>();
  const [pending, setPending] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const inFlight = useRef(new Set<string>());

  useEffect(() => {
    if (!user) return;
    const controller = new AbortController();
    void fetch("/api/account/wishlist", { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const result = await response.json() as { wishlist: { sku: string }[] };
        if (!controller.signal.aborted) setList({ customer: user.id, skus: result.wishlist.map(({ sku }) => sku) });
      })
      .catch(() => { if (!controller.signal.aborted) setMessage("Saved pieces could not be loaded."); });
    return () => controller.abort();
  }, [user]);

  const skus = user && list?.customer === user.id ? list.skus : [];
  async function toggle(sku: string) {
    if (!ready || inFlight.current.has(sku)) return;
    if (!user) {
      window.location.assign("/login?next=" + encodeURIComponent(window.location.pathname + window.location.search));
      return;
    }
    if (list?.customer !== user.id) {
      setMessage("Saved pieces are unavailable. Refresh this page to try again.");
      return;
    }
    const saved = skus.includes(sku);
    inFlight.current.add(sku);
    setPending((current) => [...current, sku]);
    try {
      const response = await fetch("/api/account/wishlist", { method: saved ? "DELETE" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sku }) });
      if (!response.ok) throw new Error();
      setList((current) => current?.customer === user.id ? { customer: user.id, skus: saved ? current.skus.filter((item) => item !== sku) : [...current.skus, sku] } : current);
      setMessage(saved ? "Removed from saved pieces." : "Added to saved pieces.");
    } catch {
      setMessage("We couldn’t update your saved pieces. Please try again.");
    } finally {
      inFlight.current.delete(sku);
      setPending((current) => current.filter((item) => item !== sku));
    }
  }

  return { skus, pending, ready, toggle, message };
}
