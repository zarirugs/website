import { Suspense } from "react";
import Link from "next/link";
import { getStudioRuntime } from "@/lib/studio/server";
import { Navbar } from "@/components/navigation";
import { Footer } from "@/components/sections";
import ShopCatalogue from "@/components/store/ShopCatalogue";
import type { CatalogData } from "@/lib/store/catalog";
import { visibleCategories, type ShopCategory } from "@/lib/store/shop-categories";
import { CatalogProvider } from "@/lib/store/use-catalog";
import styles from "./page.module.css";

export default async function ShopPageView({ catalog, category, preview }: { catalog: CatalogData | null; category?: ShopCategory; preview?: boolean }) {
  const { config } = await getStudioRuntime();
  return <>
    <Navbar surface="solid" shopCategories={visibleCategories(catalog?.products)} />
    <CatalogProvider initialCatalog={catalog}>
      <main id="main-content" className={styles.page}>
        {config.enabled && <div className={styles.studioLink}><Link href="/studio">Find a rug for your room <span aria-hidden="true">↗</span></Link></div>}
        <Suspense fallback={<p role="status">Loading the collection…</p>}>
          <ShopCatalogue category={category} preview={preview} editorial={catalog?.editorial} />
        </Suspense>
      </main>
    </CatalogProvider>
    <Footer />
  </>;
}
