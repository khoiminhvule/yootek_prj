import { computeAqi } from "../services/calibration.js";

/**
 * Pure declarative automation rule engine shared between the Node.js MQTT runtime
 * and the browser simulation / objective verification suite.
 */

function readSensorValue(sensorState, sensor, attr) {
  const dotted = `${sensor}.${attr}`;
  if (sensorState && dotted in sensorState) {
    return sensorState[dotted];
  }
  if (sensorState?.[sensor] && typeof sensorState[sensor] === "object" && attr in sensorState[sensor]) {
    return sensorState[sensor][attr];
  }
  return undefined;
}

function compareLeaf(leaf, actual, prevMatched, prevRaw) {
  const { cmp, value, hysteresis = 0 } = leaf;
  if (actual === undefined || actual === null) return false;

  switch (cmp) {
    case ">":
      return prevMatched ? actual >= value - hysteresis : actual > value;
    case ">=":
      return prevMatched ? actual >= value - hysteresis : actual >= value;
    case "<":
      return prevMatched ? actual <= value + hysteresis : actual < value;
    case "<=":
      return prevMatched ? actual <= value + hysteresis : actual <= value;
    case "==":
      return actual === value;
    case "!=":
      return actual !== value;
    case "edge_rise":
      return Boolean(actual) && !Boolean(prevRaw);
    case "edge_fall":
      return !Boolean(actual) && Boolean(prevRaw);
    default:
      return false;
  }
}

/**
 * Evaluates a nested boolean condition expression with per-leaf hysteresis & edge state.
 */
export function evaluateCondition(expr, sensorState, memory = {}, pathKey = "root") {
  if (!expr || typeof expr !== "object") return false;
  if (!memory.leafStates) memory.leafStates = {};
  if (!memory.prevRaw) memory.prevRaw = {};

  if ("op" in expr) {
    if (expr.op === "AND") {
      const items = expr.all ?? [];
      return items.length > 0 && items.every((child, idx) => evaluateCondition(child, sensorState, memory, `${pathKey}.and[${idx}]`));
    }
    if (expr.op === "OR") {
      const items = expr.any ?? [];
      return items.some((child, idx) => evaluateCondition(child, sensorState, memory, `${pathKey}.or[${idx}]`));
    }
    if (expr.op === "NOT") {
      const target = expr.not ?? expr.all?.[0];
      return !evaluateCondition(target, sensorState, memory, `${pathKey}.not`);
    }
    return false;
  }

  const actual = readSensorValue(sensorState, expr.sensor, expr.attr);
  const prevMatched = Boolean(memory.leafStates[pathKey]);
  const prevRaw = memory.prevRaw[pathKey];
  const matched = compareLeaf(expr, actual, prevMatched, prevRaw);

  memory.leafStates[pathKey] = matched;
  memory.prevRaw[pathKey] = actual;
  return matched;
}

function applyActionList(actions = [], actuatorState, flatActuatorState) {
  for (const action of actions) {
    if (action.actuator && action.attr !== undefined) {
      if (!actuatorState[action.actuator]) {
        actuatorState[action.actuator] = {};
      }
      actuatorState[action.actuator][action.attr] = action.set;
      flatActuatorState[`${action.actuator}.${action.attr}`] = action.set;
    } else if (Array.isArray(action.lcd)) {
      actuatorState.LCD_1602 = {
        ...(actuatorState.LCD_1602 ?? {}),
        line1: action.lcd[0] ?? "",
        line2: action.lcd[1] ?? ""
      };
      flatActuatorState["LCD_1602.line1"] = actuatorState.LCD_1602.line1;
      flatActuatorState["LCD_1602.line2"] = actuatorState.LCD_1602.line2;
    }
  }
}

/**
 * Evaluates a Scenario's declarative rules sorted by priority.
 */
