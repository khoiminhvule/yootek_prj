import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright-core";
import { ensurePostgresRunning, stopPostgres } from "../src/db/postgresServer.js";
import { startServer } from "../index.js";
import {
  DEFAULT_STARTER_PYTHON,
  DEFAULT_WIRING,
  blocksToPython,
  computeAqi
} from "../../src/data/scenario11.js";
import { F, FRAME_STRIDE } from "../../src/sim/frameLayout.js";
import { runStudentProgram } from "../../src/sim/pythonEngine.js";
import { validateThresholds } from "../../src/simulation/blocklyEditor.js";

const FIXTURE_PATH = resolve("server/tests/fixtures/realworld_dummy_data.json");

const CHROME_CANDIDATES = [
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"
];

function findBrowserExecutable() {
  for (const p of CHROME_CANDIDATES) {
    if (existsSync(p)) return p;
  }
  throw new Error("No Chromium/Edge executable found for Playwright benchmark.");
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

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(2));
}

function summarizeLatencies(samplesMs, totalWallMs, errors = 0) {
  const sorted = [...samplesMs].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, n) => acc + n, 0);
  const count = samplesMs.length;
  return {
    count,
    errors,
    minMs: sorted.length ? Number(sorted[0].toFixed(2)) : 0,
    avgMs: sorted.length ? Number((sum / sorted.length).toFixed(2)) : 0,
    p50Ms: percentile(sorted, 50),
    p95Ms: percentile(sorted, 95),
    p99Ms: percentile(sorted, 99),
    maxMs: sorted.length ? Number(sorted[sorted.length - 1].toFixed(2)) : 0,
    reqPerSec: totalWallMs > 0 ? Number(((count / totalWallMs) * 1000).toFixed(1)) : 0
  };
}

async function runBurstProgram({
  source = DEFAULT_STARTER_PYTHON,
  envMode = "manual",
  manualScrub = false,
  initialValues = {},
  lcdGreeting = "Tram Quan Trac"
}) {
  const allFrames = [];
  let runError = null;
  const t0 = performance.now();
  const summary = await runStudentProgram({
    source,
    cfg: {
      lcdGreeting,
      wiring: DEFAULT_WIRING,
      envMode,
      manualScrub,
      initialValues
    },
    getSpeed: () => 0,
    onFrames: (buffer, count) => {
      const view = new Float32Array(buffer);
      for (let i = 0; i < count; i++) {
        allFrames.push(view.slice(i * FRAME_STRIDE, (i + 1) * FRAME_STRIDE));
      }
    },
    onError: (msg) => {
      runError = msg;
    }
  });
  const durationMs = Number((performance.now() - t0).toFixed(2));
  assert.equal(runError, null, `Simulation error: ${runError}`);
  const lastFrame = allFrames[allFrames.length - 1];
  assert.ok(lastFrame, "Simulation must produce at least one frame");
  return {
    summary,
    allFrames,
    lastFrame,
    durationMs,
    fan: lastFrame[F.FAN_SPEED] > 0.5,
    led: lastFrame[F.LED_ON] > 0.5,
    buzzer: lastFrame[F.BUZZER_ON] > 0.5
  };
}

