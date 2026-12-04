"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Heart, Search, ShoppingBag, UserRound, X } from "lucide-react";

import { cn } from "@/lib/utils/cn";
import Container from "../layout/Container";
import MobileMenu from "./MobileMenu";
import { useStore } from "@/components/store";
import { visibleCategories, type ShopCategory } from "@/lib/store/shop-categories";
import { ShopDisclosure, ShopLinks } from "./ShopNavigation";
import styles from "./ShopNavigation.module.css";

type NavbarProps = {
  surface?: "overlay" | "solid";
  shopCategories?: readonly ShopCategory[];
};

export default function Navbar({ surface = "overlay", shopCategories = visibleCategories() }: NavbarProps) {
  const [scrolled, setScrolled] = useState(false);
  const { cart, ready, user } = useStore();
  const searchDialog = useRef<HTMLDialogElement>(null);
  const searchTrigger = useRef<HTMLButtonElement>(null);
  const isSolid = surface === "solid";

  useEffect(() => {
    const onScroll = () => {
      setScrolled(window.scrollY > 4);
    };

    onScroll();

    window.addEventListener("scroll", onScroll);

    return () => window.removeEventListener(
      "scroll",
      onScroll
    );
  }, []);

  return (
    <header
      className={cn(
        "fixed inset-x-0 top-0 z-50 transition-all duration-500",
        // A solid surface keeps navigation readable over every section.
        isSolid || scrolled
          ? "bg-white border-b border-black/5 text-neutral-900 shadow-sm"
          : "bg-transparent text-white"
      )}
    >
      <Container>
        <nav className="grid h-[4.5rem] grid-cols-[1fr_auto_1fr] items-center md:h-24">
          <div className="flex items-center gap-2 md:gap-5">
            <MobileMenu shopCategories={shopCategories} />
            <div className="hidden items-center md:flex">
              <ShopDisclosure label="Browse shop categories" hover className={styles.desktopShop} leading={<Link href="/shop" className="inline-flex h-11 items-center text-xs uppercase tracking-[0.14em]">Shop</Link>}>{(close) =>
                <div className={styles.mega}>
                  <ShopLinks categories={shopCategories} onNavigate={close} />
                  <div className={styles.megaFooter}><Link href="/shop" onClick={close}>Explore all rugs</Link><Link href="/bespoke" onClick={close}>Bespoke</Link></div>
                </div>
              }</ShopDisclosure>
            </div>
          </div>

          <Link
            href="/"
            style={{ fontFamily: "var(--font-wordmark)" }}
            className="col-start-2 text-[1.75rem] tracking-[0.16em] md:text-[2.25rem] md:tracking-[0.18em]"
          >
            ZARI
          </Link>

          <div className="col-start-3 flex items-center justify-self-end gap-2 text-[10px] uppercase tracking-[0.16em] sm:gap-4">
            <button className="grid h-11 w-8 place-items-center sm:w-10" aria-label="Search rugs" ref={searchTrigger} aria-haspopup="dialog" onClick={() => searchDialog.current?.showModal()}><Search size={18} strokeWidth={1.5} /></button>
            <Link href={ready && !user ? "/login?next=%2Fwishlist" : "/wishlist"} className="grid h-11 w-8 place-items-center sm:w-10" aria-label="Saved pieces"><Heart size={18} strokeWidth={1.5} /></Link>
            <Link href={user ? "/account" : "/login"} className="hidden items-center gap-2 transition-opacity hover:opacity-60 sm:inline-flex">
              <UserRound size={16} strokeWidth={1.5} />
              <span>{user ? user.fullName.split(" ")[0] : "Sign in"}</span>
            </Link>
            <Link href="/cart" prefetch={false} aria-label={`Shopping bag${cart.itemCount ? `, ${cart.itemCount} ${cart.itemCount === 1 ? "piece" : "pieces"}` : ""}`} className="relative inline-flex items-center gap-2 transition-opacity hover:opacity-60">
              <ShoppingBag size={17} strokeWidth={1.5} />
              <span className="hidden sm:inline">Bag</span>
              {ready && cart.itemCount > 0 && <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-[#b89b5e] px-1 text-[9px] text-white">{cart.itemCount}</span>}
            </Link>
          </div>
        </nav>
      </Container>
      <dialog ref={searchDialog} className={styles.searchDialog} onClose={() => searchTrigger.current?.focus()} aria-labelledby="header-search-heading" onClick={(event) => { if (event.target === event.currentTarget) searchDialog.current?.close(); }}>
        <header><h2 id="header-search-heading">Search the collection</h2><button type="button" aria-label="Close search" onClick={() => searchDialog.current?.close()}><X size={20} /></button></header>
        <form action="/shop" onSubmit={() => searchDialog.current?.close()}>
          <input type="search" aria-label="Search by name, style or material" name="q" placeholder="Name, style or material" maxLength={100} autoFocus required />
          <button>Search</button>
        </form>
      </dialog>
    </header>
  );
}
