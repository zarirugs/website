import { Suspense } from "react";
import { Navbar } from "@/components/navigation";
import { Footer } from "@/components/sections";
import ShopCatalogue from "@/components/store/ShopCatalogue";
import type { CatalogData } from "@/lib/store/catalog";
import { visibleCategories, type ShopCategory } from "@/lib/store/shop-categories";
import { CatalogProvider } from "@/lib/store/use-catalog";
import styles from "./page.module.css";

export default function ShopPageView({ catalog, category, preview }: { catalog: CatalogData | null; category?: ShopCategory; preview?: boolean }) {
  return <>
    <Navbar surface="solid" shopCategories={visibleCategories(catalog?.products)} />
    <CatalogProvider initialCatalog={catalog}>
      <main id="main-content" className={styles.page}>
        <Suspense fallback={<p role="status">Loading the collection…</p>}>
          <ShopCatalogue category={category} preview={preview} editorial={catalog?.editorial} />
        </Suspense>
      </main>
    </CatalogProvider>
    <Footer />
  </>;
}