async function runHypothesisSuite(dataset) {
  console.log("\n=== PHASE 1: HYPOTHESIS & LOGIC VERIFICATION ===");
  const h = dataset.hypotheses;
  const results = [];

  // H1 - H5 single-scenario environmental checks
  for (const key of [
    "H1_clean_baseline",
    "H2_crowded_co2_warn",
    "H3_chalk_pm25_warn",
    "H4_midday_heat_warn",
    "H5_severe_pollution_danger"
  ]) {
    const item = h[key];
    const aqi = computeAqi(item.input.pm25, item.input.co2);
    const out = await runBurstProgram({ envMode: "manual", initialValues: item.input });
    assert.equal(aqi.label, item.expected.aqiLabel, `${key}: AQI label mismatch`);
    assert.equal(out.fan, item.expected.fan, `${key}: fan mismatch`);
    assert.equal(out.led, item.expected.led, `${key}: led mismatch`);
    assert.equal(out.buzzer, item.expected.buzzer, `${key}: buzzer mismatch`);
    results.push({ id: key, passed: true, note: `AQI=${aqi.score} (${aqi.label}), DO=${Number(out.fan)}/${Number(out.led)}/${Number(out.buzzer)}` });
  }

  // H6 boundary edges
  for (const c of h.H6_boundary_edges.cases) {
    const out = await runBurstProgram({ envMode: "manual", initialValues: c.input });
    assert.equal(out.fan, c.expected.fan, `H6 (${c.name}): fan mismatch`);
    assert.equal(out.led, c.expected.led, `H6 (${c.name}): led mismatch`);
    assert.equal(out.buzzer, c.expected.buzzer, `H6 (${c.name}): buzzer mismatch`);
  }
  results.push({
    id: "H6_boundary_edges",
    passed: true,
    note: `${h.H6_boundary_edges.cases.length} strict '>' boundaries verified`
  });

  // H7 full 60s auto scenario & recovery
  const h7 = await runBurstProgram({ envMode: "auto" });
  const h7Exp = h.H7_auto_60s_recovery.expected;
  assert.equal(h7.summary.passed, h7Exp.passed, "H7: Auto 60s must pass");
  assert.equal(h7.summary.score, h7Exp.score, "H7: Auto 60s score must be 100");
  assert.ok(h7.allFrames.length >= h7Exp.minFrames, `H7: expected >=${h7Exp.minFrames} frames`);
  assert.equal(h7.fan, h7Exp.finalFan, "H7: final fan must recover OFF");
  assert.equal(h7.led, h7Exp.finalLed, "H7: final LED must recover OFF");
  assert.equal(h7.buzzer, h7Exp.finalBuzzer, "H7: final buzzer must recover OFF");
  results.push({
    id: "H7_auto_60s_recovery",
    passed: true,
    note: `Score=${h7.summary.score}/100, Frames=${h7.allFrames.length}, Runtime=${h7.durationMs}ms`
  });

  // H8 custom Scratch thresholds & validation errors
  const h8 = h.H8_custom_thresholds_and_validation;
  const customPy = blocksToPython(h8.customBlocks, { lcdGreeting: h8.lcdGreeting });
  const warnRun = await runBurstProgram({
    source: customPy,
    envMode: "manual",
    initialValues: h8.warnInput,
    lcdGreeting: h8.lcdGreeting
  });
  assert.equal(warnRun.fan, true);
  assert.equal(warnRun.led, true);
  assert.equal(warnRun.buzzer, false);
  assert.equal(warnRun.summary.lcdLines[0].trim(), h8.lcdGreeting);

  const dangerRun = await runBurstProgram({
    source: customPy,
    envMode: "manual",
    initialValues: h8.dangerInput,
    lcdGreeting: h8.lcdGreeting
  });
  assert.equal(dangerRun.fan, true);
  assert.equal(dangerRun.led, true);
  assert.equal(dangerRun.buzzer, true);

  for (const pair of h8.invalidPairs) {
    const errs = validateThresholds(pair);
    assert.ok(errs.some((e) => e.field === pair.expectedField), `H8 invalid pair must flag ${pair.expectedField}`);
  }
  results.push({
    id: "H8_custom_thresholds_and_validation",
    passed: true,
    note: "Custom thresholds executed & invalid danger<=warn rejected"
  });

  // H10 interactive manual-mode fan scrubbing & hysteresis
  const h10 = h.H10_fan_scrubbing_and_hysteresis;
  if (h10) {
    const h10Out = await runBurstProgram({
      envMode: "manual",
      manualScrub: true,
      initialValues: h10.initialValues
    });
    const hystFrame = h10Out.allFrames.find(
      (f) => f[F.PM25] > h10.expected.hysteresisMin && f[F.PM25] < h10.expected.hysteresisMax
    );
    assert.ok(hystFrame && hystFrame[F.FAN_SPEED] > 0.5, "H10: Fan must stay ON inside hysteresis band (80..100)");
    assert.ok(h10Out.lastFrame[F.PM25] < h10.expected.finalMaxPm25, "H10: Fan must scrub PM2.5 below 80");
    assert.equal(h10Out.fan, h10.expected.finalFan, "H10: Fan must shut OFF after scrubbing below hysteresis");
    results.push({
      id: "H10_fan_scrubbing_and_hysteresis",
      passed: true,
      note: `Scrubbed PM2.5=${h10Out.lastFrame[F.PM25].toFixed(1)}, FinalFan=${Number(h10Out.fan)}`
    });
  }

  // 24-sample real-world school-day telemetry trace
  let dayPassed = 0;
  const dayT0 = performance.now();
  for (const row of dataset.classroomTelemetryDay) {
    const aqi = computeAqi(row.pm25, row.co2);
    const out = await runBurstProgram({
      envMode: "manual",
      initialValues: { pm25: row.pm25, co2: row.co2, temp: row.temp, humidity: row.humidity }
    });
    assert.equal(aqi.label, row.expected.aqiLabel, `${row.time} (${row.room}): AQI label mismatch`);
    assert.equal(out.fan, row.expected.fan, `${row.time} (${row.room}): fan mismatch`);
    assert.equal(out.led, row.expected.led, `${row.time} (${row.room}): led mismatch`);
    assert.equal(out.buzzer, row.expected.buzzer, `${row.time} (${row.room}): buzzer mismatch`);
    dayPassed++;
  }
  results.push({
    id: "ClassroomTelemetryDay_24h",
    passed: true,
    note: `${dayPassed}/${dataset.classroomTelemetryDay.length} school-day samples matched in ${Number((performance.now() - dayT0).toFixed(1))}ms`
  });

  for (const r of results) {
    console.log(`  [PASS] ${r.id}: ${r.note}`);
  }
  return results;
}

