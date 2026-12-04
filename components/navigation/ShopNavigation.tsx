"use client";

import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { categoryPath, shopGroups, type ShopCategory } from "@/lib/store/shop-categories";
import styles from "./ShopNavigation.module.css";

export function ShopLinks({ categories, onNavigate }: { categories: readonly ShopCategory[]; onNavigate?: () => void }) {
  return <>
    {(Object.entries(shopGroups)).map(([group, label]) => <div key={group} className={styles.group}>
      <p>{label}</p>
      {categories.filter((item) => item.group === group).map((item) => <Link prefetch={false} key={item.slug} href={categoryPath(item)} onClick={onNavigate}>{item.title}</Link>)}
    </div>)}
  </>;
}

export function ShopDisclosure({ label, children, className, hover = false, leading }: { label: string; children: (close: () => void) => ReactNode; className?: string; hover?: boolean; leading?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return <div className={className}
    onPointerEnter={hover ? (event) => { if (event.pointerType === "mouse") setOpen(true); } : undefined}
    onPointerLeave={hover ? (event) => { if (event.pointerType === "mouse" && !event.currentTarget.contains(document.activeElement)) setOpen(false); } : undefined}
    onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}
    onKeyDown={(event) => { if (event.key === "Escape" && open) { event.stopPropagation(); document.getElementById(id + "-button")?.focus(); setOpen(false); } }}>
    {leading}<button id={id + "-button"} type="button" aria-label={label} aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
      {hover ? <><span className="sr-only">{label}</span><ChevronDown size={14} /></> : <>{label}<ChevronDown size={13} /></>}
    </button>
    <div id={id} hidden={!open}>{children(() => setOpen(false))}</div>
  </div>;
}

export default function ShopCategoryNav({ categories, current, legacy }: { categories: readonly ShopCategory[]; current?: ShopCategory; legacy?: string }) {
  return <nav className={styles.categoryNav} aria-label="Browse rugs by category">
    <Link href="/shop" aria-current={!current && !legacy ? "page" : undefined}>All Rugs</Link>
    {(Object.entries(shopGroups)).map(([group, label]) => <ShopDisclosure key={group} label={current?.group === group ? current.title : label} className={styles.categoryMenu}>
      {(close) => <div className={styles.categoryPopover}>{categories.filter((category) => category.group === group).map((category) =>
        <Link prefetch={false} href={categoryPath(category)} key={category.slug} onClick={close} aria-current={category.slug === current?.slug ? "page" : undefined}>{category.title}</Link>
      )}</div>}
    </ShopDisclosure>)}
  </nav>;
}
