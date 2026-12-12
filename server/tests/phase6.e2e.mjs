import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { chromium } from "playwright-core";
import { ensurePostgresRunning, stopPostgres } from "../src/db/postgresServer.js";
import { startServer } from "../index.js";

const CHROME_CANDIDATES = [
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"
];

function findBrowserExecutable() {
  for (const p of CHROME_CANDIDATES) {
    if (existsSync(p)) return p;
  }
  throw new Error("No Chromium/Edge executable found for Playwright E2E.");
}

async function waitFor(predicate, timeoutMs = 15000, intervalMs = 100) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const val = await predicate();
    if (val) return val;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error(`waitFor timed out after ${timeoutMs}ms`);
}

async function runE2E() {
  const executablePath = findBrowserExecutable();
  let pgInfo = null;
  let srv = null;
  let browser = null;
  let createdRunId = null;
  let demoDioramaId = null;

  try {
    pgInfo = await ensurePostgresRunning();
    srv = await startServer({ httpPort: 0, mqttPort: 0, virtualTickIntervalMs: 2000 });
    const baseUrl = `http://127.0.0.1:${srv.httpPort}`;
    console.log(`[e2e] Server started at ${baseUrl}`);

    browser = await chromium.launch({
      executablePath,
      headless: true,
      args: [
        "--use-gl=angle",
        "--use-angle=swiftshader",
        "--enable-webgl",
        "--ignore-gpu-blocklist"
      ]
    });

    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    const pageErrors = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    // ---- Check 6.2: Web 1 (/dioramas) ----
    console.log("[e2e] Checking Web 1 /dioramas...");
    await page.goto(`${baseUrl}/dioramas`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("text=Trạm quan trắc môi trường THCS");
    assert.equal(await page.locator(".journey-strip").count(), 0, "5-step journey-strip must be removed from /dioramas");

    await waitFor(async () => {
      const txt = await page.locator('[data-testid="sse-status-pill"]').textContent();
      return txt?.includes("Cập nhật trực tiếp");
    });

    const dioListRes = await fetch(`${baseUrl}/api/dioramas`).then((r) => r.json());
    const demoDio = dioListRes.data.find((d) => d.slug === "tram-quan-trac-thcs-demo");
    assert.ok(demoDio, "Seeded demo diorama must exist");
    demoDioramaId = demoDio.id;

    // Verify /sounds/siren.wav static asset is served with 200 OK
    const sirenAssetRes = await fetch(`${baseUrl}/sounds/siren.wav`);
    assert.equal(sirenAssetRes.status, 200, "Preloaded /sounds/siren.wav asset must return 200");

    // Open /dioramas/:id/view (Minimalist Game-Style 3D Explorer)
    await page.goto(`${baseUrl}/dioramas/${demoDioramaId}/view`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector('[data-testid="station-explorer-view"]');
    await page.waitForSelector("#diorama-3d-stage canvas");
    await page.waitForSelector('[data-testid="explorer-progress"]');
    await page.waitForSelector('[data-testid="goto-simulation-btn"]');
    assert.equal(await page.locator('[data-preset="danger"]').count(), 0, "Explorer view must hide environment stimulus buttons");
    assert.equal(await page.locator('input[data-stim="pm25"]').count(), 0, "Explorer view must hide environment sliders");
    assert.equal(await page.locator(".camera-bar").count(), 0, "Explorer view must hide camera bar clutter");
    assert.equal(await page.locator("#live-devices-card").count(), 0, "Explorer view must hide device status sidebar");

    // Verify Learning Loop: 3D Explorer -> Simulation -> Learning Topics -> 3D Explorer
    await page.click('[data-testid="goto-simulation-btn"]');
    await page.waitForSelector('[data-testid="goto-topics-btn"]');
    assert.ok(page.url().includes("/simulation"), "Explorer CTA must navigate to /simulation");
    await page.click('[data-testid="goto-topics-btn"]');
    await page.waitForSelector('[data-testid="goto-explorer-btn"]');
    assert.ok(page.url().includes("/learning-topics"), "Simulation loop CTA must navigate to /learning-topics");
    await page.click('[data-testid="goto-explorer-btn"]');
    await page.waitForSelector('[data-testid="station-explorer-view"]');
    assert.ok(page.url().includes(`/dioramas/${demoDioramaId}/view`), "Topics loop CTA must navigate back to 3D Explorer");
    console.log("[e2e] /dioramas/:id/view 3D Explorer & 3-step Learning Loop verified.");

    // Navigate to /devices/:id for Fan (DO1) and verify toggle state machine ("Bật" -> "Đang bật")
    const dioDetailRes = await fetch(`${baseUrl}/api/dioramas/${demoDioramaId}/view`).then((r) => r.json());
    const fanDev = (dioDetailRes.devices || []).find((d) => d.slug === "env-fan-purifier");
    assert.ok(fanDev?.id, "Fan device must exist in demo diorama");
    await page.goto(`${baseUrl}/devices/${fanDev.id}`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector('[data-testid="device-toggle-btn"]');

    await page.click('[data-testid="device-toggle-btn"]');
    await waitFor(async () => {
      const badgeTxt = await page.locator('[data-testid="device-status-badge"]').textContent();
      return badgeTxt?.includes("Đang bật");
    }, 10000);

    // Ensure manual toggle stays ON across virtual ticks (not overwritten by autonomous rules)
    await new Promise((r) => setTimeout(r, 1200));
    const stayedOn = await page.locator('[data-testid="device-status-badge"]').textContent();
    assert.ok(stayedOn?.includes("Đang bật"), "Manual toggle must remain ON without autonomous overwrite");
    console.log("[e2e] /devices/:id toggle & manual override verified.");

    // Check /dioramas/:id form survives 2s SSE telemetry tick without wiping lcdGreeting input (B2)
    await page.goto(`${baseUrl}/dioramas/${demoDioramaId}`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#dio-lcd-greeting-input");
    await page.fill("#dio-lcd-greeting-input", "Draft Greeting");
    await new Promise((r) => setTimeout(r, 2300));
    const survivingDraft = await page.locator("#dio-lcd-greeting-input").inputValue();
    assert.equal(survivingDraft, "Draft Greeting", "Typing in lcdGreeting input must survive SSE ticks");

    // Check /gateways, /gateways/:id (B1 port occupancy labels), /diorama-templates, /learning-topics
    await page.goto(`${baseUrl}/gateways`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("text=STEM-ENV-01");
    await page.click('[data-action="rescan"]');
    await page.waitForSelector(".toast-success", { timeout: 10000 });

    const gwDetailHref = await page.locator('a:has-text("Bộ điều khiển Trạm quan trắc")').getAttribute("href");
    assert.ok(gwDetailHref, "Gateway detail link must exist");
    await page.goto(`${baseUrl}${gwDetailHref}`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("text=Quạt lọc không khí");
    const gwTableText = await page.textContent("table");
    assert.ok(gwTableText.includes("Quạt lọc không khí"), "Gateway usedPorts table must show device names (B1)");

    // /diorama-templates: must list all 8 devices, omit prices/suppliers/CSV, and offer only automated empty kit
    await page.goto(`${baseUrl}/diorama-templates`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector('[data-testid="build-blank-kit-btn"]');
    const tplText = await page.textContent("body");
    assert.ok(tplText.includes("Cảm biến bụi mịn PM2.5"), "Templates page must show device list");
    assert.ok(tplText.includes("Còi báo ô nhiễm"), "Templates page must show all 8 devices");
    assert.equal(await page.locator("tbody tr").count(), 8, "Templates table must contain exactly 8 device rows");
    assert.equal(await page.locator('a[href*="bom.csv"]').count(), 0, "CSV export link must be removed");
    assert.equal(await page.locator('[data-mode="prewired"]').count(), 0, "Only automated blank kit button may exist");
    for (const forbidden of ["670.000", "Đơn giá", "Nhà cung cấp", "BanLinhKien", "chotroihn", "Minh Hà"]) {
      assert.ok(!tplText.includes(forbidden), `Sensitive/pricing text "${forbidden}" must not appear on /diorama-templates`);
    }

    // /learning-topics (Hướng 2 — Khoa học KHTN & Thực tế): 4 KHTN cards, 4 real-world scenarios with /simulation preload, and 4 interactive quiz questions
    await page.goto(`${baseUrl}/learning-topics`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector(".grid-cards .card");
    const topicsCount = await page.locator(".grid-cards .card").count();
    assert.equal(topicsCount, 4, "All 4 KHTN science cards must render");
    const btn1Box = await page.locator('[data-action="toggle-topic"]').nth(0).boundingBox();
    const btn2Box = await page.locator('[data-action="toggle-topic"]').nth(1).boundingBox();
    assert.ok(
      btn1Box && btn2Box && Math.abs(btn1Box.y - btn2Box.y) <= 2,
      `Toggle buttons in row 1 must align horizontally (btn1.y=${btn1Box?.y}, btn2.y=${btn2Box?.y})`
    );
    await page.locator('[data-action="toggle-topic"]').first().click();
    await page.waitForSelector(".topic-subgrid");
    const topicsBody = await page.textContent("body");
    assert.ok(topicsBody.includes("Bụi mịn PM2.5 là gì?"), "PM2.5 KHTN topic must appear");
    assert.ok(topicsBody.includes("Sợi tóc người"), "PM2.5 size comparison must appear when expanded");
    assert.ok(topicsBody.includes("Khí CO₂ trong phòng kín"), "CO2 KHTN topic must appear");
    assert.ok(topicsBody.includes("Thang đo chất lượng không khí AQI"), "AQI KHTN topic must appear");
    assert.ok(!topicsBody.includes("Mạch điều khiển trung tâm"), "Duplicate hardware card must be removed from /learning-topics");
    assert.ok(!topicsBody.includes("PCF8574") && !topicsBody.includes("40 bit"), "Advanced circuit jargon must be removed");
    const firstBox = await page.locator(".topic-card").nth(0).boundingBox();
    const secondBox = await page.locator(".topic-card").nth(1).boundingBox();
    assert.ok(
      firstBox && secondBox && firstBox.height > secondBox.height + 40,
      `Collapsed sibling topic card must not stretch to expanded card height (expanded=${firstBox?.height}, collapsed=${secondBox?.height})`
    );
    // Expand remaining 3 KHTN cards and confirm all 4 expanded cards share uniform height
    await page.locator('[data-action="toggle-topic"]').nth(1).click();
    await page.locator('[data-action="toggle-topic"]').nth(2).click();
    await page.locator('[data-action="toggle-topic"]').nth(3).click();
    const expandedHeights = [];
    for (let i = 0; i < 4; i++) {
      const box = await page.locator(".topic-card").nth(i).boundingBox();
      expandedHeights.push(box?.height ?? 0);
    }
    const maxExpH = Math.max(...expandedHeights);
    const minExpH = Math.min(...expandedHeights);
    assert.ok(
      maxExpH - minExpH <= 2,
      `All 4 expanded KHTN cards must have uniform height (heights=${expandedHeights.join(", ")})`
    );

    // Interactive Quick Quiz check (4 questions -> immediate feedback & score badge)
    assert.equal(await page.locator(".quiz-card").count(), 4, "All 4 quick quiz questions must render");
    await page.click('[data-action="answer-quiz"][data-quiz-id="q1-pm25"][data-option-index="1"]');
    await page.waitForSelector('[data-testid="quiz-feedback-q1-pm25"]');
    const q1Feedback = await page.locator('[data-testid="quiz-feedback-q1-pm25"]').textContent();
    assert.ok(q1Feedback?.includes("Chính xác"), `Correct answer must show positive explanation (got ${q1Feedback})`);
    const scoreTxt = await page.locator('[data-testid="quiz-score-badge"]').textContent();
    assert.ok(scoreTxt?.includes("1/4"), `Quiz score badge must update to 1/4 (got ${scoreTxt})`);
    await page.click('[data-testid="reset-quiz-btn"]');
    const scoreResetTxt = await page.locator('[data-testid="quiz-score-badge"]').textContent();
    assert.ok(scoreResetTxt?.includes("0/4"), `Resetting quiz must restore 0/4 (got ${scoreResetTxt})`);

    // Real-World Scenarios section must be removed
    assert.equal(await page.locator('[data-testid="real-world-scenarios"]').count(), 0, "Real-world scenarios section must be removed");
    assert.equal(await page.locator('[data-testid="try-scenario-btn"]').count(), 0, "Try-scenario buttons must be removed");
    console.log("[e2e] /gateways, /diorama-templates, /learning-topics (KHTN + Quiz) verified.");

    // ---- Check 6.3: Web 2 (/simulation) ----
    console.log("[e2e] Checking Web 2 /simulation...");
    await page.goto(`${baseUrl}/simulation`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#studio-3d-stage canvas");
    await waitFor(async () => (await page.locator("#studio-diorama-select option").count()) > 0, 10000);

    // Ensure "API Python hỗ trợ", "Bộ não ESP32" and removed 3D overlays are gone
    const simInitialText = await page.textContent("body");
    assert.ok(!simInitialText.includes("API Python hỗ trợ"), "Python API helper box must be hidden");
    assert.ok(!simInitialText.includes("Bộ não ESP32"), "Legacy Bộ não ESP32 must not appear in /simulation");
    assert.equal(await page.locator(".sim-float-hud").count(), 0, "Floating HUD overlay on 3D stage must be removed");
    assert.equal(await page.locator(".sim-stage-cams").count(), 0, "Floating camera preset buttons on 3D stage must be removed");
    await page.waitForSelector('[data-testid="toggle-python-mode-btn"]');
    await page.waitForSelector('[data-testid="siren-volume-slider"]');
    for (const secret of ["YooLab", "YooTek", "YOOSTEM", "yoolife", "yoobook", "BanLinhKien", "Waveshare", "670.000"]) {
      assert.ok(!simInitialText.includes(secret), `Forbidden identifier "${secret}" leaked in /simulation`);
    }

    // Verify consolidated 5-tab Icon Rail navigation (wiring, code, charts, criteria, grading)
    assert.equal(await page.locator("#studio-stepper").count(), 0, "Stepper bar must be removed");
    assert.equal(await page.locator('[data-tab="config"]').count(), 0, "Ngưỡng tab must be removed");
    assert.equal(await page.locator("#studio-tabs .tab-btn").count(), 5, "Exactly 5 studio rail tabs must exist");
    const tabOrder = await page.locator("#studio-tabs .tab-btn").evaluateAll((els) => els.map((e) => e.dataset.tab));
    assert.deepEqual(tabOrder, ["wiring", "code", "charts", "criteria", "grading"], "Tiêu chí tab must sit between Đồ thị and Kết quả");

    // Verify Tiêu chí tab displays all 4 grading criteria clearly
    await page.click('[data-tab="criteria"]');
    await page.waitForSelector('[data-testid="criteria-panel"]');
    assert.equal(await page.locator('#studio-criteria-list .obj-item').count(), 4, "Criteria tab must render all 4 grading objectives");

    // Verify beginner-friendly Đấu nối tab: summary cards visible, advanced .board-diagram collapsed by default
    await page.click('[data-tab="wiring"]');
    await page.waitForSelector('[data-testid="wiring-simple-summary"]');
    const wiringTabText = await page.locator("#studio-tab-body").textContent();
    assert.ok(!wiringTabText.includes("670.000") && !wiringTabText.includes("CSV"), "Wiring tab must not expose pricing or CSV");
    const wiringStatus = await page.locator('[data-testid="wiring-status"]').textContent();
    assert.ok(wiringStatus?.includes("Mạch đã nối sẵn"), "Default Scenario #11 wiring must show beginner-friendly ready message");
    assert.equal(
      await page.locator('[data-testid="advanced-wiring-details"]').evaluate((el) => el.hasAttribute("open")),
      false,
      "Advanced wiring pin diagram must be collapsed by default for beginners"
    );
    await page.click('[data-testid="advanced-wiring-details"] summary');
    await page.waitForSelector(".board-diagram");

    // Verify #studio-diorama-select exists inside collapsible advanced options
    await page.waitForSelector("#studio-diorama-select", { state: "attached" });

    // Verify Scratch Blockly workspace starts blank for student exploration, then Code mẫu loads starter blocks
    await page.click('[data-tab="code"]');
    await page.waitForSelector('[data-testid="scratch-blockly-workspace"] .blocklySvg');
    assert.equal(await page.locator('[data-stem-field="pm25-danger"]').count(), 0, "Coding workspace must start blank before clicking Code mẫu");
    assert.equal(await page.locator('[data-testid="send-lcd-footer-btn"]').count(), 0, "LCD footer button under Blockly must be removed");
    assert.equal(await page.locator('[data-testid="ide-theme-select"]').count(), 0, "Duplicate IDE theme dropdown must be removed");
    assert.equal(await page.locator('[data-testid="reset-starter-btn"]').count(), 0, "Legacy Bài mẫu button must be removed");
    assert.equal(await page.locator('[data-action="toggle-expand-editor"]').count(), 0, "Mở rộng button must be removed");
    assert.equal(await page.locator('[data-testid="env-mode-manual"]').count(), 0, "Tự nhập số pill must be removed");
    assert.equal(await page.locator('[data-testid="env-mode-auto"]').count(), 0, "Kịch bản 60s pill must be removed");
    assert.equal(await page.locator('[data-testid="randomize-stim-btn"]').count(), 0, "Ngẫu nhiên button must be removed");
    await page.click('[data-testid="load-template-btn"]');
    await page.waitForSelector('[data-stem-field="pm25-danger"]');
    await page.click('[data-testid="clear-code-btn"]');
    assert.equal(await page.locator('[data-stem-field="pm25-danger"]').count(), 0, "Clear Code button must clear all blocks back to blank");
    await page.click('[data-testid="load-template-btn"]');
    await page.waitForSelector('[data-stem-field="pm25-danger"]');

    // Verify zero KIỂM THỬ / Tác động 3D / chip 4/4 / Code vừa thay đổi remain
    assert.equal(await page.locator('[data-testid="code-test-panel"]').count(), 0, "Test panel must be completely removed");
    assert.equal(await page.locator('[data-testid="ide-run-tests-btn"]').count(), 0, "Old test-runner button must be removed");
    const simInitialBody = await page.textContent("body");
    for (const removedLabel of ["KIỂM THỬ", "Tác động 3D", "Tác động mô phỏng", "Code vừa thay đổi", "Kiểm thử 1"]) {
      assert.ok(!simInitialBody.includes(removedLabel), `Obsolete test label "${removedLabel}" must be removed`);
    }

    // Verify 5x speed option & colored BẬT/TẮT chips in #hud-do & collapsed Console drawer by default
    assert.equal(await page.locator('#studio-speed option[value="5"]').count(), 1, "Speed selector must include 5x option");
    const initDoTxt = await page.locator("#hud-do").textContent();
    assert.ok(initDoTxt?.includes("Quạt TẮT") && initDoTxt?.includes("Đèn TẮT") && initDoTxt?.includes("Còi TẮT"), `HUD actuators must render colored TẮT chips (got ${initDoTxt})`);
    assert.equal(await page.locator('[data-testid="code-console-drawer"]').getAttribute("data-open"), "false", "Console drawer must start collapsed to 1 line");

    // Verify global Dark/Light theme toggle applies across the whole web app
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "light");
    await page.click('[data-testid="global-theme-toggle"]');
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "dark");
    await page.click('[data-testid="global-theme-toggle"]');
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "light");

    // Verify changing threshold while stopped does NOT prematurely turn Fan ON,
    // and threshold 100 -> 50 takes effect immediately when running at PM2.5 = 60
    await page.fill('[data-testid="stim-num-pm25"]', "60");
    await page.click('[data-stem-field="pm25-warn"]');
    await page.waitForSelector(".blocklyHtmlInput");
    await page.fill(".blocklyHtmlInput", "50");
    await page.keyboard.press("Enter");
    await new Promise((r) => setTimeout(r, 250));
    assert.equal(await page.locator("#hud-do").getAttribute("data-do-state"), "0 / 0 / 0", "Actuators must stay OFF while runStatus is idle");

    await page.selectOption("#studio-speed", "1");
    await page.click('[data-testid="ide-run-toggle-btn"]');
    await waitFor(async () => {
      const leftRunning = await page.locator('[data-testid="run-sim-btn"]').getAttribute("data-running");
      const rightRunning = await page.locator('[data-testid="ide-run-toggle-btn"]').getAttribute("data-running");
      const doState = await page.locator("#hud-do").getAttribute("data-do-state");
      return leftRunning === "true" && rightRunning === "true" && doState === "1 / 1 / 0";
    }, 6000);

    // Clicking Stop on left button syncs both buttons, turns actuators OFF, preserves PM2.5, and logs "Đã dừng"
    await page.click('[data-testid="run-sim-btn"]');
    await waitFor(async () => {
      const leftRunning = await page.locator('[data-testid="run-sim-btn"]').getAttribute("data-running");
      const rightRunning = await page.locator('[data-testid="ide-run-toggle-btn"]').getAttribute("data-running");
      const doState = await page.locator("#hud-do").getAttribute("data-do-state");
      return leftRunning === "false" && rightRunning === "false" && doState === "0 / 0 / 0";
    }, 5000);
    const pmAfterStop = Number(await page.locator('[data-testid="stim-num-pm25"]').inputValue());
    assert.ok(pmAfterStop > 40 && pmAfterStop <= 60, `Stopping must preserve current PM2.5 value (got ${pmAfterStop})`);

    // Expand Console drawer and confirm "Đã dừng" & device transition events logged cleanly
    await page.click('[data-testid="toggle-console-btn"]');
    assert.equal(await page.locator('[data-testid="code-console-drawer"]').getAttribute("data-open"), "true");
    const consoleTxtAfterStop = await page.locator('[data-testid="console-log-list"]').textContent();
    assert.ok(consoleTxtAfterStop?.includes("Quạt BẬT") && consoleTxtAfterStop?.includes("Đã dừng"), "Console must log Quạt BẬT and Đã dừng");

    // Test "Đặt lại" smoothly restores environment defaults (38.5 / 520 / 27.8 / 64) and restore PM2.5 threshold to 100
    await page.click('[data-testid="reset-env-btn"]');
    await waitFor(async () => Number(await page.locator('[data-testid="stim-num-pm25"]').inputValue()) === 38.5, 4000);
    await page.click('[data-stem-field="pm25-warn"]');
    await page.waitForSelector(".blocklyHtmlInput");
    await page.fill(".blocklyHtmlInput", "100");
    await page.keyboard.press("Enter");
    await page.waitForSelector('[data-stem-field="pm25-danger"]');

    // Trigger invalid danger <= warn inside Blockly (90 <= 100) and confirm inline error
    await page.click('[data-stem-field="pm25-danger"]');
    await page.waitForSelector(".blocklyHtmlInput");
    await page.fill(".blocklyHtmlInput", "90");
    await page.keyboard.press("Enter");
    await waitFor(async () => await page.locator('[data-testid="block-validation-error"]').isVisible(), 5000);
    const errText = await page.locator('[data-testid="block-validation-error"]').textContent();
    assert.ok(errText?.includes("Nguy hại"), `Blockly inline validation must warn when danger <= warn (got ${errText})`);

    // Restore valid PM2.5 danger = 150 and confirm warning disappears
    await page.click('[data-stem-field="pm25-danger"]');
    await page.waitForSelector(".blocklyHtmlInput");
    await page.fill(".blocklyHtmlInput", "150");
    await page.keyboard.press("Enter");
    await waitFor(async () => !(await page.locator('[data-testid="block-validation-error"]').isVisible()), 5000);

    // Edit LCD greeting directly inside Scratch LCD block (no Apply button)
    await page.click('[data-stem-field="lcd-line1"]');
    await page.waitForSelector(".blocklyHtmlInput");
    await page.fill(".blocklyHtmlInput", "KHTN 8A Test");
    await page.keyboard.press("Enter");
    await waitFor(async () => {
      const lcdNow = await page.locator("#studio-lcd").textContent();
      return Boolean(lcdNow?.includes("KHTN 8A Test"));
    }, 5000);

    // Verify Interactive Manual Mode starts at PM2.5=160, Fan turns ON, scrubs PM2.5 down < 80, slider follows down, Fan turns OFF!
    await page.fill('[data-testid="stim-num-pm25"]', "160");
    await page.fill('[data-testid="stim-num-co2"]', "520");
    await page.selectOption("#studio-speed", "0");
    await page.click('[data-testid="ide-run-toggle-btn"]');
    await waitFor(async () => {
      const runningAttr = await page.locator('[data-testid="run-sim-btn"]').getAttribute("data-running");
      const disabled = await page.locator('[data-testid="run-sim-btn"]').isDisabled();
      return runningAttr === "false" && !disabled;
    }, 15000);

    const scrubbedSliderVal = Number(await page.locator('input[data-sim-stim="pm25"]').inputValue());
    const scrubbedHudPm = await page.locator("#hud-pm25").textContent();
    const scrubbedDoState = await page.locator("#hud-do").getAttribute("data-do-state");
    assert.ok(scrubbedSliderVal < 80, `Controlled PM2.5 slider must glide below 80 after Fan scrubbing (got ${scrubbedSliderVal})`);
    assert.ok(parseFloat(scrubbedHudPm || "999") < 80, `HUD PM2.5 must scrub below 80 (got ${scrubbedHudPm})`);
    assert.equal(scrubbedDoState, "0 / 0 / 0", "Fan & LED must automatically turn OFF after scrubbing below hysteresis (< 80)");

    // Switch to Python mode: test Vietnamese syntax error auto-opening Console + clickable jump-to-line + infinite loop stop
    await page.click('[data-testid="toggle-console-btn"]'); // collapse Console first
    assert.equal(await page.locator('[data-testid="code-console-drawer"]').getAttribute("data-open"), "false");
    await page.click('[data-testid="toggle-python-mode-btn"]');
    await page.waitForSelector('[data-testid="python-editor"]');
    await page.fill(
      '[data-testid="python-editor"]',
      `pm = doc_pm25()\nif pm > 50\n    quat(True)\n`
    );
    await page.waitForSelector('[data-testid="python-detached-banner"]');
    await page.selectOption("#studio-speed", "1");
    await page.click('[data-testid="ide-run-toggle-btn"]');
    await waitFor(async () => {
      return (await page.locator('[data-testid="code-console-drawer"]').getAttribute("data-open")) === "true";
    }, 5000);
    const errRow = page.locator(".console-row.is-error.is-clickable").last();
    const errRowTxt = await errRow.textContent();
    assert.ok(errRowTxt?.includes("Dòng 2"), `Console syntax error must report Dòng 2 (got ${errRowTxt})`);
    await errRow.click();
    await waitFor(async () => {
      const cls = await page.locator('.ide-ln[data-ln="2"]').getAttribute("class");
      return Boolean(cls && cls.includes("is-error"));
    }, 3000);

    // Infinite loop must stop cleanly when clicking Stop
    await page.fill('[data-testid="python-editor"]', `while True:\n    x = 1\n`);
    await page.click('[data-testid="run-sim-btn"]');
    await waitFor(async () => (await page.locator('[data-testid="run-sim-btn"]').getAttribute("data-running")) === "true", 4000);
    await page.click('[data-testid="ide-run-toggle-btn"]');
    await waitFor(async () => (await page.locator('[data-testid="run-sim-btn"]').getAttribute("data-running")) === "false", 4000);

    // Sync back to starter Blockly (preserving custom LCD greeting if re-applied) and test Nộp bài
    await page.click('[data-testid="sync-blocks-btn"]');
    await page.waitForSelector('[data-testid="scratch-blockly-workspace"] .blocklySvg');
    await page.click('[data-stem-field="lcd-line1"]');
    await page.waitForSelector(".blocklyHtmlInput");
    await page.fill(".blocklyHtmlInput", "KHTN 8A Test");
    await page.keyboard.press("Enter");
    await waitFor(async () => (await page.locator("#studio-lcd").textContent())?.includes("KHTN 8A Test"), 5000);

    // Nộp bài runs the 60s autonomous evaluation, populates oscilloscope + serial + 100/100 grading + preserves LCD greeting
    await page.click('[data-testid="clear-console-btn"]');
    await page.click('[data-testid="ide-submit-btn"]');
    await waitFor(async () => {
      const objCount = await page.locator(".obj-item.passed").count();
      const consoleOut = await page.locator('[data-testid="console-log-list"]').textContent();
      return objCount === 4 && Boolean(consoleOut?.includes("Nộp bài: 100/100"));
    }, 15000);

    const studioLcd = await page.locator("#studio-lcd").textContent();
    assert.ok(studioLcd?.includes("KHTN 8A Test"), "Studio LCD must show custom greeting from Scratch block");

    // Verify Đồ thị tab (single 3-chip filter bar + 4-channel Oscilloscope + Nhật ký chương trình)
    await page.click('[data-tab="charts"]');
    assert.equal(await page.locator("[data-chart-filter]").count(), 3, "Charts tab must keep only 1 row of 3 filter chips");
    const chartsTabText = await page.locator("#studio-tab-body").textContent();
    assert.ok(!chartsTabText?.includes("Serial Console"), "Legacy Serial Console label must be humanized to Nhật ký chương trình");
    assert.ok(chartsTabText?.includes("Nhật ký chương trình"), "Charts tab must display Nhật ký chương trình");
    const serialText = await page.locator('[data-testid="serial-console"]').textContent();
    assert.ok(serialText?.includes("PM2.5="), "Nhật ký chương trình must print PM2.5 telemetry");
    for (const id of ["scope-ch1", "scope-ch2", "scope-ch3", "scope-ch4"]) {
      const box = await page.locator(`[data-testid="${id}"]`).boundingBox();
      assert.ok(box && box.width > 100 && box.height > 50, `Oscilloscope ${id} must render`);
    }

    // Verify Kết quả tab (4-Criteria Grading Breakdown & Summary)
    await page.click('[data-tab="grading"]');
    const gradingText = await page.locator('[data-testid="grading-summary"]').textContent();
    assert.ok(gradingText?.includes("100/100"), "Grading summary must show 100/100");
    assert.equal(await page.locator(".grade-row").count(), 4, "Grading tab must display all 4 rubric criteria rows");

    const scenObj = await fetch(`${baseUrl}/api/scenarios/c2-tram-quan-trac-moi-truong`).then((r) => r.json());
    assert.ok(scenObj?.id, "Scenario #11 ID must exist");

    const latestRun = await waitFor(async () => {
      const res = await fetch(`${baseUrl}/api/scenarios/${scenObj.id}/runs`).then((r) => r.json());
      return res.data?.find((r) => r.passed === true && r.score === 100) || null;
    }, 10000);
    createdRunId = latestRun.id;
    console.log("[e2e] Web 2 /simulation verified (100/100 score, 4-ch oscilloscope, LCD, DB ScenarioRun).");

    assert.equal(pageErrors.length, 0, `Unexpected browser pageerrors: ${pageErrors.join("; ")}`);

    await browser.close();
    browser = null;

    // ---- Check 6.4: Restart Persistence (rule.md) ----
    console.log("[e2e] Verifying server restart persistence...");
    await srv.stop();
    srv = await startServer({ httpPort: 0, mqttPort: 0, virtualTickIntervalMs: 2000 });
    const restartedUrl = `http://127.0.0.1:${srv.httpPort}`;

    const health = await fetch(`${restartedUrl}/api/health`).then((r) => r.json());
    assert.equal(health.ok, true);
    assert.equal(health.db, "ok");
    assert.ok(health.virtualGateways >= 1);

    const runsAfterRestart = await fetch(
      `${restartedUrl}/api/scenarios/${scenObj.id}/runs`
    ).then((r) => r.json());
    assert.ok(
      runsAfterRestart.data.some((r) => r.id === createdRunId && r.passed && r.score === 100),
      "Persisted ScenarioRun must survive server restart in PostgreSQL"
    );

    const gwsAfterRestart = await fetch(`${restartedUrl}/api/gateways`).then((r) => r.json());
    const vesp = gwsAfterRestart.data.find((g) => g.macAddress === "STEM-ENV-01");
    assert.ok(vesp && vesp.online, "STEM-ENV-01 must auto-reconnect online after restart");

    // Cleanly restore seeded demo state without touching user data
    await fetch(`${restartedUrl}/api/dioramas/${demoDioramaId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lcdGreeting: "Tram Quan Trac" })
    });
    await fetch(`${restartedUrl}/api/dioramas/${demoDioramaId}/stimuli`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pm25: 38.5, co2: 520, temp: 27.8, humidity: 64 })
    });
    if (createdRunId) {
      await srv.prisma.scenarioRun.deleteMany({
        where: {
          scenarioId: scenObj.id,
          startedAt: { gte: new Date(Date.now() - 180000) }
        }
      });
    }

    console.log("[e2e] ALL PHASE 6 E2E CHECKS PASSED!");
  } finally {
    if (browser) await browser.close();
    if (srv) await srv.stop();
    if (pgInfo?.started) {
      await stopPostgres({ dataDir: pgInfo.dataDir });
    }
  }
}

runE2E().catch((err) => {
  console.error("[e2e] FAILED:", err);
  process.exit(1);
});
