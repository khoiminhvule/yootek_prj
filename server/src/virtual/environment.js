import {
  clamp,
  pm25ToVolts,
  co2ToVolts,
  tempCToVolts,
  voltsToPm25,
  voltsToCo2,
  voltsToTempC
} from "../services/calibration.js";

/**
 * Stateful environmental & I/O simulation model running inside each VirtualGateway
 * for Scenario #11 (Trạm quan trắc môi trường).
 */
export function createEnvironmentModel(initial = {}) {
  const state = {
    pm25: initial.pm25 ?? 38.5,
    co2: initial.co2 ?? 520,
    tempC: initial.tempC ?? 27.8,
    humPct: initial.humPct ?? 64.0,
    diBits: initial.diBits ? [...initial.diBits] : [0, 0, 0, 0, 0, 0, 0, 0],
    doBits: initial.doBits ? [...initial.doBits] : [0, 0, 0, 0, 0, 0, 0, 0],
    pwmValues: initial.pwmValues ? [...initial.pwmValues] : [0, 0],
    lcdLines: initial.lcdLines ? [...initial.lcdLines] : ["Tram Quan Trac  ", "PM:38.5 CO2:520 "],
    dragging: false
  };

  function bitMask(bits) {
    return bits.reduce((mask, b, idx) => (b ? mask | (1 << idx) : mask), 0);
  }

  function snapshot(ts = Date.now()) {
    return {
      v: 1,
      ts,
      pm25: Math.round(state.pm25 * 10) / 10,
      co2: Math.round(state.co2),
      tempC: Math.round(state.tempC * 10) / 10,
      humPct: Math.round(state.humPct * 10) / 10,
      di: { mask: bitMask(state.diBits), bits: [...state.diBits] },
      do: { mask: bitMask(state.doBits), bits: [...state.doBits] },
      ai: [
        pm25ToVolts(state.pm25),
        co2ToVolts(state.co2),
        tempCToVolts(state.tempC),
        0
      ],
      pwm: [...state.pwmValues],
      bus: {
        onewire: {
          tempC: Math.round(state.tempC * 10) / 10,
          humPct: Math.round(state.humPct * 10) / 10
        },
        i2c: {
          "0x27": { lines: [...state.lcdLines] }
        }
      }
    };
  }

  function toTelemetryPayload(ts = Date.now()) {
    const snap = snapshot(ts);
    return {
      v: 1,
      ts: snap.ts,
      di: snap.di,
      do: snap.do,
      ai: snap.ai,
      pwm: snap.pwm,
      bus: snap.bus
    };
  }

  function setDiBit(index1Based, value) {
    if (index1Based >= 1 && index1Based <= 8) {
      state.diBits[index1Based - 1] = value ? 1 : 0;
    }
  }

  function setDoBit(index1Based, value) {
    if (index1Based >= 1 && index1Based <= 8) {
      state.doBits[index1Based - 1] = value ? 1 : 0;
    }
  }

  function getDoBit(index1Based) {
    if (index1Based >= 1 && index1Based <= 8) {
      return Boolean(state.doBits[index1Based - 1]);
    }
    return false;
  }

  function setPwm(index1Based, value) {
    if (index1Based >= 1 && index1Based <= 2) {
      state.pwmValues[index1Based - 1] = clamp(Number(value) || 0, 0, 100);
    }
  }

  function getPwm(index1Based) {
    if (index1Based >= 1 && index1Based <= 2) {
      return state.pwmValues[index1Based - 1];
    }
    return 0;
  }

  function setLcdLines(lines = []) {
    const l1 = String(lines[0] ?? state.lcdLines[0] ?? "").slice(0, 16).padEnd(16, " ");
    const l2 = String(lines[1] ?? state.lcdLines[1] ?? "").slice(0, 16).padEnd(16, " ");
    state.lcdLines = [l1, l2];
  }

  function inject(data = {}) {
    if (typeof data.pm25 === "number") {
      state.pm25 = clamp(data.pm25, 0, 500);
    } else if (typeof data.ai1Volts === "number") {
      state.pm25 = voltsToPm25(data.ai1Volts);
    } else if (data.ai?.["1"] !== undefined) {
      state.pm25 = voltsToPm25(Number(data.ai["1"]));
    }

    if (typeof data.co2 === "number") {
      state.co2 = clamp(data.co2, 400, 5000);
    } else if (typeof data.ai2Volts === "number") {
      state.co2 = voltsToCo2(data.ai2Volts);
    } else if (data.ai?.["2"] !== undefined) {
      state.co2 = voltsToCo2(Number(data.ai["2"]));
    }

    if (typeof data.temp === "number") {
      state.tempC = clamp(data.temp, 0, 50);
    } else if (data.bus?.onewire?.tempC !== undefined) {
      state.tempC = clamp(Number(data.bus.onewire.tempC), 0, 50);
    } else if (data.ai?.["3"] !== undefined) {
      state.tempC = voltsToTempC(Number(data.ai["3"]));
    }

    if (typeof data.humidity === "number") {
      state.humPct = clamp(data.humidity, 20, 100);
    } else if (data.bus?.onewire?.humPct !== undefined) {
      state.humPct = clamp(Number(data.bus.onewire.humPct), 20, 100);
    }

    if (typeof data.buttonPress === "boolean") {
      state.diBits[0] = data.buttonPress ? 1 : 0;
    } else if (data.di && typeof data.di === "object") {
      for (const [pin, val] of Object.entries(data.di)) {
        const idx = Number(pin) - 1;
        if (idx >= 0 && idx < 8) {
          state.diBits[idx] = val ? 1 : 0;
        }
      }
    }

    if (typeof data.dragging === "boolean") {
      state.dragging = data.dragging;
    }

    return snapshot();
  }

  function step({
    fanOn = Boolean(state.doBits[0]),
    dt = 1,
    ambientPm25 = 35,
    ambientCo2 = 480,
    ambientTempC = 27.0,
    kPm25 = 0.26,
    kCo2 = 0.26,
    kTemp = 0.22
  } = {}) {
    if (fanOn && !state.dragging) {
      const alphaPm = 1 - Math.exp(-kPm25 * dt);
      const alphaCo2 = 1 - Math.exp(-kCo2 * dt);
      const alphaTemp = 1 - Math.exp(-kTemp * dt);
      if (state.pm25 > ambientPm25) {
        state.pm25 = Math.max(ambientPm25, state.pm25 + (ambientPm25 - state.pm25) * alphaPm);
      }
      if (state.co2 > ambientCo2) {
        state.co2 = Math.max(ambientCo2, state.co2 + (ambientCo2 - state.co2) * alphaCo2);
      }
      if (state.tempC > ambientTempC) {
        state.tempC = Math.max(ambientTempC, state.tempC + (ambientTempC - state.tempC) * alphaTemp);
      }
    }
    return snapshot();
  }

  return {
    getState: () => snapshot(),
    toTelemetryPayload,
    setDiBit,
    setDoBit,
    getDoBit,
    setPwm,
    getPwm,
    setLcdLines,
    inject,
    step
  };
}