export function evaluateScenarioRules(rulesConfig, sensorState, memory = {}, opts = {}) {
  const rules = [...(rulesConfig?.rules ?? [])].sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0));
  if (!memory.ruleOutcomes) memory.ruleOutcomes = {};
  if (!memory.pendingOutcome) memory.pendingOutcome = {};
  if (!memory.pendingSince) memory.pendingSince = {};

  const actuatorState = {};
  const flatActuatorState = {};
  const firedRules = [];
  const nowMs = opts.nowMs ?? Date.now();
  const respectDebounce = Boolean(opts.respectDebounce);

  for (const rule of rules) {
    const rawOutcome = evaluateCondition(rule.when, sensorState, memory, rule.id);
    const prevOutcome = memory.ruleOutcomes[rule.id];
    let effectiveOutcome = rawOutcome;

    if (respectDebounce && rule.debounceMs > 0 && prevOutcome !== undefined) {
      if (rawOutcome === prevOutcome) {
        delete memory.pendingOutcome[rule.id];
        delete memory.pendingSince[rule.id];
        effectiveOutcome = prevOutcome;
      } else {
        if (memory.pendingOutcome[rule.id] !== rawOutcome) {
          memory.pendingOutcome[rule.id] = rawOutcome;
          memory.pendingSince[rule.id] = nowMs;
        }
        const elapsed = nowMs - memory.pendingSince[rule.id];
        if (elapsed >= rule.debounceMs) {
          effectiveOutcome = rawOutcome;
          delete memory.pendingOutcome[rule.id];
          delete memory.pendingSince[rule.id];
        } else {
          effectiveOutcome = prevOutcome;
        }
      }
    }

    memory.ruleOutcomes[rule.id] = effectiveOutcome;

    if (effectiveOutcome) {
      applyActionList(rule.then, actuatorState, flatActuatorState);
      firedRules.push({ id: rule.id, branch: "then" });
    } else if (rule.else) {
      applyActionList(rule.else, actuatorState, flatActuatorState);
      firedRules.push({ id: rule.id, branch: "else" });
    }
  }

  return { actuatorState, flatActuatorState, firedRules, memory };
}

function fit16(str) {
  return String(str ?? "").slice(0, 16).padEnd(16, " ");
}

/**
 * Formats 2x16 character lines for Scenario #11 I2C LCD 1602 (0x27).
 */
export function formatScenario11LcdLines({
  lcdGreeting = "Tram Quan Trac",
  pm25 = 0,
  co2 = 400,
  temp = 25,
  humidity = 60,
  page = 0
} = {}) {
  const aqi = computeAqi(pm25, co2);
  if (page % 2 === 0) {
    const line1 = fit16(lcdGreeting || "Tram Quan Trac");
    const line2 = fit16(`PM:${Math.round(pm25)} CO2:${Math.round(co2)}`);
    return [line1, line2];
  }
  const line1 = fit16(`T:${temp.toFixed(1)}C H:${Math.round(humidity)}%`);
  const line2 = fit16(`AQI:${aqi.score} ${aqi.label}`);
  return [line1, line2];
}

/**
 * Verifies all Scenario #11 grading objectives against a rules configuration.
 */
export function verifyScenarioObjectives(objectives = [], rulesConfig, options = {}) {
  const sharedMemory = {};
  const results = [];

  for (const obj of objectives) {
    const check = obj.check ?? {};
    if (check.type === "lcd_updated") {
      const [l1, l2] = formatScenario11LcdLines({
        lcdGreeting: options.lcdGreeting ?? "Tram Quan Trac",
        pm25: 125,
        co2: 600,
        temp: 28,
        humidity: 64
      });
      const ok = l1.length === 16 && l2.length === 16 && l2.includes("PM:125");
      results.push({ id: obj.id, passed: ok, detail: { lines: [l1, l2] } });
      continue;
    }

    if (check.given && check.expect) {
      const { flatActuatorState } = evaluateScenarioRules(rulesConfig, check.given, sharedMemory);
      const mismatches = [];
      for (const [key, expectedVal] of Object.entries(check.expect)) {
        if (flatActuatorState[key] !== expectedVal) {
          mismatches.push({ key, expected: expectedVal, actual: flatActuatorState[key] });
        }
      }
      results.push({
        id: obj.id,
        passed: mismatches.length === 0,
        detail: mismatches.length === 0 ? flatActuatorState : { mismatches, actual: flatActuatorState }
      });
      continue;
    }

    results.push({ id: obj.id, passed: false, detail: "Unsupported objective check definition" });
  }

  const passedCount = results.filter((r) => r.passed).length;
  const score = objectives.length > 0 ? Math.round((passedCount / objectives.length) * 100) : 0;
  return {
    passed: objectives.length > 0 && passedCount === objectives.length,
    score,
    results
  };
}
