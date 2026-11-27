import { describe, it, expect } from "vitest";
import {
  DEFAULT_STARTER_PYTHON,
  DEFAULT_WIRING,
  SCENARIO_11_BOM,
  blocksToPython,
  validateWiring
} from "../../src/data/scenario11.js";
import { F, FRAME_STRIDE } from "../../src/sim/frameLayout.js";
import { AirMonitorWorld, compileStudentPython, runStudentProgram } from "../../src/sim/pythonEngine.js";

describe("Phase 6 — Frontend Simulation Engine & Scenario #11 Python Transpiler", () => {
  it("6.1a — validates Scenario #11 port wiring conflicts and 8-device list (no prices)", () => {
    const valid = validateWiring(DEFAULT_WIRING);
    expect(valid.valid).toBe(true);
    expect(valid.issues).toHaveLength(0);
    expect(valid.totalCostVnd).toBeUndefined();

    expect(SCENARIO_11_BOM).toHaveLength(8);
    for (const item of SCENARIO_11_BOM) {
      expect(item.priceVnd).toBeUndefined();
      expect(item.store).toBeUndefined();
      expect(item.url).toBeUndefined();
    }

    const conflict = validateWiring({ ...DEFAULT_WIRING, led: "DO1" });
    expect(conflict.valid).toBe(false);
    expect(conflict.issues.some((i) => i.msg.includes("DO1"))).toBe(true);

    // Shared buses I2C / ONEWIRE should remain valid if reused cleanly
    const sharedBus = validateWiring({ ...DEFAULT_WIRING, temp: "ONEWIRE:GPIO4" });
    expect(sharedBus.valid).toBe(true);
  });

  it("6.1b — compiles and runs STARTER_PYTHON streaming 16-float 60Hz frames and passing all 4 objectives", async () => {
    const jsBody = compileStudentPython(DEFAULT_STARTER_PYTHON);
    expect(jsBody).toContain("__pySlice");
    expect(jsBody).toContain("__pyFmt");

    const allFrames = [];
    const serialLines = [];
    let finalSummary = null;
    let runError = null;

    const summary = await runStudentProgram({
      source: DEFAULT_STARTER_PYTHON,
      cfg: {
        lcdGreeting: "KHTN 8A Test",
        wiring: DEFAULT_WIRING
      },
      getSpeed: () => 0,
      onFrames: (buffer, count) => {
        const view = new Float32Array(buffer);
        expect(view.length).toBe(count * FRAME_STRIDE);
        for (let i = 0; i < count; i++) {
          allFrames.push(view.slice(i * FRAME_STRIDE, (i + 1) * FRAME_STRIDE));
        }
      },
      onSerial: (t, text) => {
        serialLines.push({ t, text });
      },
      onDone: (s) => {
        finalSummary = s;
      },
      onError: (msg) => {
        runError = msg;
      }
    });

    expect(runError).toBeNull();
    expect(finalSummary).toBeTruthy();
    expect(summary.passed).toBe(true);
    expect(summary.score).toBe(100);
    expect(summary.results.every((r) => r.passed)).toBe(true);

    // 60s at 60 Hz => ~3600 frames
    expect(allFrames.length).toBeGreaterThanOrEqual(3500);
    expect(summary.kpis.peakPm25).toBeGreaterThan(150);
    expect(summary.kpis.peakCo2).toBeGreaterThan(1500);

    // Verify fan/LED/buzzer turned ON during spike and recovered OFF at end
    const anyBuzzerOn = allFrames.some((f) => f[F.BUZZER_ON] > 0.5 && f[F.FAN_SPEED] > 0.5 && f[F.LED_ON] > 0.5);
    expect(anyBuzzerOn).toBe(true);

    const lastFrame = allFrames[allFrames.length - 1];
    expect(lastFrame[F.PM25]).toBeLessThan(85);
    expect(lastFrame[F.CO2]).toBeLessThan(900);
    expect(lastFrame[F.FAN_SPEED]).toBe(0);
    expect(lastFrame[F.LED_ON]).toBe(0);
    expect(lastFrame[F.BUZZER_ON]).toBe(0);

    // Custom lcdGreeting & Serial output
    expect(summary.lcdLines[0].trim()).toBe("KHTN 8A Test");
    expect(serialLines.length).toBeGreaterThan(100);
    expect(serialLines[0].text).toContain("PM2.5=");
  });

  it("6.1c — generates runnable Python from Blockly blocks and executes custom thresholds", async () => {
    const generated = blocksToPython(
      { durationS: 60, stepS: 0.5, pmWarn: 95, co2Warn: 950, pmDanger: 145, co2Danger: 1450 },
      { lcdGreeting: "KHTN 8A Blockly" }
    );
    expect(generated).toContain("pm25 > 95");
    expect(generated).toContain("pm25 > 145");

    let runError = null;
    const summary = await runStudentProgram({
      source: generated,
      cfg: { lcdGreeting: "KHTN 8A Blockly", wiring: DEFAULT_WIRING },
      getSpeed: () => 0,
      onError: (msg) => {
        runError = msg;
      }
    });

    expect(runError).toBeNull();
    expect(summary.passed).toBe(true);
    expect(summary.score).toBe(100);
    expect(summary.lcdLines[0].trim()).toBe("KHTN 8A Blockly");
  });

  it("6.1d — handles Python floor division, string escapes, trailing block errors, remapped AI wiring, and rejects false buzzer alarms in o2", async () => {
    // B7c: trailing block header at EOF raises IndentationError
    expect(() => compileStudentPython("if True:")).toThrow(/IndentationError/);

    // B7a, B7b & B8a: floor division, newline escape, and remapped AI wiring (pm25->AI2, co2->AI1)
    const printed = [];
    let err = null;
    await runStudentProgram({
      source: `
a = 10 // 3
b = (15 + 4) // 2
msg = "line1\\nline2"
v1 = doc_ai(1)
v2 = doc_ai(2)
print(a, b, len(msg), v1, v2)
`,
      cfg: {
        wiring: { ...DEFAULT_WIRING, pm25: "AI2", co2: "AI1" }
      },
      getSpeed: () => 0,
      onSerial: (_t, text) => printed.push(text),
      onError: (m) => {
        err = m;
      }
    });
    expect(err).toBeNull();
    expect(printed).toHaveLength(1);
    const [aStr, bStr, lenStr, v1Str, v2Str] = printed[0].split(" ");
    expect(Number(aStr)).toBe(3);
    expect(Number(bStr)).toBe(9);
    expect(Number(lenStr)).toBe(11); // "line1\nline2" = 5 + 1 + 5
    // Initial pm25=38.5 -> 0.25V (on AI2), co2=520 -> 0.09V (on AI1)
    expect(Number(v1Str)).toBeCloseTo(0.09, 2);
    expect(Number(v2Str)).toBeCloseTo(0.25, 2);

    // B8b: Premature buzzer during warning band (PM2.5 > 100) must fail o2
    const badSummary = await runStudentProgram({
      source: `
while get_time() < 60:
    pm25 = doc_pm25()
    co2 = doc_co2()
    t = nhiet_do()
    h = do_am()
    if pm25 > 100 or co2 > 1000:
        quat(True)
        den_canh_bao(True)
        coi(True)
    else:
        quat(False)
        den_canh_bao(False)
        coi(False)
    man_hinh("Buggy", f"PM:{int(pm25)}")
    cho(0.5)
`,
      cfg: { wiring: DEFAULT_WIRING },
      getSpeed: () => 0
    });
    const o2 = badSummary.results.find((r) => r.id === "o2");
    expect(o2.passed).toBe(false);
    expect(badSummary.passed).toBe(false);
  });

  it("6.1e — holds exact student random numbers in manual envMode without pre-scripted curve drift", async () => {
    let worldInstance = null;
    const frames = [];
    let switchedMidRun = false;

    const customCode = `
while get_time() < 6:
    pm = doc_pm25()
    if pm > 130:
        quat(True)
        den_canh_bao(True)
    else:
        quat(False)
        den_canh_bao(False)
    man_hinh("Tu chon", f"PM:{int(pm)}")
    cho(0.5)
`;

    await runStudentProgram({
      source: customCode,
      cfg: {
        lcdGreeting: "Tram Quan Trac",
        wiring: DEFAULT_WIRING,
        envMode: "manual",
        initialValues: { pm25: 132, co2: 880, temp: 26.5, humidity: 58 }
      },
      worldRef: (w) => {
        worldInstance = w;
      },
      getSpeed: () => 0,
      onFrames: (buffer, count) => {
        const view = new Float32Array(buffer);
        for (let i = 0; i < count; i++) {
          const f = view.slice(i * FRAME_STRIDE, (i + 1) * FRAME_STRIDE);
          frames.push(f);
          if (!switchedMidRun && f[F.T] >= 3) {
            switchedMidRun = true;
            worldInstance.injectStimuli({ pm25: 55, co2: 600 });
          }
        }
      }
    });

    expect(frames.length).toBeGreaterThan(200);
    const earlyFrame = frames.find((f) => f[F.T] >= 1.5 && f[F.T] <= 2.5);
    expect(earlyFrame[F.PM25]).toBeCloseTo(132, 1);
    expect(earlyFrame[F.CO2]).toBeCloseTo(880, 0);
    expect(earlyFrame[F.FAN_SPEED]).toBe(1);
    expect(earlyFrame[F.LED_ON]).toBe(1);

    const lateFrame = frames[frames.length - 1];
    expect(lateFrame[F.PM25]).toBeCloseTo(55, 1);
    expect(lateFrame[F.CO2]).toBeCloseTo(600, 0);
    expect(lateFrame[F.FAN_SPEED]).toBe(0);
    expect(lateFrame[F.LED_ON]).toBe(0);

    // Direct unit check on AirMonitorWorld manual initialization
    const w = new AirMonitorWorld({
      envMode: "manual",
      initialValues: { pm25: 210, co2: 1900, temp: 31.5, humidity: 77 }
    });
    for (let i = 0; i < 100; i++) w.step(0.05);
    expect(w.pm25).toBe(210);
    expect(w.co2).toBe(1900);
    expect(w.tempC).toBe(31.5);
    expect(w.humPct).toBe(77);
  });
});
