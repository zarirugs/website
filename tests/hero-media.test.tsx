import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import HeroBackground from "@/components/home/HeroBackground";
import type { SiteMedia } from "@/lib/server/site-media";

const selectedVideo: SiteMedia = {
  id: "selected-hero",
  name: "Selected hero",
  alt: "",
  imageUrl: "/api/media/selected-hero",
  backgroundColor: null,
  mediaKind: "video",
  sourceType: "upload",
};

function markup(element: React.ReactElement) {
  return new DOMParser().parseFromString(renderToStaticMarkup(element), "text/html");
}

describe("homepage hero media", () => {
  it("lets the browser discover the selected video in the first HTML without an unrelated poster", () => {
    const page = markup(<HeroBackground media={selectedVideo} saveData={false} />);
    const video = page.querySelector("video");
    expect(video?.getAttribute("src")).toBe(selectedVideo.imageUrl);
    expect(video?.getAttribute("preload")).toBe("metadata");
    expect(video?.hasAttribute("autoplay")).toBe(false);
    expect(video?.hasAttribute("poster")).toBe(false);
    expect(page.querySelector("img")).toBeNull();
  });

  it("keeps the built-in poster and skips the video request for data-saving visitors", () => {
    const page = markup(<HeroBackground saveData />);
    const video = page.querySelector("video");
    expect(video?.getAttribute("poster")).toContain("/api/media/media-default-hero?");
    expect(video?.hasAttribute("src")).toBe(false);
  });
});