async function runConcurrentLoad(label, totalRequests, requestFn) {
  const latencies = [];
  let errors = 0;
  const tStart = performance.now();
  await Promise.all(
    Array.from({ length: totalRequests }, async (_, idx) => {
      const s = performance.now();
      try {
        await requestFn(idx);
      } catch {
        errors++;
      } finally {
        latencies.push(performance.now() - s);
      }
    })
  );
  const wallMs = performance.now() - tStart;
  return { label, ...summarizeLatencies(latencies, wallMs, errors) };
}

async function benchmarkSseFanout(baseUrl, dioramaId, subscriberCount) {
  const controllers = Array.from({ length: subscriberCount }, () => new AbortController());
  let deliveredCount = 0;
  const deliveryLatencies = [];
  let spikeSentAt = 0;

  const streamPromises = controllers.map(async (ctrl) => {
    const res = await fetch(`${baseUrl}/api/devices/events`, {
      signal: ctrl.signal,
      headers: { Accept: "text/event-stream" }
    });
    if (!res.ok || !res.body) throw new Error(`SSE HTTP ${res.status}`);
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        if (spikeSentAt > 0 && /event:\s*(telemetry|device\.updated)/.test(buffer)) {
          deliveryLatencies.push(performance.now() - spikeSentAt);
          deliveredCount++;
          ctrl.abort();
          break;
        }
      }
    } catch (err) {
      if (err?.name !== "AbortError") throw err;
    } finally {
      reader.releaseLock();
    }
  });

  // Give streams brief time to subscribe before triggering spike
  await new Promise((r) => setTimeout(r, 250));
  spikeSentAt = performance.now();
  const stimRes = await fetch(`${baseUrl}/api/dioramas/${dioramaId}/stimuli`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pm25: 192, co2: 1760, temp: 33.2, humidity: 70 })
  });
  assert.ok(stimRes.ok, `SSE trigger stimuli HTTP ${stimRes.status}`);

  await waitFor(() => deliveredCount >= subscriberCount, 10000, 25);
  const totalWaitMs = Number((performance.now() - spikeSentAt).toFixed(2));
  for (const ctrl of controllers) {
    if (!ctrl.signal.aborted) ctrl.abort();
  }
  await Promise.allSettled(streamPromises);

  return {
    subscribers: subscriberCount,
    delivered: deliveredCount,
    maxDeliveryMs: totalWaitMs,
    ...summarizeLatencies(deliveryLatencies, totalWaitMs, subscriberCount - deliveredCount)
  };
}

