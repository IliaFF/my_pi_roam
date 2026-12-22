import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { build } from "esbuild";
import { chromium } from "playwright-core";
import binary from "@sparticuz/chromium";
const dir = fileURLToPath(
  new URL("../../plugins/algo-visualizer/", import.meta.url),
);
function pack(root) {
  return JSON.parse(
    execFileSync(process.execPath, [dir + "pack.mjs", root, "analysis.json"], {
      encoding: "utf8",
    }),
  );
}

test("Algo Visualizer: graph, source, reverse, pseudocode and a question", async () => {
  const bundle = await build({
    stdin: {
      resolveDir: dir,
      contents: `
  import {mount} from './viewer.ts';import {panelRoot} from './panel.ts';
  const root=panelRoot(document.querySelector('main'));
  window.load=s=>{window.dispose?.();window.dispose=mount(root,s,t=>window.question=t)};`,
    },
    bundle: true,
    write: false,
  });
  const browser = await chromium.launch({
    executablePath: await binary.executablePath(),
    args: binary.args,
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1300, height: 800 },
      reducedMotion: "reduce",
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(3500);
    await page.setContent(
      `<meta http-equiv="Content-Security-Policy" content="style-src 'self'"><main></main>`,
    );
    await page.evaluate(() => {
      document.querySelector("main").style.height = "760px";
      window.violations = [];
      document.addEventListener("securitypolicyviolation", (e) =>
        window.violations.push(e.violatedDirective),
      );
    });
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    await page.evaluate(
      (s) => window.load(s),
      pack(dir + "examples/analysis-contract"),
    );
    const click = (name) =>
      page.getByRole("button", { name, exact: true }).first().click();
    assert.equal(await page.locator(".card").count(), 2);
    const layout = () =>
      page.locator(".grid").evaluate((el) => getComputedStyle(el).display);
    assert.equal(await layout(), "grid");
    await page.setViewportSize({ width: 630, height: 840 });
    assert.equal(
      await page
        .locator(".work")
        .evaluate((el) => getComputedStyle(el).flexDirection),
      "column",
    );
    assert.equal(await layout(), "grid");
    await page.setViewportSize({ width: 1300, height: 800 });
    await click("Открыть →");
    if (await page.getByText("Все подробно", { exact: true }).count())
      await click("Все подробно");
    await page.locator(".head").filter({ hasText: "Вернуть ноль" }).click();
    assert.equal(
      (await page.locator(".av-bound").allTextContents()).join(""),
      "return 0;",
    );
    await page.locator('.av-gutter [data-line="8"]').click();
    await page
      .locator(".selected")
      .filter({ hasText: "Начать с нулевой суммы" })
      .waitFor();
    await click("Спросить Pi");
    assert.match(
      await page.evaluate(() => window.question),
      /Начать с нулевой суммы/,
    );
    await click("Псевдокод");
    await page.locator(".pseudo").first().click();
    assert.match(
      (await page.locator(".av-bound").allTextContents()).join(""),
      /isPositive/,
    );
    if (process.env.ALGO_EXAMPLES) {
      const snapshot = pack(process.env.ALGO_EXAMPLES + "/geometry");
      await page.evaluate((s) => window.load(s), snapshot);
      await page.setViewportSize({ width: 1150, height: 910 });
      await page.emulateMedia({ colorScheme: "dark" });
      await click("Вписать");
      const area = page.locator(".graph");
      await area.evaluate((el) => el.scrollTo(0, 0));
      await page.locator(".card").first().waitFor();
      const visible = () =>
        area.evaluate((el) => {
          const box = el.getBoundingClientRect();
          return [...el.querySelectorAll(".card")].some((card) => {
            const r = card.getBoundingClientRect();
            return (
              r.left < box.right &&
              r.right > box.left &&
              r.top < box.bottom &&
              r.bottom > box.top
            );
          });
        });
      assert.ok(await visible());
      if (process.env.ALGO_SCREENSHOT)
        await page.screenshot({
          path: process.env.ALGO_SCREENSHOT + ".overview.png",
        });
      assert.equal(
        await page.locator(".card").count(),
        snapshot.data.overview.nodes.length,
      );
      await page.getByRole("searchbox").fill("Луч ∩ треугольник");
      await page.locator(".results button").first().click();
      await page.locator(".card").first().waitFor();
      await page.setViewportSize({ width: 630, height: 840 });
      await page.emulateMedia({ colorScheme: "dark" });
      await click("Свернуть все");
      await page
        .locator(".card")
        .filter({ hasText: "Проверить плоскость" })
        .getByText("Подробнее")
        .click();
      assert.equal(await layout(), "grid");
      if (process.env.ALGO_SCREENSHOT)
        await page.screenshot({ path: process.env.ALGO_SCREENSHOT });
      await page.setViewportSize({ width: 1150, height: 910 });
      await click("Псевдокод");
      await page
        .locator(".step")
        .filter({ hasText: "Первый вес" })
        .first()
        .click();
      assert.match(
        (await page.locator(".av-bound").allTextContents()).join(""),
        /weight_first/,
      );
      assert.equal(
        await page
          .locator(".work")
          .evaluate((el) => getComputedStyle(el).flexDirection),
        "row-reverse",
      );
      if (process.env.ALGO_SCREENSHOT)
        await page.screenshot({
          path: process.env.ALGO_SCREENSHOT + ".compare.png",
        });
      await page.locator('.av-gutter [data-line="35"]').click();
      await page
        .locator(".step.selected")
        .filter({ hasText: "Рёбра" })
        .waitFor();
      await click("Граф");
      assert.ok(await visible());
    }
    await page.evaluate(() => window.dispose());
    assert.deepEqual(await page.evaluate(() => window.violations), []);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
