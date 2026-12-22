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
  import {mount} from './viewer.ts';import {styles} from './styles.ts';
  const shadow=document.querySelector('main').attachShadow({mode:'open'});
  const style=document.createElement('style');style.textContent=styles;
  const root=document.createElement('div');root.style.height='100%';shadow.append(style,root);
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
    await page.setContent('<main style="height:760px"></main>');
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    await page.evaluate(
      (s) => window.load(s),
      pack(dir + "examples/analysis-contract"),
    );
    const click = (name) =>
      page.getByRole("button", { name, exact: true }).first().click();
    assert.equal(await page.locator(".card").count(), 2);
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
      await click("Вписать");
      assert.equal(
        await page.locator(".card").count(),
        snapshot.data.overview.nodes.length,
      );
      await page
        .getByRole("searchbox")
        .fill(snapshot.data.sections.find((s) => s.layout === "graph").title);
      await page.locator(".results button").first().click();
      await page.locator(".card").first().waitFor();
      if (process.env.ALGO_SCREENSHOT)
        await page.screenshot({ path: process.env.ALGO_SCREENSHOT });
    }
    await page.evaluate(() => window.dispose());
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
