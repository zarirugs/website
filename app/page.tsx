import { headers } from "next/headers";
import { getCatalog } from "@/lib/server/catalog";
import { getSiteMedia } from "@/lib/server/site-media";
import { CatalogProvider } from "@/lib/store/use-catalog";
import { Hero } from "@/components/home";
import { Navbar } from "@/components/navigation";

import {
  Shop,
  AtelierImage,
  Philosophy,
  Footer,
  OrderEnquiry,
} from "@/components/sections";

export const dynamic = "force-dynamic";
export const metadata = { alternates: { canonical: "/" } };

export default async function Home() {
  const [catalog, media, requestHeaders] = await Promise.all([
    getCatalog().catch(() => null),
    getSiteMedia().catch(() => null),
    headers(),
  ]);
  return (
    <>
      <Navbar />
      <CatalogProvider initialCatalog={catalog}>
        <main>
          <Hero media={media?.hero} saveData={requestHeaders.get("save-data") === "on"} />
          <Shop headingLink />
          <AtelierImage media={media?.atelier} />
          <Philosophy />
          <OrderEnquiry />
        </main>
      </CatalogProvider>
      <Footer />
    </>
  );
}