async function runBackendBenchmarks(baseUrl, demoDioramaId, scenarioId, dataset, tracking) {
  console.log("\n=== PHASE 2: BACKEND API & SSE LOAD BENCHMARK (30 CONCURRENT STUDENTS) ===");

  // H9 API invalid input validation check
  for (const badPayload of dataset.hypotheses.H9_out_of_range_noise.invalidPayloads) {
    const res = await fetch(`${baseUrl}/api/dioramas/${demoDioramaId}/stimuli`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(badPayload)
    });
    assert.equal(res.status, 400, `H9 invalid payload ${JSON.stringify(badPayload)} must return 400 (got ${res.status})`);
  }
  console.log(`  [PASS] H9_out_of_range_noise: ${dataset.hypotheses.H9_out_of_range_noise.invalidPayloads.length} invalid sensor payloads rejected with HTTP 400.`);

  // Provision 3 sample virtual stations cleanly to simulate realistic diorama density
  for (const st of dataset.loadTestProfile.virtualStations) {
    const res = await fetch(`${baseUrl}/api/dioramas/from-template`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        templateSlug: dataset.metadata.scenarioSlug,
        name: st.name,
        mode: "prewired",
        virtual: false
      })
    });
    assert.equal(res.status, 201, `Failed to instantiate ${st.name}`);
    const created = await res.json();
    tracking.createdDioramaIds.push(created.diorama.id);
    for (const gw of created.gateways || []) {
      tracking.createdGatewayIds.push(gw.id);
    }
  }

  const concurrency = dataset.loadTestProfile.concurrentStudents;
  const daySamples = dataset.classroomTelemetryDay;
  const studentRuns = dataset.loadTestProfile.studentRuns;

  const endpointStats = [];
  endpointStats.push(
    await runConcurrentLoad("GET /api/health", concurrency, async () => {
      const r = await fetch(`${baseUrl}/api/health`);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
    })
  );
  endpointStats.push(
    await runConcurrentLoad("GET /api/dioramas", concurrency, async () => {
      const r = await fetch(`${baseUrl}/api/dioramas`);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
    })
  );
  endpointStats.push(
    await runConcurrentLoad("GET /api/templates", concurrency, async () => {
      const r = await fetch(`${baseUrl}/api/templates`);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
    })
  );
  endpointStats.push(
    await runConcurrentLoad("GET /api/learning-topics", concurrency, async () => {
      const r = await fetch(`${baseUrl}/api/learning-topics`);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
    })
  );
  endpointStats.push(
    await runConcurrentLoad("GET /api/scenarios/:slug", concurrency, async () => {
      const r = await fetch(`${baseUrl}/api/scenarios/${dataset.metadata.scenarioSlug}`);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
    })
  );
  endpointStats.push(
    await runConcurrentLoad("POST /api/dioramas/:id/stimuli", concurrency, async (idx) => {
      const s = daySamples[idx % daySamples.length];
      const r = await fetch(`${baseUrl}/api/dioramas/${demoDioramaId}/stimuli`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pm25: s.pm25, co2: s.co2, temp: s.temp, humidity: s.humidity })
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
    })
  );
  endpointStats.push(
    await runConcurrentLoad("POST /api/scenarios/:id/runs", concurrency, async (idx) => {
      const item = studentRuns[idx % studentRuns.length];
      const r = await fetch(`${baseUrl}/api/scenarios/${scenarioId}/runs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dioramaId: demoDioramaId,
          source: item.source,
          passed: item.passed,
          score: item.score,
          result: { benchmark: true, studentIdx: idx + 1 }
        })
      });
      if (r.status !== 201) throw new Error(`HTTP ${r.status}`);
      const body = await r.json();
      tracking.createdRunIds.push(body.id);
    })
  );

  for (const st of endpointStats) {
    console.log(
      `  [API] ${st.label.padEnd(32)} n=${st.count} err=${st.errors} p50=${st.p50Ms}ms p95=${st.p95Ms}ms max=${st.maxMs}ms rps=${st.reqPerSec}`
    );
  }

  const sseStats = await benchmarkSseFanout(baseUrl, demoDioramaId, dataset.loadTestProfile.sseSubscribers);
  console.log(
    `  [SSE] ${sseStats.delivered}/${sseStats.subscribers} concurrent streams received spike telemetry in p95=${sseStats.p95Ms}ms max=${sseStats.maxDeliveryMs}ms`
  );

  return { endpointStats, sseStats };
}

async function measureRoute(context, baseUrl, route, readySelector, viewportLabel) {
  const page = await context.newPage();
  const pageErrors = [];
  const failedRequests = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));
  page.on("response", (res) => {
    if (res.status() >= 400) failedRequests.push(`${res.status()} ${res.url()}`);
  });

  const t0 = performance.now();
  await page.goto(`${baseUrl}${route}`, { waitUntil: "load" });
  await page.waitForSelector(readySelector, { timeout: 10000 });
  const interactiveMs = Number((performance.now() - t0).toFixed(1));

  const perf = await page.evaluate(() => {
    const nav = performance.getEntriesByType("navigation")[0];
    const paints = performance.getEntriesByType("paint");
    const fcp = paints.find((p) => p.name === "first-contentful-paint");
    const overflowPx = Math.max(0, document.documentElement.scrollWidth - window.innerWidth);
    const jsHeapMb = performance.memory
      ? Number((performance.memory.usedJSHeapSize / (1024 * 1024)).toFixed(2))
      : null;
    return {
      ttfbMs: nav ? Number((nav.responseStart - nav.requestStart).toFixed(1)) : 0,
      domContentLoadedMs: nav ? Number(nav.domContentLoadedEventEnd.toFixed(1)) : 0,
      loadMs: nav ? Number(nav.loadEventEnd.toFixed(1)) : 0,
      fcpMs: fcp ? Number(fcp.startTime.toFixed(1)) : 0,
      overflowPx,
      jsHeapMb
    };
  });

  await page.close();
  return {
    route,
    viewport: viewportLabel,
    interactiveMs,
    ...perf,
    pageErrors,
    failedRequests
  };
}

async function runFrontendBenchmarks(baseUrl, dataset) {
  console.log("\n=== PHASE 3: REAL-WORLD WEBSITE PERFORMANCE (PLAYWRIGHT CHROMIUM) ===");
  const executablePath = findBrowserExecutable();
  const browser = await chromium.launch({
    executablePath,
    headless: true,
    args: [
      "--use-gl=angle",
      "--use-angle=swiftshader",
      "--enable-webgl",
      "--ignore-gpu-blocklist"
    ]
  });

  const routeSelectors = {
    "/dioramas": ".grid-cards .card",
    "/learning-topics": ".grid-cards .card",
    "/diorama-templates": "tbody tr",
    "/simulation": '[data-testid="scratch-blockly-workspace"] .blocklySvg'
  };

  try {
    const desktopCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const routeMetrics = [];
    for (const route of dataset.loadTestProfile.browserRoutes) {
      const m = await measureRoute(desktopCtx, baseUrl, route, routeSelectors[route] || "main", "1280x800");
      routeMetrics.push(m);
      console.log(
        `  [WEB Desktop] ${m.route.padEnd(20)} DCL=${m.domContentLoadedMs}ms Load=${m.loadMs}ms FCP=${m.fcpMs}ms Interactive=${m.interactiveMs}ms Overflow=${m.overflowPx}px Heap=${m.jsHeapMb ?? "n/a"}MB`
      );
    }

    // Benchmark full /simulation Web Worker 60s execution + 4-channel Oscilloscope render
    const simPage = await desktopCtx.newPage();
    const simErrors = [];
    simPage.on("pageerror", (err) => simErrors.push(err.message));

    const navT0 = performance.now();
    await simPage.goto(`${baseUrl}/simulation`, { waitUntil: "domcontentloaded" });
    await simPage.waitForSelector("#studio-3d-stage canvas");
    await simPage.waitForSelector('[data-testid="scratch-blockly-workspace"] .blocklySvg');
    await waitFor(async () => (await simPage.locator("#studio-diorama-select option").count()) > 0, 10000);
    const simReadyMs = Number((performance.now() - navT0).toFixed(1));

    await simPage.click('[data-testid="env-mode-auto"]');
    await simPage.selectOption("#studio-speed", "0");
    const runT0 = performance.now();
    await simPage.click('[data-testid="run-sim-btn"]');
    await waitFor(async () => {
      const runningAttr = await simPage.locator('[data-testid="run-sim-btn"]').getAttribute("data-running");
      const disabled = await simPage.locator('[data-testid="run-sim-btn"]').isDisabled();
      const passedCount = await simPage.locator(".obj-item.passed").count();
      return runningAttr === "false" && !disabled && passedCount === 4;
    }, 15000);
    const sim60sWallMs = Number((performance.now() - runT0).toFixed(1));

    const chartT0 = performance.now();
    await simPage.click('[data-tab="charts"]');
    await waitFor(async () => {
      const box = await simPage.locator('[data-testid="scope-ch4"]').boundingBox();
      return Boolean(box && box.width > 100 && box.height > 50);
    }, 5000);
    const chartRenderMs = Number((performance.now() - chartT0).toFixed(1));

    await simPage.close();
    await desktopCtx.close();

    // Mobile 390x844 measurement for /simulation
    const mobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const mobileSim = await measureRoute(mobileCtx, baseUrl, "/simulation", "#studio-3d-stage canvas", "390x844");
    routeMetrics.push(mobileSim);
    console.log(
      `  [WEB Mobile]  ${mobileSim.route.padEnd(20)} DCL=${mobileSim.domContentLoadedMs}ms Load=${mobileSim.loadMs}ms FCP=${mobileSim.fcpMs}ms Interactive=${mobileSim.interactiveMs}ms Overflow=${mobileSim.overflowPx}px`
    );
    await mobileCtx.close();

    console.log(
      `  [SIM Engine] Ready=${simReadyMs}ms | 60s Worker Burst (3600+ frames -> 4/4)=${sim60sWallMs}ms | 4-Ch Chart Switch=${chartRenderMs}ms`
    );

    return {
      routeMetrics,
      simReadyMs,
      sim60sWallMs,
      chartRenderMs,
      simErrors
    };
  } finally {
    await browser.close();
  }
}

async function main() {
  const dataset = JSON.parse(readFileSync(FIXTURE_PATH, "utf-8"));
  const budgets = dataset.performanceBudgets;
  const tracking = {
    createdDioramaIds: [],
    createdGatewayIds: [],
    createdRunIds: []
  };

  let pgInfo = null;
  let srv = null;
  let demoDioramaId = null;

  try {
    // Phase 1 pure hypotheses (fast simulation + classroom day replay)
    await runHypothesisSuite(dataset);

    // Boot real backend (PostgreSQL + Express + Embedded Aedes MQTT + Virtual ESP32 + dist/)
    pgInfo = await ensurePostgresRunning();
    srv = await startServer({ httpPort: 0, mqttPort: 0, virtualTickIntervalMs: 1500 });
    const baseUrl = `http://127.0.0.1:${srv.httpPort}`;

    const dioRes = await fetch(`${baseUrl}/api/dioramas`).then((r) => r.json());
    const demoDio = dioRes.data.find((d) => d.slug === "tram-quan-trac-thcs-demo");
    assert.ok(demoDio, "Seeded demo diorama tram-quan-trac-thcs-demo must exist");
    demoDioramaId = demoDio.id;

    const scenRes = await fetch(`${baseUrl}/api/scenarios/${dataset.metadata.scenarioSlug}`).then((r) => r.json());
    assert.ok(scenRes?.id, "Scenario #11 ID must exist");

    const backend = await runBackendBenchmarks(baseUrl, demoDioramaId, scenRes.id, dataset, tracking);
    const frontend = await runFrontendBenchmarks(baseUrl, dataset);

    // Phase 4: Budget Evaluation
    console.log("\n=== PERFORMANCE BUDGET CHECK ===");
    const readStats = backend.endpointStats.filter((s) => s.label.startsWith("GET "));
    const stimuliStat = backend.endpointStats.find((s) => s.label.includes("/stimuli"));
    const worstReadP95 = Math.max(...readStats.map((s) => s.p95Ms));
    const totalRequests = backend.endpointStats.reduce((s, e) => s + e.count, 0);
    const totalErrors = backend.endpointStats.reduce((s, e) => s + e.errors, 0);
    const errorRatePct = totalRequests > 0 ? (totalErrors / totalRequests) * 100 : 0;
    const worstLoadMs = Math.max(...frontend.routeMetrics.map((m) => m.loadMs));
    const allPageErrors = [
      ...frontend.routeMetrics.flatMap((m) => [...m.pageErrors, ...m.failedRequests]),
      ...frontend.simErrors
    ];

    assert.ok(errorRatePct <= budgets.maxErrorRatePct, `Error rate ${errorRatePct}% exceeded budget ${budgets.maxErrorRatePct}%`);
    assert.ok(worstReadP95 <= budgets.apiP95Ms, `API GET p95 ${worstReadP95}ms exceeded ${budgets.apiP95Ms}ms`);
    assert.ok(stimuliStat.p95Ms <= budgets.stimuliP95Ms, `Stimuli p95 ${stimuliStat.p95Ms}ms exceeded ${budgets.stimuliP95Ms}ms`);
    assert.ok(backend.sseStats.maxDeliveryMs <= budgets.sseDeliveryMs, `SSE fan-out ${backend.sseStats.maxDeliveryMs}ms exceeded ${budgets.sseDeliveryMs}ms`);
    assert.ok(worstLoadMs <= budgets.pageLoadMs, `Page load ${worstLoadMs}ms exceeded ${budgets.pageLoadMs}ms`);
    assert.ok(frontend.simReadyMs <= budgets.simulationInteractiveMs, `/simulation interactive ${frontend.simReadyMs}ms exceeded ${budgets.simulationInteractiveMs}ms`);
    assert.ok(frontend.sim60sWallMs <= budgets.sim60sBurstMs, `60s burst ${frontend.sim60sWallMs}ms exceeded ${budgets.sim60sBurstMs}ms`);
    assert.equal(allPageErrors.length, 0, `Frontend errors encountered: ${allPageErrors.join("; ")}`);

    console.log("  [PASS] ALL HYPOTHESES & REAL-WORLD PERFORMANCE BUDGETS PASSED!");
  } finally {
    // Clean up only temporary benchmark records without disturbing seeded/user data
    try {
      if (srv?.prisma) {
        if (demoDioramaId) {
          await fetch(`http://127.0.0.1:${srv.httpPort}/api/dioramas/${demoDioramaId}/stimuli`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ pm25: 38.5, co2: 520, temp: 27.8, humidity: 64 })
          }).catch(() => {});
        }
        if (tracking.createdRunIds.length > 0) {
          await srv.prisma.scenarioRun.deleteMany({
            where: { id: { in: tracking.createdRunIds } }
          });
        }
        for (const gwId of tracking.createdGatewayIds) {
          await srv.prisma.device.deleteMany({ where: { gatewayId: gwId } });
          await srv.prisma.gateway.deleteMany({ where: { id: gwId } });
        }
        if (tracking.createdDioramaIds.length > 0) {
          await srv.prisma.diorama.deleteMany({
            where: { id: { in: tracking.createdDioramaIds } }
          });
        }
      }
    } catch (cleanupErr) {
      console.warn("[benchmark] Cleanup warning:", cleanupErr.message);
    }

    if (srv) await srv.stop();
    if (pgInfo?.started) await stopPostgres({ dataDir: pgInfo.dataDir });
  }
}

main().catch((err) => {
  console.error("\n[benchmark] FAILED:", err);
  process.exit(1);
});
