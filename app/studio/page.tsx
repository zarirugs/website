import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Navbar } from "@/components/navigation";
import { Footer } from "@/components/sections";
import { getStudioRuntime } from "@/lib/studio/server";
import Studio from "./Studio";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Zari Studio",
  description: "One photograph. Three handpicked rugs. Chosen for your home.",
  alternates: { canonical: "/studio" },
};

export default async function StudioPage() {
  const { config, demo } = await getStudioRuntime();
  if (!config.enabled) notFound();
  return <>
    <Navbar surface="solid" />
    <Studio maxEdge={config.resolution} siteKey={demo ? undefined : config.siteKey} demo={demo} />
    <Footer />
  </>;
}
