import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const playwright = process.env.STUDIO_PLAYWRIGHT_MODULE;
const executablePath = process.env.STUDIO_CHROME_BIN;
if (!playwright || !executablePath) throw new Error("Set STUDIO_PLAYWRIGHT_MODULE and STUDIO_CHROME_BIN as described in docs/studio/README.md.");
const { chromium } = await import(pathToFileURL(resolve(playwright)).href);
const baseUrl = process.env.STUDIO_BASE_URL ?? "http://127.0.0.1:3217";
const directory = ".studio-work/browser";
const photo = "public/images/shop/rugs/zr-009-lifestyle-s1-810.webp";
await mkdir(directory, { recursive: true });
const browser = await chromium.launch({ executablePath, headless: true });

async function assertNoOverflow(page) {
  const sizes = await page.locator("main").evaluate((el) => ({ body: el.scrollWidth, view: document.documentElement.clientWidth }));
  assert.ok(sizes.body <= sizes.view, JSON.stringify(sizes));
}

try {
  for (const viewport of [{ width: 1440, height: 980 }, { width: 390, height: 844 }, { width: 320, height: 770 }]) {
    const page = await browser.newPage({ viewport, reducedMotion: "reduce" });
    const pageErrors = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    const response = await page.goto(baseUrl + "/studio");
    assert.equal(response.status(), 200);
    await page.getByRole("heading", { name: "Your room. Your style. Your rug." }).waitFor();
    await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
    await assertNoOverflow(page);
    await page.screenshot({ path: join(directory, viewport.width + "-form.png"), fullPage: true });

    if (viewport.width === 1440) {
      const rejected = await page.request.post(baseUrl + "/api/studio/recommend", {
        data: Buffer.from([1, 2, 3]), headers: { "Content-Type": "image/jpeg", "X-Studio-Technique": "any" },
      });
      assert.equal(rejected.status(), 422);
    }

    await page.getByLabel("Choose a room photo", { exact: true }).setInputFiles(photo);
    await page.getByText("Change photograph").waitFor();
    const recommended = page.waitForResponse((res) => res.url().endsWith("/api/studio/recommend"));
    await page.getByRole("button", { name: "Find my rugs" }).click();
    const result = await recommended;
    const data = await result.json();
    assert.equal(result.status(), 200, JSON.stringify(data));
    assert.equal(result.headers()["cache-control"], "private, no-store");
    assert.equal(data.demo, true);
    assert.equal(data.recommendations.length, 3);

    await page.getByRole("heading", { name: "Sample rug recommendations" }).waitFor();
    await page.getByRole("link", { name: "View product" }).first().waitFor();
    await assertNoOverflow(page);
    await page.screenshot({ path: join(directory, viewport.width + "-results.png"), fullPage: true });

    const refine = page.waitForResponse((res) => res.url().endsWith("/api/studio/refine"));
    await page.getByText("Hand-tufted", { exact: true }).first().click();
    await page.getByRole("button", { name: "Update recommendations" }).click();
    const refined = await refine;
    const next = await refined.json();
    assert.equal(refined.status(), 200, JSON.stringify(next));
    assert.equal(next.analysis_id, data.analysis_id);
    assert.equal(next.recommendations.length, 2);
    assert.ok(next.recommendations.every((rug) => rug.technique === "hand_tufted"));
    await page.getByRole("button", { name: "Update recommendations" }).waitFor();
    await assertNoOverflow(page);
    assert.deepEqual(pageErrors, []);

    if (viewport.width === 1440) {
      const privateSession = await browser.newContext();
      const other = await privateSession.request.post(baseUrl + "/api/studio/refine", {
        data: { analysis_id: data.analysis_id }, headers: { "X-Studio-Technique": "any" },
      });
      assert.equal(other.status(), 410);
      await privateSession.close();
      const viewProduct = page.getByRole("link", { name: "View product" }).first();
      const path = await viewProduct.getAttribute("href");
      assert.match(path, /^\/rugs\/zr-/);
      assert.equal((await page.request.get(baseUrl + path)).status(), 200);
    }

    console.log(viewport.width + "px · upload and refine HTTP 200 · three to two verified catalogue links · no horizontal overflow");
    await page.close();
  }
} finally {
  await browser.close();
}
