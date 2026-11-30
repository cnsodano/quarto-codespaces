// Quick visual check: renders the fixture and screenshots a few workspaces.
//   node tests/smoke.cjs [outDir]
// Expects the repo root to be served at http://localhost:8766 (see README).
const { chromium } = require("playwright");
const path = require("path");

const outDir = process.argv[2] || path.join(__dirname, "out");
const url = process.env.CW_URL || "http://localhost:8766/tests/out/fixture.html";

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: Number(process.env.CW_WIDTH) || 1100, height: 900 } });
  page.on("console", (m) => {
    if (["error", "warning"].includes(m.type())) console.log(`console.${m.type()}`, m.text().slice(0, 300));
  });
  page.on("pageerror", (e) => console.log("pageerror", e.message));
  await page.goto(url);
  await page.waitForTimeout(800);
  console.log("ready workspaces:", await page.locator("quarto-codespace.qcs-ready").count());
  for (const id of ["py-a", "r-a", "ro"]) {
    await page.locator(`#${id}`).screenshot({ path: path.join(outDir, `${id}.png`) });
  }
  // Run a few files so the console has realistic output in the screenshots.
  const run = async (id, file) => {
    const toggle = page.locator(`#${id} .qcs-files-toggle`);
    if (await toggle.isVisible()) await toggle.click(); // narrow: open the drawer
    await page.locator(`#${id} .qcs-tree [data-file="${file}"] > .qcs-tree-row`).click();
    await page.locator(`#${id} .qcs-run`).click();
    await page.waitForFunction(
      (id) => !document.querySelector(`#${id} .qcs`).classList.contains("qcs-running"),
      id,
      { timeout: 240000 }
    );
  };
  await run("py-a", "utils/err.py");
  await run("py-a", "main.py");
  await page.locator("#py-a").screenshot({ path: path.join(outDir, "py-a-run.png") });
  await run("r-a", "error.R");
  await run("r-a", "plot.R");
  await page.locator("#r-a .qcs-console-out").evaluate((el) => (el.scrollTop = 0));
  await page.locator("#r-a").screenshot({ path: path.join(outDir, "r-a-run.png") });
  await page.locator("#toggle-dark").click();
  await page.locator("#r-a").screenshot({ path: path.join(outDir, "r-a-dark.png") });
  await browser.close();
})();
