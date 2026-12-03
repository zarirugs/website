import HeroBackground from "./HeroBackground";
import HeroContent from "./HeroContent";
import ScrollIndicator from "./ScrollIndicator";
import type { SiteMedia } from "@/lib/server/site-media";

export default function Hero({ media, saveData }: { media?: SiteMedia; saveData: boolean }) {
  return (
    <section className="relative h-[100svh] overflow-hidden md:h-screen">
      <HeroBackground media={media} saveData={saveData} />

      <div className="relative z-20 flex h-full items-center">
        <HeroContent />
      </div>

      <ScrollIndicator />
    </section>
  );
}
