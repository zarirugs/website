import Link from "next/link";
import { Navbar } from "@/components/navigation";
import { Footer } from "@/components/sections";
import BespokeForm from "@/components/store/BespokeForm";
import RugImage from "@/components/store/RugImage";
import { collectionPhotography } from "@/lib/data/collections";

export const metadata = { title: "Bespoke rugs", description: "Speak with the ZARI atelier about a rug made for your space.", alternates: { canonical: "/bespoke" } };

export default async function BespokePage({ searchParams }: { searchParams: Promise<{ piece?: string; ref?: string }> }) {
  const query = await searchParams;
  const piece = typeof query.piece === "string" ? query.piece.slice(0, 100) : "";
  const reference = typeof query.ref === "string" ? query.ref.slice(0, 64) : "";
  return <><Navbar surface="solid" /><main id="main-content" className="mx-auto grid min-h-[70vh] max-w-[1440px] items-start gap-8 px-[var(--page-gutter)] pt-24 pb-20 md:pt-32 lg:grid-cols-2 lg:gap-16">
    <header className="space-y-5">
      <Link href="/shop" className="inline-block text-sm underline underline-offset-4">All Rugs</Link>
      <h1 className="display-font text-5xl leading-none md:text-6xl">Bespoke rugs</h1>
      <p className="max-w-[44ch] text-sm leading-relaxed text-neutral-600">Share the dimensions, palette and details you have in mind. Our atelier will discuss the design, materials and timing with you.</p>
      <div className="relative hidden aspect-[3/2] overflow-hidden bg-neutral-100 md:block [&_img]:scale-[1.06]">
        <RugImage src={collectionPhotography.bespoke} alt="A deep brown woven rug in a light-filled living room" eager sizes="50vw" />
      </div>
    </header>
    <BespokeForm piece={piece} reference={reference} />
  </main><Footer /></>;
}
