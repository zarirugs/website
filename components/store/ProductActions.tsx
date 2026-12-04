"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useStore } from "./StoreProvider";
import { useWishlist } from "@/lib/store/use-wishlist";
import { site } from "@/lib/data/site";
import { trackStoreEvent } from "@/lib/store/analytics";

export default function ProductActions({ sku, wishlistSku = sku, name, stock }: { sku: string; wishlistSku?: string; name: string; stock: number }) {
  const { ready, cart, updateCart } = useStore();
  const [busy, setBusy] = useState(false);
  const wishlist = useWishlist();
  const saved = wishlist.skus.includes(wishlistSku);
  const [message, setMessage] = useState("");
  const router = useRouter();
  const quantity = cart.items.find((item) => item.sku === sku)?.quantity ?? 0;
  async function add(enquire = false) {
    setBusy(true); setMessage("");
    try {
      if (!enquire || !quantity) { await updateCart(sku, enquire ? 1 : quantity + 1); trackStoreEvent("add_to_bag", sku); }
      if (enquire) { trackStoreEvent("enquiry_started", sku); router.push("/order-request"); }
      else setMessage(`${name} is in your bag.`);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Unable to update your selection."); }
    finally { setBusy(false); }
  }
  return <div className="mt-7 grid gap-4">
    {stock > 0 ? <>
      <button disabled={!ready || busy} onClick={() => void add(true)} className="bg-neutral-950 px-6 py-4 text-xs uppercase tracking-widest text-white disabled:opacity-50">Enquire about this piece</button>
      <div className="flex flex-wrap items-center gap-5 text-sm">
        <button disabled={!ready || busy || quantity >= Math.min(stock, 25)} onClick={() => void add()} className="underline underline-offset-4 disabled:opacity-50">{quantity ? `Add another (${quantity} in bag)` : "Add to bag"}</button>
        <button disabled={!ready || wishlist.pending.includes(wishlistSku)} onClick={() => void wishlist.toggle(wishlistSku)} aria-pressed={saved} className="underline underline-offset-4">{saved ? "Saved" : "Save piece"}</button>
        <Link href="/cart" className="underline underline-offset-4">Review bag</Link>
      </div>
    </> : <a href={`mailto:${site.email}?subject=${encodeURIComponent(`Rug enquiry: ${name} (${sku})`)}`} className="bg-neutral-950 px-6 py-4 text-center text-xs uppercase tracking-widest text-white">Enquire about this piece</a>}
    <p role="status" className="text-sm text-neutral-600">{message || wishlist.message}</p>
  </div>;
}
