import {
  catalogApi,
  dioramasApi,
  escapeHtml,
  formatTimeAgo,
  showToast
} from "../api/client.js";
import {
  CONTROLLERS,
  DEFAULT_STARTER_BLOCKS,
  DEFAULT_STARTER_PYTHON,
  DEFAULT_WIRING,
  SCENARIO_11_SLUG,
  WIRING_SLOTS,
  aqiBadgeMeta,
  computeAqi,
  formatLcd1602Lines,
  validateWiring
} from "../data/scenario11.js";
import { icon } from "../icons.js";
import { sirenAudio } from "../audio/sirenAudio.js";
import { getTheme, onThemeChange } from "../theme.js";
import { StationScene3D } from "../scene/station3d.js";
import { F, FRAME_STRIDE } from "../sim/frameLayout.js";
import { LiveMqttRun, WorkerSimRun } from "../sim/simClient.js";
import { runStudentProgram } from "../sim/pythonEngine.js";
import { DEFAULT_THRESHOLDS, mountBlocklyEditor } from "./blocklyEditor.js";
import { OscilloscopePanel } from "./oscilloscope.js";

const LEFT_BOARD_PINS = [
  "AI1",
  "AI2",
  "AI3",
  "AI4",
  "DI1",
  "DI2",
  "DI3",
  "DI4",
  "ONEWIRE:GPIO4",
  "I2C:0x27",
  "I2C:0x3F"
];

const RIGHT_BOARD_PINS = ["DO1", "DO2", "DO3", "DO4", "DO5", "DO6", "DO7", "DO8"];

const EXCLUSIVE_PORT_REGEX = /^(AI|DI|DO|PWM)(\d+)$/;

const SLOT_SHORT_LABELS = {
  pm25: "PM2.5",
  co2: "CO₂",
  temp: "Nhiệt độ",
  humidity: "Độ ẩm",
  button: "Nút LCD",
  lcd: "LCD 1602",
  fan: "Quạt lọc",
  led: "Đèn AQI",
  buzzer: "Còi báo"
};

const SLOT_ICON_NAMES = {
  pm25: "wind",
  co2: "cloud",
  temp: "thermometer",
  humidity: "droplets",
  button: "circle-dot",
  lcd: "monitor",
  fan: "wind",
  led: "zap",
  buzzer: "bell"
};

const CHART_FILTERS = [
  { id: "all", label: "Tất cả", channels: ["ch1", "ch2", "ch3", "ch4"] },
  { id: "air", label: "PM2.5 & CO₂", channels: ["ch1", "ch2"] },
  { id: "env_io", label: "Nhiệt & Thiết bị", channels: ["ch3", "ch4"] }
];

const GRADE_CRITERIA_META = {
  o1: {
    title: "Tiêu chí 1: Đọc đủ 4 cảm biến & hiển thị màn hình LCD",
    passText: (r) =>
      `Chương trình đã đọc đủ PM2.5, CO₂, nhiệt độ, độ ẩm và cập nhật màn hình LCD (${r.detail?.lcdUpdates ?? 0} lần).`,
    failText: () =>
      "Chương trình chưa đọc đủ 4 cảm biến (PM2.5, CO₂, nhiệt độ, độ ẩm) hoặc chưa hiển thị lên màn hình LCD.",
    hint: "Gợi ý: Kiểm tra lệnh đọc doc_pm25(), doc_co2(), nhiet_do(), do_am() và gọi man_hinh(...) trong vòng lặp."
  },
  o2: {
    title: "Tiêu chí 2: Bật Quạt & Đèn ở mức Cảnh báo (PM2.5 > 100 hoặc CO₂ > 1000)",
    passText: () =>
      "Hệ thống đã kích hoạt đồng thời Quạt lọc và Đèn cảnh báo khi ô nhiễm ở mức cảnh báo mà chưa kêu Còi.",
    failText: () =>
      "Khi PM2.5 > 100 hoặc CO₂ > 1000 (dưới ngưỡng nguy hại), Quạt & Đèn chưa bật đồng thời hoặc Còi bị bật nhầm.",
    hint: "Gợi ý: Kiểm tra nhánh điều kiện PM2.5 > 100 hoặc CO₂ > 1000 phải bật Quạt và Đèn nhưng giữ Còi tắt (coi(False))."
  },
  o3: {
    title: "Tiêu chí 3: Bật Còi báo động ở mức Nguy hại (PM2.5 > 150 hoặc CO₂ > 1500)",
    passText: () =>
      "Còi báo động đã được kích hoạt kịp thời khi chỉ số bụi mịn PM2.5 > 150 hoặc khí CO₂ > 1500.",
    failText: () =>
      "Còi báo động chưa kích hoạt khi nồng độ ô nhiễm vượt ngưỡng nguy hại.",
    hint: "Gợi ý: Kiểm tra nhánh PM2.5 > 150 hoặc CO₂ > 1500 có gọi coi(True) và thử chạy với Kịch bản 60s."
  },
  o4: {
    title: "Tiêu chí 4: Tự động tắt Quạt, Đèn, Còi khi không khí sạch",
    passText: () =>
      "Sau giai đoạn ô nhiễm, khi không khí trở lại sạch, toàn bộ Quạt, Đèn và Còi đã tự động tắt.",
    failText: () =>
      "Khi không khí sạch trở lại (PM2.5 < 85, CO₂ < 900), thiết bị cảnh báo vẫn chưa tự tắt hết.",
    hint: "Gợi ý: Kiểm tra nhánh else đã tắt hết Quạt, Đèn, Còi (quat(False), den_canh_bao(False), coi(False)) khi chạy Kịch bản 60s."
  }
};

const SIM_PRESETS = {
  dusty: {
    label: "Nhiều bụi",
    icon: "wind",
    values: { pm25: 130, co2: 600, temp: 28, humidity: 62 }
  },
  crowded: {
    label: "Phòng đông người",
    icon: "cloud",
    values: { pm25: 45, co2: 1250, temp: 29.5, humidity: 68 }
  },
  severe: {
    label: "Ô nhiễm nghiêm trọng",
    icon: "alert-octagon",
    values: { pm25: 185, co2: 1700, temp: 33, humidity: 72 }
  },
  clean: {
    label: "Không khí tốt",
    icon: "leaf",
    values: { pm25: 35, co2: 500, temp: 27, humidity: 60 }
  }
};

const SIM_DISCLAIMER_TEXT =
  "Lưu ý: Các ngưỡng số (100/1.000 và 150/1.500) là ngưỡng thiết lập phục vụ thực hành mô phỏng, không phải tiêu chuẩn an toàn chung.";

const STUDENT_OBJECTIVES_META = [
  {
    title: "Nhiệm vụ 01 – Đọc và hiển thị thông tin môi trường",
    desc: "Đọc lượng bụi PM2.5, khí CO₂, nhiệt độ, độ ẩm và hiển thị lên LCD (AI1, AI2, AI3/OneWire, LCD I2C)."
  },
  {
    title: "Nhiệm vụ 02 – Tự động bật quạt và đèn cảnh báo",
    desc: "Khi PM2.5 > 100 µg/m³ hoặc CO₂ > 1.000 ppm, bật quạt (DO1) và đèn cảnh báo (DO2)."
  },
  {
    title: "Nhiệm vụ 03 – Phát còi khi môi trường ô nhiễm nghiêm trọng",
    desc: "Khi PM2.5 > 150 µg/m³ hoặc CO₂ > 1.500 ppm, bật còi cảnh báo (DO3)."
  },
  {
    title: "Nhiệm vụ 04 – Đưa trạm trở lại trạng thái an toàn",
    desc: "Khi PM2.5 < 85 µg/m³, CO₂ < 900 ppm và nhiệt độ < 30°C (đồng thời), tắt cả quạt, đèn và còi."
  }
];

function stripInlineComment(line) {
  let quote = null;
  let escaped = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === "\\" && quote) {
      escaped = true;
      continue;
    }
    if (quote) {
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === "#") {
      return line.slice(0, i).trim();
    }
  }
  return line.trim();
}

const PYTHON_LINE_EXPLAINERS = [
  {
    test: (code) => /\bwhile\s+get_time\s*\(\s*\)/.test(code),
    explain: (code) => {
      const m = /while\s+get_time\s*\(\s*\)\s*<\s*([0-9.]+)/.exec(code);
      return m
        ? `Vòng lặp kiểm tra liên tục theo thời gian: các lệnh thụt lề bên trong sẽ lặp lại cho tới khi đồng hồ mô phỏng đạt ${m[1]} giây.`
        : "Vòng lặp kiểm tra liên tục theo thời gian mô phỏng để cập nhật cảm biến và điều khiển thiết bị.";
    }
  },
  {
    test: (code) => /^while\b/.test(code),
    explain: () => "Vòng lặp điều kiện: lặp lại các lệnh thụt lề bên trong chừng nào điều kiện vẫn còn đúng."
  },
  {
    test: (code) => /\b(doc_pm25|get_pm25)\s*\(/.test(code),
    explain: () => "Đọc nồng độ bụi mịn PM2.5 (µg/m³) từ cảm biến ở cổng AI1 và lưu kết quả vào biến."
  },
  {
    test: (code) => /\b(doc_co2|get_co2)\s*\(/.test(code),
    explain: () => "Đọc nồng độ khí CO₂ (ppm) từ cảm biến ở cổng AI2 và lưu kết quả vào biến."
  },
  {
    test: (code) => /\b(nhiet_do|get_temp)\s*\(/.test(code),
    explain: () => "Đọc giá trị nhiệt độ (°C) từ cảm biến nhiệt độ – độ ẩm và lưu vào biến."
  },
  {
    test: (code) => /\b(do_am|get_humidity)\s*\(/.test(code),
    explain: () => "Đọc giá trị độ ẩm không khí (%) từ cảm biến nhiệt độ – độ ẩm và lưu vào biến."
  },
  {
    test: (code) => /\b(doc_di|read_di)\s*\(/.test(code),
    explain: () => "Kiểm tra nút nhấn trên mạch (cổng DI1): nếu nút đang được bấm thì thực hiện đổi trang hiển thị trên màn hình LCD."
  },
  {
    test: (code) => /\b(doc_ai|read_ai)\s*\(/.test(code),
    explain: () => "Đọc giá trị điện áp (0–3.3V) trực tiếp từ cổng tín hiệu tương tự AI trên mạch ESP32."
  },
  {
    test: (code) => /\b(tinh_aqi|calc_aqi)\s*\(/.test(code),
    explain: () => "Tính chỉ số AQI mô phỏng và mức chất lượng không khí từ hai số đo PM2.5 và CO₂."
  },
  {
    test: (code) => /\bget_config\s*\(/.test(code),
    explain: () => "Lấy câu lời chào LCD đã cài trực tiếp trong khối hiển thị LCD ở tab Lập trình để chuẩn bị đưa lên dòng 1 màn hình."
  },
  {
    test: (code) => /\b(quat|set_fan)\s*\(/.test(code),
    explain: (code) => {
      if (/\bTrue\b/.test(code)) return "Bật quạt thông gió ở cổng DO1 để lưu thông và làm sạch không khí.";
      if (/\bFalse\b/.test(code)) return "Tắt quạt thông gió ở cổng DO1 khi không khí đã trở lại mức an toàn.";
      return "Điều khiển bật hoặc tắt quạt thông gió ở cổng DO1.";
    }
  },
  {
    test: (code) => /\b(den_canh_bao|set_alert_led)\s*\(/.test(code),
    explain: (code) => {
      if (/\bTrue\b/.test(code)) return "Bật đèn cảnh báo ở cổng DO2 để báo hiệu không khí đang vượt ngưỡng.";
      if (/\bFalse\b/.test(code)) return "Tắt đèn cảnh báo ở cổng DO2 khi môi trường đã an toàn.";
      return "Điều khiển bật hoặc tắt đèn cảnh báo ở cổng DO2.";
    }
  },
  {
    test: (code) => /\b(coi|set_buzzer)\s*\(/.test(code),
    explain: (code) => {
      if (/\bTrue\b/.test(code)) return "Bật còi cảnh báo ở cổng DO3 để phát âm thanh báo động khi ô nhiễm nghiêm trọng.";
      if (/\bFalse\b/.test(code)) return "Tắt còi cảnh báo ở cổng DO3 khi mức ô nhiễm đã giảm xuống.";
      return "Điều khiển bật hoặc tắt còi cảnh báo ở cổng DO3.";
    }
  },
  {
    test: (code) => /\b(bat_do|write_do)\s*\(/.test(code),
    explain: () => "Gửi tín hiệu bật hoặc tắt trực tiếp tới cổng ra DO trên mạch điều khiển ESP32."
  },
  {
    test: (code) => /\b(man_hinh|lcd_print)\s*\(/.test(code),
    explain: () => "Cập nhật nội dung hiển thị lên 2 dòng của màn hình LCD 1602 (mỗi dòng tối đa 16 ký tự)."
  },
  {
    test: (code) => /\b(cho|sleep|wait)\s*\(/.test(code),
    explain: (code) => {
      const m = /(?:cho|sleep|wait)\s*\(\s*([0-9.]+)\s*\)/.exec(code);
      return m
        ? `Tạm dừng ${m[1]} giây trước khi quay lại đọc cảm biến ở lượt tiếp theo.`
        : "Tạm dừng một khoảng thời gian ngắn trước khi lặp lại chu kỳ đo mới.";
    }
  },
  {
    test: (code) => /\bprint\s*\(/.test(code),
    explain: () => "In các giá trị đo được ra bảng theo dõi ở tab Đồ thị để bạn kiểm tra hoạt động của chương trình."
  },
  {
    test: (code) => /^(if|elif)\b/.test(code),
    explain: (code) => {
      if (/\bpage\s*==/.test(code)) {
        return "Câu lệnh điều kiện “nếu… thì…”: kiểm tra xem màn hình LCD đang ở trang 0 hay trang 1 để hiển thị nội dung phù hợp.";
      }
      if (/[<>]=?|==|!=/.test(code)) {
        return "Câu lệnh điều kiện “nếu… thì…”: kiểm tra xem chỉ số môi trường có vượt ngưỡng đặt ra không; nếu đúng thì chạy các lệnh thụt lề bên dưới.";
      }
      return "Câu lệnh điều kiện “nếu… thì…”: chỉ chạy các lệnh thụt lề bên dưới khi điều kiện đúng.";
    }
  },
  {
    test: (code) => /^else\s*:/.test(code),
    explain: () => "Trường hợp ngược lại: khi điều kiện ở lệnh “if” phía trên không đúng, chương trình sẽ chạy các lệnh ở nhánh này."
  },
  {
    test: (code) => /^page\s*=/.test(code),
    explain: () => "Đặt hoặc đảo trạng thái trang hiển thị LCD (trang 0 hiện lời chào & bụi/CO₂, trang 1 hiện nhiệt độ/độ ẩm & AQI)."
  },
  {
    test: (code) => code === "pass",
    explain: () => "Lệnh giữ chỗ (không làm gì) khi nhánh điều kiện hiện tại chưa bật thiết bị nào."
  },
  {
    test: (code) => /^for\b/.test(code),
    explain: () => "Vòng lặp lặp lại các lệnh bên trong theo số lần hoặc danh sách đã chọn."
  },
  {
    test: (code) => /^def\b/.test(code),
    explain: () => "Định nghĩa một hàm riêng để gom các bước xử lý và dùng lại nhiều lần."
  },
  {
    test: (code) => /^[A-Za-z_]\w*\s*=/.test(code),
    explain: () => "Gán giá trị mới cho một biến để ghi nhớ và sử dụng ở các dòng lệnh tiếp theo."
  }
];

function explainPythonLine(rawLine) {
  const trimmed = String(rawLine ?? "").trim();
  if (!trimmed) {
    return "Dòng trống giúp chia tách các đoạn lệnh cho dễ đọc. Hãy nhấn vào một dòng có câu lệnh để xem giải thích chi tiết.";
  }
  if (trimmed.startsWith("#")) {
    return "Đây là dòng ghi chú giải thích cho người đọc (bắt đầu bằng dấu #), máy tính sẽ bỏ qua khi chạy chương trình.";
  }
  const code = stripInlineComment(trimmed);
  for (const rule of PYTHON_LINE_EXPLAINERS) {
    if (rule.test(code)) return rule.explain(code);
  }
  return "Thực thi câu lệnh Python này trong chương trình điều khiển trạm quan trắc.";
}

function getTextareaCursorLine(textarea) {
  const text = String(textarea?.value || "");
  const pos = Number.isFinite(textarea?.selectionStart) ? textarea.selectionStart : 0;
  const lineIdx = text.slice(0, pos).split("\n").length - 1;
  const lines = text.split("\n");
  return {
    lineNumber: lineIdx + 1,
    lineText: lines[lineIdx] ?? ""
  };
}

function extractThresholdsFromPython(source = "", fallback = DEFAULT_THRESHOLDS) {
  const next = { ...fallback };
  const pmMatches = [...String(source).matchAll(/\bpm25\s*>\s*([0-9]+(?:\.[0-9]+)?)/g)].map((m) => Number(m[1]));
  const co2Matches = [...String(source).matchAll(/\bco2\s*>\s*([0-9]+(?:\.[0-9]+)?)/g)].map((m) => Number(m[1]));
  const tempMatches = [...String(source).matchAll(/\bt\s*>\s*([0-9]+(?:\.[0-9]+)?)/g)].map((m) => Number(m[1]));
  if (pmMatches.length >= 1 && Number.isFinite(pmMatches[0])) next.pm25Warn = pmMatches[0];
  if (pmMatches.length >= 2 && Number.isFinite(pmMatches[1])) next.pm25Danger = pmMatches[1];
  if (co2Matches.length >= 1 && Number.isFinite(co2Matches[0])) next.co2Warn = co2Matches[0];
  if (co2Matches.length >= 2 && Number.isFinite(co2Matches[1])) next.co2Danger = co2Matches[1];
  if (tempMatches.length >= 1 && Number.isFinite(tempMatches[0])) next.tempFan = tempMatches[0];
  return next;
}

export function renderSimulationStudio(container) {
  const urlParams = new URLSearchParams(window.location.search);
  let targetDioramaId = urlParams.get("dioramaId") || "";

  let scenario = null;
  let dioramas = [];
  let runsHistory = [];
  let scene3d = null;
  let blocklyHandle = null;
  let resizeObserver = null;
  let activeTab = "code"; // "wiring" | "code" | "charts" | "grading"
  let editorSubMode = "blockly"; // "blockly" | "python"
  let execMode = "worker"; // "worker" | "live"
  let runStatus = "idle"; // "idle" | "running" | "paused" | "error"
  let running = false;
  let paused = false;
  let speed = 1;
  let lastRenderedObjMask = -1;
  let rightExpanded = false;
  let mobileSheetOpen = false;
  let activePreset = "";
  let activeWireSlot = WIRING_SLOTS[0].key;
  let chartFilter = "all";
  let draggedSlotKey = null;
  let hotReloadTimer = null;
  let idleLcdPage = 0;

  // Docked Console drawer state (shared across Khối & Python)
  let consoleOpen = false;
  let consoleEntries = []; // { id, t, kind: "print"|"device"|"system"|"warn"|"error", text, lineNo, blockId }
  let consoleUnread = 0;
  let nextConsoleId = 1;
  let activePythonLine = null;
  let errorPythonLine = null;

  // Controlled slider drag, 20Hz throttle & smooth 0.5s preset animation
  let draggingSensorKey = null;
  const dragHoldUntil = { pm25: 0, co2: 0, temp: 0, humidity: 0 };
  const decreasing = { pm25: false, co2: false, temp: false, humidity: false };
  let lastSliderDomSyncMs = 0;
  let presetAnimRaf = null;
  let presetAnimResolve = null;

  const DEFAULT_ENV_SENSORS = {
    pm25: 38.5,
    co2: 520,
    temp: 27.8,
    humidity: 64
  };

  let onboardDismissed = false;
  try {
    onboardDismissed = window.localStorage.getItem("stem_sim_onboard_dismissed") === "1";
  } catch {
    onboardDismissed = false;
  }

  const SENSOR_BOUNDS = {
    pm25: [0, 500],
    co2: [400, 5000],
    temp: [0, 50],
    humidity: [20, 100]
  };

  let preloadedScenario = null;
  const unifiedSensors = { ...DEFAULT_ENV_SENSORS };
  try {
    const qs = new URLSearchParams(window.location.search);
    const hasSensorParam = ["pm25", "co2", "temp", "humidity"].some((k) => qs.has(k));
    if (hasSensorParam) {
      for (const key of ["pm25", "co2", "temp", "humidity"]) {
        if (!qs.has(key)) continue;
        const parsed = Number(qs.get(key));
        if (Number.isFinite(parsed)) {
          const [minV, maxV] = SENSOR_BOUNDS[key];
          const clamped = Math.max(minV, Math.min(maxV, parsed));
          unifiedSensors[key] = key === "pm25" || key === "temp" ? Math.round(clamped * 10) / 10 : Math.round(clamped);
        }
      }
      preloadedScenario = {
        key: qs.get("scenario") || "custom",
        title: qs.get("title") || "Tình huống thực tế"
      };
    }
  } catch {
    // ignore malformed URL params
  }

  const initialAqi = computeAqi(unifiedSensors.pm25, unifiedSensors.co2).score;
  const initialLcdLines = formatLcd1602Lines({
    lcdGreeting: DEFAULT_THRESHOLDS.lcdLine1,
    pm25: unifiedSensors.pm25,
    co2: unifiedSensors.co2
  });

  const state = {
    controllerId: CONTROLLERS[0].id,
    wiring: { ...DEFAULT_WIRING },
    lcdGreeting: DEFAULT_THRESHOLDS.lcdLine1,
    thresholds: { ...DEFAULT_THRESHOLDS },
    thresholdErrors: [],
    blocklyState: null,
    envMode: "manual",
    sensors: unifiedSensors,
    manualSensors: unifiedSensors,
    blocks: { ...DEFAULT_STARTER_BLOCKS },
    blocklyState: { blocks: { languageVersion: 0, blocks: [] } },
    pythonCode: "",
    executablePython: "",
    pythonDetached: false,
    objectivesMask: 0,
    latestSummary: null,
    serialLines: [],
    latestFrame: {
      t: 0,
      pm25: unifiedSensors.pm25,
      co2: unifiedSensors.co2,
      temp: unifiedSensors.temp,
      humidity: unifiedSensors.humidity,
      aqi: initialAqi,
      fanOn: false,
      ledOn: false,
      buzzerOn: false,
      diMask: 0,
      doMask: 0,
      aiVolts: [0.25, 0.09, 1.83],
      lcdLines: initialLcdLines
    }
  };

  const oscilloscope = new OscilloscopePanel();
  oscilloscope.setThresholds(state.thresholds);

  function setRunStatus(nextStatus) {
    runStatus = nextStatus;
    running = nextStatus === "running" || nextStatus === "paused";
    paused = nextStatus === "paused";
  }

  const workerRunner = new WorkerSimRun({
    onFrames: handleRunnerFrames,
    onSerial: handleRunnerSerial,
    onEvent: (ev) => {
      if (!ev) return;
      appendConsoleEntry({
        t: ev.t ?? state.latestFrame.t ?? 0,
        kind: ev.kind || "device",
        text: ev.text || ""
      });
    },
    onLine: (lineNo) => {
      if (!running || editorSubMode !== "python") return;
      activePythonLine = Number(lineNo) || null;
      syncPythonGutterHighlights();
      if (activePythonLine) {
        updatePythonCodeExplainerForLine(activePythonLine);
      }
    },
    onTrace: (blockId) => {
      if (running && editorSubMode === "blockly") {
        blocklyHandle?.highlightBlock(blockId);
      }
    },
    onDone: handleRunnerDone,
    onError: (msg, meta = {}) => {
      setRunStatus("error");
      sirenAudio.setBuzzerActive(false);
      blocklyHandle?.clearHighlights();
      clearActuatorsForStop();
      activePythonLine = null;
      errorPythonLine = Number.isInteger(meta?.lineNo) && meta.lineNo > 0 ? meta.lineNo : null;
      syncPythonGutterHighlights();
      appendConsoleEntry({
        t: state.latestFrame.t ?? 0,
        kind: "error",
        text: msg || "Có lỗi khi chạy chương trình.",
        lineNo: errorPythonLine,
        blockId: meta?.blockId || null
      });
      updatePlaybackControls();
      updateObjectivesSidebar();
      updateTabIndicators();
      showToast(msg || "Có lỗi nhỏ khi chạy chương trình.", "error");
    }
  });

  let liveRunner = null;

  function clearActuatorsForStop() {
    for (const k of ["pm25", "co2", "temp"]) {
      decreasing[k] = false;
      const badge = container.querySelector(`[data-sim-scrub="${k}"]`);
      if (badge) badge.hidden = true;
    }
    state.latestFrame = {
      ...state.latestFrame,
      fanOn: false,
      ledOn: false,
      buzzerOn: false,
      doMask: 0
    };
    scene3d?.updateState({
      fanOn: false,
      ledOn: false,
      buzzerOn: false,
      doMask: 0
    });
    updateHudAndLcd();
  }

  function applyFrameToUi(frame, lcdLines, { forceSliderSync = false } = {}) {
    const prevPm = state.sensors.pm25;
    const prevCo2 = state.sensors.co2;
    const prevTemp = state.sensors.temp;
    const fanOn = frame[F.FAN_SPEED] > 0.5;
    const ledOn = frame[F.LED_ON] > 0.5;
    const buzzerOn = frame[F.BUZZER_ON] > 0.5;

    const nowMs = Date.now();
    const shouldSyncSliders = forceSliderSync || !running || nowMs - lastSliderDomSyncMs >= 50;
    if (shouldSyncSliders) {
      lastSliderDomSyncMs = nowMs;
    }

    const updateFromFrame = (key, rawVal, prevVal) => {
      if (draggingSensorKey === key || nowMs < dragHoldUntil[key]) return;
      const nextVal = key === "pm25" || key === "temp" ? Math.round(rawVal * 10) / 10 : Math.round(rawVal);
      if (key in decreasing) {
        if (!fanOn) decreasing[key] = false;
        else if (rawVal < prevVal - 0.08) decreasing[key] = true;
        else if (rawVal > prevVal + 0.08) decreasing[key] = false;
      }
      state.sensors[key] = nextVal;
      if (shouldSyncSliders) {
        syncSensorInputs(key, nextVal);
      }
    };

    updateFromFrame("pm25", frame[F.PM25], prevPm);
    updateFromFrame("co2", frame[F.CO2], prevCo2);
    updateFromFrame("temp", frame[F.TEMP_C], prevTemp);
    updateFromFrame("humidity", frame[F.HUM_PCT], state.sensors.humidity);

    if (!fanOn) {
      decreasing.pm25 = false;
      decreasing.co2 = false;
      decreasing.temp = false;
    }

    if (shouldSyncSliders) {
      for (const k of ["pm25", "co2", "temp"]) {
        const badge = container.querySelector(`[data-sim-scrub="${k}"]`);
        if (badge) {
          badge.hidden = !(fanOn && decreasing[k] && draggingSensorKey !== k);
        }
      }
    }

    state.latestFrame = {
      t: frame[F.T],
      pm25: frame[F.PM25],
      co2: frame[F.CO2],
      temp: frame[F.TEMP_C],
      humidity: frame[F.HUM_PCT],
      aqi: frame[F.AQI],
      fanOn,
      ledOn,
      buzzerOn,
      diMask: frame[F.DI_MASK],
      doMask: frame[F.DO_MASK],
      aiVolts: [frame[F.AI1_V], frame[F.AI2_V], frame[F.AI3_V]],
      lcdLines: lcdLines || state.latestFrame.lcdLines
    };
    const nextMask = frame[F.OBJECTIVES_MASK] | state.objectivesMask;
    const maskChanged = nextMask !== lastRenderedObjMask;
    state.objectivesMask = nextMask;

    scene3d?.updateState({
      pm25: state.latestFrame.pm25,
      co2: state.latestFrame.co2,
      temp: state.latestFrame.temp,
      humidity: state.latestFrame.humidity,
      aqi: state.latestFrame.aqi,
      fanOn: state.latestFrame.fanOn,
      ledOn: state.latestFrame.ledOn,
      buzzerOn: state.latestFrame.buzzerOn,
      diMask: state.latestFrame.diMask,
      doMask: state.latestFrame.doMask,
      aiVolts: state.latestFrame.aiVolts,
      lcdLines: state.latestFrame.lcdLines
    });

    sirenAudio.setBuzzerActive(state.latestFrame.buzzerOn);
    updateHudAndLcd();
    if (maskChanged) {
      lastRenderedObjMask = nextMask;
      updateObjectivesSidebar();
    }
  }

  function handleRunnerFrames(flatView, count, lcdLines) {
    if (count <= 0) return;
    const lastOffset = (count - 1) * FRAME_STRIDE;
    const lastFrame = flatView.subarray(lastOffset, lastOffset + FRAME_STRIDE);
    applyFrameToUi(lastFrame, lcdLines);
    oscilloscope.pushFrames(flatView, count);
    if (activeTab === "charts" && oscilloscope.hasWaveformData()) {
      const emptyBanner = document.getElementById("scope-empty-banner");
      if (emptyBanner) emptyBanner.style.display = "none";
    }
    if (running && editorSubMode === "blockly") {
      blocklyHandle?.highlightFrame(state.latestFrame);
    }
    updateScrubberRange();
  }

  function handleRunnerSerial(t, text) {
    const line = `[${Number(t).toFixed(1).padStart(5, " ")}s] ${text}`;
    state.serialLines.push(line);
    if (state.serialLines.length > 250) state.serialLines.shift();
    const consoleEl = document.getElementById("studio-serial");
    if (consoleEl) {
      consoleEl.textContent = state.serialLines.join("\n");
      consoleEl.scrollTop = consoleEl.scrollHeight;
    }
    appendConsoleEntry({ t, kind: "print", text });
  }

  async function handleRunnerDone(summary) {
    setRunStatus("idle");
    sirenAudio.setBuzzerActive(false);
    blocklyHandle?.clearHighlights();
    activePythonLine = null;
    syncPythonGutterHighlights();
    for (const [k, v] of Object.entries(state.sensors)) {
      syncSensorInputs(k, v);
    }
    for (const k of ["pm25", "co2", "temp"]) {
      decreasing[k] = false;
      const badge = container.querySelector(`[data-sim-scrub="${k}"]`);
      if (badge) badge.hidden = true;
    }
    state.latestSummary = summary;
    for (let i = 0; i < (summary?.results?.length || 0); i++) {
      if (summary.results[i].passed) state.objectivesMask |= 1 << i;
    }
    lastRenderedObjMask = state.objectivesMask;
    appendConsoleEntry({
      t: summary?.kpis?.durationS ?? state.latestFrame.t ?? 0,
      kind: "system",
      text: "Chương trình đã hoàn tất."
    });
    updatePlaybackControls();
    updateObjectivesSidebar();
    updateTabIndicators();
    if (activeTab === "grading") renderRightTabBody();

    if (state.envMode === "auto" && scenario?.id && summary) {
      try {
        await catalogApi.createRun(scenario.id, {
          dioramaId: targetDioramaId || null,
          source: execMode === "live" ? "LIVE" : "SIMULATION",
          passed: summary.passed,
          score: summary.score,
          result: { objectives: summary.results, kpis: summary.kpis }
        });
        const runsRes = await catalogApi.listRuns(scenario.id);
        runsHistory = runsRes.data || [];
        if (activeTab === "grading") renderRightTabBody();
      } catch {
        // non-fatal if offline
      }
    }

    if (state.envMode === "auto") {
      showToast(
        summary?.passed
          ? `Hoàn thành xuất sắc! Điểm: ${summary.score}/100 (4/4 mục tiêu đạt)`
          : `Kết thúc mô phỏng — Điểm: ${summary?.score ?? 0}/100`,
        summary?.passed ? "success" : "warn"
      );
    } else {
      showToast("Đã hoàn tất lượt chạy mô phỏng theo thông số cảm biến tự chọn.", "info");
    }
  }

  function updateTabIndicators() {
    const wiringValid = validateWiring(state.wiring).valid;
    const hasRan = Boolean(state.latestSummary || workerRunner.frames.length > 0);
    const allPassed = Boolean(state.latestSummary?.passed);
    const codeDone =
      Boolean(state.pythonCode?.trim()) &&
      (state.thresholdErrors?.length || 0) === 0 &&
      (hasRan || running || activeTab === "charts" || activeTab === "grading");

    const doneMap = {
      wiring: wiringValid,
      code: codeDone,
      charts: hasRan && !running,
      criteria: allPassed,
      grading: allPassed
    };

    for (const btn of container.querySelectorAll("#studio-tabs .tab-btn")) {
      const tab = btn.dataset.tab;
      const isDone = Boolean(doneMap[tab]);
      const isActive = tab === activeTab;
      btn.classList.toggle("active", isActive);
      btn.classList.toggle("is-done", isDone);
      btn.setAttribute("aria-selected", isActive ? "true" : "false");
      const checkEl = btn.querySelector(".tab-check");
      if (checkEl) {
        checkEl.hidden = !isDone;
      }
    }
  }

  const DRAWER_TAB_META = {
    wiring: { icon: "plug", title: "Đấu nối phần cứng" },
    code: { icon: "code", title: "Lập trình" },
    charts: { icon: "activity", title: "Đồ thị cảm biến" },
    criteria: { icon: "clipboard-check", title: "Tiêu chí chấm điểm" },
    grading: { icon: "award", title: "Kết quả đánh giá" }
  };
  let drawerOpen = true;

  function updatePanelPresentation() {
    const layoutEl = container.querySelector(".sim-cockpit-layout");
    if (layoutEl) {
      layoutEl.classList.toggle("is-drawer-closed", !drawerOpen);
    }

    const rightPanel = document.getElementById("studio-panel-right");
    if (rightPanel) {
      rightPanel.classList.toggle("mobile-open", mobileSheetOpen);
      rightPanel.dataset.activeTab = activeTab;
    }

    const drawerTitleEl = document.getElementById("sim-drawer-title");
    if (drawerTitleEl) {
      const meta = DRAWER_TAB_META[activeTab] || DRAWER_TAB_META.code;
      drawerTitleEl.innerHTML = `${icon(meta.icon, { size: 16 })} <span>${meta.title}</span>`;
    }

    const expandBtn = document.getElementById("sim-stage-expand-btn");
    if (expandBtn) {
      expandBtn.setAttribute("aria-pressed", drawerOpen ? "false" : "true");
      expandBtn.setAttribute("title", drawerOpen ? "Mở rộng màn hình 3D" : "Hiện lại bảng lập trình");
      expandBtn.innerHTML = icon(drawerOpen ? "maximize" : "minimize", { size: 15 });
    }

    const mobileCloseBtn = container.querySelector("[data-action='close-mobile-sheet']");
    if (mobileCloseBtn) {
      mobileCloseBtn.style.display = mobileSheetOpen ? "inline-flex" : "none";
    }

    const mobileBtn = container.querySelector("[data-action='toggle-mobile-sheet']");
    if (mobileBtn) {
      mobileBtn.innerHTML = mobileSheetOpen
        ? `${icon("x", { size: 16 })} <span>Đóng bảng lập trình</span>`
        : `${icon("code", { size: 16 })} <span>Mở bảng Đấu nối &amp; Lập trình</span>`;
      mobileBtn.setAttribute("aria-expanded", mobileSheetOpen ? "true" : "false");
    }

    requestAnimationFrame(() => {
      if (activeTab === "charts") oscilloscope.draw();
      if (activeTab === "code") blocklyHandle?.resize();
    });
  }

  function renderShell() {
    const audioSt = sirenAudio.getState();

    // Mount transport controls & clock into the 44px YooLab topbar slots
    const topbarTransport = document.getElementById("sim-topbar-transport");
    if (topbarTransport) {
      topbarTransport.innerHTML = `
        <div class="sim-transport-group" id="studio-playback">
          <button
            class="btn sim-btn-run ${running ? "btn-danger-solid" : "btn-teal-primary"}"
            type="button"
            data-action="toggle-run"
            data-testid="run-sim-btn"
            data-running="${running ? "true" : "false"}"
          >
            ${running ? `${icon("square", { size: 14 })} <span>Dừng</span>` : `${icon("play", { size: 14 })} <span>Chạy</span>`}
          </button>
          <button
            class="btn sim-btn-compact"
            type="button"
            data-action="toggle-pause"
            data-testid="pause-sim-btn"
            style="${running && execMode === "worker" && Number(speed) > 0 ? "" : "display:none"}"
          >
            ${paused ? `${icon("play", { size: 13 })} <span>Tiếp tục</span>` : `<span>Tạm dừng</span>`}
          </button>
          <select class="select sim-speed-select" id="studio-speed" title="Tốc độ mô phỏng" aria-label="Tốc độ mô phỏng">
            <option value="0.5">0.5×</option>
            <option value="1" selected>1×</option>
            <option value="2">2×</option>
            <option value="5">5×</option>
            <option value="0">Tức thì</option>
          </select>
          <span class="sim-topbar-sep" aria-hidden="true"></span>
          <button class="btn sim-btn-compact" type="button" data-action="pulse-di1" title="Bấm nút DI1 đổi trang hiển thị màn hình LCD 1602">
            ${icon("circle-dot", { size: 14 })} <span>Đổi trang LCD</span>
          </button>
          <div class="siren-audio-control sim-topbar-audio">
            <button
              class="btn btn-sm"
              type="button"
              data-action="toggle-audio"
              id="btn-audio-toggle"
              aria-label="${audioSt.muted ? "Bật âm thanh còi báo động" : "Tắt âm thanh còi báo động"}"
              aria-pressed="${!audioSt.muted}"
            >
              ${icon(audioSt.muted ? "volume-x" : "volume-2", { size: 14 })} <span>${audioSt.muted ? "Còi: Tắt" : "Còi: Bật"}</span>
            </button>
            <input
              type="range"
              min="0"
              max="100"
              step="5"
              value="${audioSt.volumePct}"
              id="studio-audio-volume"
              data-testid="siren-volume-slider"
              aria-label="Âm lượng còi báo động"
              title="Âm lượng còi báo động"
              class="siren-volume-range"
            />
          </div>
        </div>
      `;
    }

    const topbarClock = document.getElementById("sim-topbar-clock");
    if (topbarClock) {
      topbarClock.innerHTML = `
        <span class="sim-clock-pill" title="Đồng hồ thời gian mô phỏng">
          ${icon("clock", { size: 13 })}
          <span class="hud-val" id="hud-t">0.0 s</span>
        </span>
      `;
    }

    container.innerHTML = `
      <div class="studio-layout-2col sim-cockpit-layout${drawerOpen ? "" : " is-drawer-closed"}">
        <!-- ZONE 1: Left Vertical Icon Rail (76px, stem-agri.yoobook.vn style) -->
        <nav class="sim-icon-rail" aria-label="Thanh công cụ phòng thí nghiệm">
          <div class="sim-rail-tabs" id="studio-tabs" role="tablist" aria-label="Bảng thực hành Trạm Quan Trắc STEM">
            <div class="sim-rail-group-label">THIẾT LẬP</div>
            <button class="tab-btn sim-rail-btn" type="button" role="tab" data-tab="wiring" aria-selected="false" title="Đấu nối phần cứng">
              <span class="sim-rail-icon">${icon("plug", { size: 18 })}</span>
              <span class="sim-rail-text">Đấu nối</span>
              <span class="tab-check" aria-hidden="true" hidden>✓</span>
            </button>
            <button class="tab-btn sim-rail-btn active" type="button" role="tab" data-tab="code" aria-selected="true" title="Lập trình khối & Python">
              <span class="sim-rail-icon">${icon("code", { size: 18 })}</span>
              <span class="sim-rail-text">Lập trình</span>
              <span class="tab-check" aria-hidden="true" hidden>✓</span>
            </button>

            <div class="sim-rail-group-label">QUAN SÁT</div>
            <button class="tab-btn sim-rail-btn" type="button" role="tab" data-tab="charts" aria-selected="false" title="Đồ thị cảm biến 4 kênh">
              <span class="sim-rail-icon">${icon("activity", { size: 18 })}</span>
              <span class="sim-rail-text">Đồ thị</span>
              <span class="tab-check" aria-hidden="true" hidden>✓</span>
            </button>
            <button class="tab-btn sim-rail-btn" type="button" role="tab" data-tab="criteria" aria-selected="false" title="4 tiêu chí chấm điểm thực hành">
              <span class="sim-rail-icon">${icon("clipboard-check", { size: 18 })}</span>
              <span class="sim-rail-text">Tiêu chí</span>
              <span class="tab-check" aria-hidden="true" hidden>✓</span>
            </button>
            <button class="tab-btn sim-rail-btn" type="button" role="tab" data-tab="grading" aria-selected="false" title="Kết quả chấm điểm 4 nhiệm vụ">
              <span class="sim-rail-icon">${icon("award", { size: 18 })}</span>
              <span class="sim-rail-text">Kết quả</span>
              <span class="tab-check" aria-hidden="true" hidden>✓</span>
            </button>
          </div>

          <div class="sim-rail-footer">
            <div class="sim-rail-group-label">HỌC TẬP</div>
            <a class="sim-rail-btn" href="/learning-topics" data-link data-testid="goto-topics-btn" title="Mở thư viện Kiến thức STEM">
              <span class="sim-rail-icon">${icon("book", { size: 18 })}</span>
              <span class="sim-rail-text">Kiến thức</span>
            </a>
            <a class="sim-rail-btn" href="/dioramas" data-link title="Quay lại danh sách Trạm 3D">
              <span class="sim-rail-icon">${icon("home", { size: 18 })}</span>
              <span class="sim-rail-text">Trạm 3D</span>
            </a>
          </div>
        </nav>

        <!-- ZONE 2: Context-Adaptive Collapsible Drawer (Blockly / Charts / Wiring / Grading) -->
        <aside class="studio-panel-right sim-drawer" id="studio-panel-right" data-active-tab="code">
          <div class="sim-drawer-head" id="studio-nav-row">
            <div class="sim-drawer-title" id="sim-drawer-title">
              ${icon("code", { size: 16 })} <span>Lập trình</span>
            </div>
            <div class="studio-nav-actions">
              <button
                type="button"
                class="sim-drawer-close"
                data-action="toggle-drawer"
                aria-label="Đóng bảng"
                title="Đóng bảng để xem toàn màn hình 3D"
              >
                ${icon("x", { size: 16 })}
              </button>
              <button
                type="button"
                class="btn btn-sm studio-mobile-close"
                data-action="close-mobile-sheet"
                aria-label="Đóng bảng lập trình"
                style="display:none"
              >
                ${icon("x", { size: 15 })}
              </button>
            </div>
          </div>
          <div id="studio-tab-body"></div>
        </aside>

        <!-- ZONE 3: Right Full-Height 3D Viewport + Compact Env Dock -->
        <section class="studio-panel-left sim-stage-column">
          <div class="viewport-box studio-viewport sim-stage-box" id="studio-3d-stage">
            <!-- Top-Right Fullscreen Expand Control -->
            <div class="sim-stage-top-right">
              <button
                type="button"
                class="sim-stage-expand-btn"
                id="sim-stage-expand-btn"
                data-action="toggle-drawer"
                aria-label="Mở rộng màn hình 3D"
                aria-pressed="false"
                title="Mở rộng màn hình 3D"
              >
                ${icon("maximize", { size: 15 })}
              </button>
            </div>

            <!-- Bottom Floating Scrubber inside 3D stage -->
            <div class="sim-stage-scrubber" id="studio-scrubber-wrap" style="display:none">
              <span class="studio-scrubber-title">Tiến trình:</span>
              <input type="range" id="studio-scrubber" min="0" max="0" value="0" style="flex:1" disabled aria-label="Thanh tua lại mô phỏng" />
              <span class="mono" id="studio-scrubber-label" style="font-size:0.74rem">0 / 0</span>
            </div>
          </div>

          <!-- Compact Environment Dock directly below 3D stage -->
          <div class="sim-env-dock">
            <div class="sim-env-dock-head">
              <div class="sim-env-dock-title">
                ${icon("wind", { size: 15 })}
                <span>Môi trường</span>
              </div>
              <div class="env-presets row-wrap" role="group" aria-label="Chọn nhanh tình huống môi trường">
                ${Object.entries(SIM_PRESETS)
                  .map(
                    ([key, p]) => `
                  <button
                    class="btn btn-sm${activePreset === key ? " btn-primary" : ""}"
                    type="button"
                    data-sim-preset="${key}"
                    aria-pressed="${activePreset === key ? "true" : "false"}"
                  >
                    ${icon(p.icon, { size: 13 })} <span>${escapeHtml(p.label)}</span>
                  </button>`
                  )
                  .join("")}
              </div>
              <button
                class="btn btn-sm sim-env-reset"
                type="button"
                data-action="reset-env"
                data-testid="reset-env-btn"
                title="Đưa các thông số môi trường về mặc định an toàn"
              >
                ${icon("refresh", { size: 13 })} <span>Đặt lại</span>
              </button>
            </div>
            <div class="stimuli-grid sim-env-sliders">
              <div class="slider-card">
                <div class="slider-head">
                  <span style="display:inline-flex;align-items:center;gap:0.28rem">${icon("wind", { size: 13 })} PM2.5 (µg/m³)</span>
                  <span class="row-wrap" style="gap:0.3rem;flex-wrap:nowrap">
                    <span class="scrub-indicator" data-sim-scrub="pm25" hidden>↓ đang giảm</span>
                    <input class="input mono" type="number" min="0" max="500" step="0.5" value="${state.sensors.pm25}" data-sim-stim-num="pm25" data-testid="stim-num-pm25" aria-label="PM2.5" />
                  </span>
                </div>
                <input type="range" min="0" max="500" step="0.5" value="${state.sensors.pm25}" data-sim-stim="pm25" aria-label="Thanh trượt PM2.5" />
              </div>
              <div class="slider-card">
                <div class="slider-head">
                  <span style="display:inline-flex;align-items:center;gap:0.28rem">${icon("cloud", { size: 13 })} CO₂ (ppm)</span>
                  <span class="row-wrap" style="gap:0.3rem;flex-wrap:nowrap">
                    <span class="scrub-indicator" data-sim-scrub="co2" hidden>↓ đang giảm</span>
                    <input class="input mono" type="number" min="400" max="5000" step="10" value="${state.sensors.co2}" data-sim-stim-num="co2" data-testid="stim-num-co2" aria-label="CO2" />
                  </span>
                </div>
                <input type="range" min="400" max="5000" step="10" value="${state.sensors.co2}" data-sim-stim="co2" aria-label="Thanh trượt CO2" />
              </div>
              <div class="slider-card">
                <div class="slider-head">
                  <span style="display:inline-flex;align-items:center;gap:0.28rem">${icon("thermometer", { size: 13 })} Nhiệt độ (°C)</span>
                  <span class="row-wrap" style="gap:0.3rem;flex-wrap:nowrap">
                    <span class="scrub-indicator" data-sim-scrub="temp" hidden>↓ đang giảm</span>
                    <input class="input mono" type="number" min="0" max="50" step="0.5" value="${state.sensors.temp}" data-sim-stim-num="temp" data-testid="stim-num-temp" aria-label="Nhiệt độ" />
                  </span>
                </div>
                <input type="range" min="0" max="50" step="0.5" value="${state.sensors.temp}" data-sim-stim="temp" aria-label="Thanh trượt Nhiệt độ" />
              </div>
              <div class="slider-card">
                <div class="slider-head">
                  <span style="display:inline-flex;align-items:center;gap:0.28rem">${icon("droplets", { size: 13 })} Độ ẩm (%)</span>
                  <input class="input mono" type="number" min="20" max="100" step="1" value="${state.sensors.humidity}" data-sim-stim-num="humidity" data-testid="stim-num-humidity" aria-label="Độ ẩm" />
                </div>
                <input type="range" min="20" max="100" step="1" value="${state.sensors.humidity}" data-sim-stim="humidity" aria-label="Thanh trượt Độ ẩm" />
              </div>
            </div>
          </div>

          <div class="card studio-objectives-card" style="display:none" aria-hidden="true">
            <div id="studio-objectives-summary"></div>
            <div id="studio-objectives"></div>
            <select class="select" id="studio-diorama-select"></select>
            <span id="studio-aqi-pill" class="aqi-pill aqi-good">AQI 39 · Tốt</span>
            <div id="studio-lcd"><div class="lcd-line">Tram Quan Trac  </div><div class="lcd-line">PM:38 CO2:520   </div></div>
            <span id="hud-pm25">38.5 µg/m³</span>
            <span id="hud-co2">520 ppm</span>
            <span id="hud-th">27.8°C · 64%</span>
            <div id="hud-do" data-do-state="0 / 0 / 0"><span class="hud-chip is-off">Quạt TẮT</span><span class="hud-chip is-off">Đèn TẮT</span><span class="hud-chip is-off">Còi TẮT</span></div>
          </div>
        </section>

        <!-- MOBILE BOTTOM SHEET BAR -->
        <div class="studio-mobile-sheet-bar">
          <button
            type="button"
            class="btn btn-primary"
            data-action="toggle-mobile-sheet"
            aria-expanded="false"
            style="width:100%"
          >
            ${icon("code", { size: 16 })} <span>Mở bảng Đấu nối &amp; Lập trình</span>
          </button>
        </div>
      </div>
    `;
  }

  function updateHudAndLcd() {
    const f = state.latestFrame;
    const aqi = computeAqi(f.pm25, f.co2);
    const meta = aqiBadgeMeta(aqi.score);

    const pill = document.getElementById("studio-aqi-pill");
    if (pill) {
      pill.className = `aqi-pill ${meta.cls}`;
      pill.textContent = `AQI ${aqi.score} · ${meta.label}`;
      pill.title = "Trạng thái chất lượng không khí mô phỏng (tính từ PM2.5 và CO₂)";
    }

    const setEl = (id, text) => {
      const el = document.getElementById(id);
      if (el) el.textContent = text;
    };
    setEl("hud-pm25", `${Number(f.pm25).toFixed(1)} µg/m³`);
    setEl("hud-co2", `${Math.round(f.co2)} ppm`);
    setEl("hud-th", `${Number(f.temp).toFixed(1)}°C · ${Math.round(f.humidity)}%`);
    setEl("hud-t", `${Number(f.t).toFixed(1)} s`);

    const doEl = document.getElementById("hud-do");
    if (doEl) {
      doEl.dataset.doState = `${f.fanOn ? 1 : 0} / ${f.ledOn ? 1 : 0} / ${f.buzzerOn ? 1 : 0}`;
      doEl.innerHTML = [
        `<span class="hud-chip ${f.fanOn ? "is-fan-on" : "is-off"}">Quạt ${f.fanOn ? "BẬT" : "TẮT"}</span>`,
        `<span class="hud-chip ${f.ledOn ? "is-led-on" : "is-off"}">Đèn ${f.ledOn ? "BẬT" : "TẮT"}</span>`,
        `<span class="hud-chip ${f.buzzerOn ? "is-buzzer-on" : "is-off"}">Còi ${f.buzzerOn ? "BẬT" : "TẮT"}</span>`
      ].join("");
    }

    const lcd = document.getElementById("studio-lcd");
    if (lcd) {
      const l1 = String(f.lcdLines[0] ?? "").slice(0, 16).padEnd(16, " ");
      const l2 = String(f.lcdLines[1] ?? "").slice(0, 16).padEnd(16, " ");
      lcd.innerHTML = `<div class="lcd-line">${escapeHtml(l1)}</div><div class="lcd-line">${escapeHtml(l2)}</div>`;
    }
  }

  function updateObjectivesSidebar() {
    const summaryEl = document.getElementById("studio-objectives-summary");
    const el = document.getElementById("studio-objectives");
    if (!el) return;

    const objectives =
      scenario?.objectives ||
      STUDENT_OBJECTIVES_META.map((m, i) => ({
        id: `o${i + 1}`,
        description: m.desc
      }));

    let passedCount = 0;
    const rowsHtml = objectives
      .map((obj, idx) => {
        const passed = Boolean(state.objectivesMask & (1 << idx));
        if (passed) passedCount++;
        const resMatch = state.latestSummary?.results?.find((r) => r.id === obj.id);
        const failed = !passed && Boolean(resMatch && !resMatch.passed);
        const cls = passed ? "passed" : failed ? "failed" : "";
        const objMeta = STUDENT_OBJECTIVES_META[idx] || {
          title: `Nhiệm vụ 0${idx + 1}`,
          desc: obj.description
        };

        let pillCls = "badge-off";
        let pillLabel = "Chưa làm";
        let pillIcon = icon("circle-dot", { size: 13 });
        if (passed) {
          pillCls = "badge-on";
          pillLabel = "Đạt";
          pillIcon = icon("check", { size: 13 });
        } else if (failed) {
          pillCls = "badge-danger";
          pillLabel = "Cần sửa";
          pillIcon = icon("alert-triangle", { size: 13 });
        } else if (running) {
          pillCls = "badge-waiting";
          pillLabel = "Đang chạy";
          pillIcon = icon("play", { size: 13 });
        }

        return `
          <div class="obj-item ${cls}" data-obj-id="${escapeHtml(obj.id)}">
            <div class="row-wrap" style="justify-content:space-between;align-items:flex-start;gap:0.45rem;flex-wrap:nowrap">
              <div style="flex:1;min-width:0">
                <div style="font-weight:700;margin-bottom:0.15rem">${escapeHtml(objMeta.title)}</div>
                <div style="font-size:0.84rem">${escapeHtml(objMeta.desc)}</div>
              </div>
              <span class="badge ${pillCls}" style="flex-shrink:0">
                ${pillIcon}
                <span>${pillLabel}</span>
              </span>
            </div>
          </div>`;
      })
      .join("");

    if (summaryEl) {
      const total = Math.max(1, objectives.length);
      const pct = Math.round((passedCount / total) * 100);
      summaryEl.innerHTML = `
        <div class="row-wrap" style="justify-content:space-between;margin-bottom:0.4rem">
          <h3 class="card-title" style="font-size:0.88rem;display:inline-flex;align-items:center;gap:0.35rem;margin:0">
            ${icon("award", { size: 16 })}
            <span>4 Nhiệm vụ thực hành</span>
          </h3>
          <span class="badge ${passedCount === objectives.length ? "badge-on" : "badge-off"}">
            ${passedCount}/${objectives.length} nhiệm vụ hoàn thành
          </span>
        </div>
        <div class="progress-track" role="progressbar" aria-valuenow="${passedCount}" aria-valuemin="0" aria-valuemax="${objectives.length}">
          <div class="progress-fill" style="width:${pct}%"></div>
        </div>
      `;
    }

    el.innerHTML = rowsHtml;

    const criteriaSummaryEl = document.getElementById("studio-criteria-summary");
    const criteriaListEl = document.getElementById("studio-criteria-list");
    if (criteriaSummaryEl && summaryEl) {
      criteriaSummaryEl.innerHTML = summaryEl.innerHTML;
    }
    if (criteriaListEl) {
      criteriaListEl.innerHTML = rowsHtml;
    }
  }

  function updatePlaybackControls() {
    const isBusyBurst = running && execMode === "worker" && Number(speed) === 0;
    const runBtn = document.querySelector('[data-testid="run-sim-btn"]');
    if (runBtn) {
      runBtn.className = `btn sim-btn-run ${running ? "btn-danger-solid" : "btn-teal-primary"}`;
      runBtn.dataset.running = running ? "true" : "false";
      runBtn.dataset.runStatus = runStatus;
      runBtn.innerHTML = running
        ? `${icon("square", { size: 14 })} <span>Dừng</span>`
        : `${icon("play", { size: 14 })} <span>Chạy</span>`;
      // Keep Stop clickable during interactive playback & live mode; only lock during instant burst (speed === 0).
      runBtn.disabled = isBusyBurst;
    }

    const ideRunBtn = container.querySelector('[data-testid="ide-run-toggle-btn"]');
    if (ideRunBtn) {
      ideRunBtn.className = `ide-btn-run${running ? " is-running" : ""}`;
      ideRunBtn.dataset.running = running ? "true" : "false";
      ideRunBtn.dataset.runStatus = runStatus;
      ideRunBtn.disabled = isBusyBurst;
      ideRunBtn.title = running
        ? "Dừng chương trình (dùng chung đồng hồ mô phỏng)"
        : "Chạy chương trình (dùng chung đồng hồ mô phỏng)";
      ideRunBtn.innerHTML = running
        ? `${icon("square", { size: 13 })} <span>Dừng</span>`
        : `${icon("play", { size: 13 })} <span>Chạy</span>`;
    }

    const pauseBtn = document.querySelector('[data-action="toggle-pause"]');
    if (pauseBtn) {
      const showPause = running && execMode === "worker" && Number(speed) > 0;
      pauseBtn.style.display = showPause ? "" : "none";
      pauseBtn.setAttribute("aria-pressed", paused ? "true" : "false");
      pauseBtn.innerHTML = paused
        ? `${icon("play", { size: 13 })} <span>Tiếp tục</span>`
        : `<span>Tạm dừng</span>`;
    }
  }

  function updateScrubberRange() {
    const wrap = document.getElementById("studio-scrubber-wrap");
    const scrub = document.getElementById("studio-scrubber");
    const lbl = document.getElementById("studio-scrubber-label");
    const total = workerRunner.frames.length;
    if (wrap) {
      wrap.style.display = total > 0 ? "flex" : "none";
    }
    if (scrub) {
      scrub.max = String(Math.max(0, total - 1));
      scrub.disabled = total === 0 || running;
      if (running || Number(scrub.value) >= total - 5) {
        scrub.value = String(Math.max(0, total - 1));
      }
    }
    if (lbl) {
      lbl.textContent = `${total > 0 ? Number(scrub?.value || 0) + 1 : 0} / ${total}`;
    }
  }

  function renderBoardPinButton(pin, activeSlotObj) {
    const assignedSlots = WIRING_SLOTS.filter((s) => state.wiring[s.key] === pin);
    const isOccupied = assignedSlots.length > 0;
    const isConflict = EXCLUSIVE_PORT_REGEX.test(pin) && assignedSlots.length > 1;
    const isSelectable = activeSlotObj.options.includes(pin);
    const isCurrent = state.wiring[activeSlotObj.key] === pin;
    const shortDev = isOccupied
      ? assignedSlots.map((s) => SLOT_SHORT_LABELS[s.key] || s.key).join(" + ")
      : isSelectable
        ? "Tương thích"
        : "Trống";

    return `
      <button
        type="button"
        class="board-pin${isOccupied ? " occupied" : ""}${isConflict ? " conflict" : ""}${isSelectable ? " selectable" : ""}${isCurrent ? " selected-slot" : ""}"
        data-board-pin="${escapeHtml(pin)}"
        data-compatible="${isSelectable ? "true" : "false"}"
        aria-pressed="${isCurrent ? "true" : "false"}"
        title="${escapeHtml(`${pin}: ${shortDev}`)}"
      >
        <span class="board-pin-name mono">${escapeHtml(pin)}</span>
        <span class="board-pin-dev" style="font-size:0.75rem;opacity:0.9">${escapeHtml(shortDev)}</span>
      </button>
    `;
  }

  function renderWiringTabBody() {
    const check = validateWiring(state.wiring);
    const activeSlotObj = WIRING_SLOTS.find((s) => s.key === activeWireSlot) || WIRING_SLOTS[0];
    const conflictKeys = new Set(check.issues.map((i) => i.key));
    const inputSlotKeys = ["pm25", "co2", "temp", "humidity", "button"];
    const outputSlotKeys = ["fan", "led", "buzzer", "lcd"];

    const renderSummaryRow = (slotKey) => {
      const slot = WIRING_SLOTS.find((s) => s.key === slotKey);
      if (!slot) return "";
      const port = state.wiring[slot.key] || "—";
      const icoName = SLOT_ICON_NAMES[slot.key] || "plug";
      return `
        <div class="wiring-simple-row">
          <span style="display:inline-flex;align-items:center;gap:0.35rem;font-weight:600;color:var(--text)">
            ${icon(icoName, { size: 14 })}
            <span>${escapeHtml(SLOT_SHORT_LABELS[slot.key] || slot.label)}</span>
          </span>
          <span class="port-badge">${escapeHtml(port)}</span>
        </div>`;
    };

    return `
      <div style="display:flex;flex-direction:column;gap:0.75rem">
        <div class="alert ${check.valid ? "alert-success" : "alert-error"}" data-testid="wiring-status">
          ${
            check.valid
              ? `<div class="row-wrap" style="justify-content:space-between;align-items:center;gap:0.5rem">
                   <span style="display:inline-flex;align-items:center;gap:0.4rem;font-weight:600">
                     ${icon("check", { size: 16 })}
                     <span>Mạch đã nối sẵn 8 cảm biến &amp; thiết bị — em có thể sang thẳng tab Lập trình!</span>
                   </span>
                   <button type="button" class="btn btn-sm btn-primary" data-tab="code" data-testid="wiring-go-code-btn">
                     ${icon("code", { size: 14 })} <span>Sang Lập trình</span>
                   </button>
                 </div>`
              : `<div style="display:flex;flex-direction:column;gap:0.45rem">
                   ${check.issues
                     .map(
                       (i) =>
                         `<div style="display:flex;align-items:center;gap:0.4rem">${icon("alert-triangle", { size: 15 })} <span>${escapeHtml(i.msg)}</span></div>`
                     )
                     .join("")}
                   <div>
                     <button type="button" class="btn btn-sm" data-action="reset-wiring" data-testid="reset-wiring-btn">
                       ${icon("refresh", { size: 14 })} <span>Khôi phục nối dây mặc định</span>
                     </button>
                   </div>
                 </div>`
          }
        </div>

        <div class="wiring-simple-grid" data-testid="wiring-simple-summary">
          <div class="wiring-simple-card">
            <h4 class="wiring-simple-title">${icon("activity", { size: 15 })} <span>Cảm biến &amp; Nút nhấn (Đầu vào)</span></h4>
            ${inputSlotKeys.map(renderSummaryRow).join("")}
          </div>
          <div class="wiring-simple-card">
            <h4 class="wiring-simple-title">${icon("zap", { size: 15 })} <span>Thiết bị phản ứng (Đầu ra)</span></h4>
            ${outputSlotKeys.map(renderSummaryRow).join("")}
          </div>
        </div>

        <details class="advanced-run-details" data-testid="advanced-wiring-details" ${check.valid ? "" : "open"}>
          <summary class="advanced-run-summary">
            <span>Tuỳ chỉnh sơ đồ chân &amp; đổi cổng (nâng cao)</span>
            ${icon("chevron-down", { size: 15 })}
          </summary>
          <div style="display:flex;flex-direction:column;gap:0.75rem;margin-top:0.65rem">
            <div class="row-wrap" style="justify-content:space-between;align-items:flex-end;gap:0.5rem">
              <div class="field" style="flex:1;min-width:210px">
                <label for="wiring-controller">Bo mạch điều khiển</label>
                <select class="select" id="wiring-controller">
                  ${CONTROLLERS.map(
                    (c) => `<option value="${escapeHtml(c.id)}" ${c.id === state.controllerId ? "selected" : ""}>${escapeHtml(c.name)}</option>`
                  ).join("")}
                </select>
              </div>
              <button type="button" class="btn btn-sm" data-action="reset-wiring">
                ${icon("refresh", { size: 14 })} <span>Mặc định</span>
              </button>
            </div>

            <div class="board-diagram" aria-label="Sơ đồ chân ESP32 8DI/8DO/4AI">
              <div class="row-wrap" style="justify-content:space-between;gap:0.4rem">
                <strong style="font-size:0.9rem;display:inline-flex;align-items:center;gap:0.35rem;color:var(--text)">
                  ${icon("cpu", { size: 16 })}
                  <span>Sơ đồ chân mạch điều khiển</span>
                </strong>
                <span class="badge badge-waiting">
                  Đang chọn: ${escapeHtml(SLOT_SHORT_LABELS[activeSlotObj.key] || activeSlotObj.label)} (${escapeHtml(state.wiring[activeSlotObj.key] || "—")})
                </span>
              </div>
              <p style="font-size:0.84rem;color:var(--text-muted);margin:0">
                Chọn thiết bị bên dưới hoặc kéo thả thiết bị lên các chân được tô sáng để gán cổng.
              </p>
              <div class="board-grid">
                <div class="board-bank">
                  <div style="font-size:0.78rem;font-weight:700;color:var(--text-light);text-transform:uppercase;letter-spacing:0.03em">Cổng vào &amp; Bus</div>
                  ${LEFT_BOARD_PINS.map((pin) => renderBoardPinButton(pin, activeSlotObj)).join("")}
                </div>
                <div class="board-bank">
                  <div style="font-size:0.78rem;font-weight:700;color:var(--text-light);text-transform:uppercase;letter-spacing:0.03em">Cổng ra thiết bị</div>
                  ${RIGHT_BOARD_PINS.map((pin) => renderBoardPinButton(pin, activeSlotObj)).join("")}
                </div>
              </div>
            </div>

            <div style="display:flex;flex-direction:column;gap:0.45rem">
              ${WIRING_SLOTS.map((slot) => {
                const isSelected = slot.key === activeSlotObj.key;
                const hasConflict = conflictKeys.has(slot.key);
                const icoName = SLOT_ICON_NAMES[slot.key] || "plug";
                return `
                  <div
                    class="wire-slot-row${isSelected ? " active-slot" : ""}${hasConflict ? " conflict" : ""}"
                    data-wire-slot-row="${escapeHtml(slot.key)}"
                    draggable="true"
                    style="cursor:pointer"
                  >
                    <span style="display:inline-flex;align-items:center;gap:0.4rem;font-size:0.875rem;font-weight:600">
                      ${icon(icoName, { size: 16 })}
                      <span>${escapeHtml(slot.label)}</span>
                    </span>
                    <select class="select mono" style="width:auto;min-width:142px;padding:0.32rem 0.5rem" data-wire-slot="${escapeHtml(slot.key)}" aria-label="${escapeHtml(slot.label)}">
                      ${slot.options
                        .map(
                          (opt) =>
                            `<option value="${escapeHtml(opt)}" ${state.wiring[slot.key] === opt ? "selected" : ""}>${escapeHtml(opt)}</option>`
                        )
                        .join("")}
                    </select>
                  </div>`;
              }).join("")}
            </div>
          </div>
        </details>
      </div>
    `;
  }

  function renderGradingTabBody() {
    const s = state.latestSummary;
    const criteriaRows = s?.results
      ? s.results
          .map((r) => {
            const meta = GRADE_CRITERIA_META[r.id] || {
              title: r.id,
              passText: () => "Đạt tiêu chí.",
              failText: () => "Chưa đạt tiêu chí.",
              hint: ""
            };
            return `
              <div class="grade-row ${r.passed ? "grade-pass" : "grade-fail"}">
                <div class="row-wrap" style="justify-content:space-between;align-items:flex-start;gap:0.5rem">
                  <strong style="font-size:0.88rem">${escapeHtml(meta.title)}</strong>
                  <span class="badge ${r.passed ? "badge-on" : "badge-danger"}" style="flex-shrink:0">
                    ${icon(r.passed ? "check" : "x", { size: 14 })}
                    <span>${r.passed ? "Đạt" : "Chưa đạt"}</span>
                  </span>
                </div>
                <p style="margin:0.2rem 0 0;font-size:0.84rem">
                  ${escapeHtml(r.passed ? meta.passText(r) : meta.failText(r))}
                </p>
                ${
                  !r.passed && meta.hint
                    ? `<div class="grade-hint">${escapeHtml(meta.hint)}</div>`
                    : ""
                }
              </div>`;
          })
          .join("")
      : "";

    return `
      <div style="display:flex;flex-direction:column;gap:0.75rem">
        ${
          s
            ? `<div class="alert ${s.passed ? "alert-success" : "alert-warn"}" data-testid="grading-summary">
                <strong>Điểm đạt được: ${s.score}/100</strong> —
                ${s.passed ? "Đạt tất cả 4/4 mục tiêu Kịch bản #11!" : "Chưa đạt hết các tiêu chí, hãy xem chi tiết gợi ý từng tiêu chí bên dưới."}
              </div>
              <div class="grade-list">${criteriaRows}</div>
              <div class="grid-2" style="gap:0.5rem">
                <div class="hud-metric"><div class="hud-label">PM2.5 cao nhất</div><div class="hud-val">${s.kpis.peakPm25} µg/m³</div></div>
                <div class="hud-metric"><div class="hud-label">CO₂ cao nhất</div><div class="hud-val">${s.kpis.peakCo2} ppm</div></div>
                <div class="hud-metric"><div class="hud-label">Tỉ lệ chạy Quạt (DO1)</div><div class="hud-val">${s.kpis.fanDutyPct}%</div></div>
                <div class="hud-metric"><div class="hud-label">Số lần cập nhật LCD</div><div class="hud-val">${s.kpis.lcdUpdates}</div></div>
              </div>`
            : `<div class="alert alert-info" style="display:flex;align-items:flex-start;gap:0.5rem">
                ${icon("info", { size: 18 })}
                <span>Nhấn nút <strong>Nộp bài</strong> ở tab <strong>Lập trình</strong> để hệ thống kiểm tra và chấm điểm tự động 4 tiêu chí.</span>
              </div>`
        }

        <div>
          <h3 class="card-title" style="font-size:0.88rem;margin-bottom:0.4rem">Lịch sử lượt chạy (${runsHistory.length})</h3>
          <div class="table-wrap">
            <table>
              <thead><tr><th>Thời gian</th><th>Nguồn</th><th>Điểm</th><th>Kết quả</th></tr></thead>
              <tbody>
                ${
                  runsHistory.length === 0
                    ? `<tr><td colspan="4" style="color:var(--text-light)">Chưa có lượt chạy nào được lưu.</td></tr>`
                    : runsHistory
                        .slice(0, 10)
                        .map(
                          (r) => `
                        <tr>
                          <td class="mono">${formatTimeAgo(r.finishedAt || r.startedAt)}</td>
                          <td><span class="badge">${escapeHtml(r.source)}</span></td>
                          <td class="mono">${r.score ?? "—"}/100</td>
                          <td><span class="badge ${r.passed ? "badge-on" : "badge-danger"}">${r.passed ? "Đạt" : "Chưa đạt"}</span></td>
                        </tr>`
                        )
                        .join("")
                }
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;
  }

  function applyChartFilterUi() {
    const activeFilter = CHART_FILTERS.find((f) => f.id === chartFilter) || CHART_FILTERS[0];
    const isFocus = activeFilter.id !== "all";
    const grid = container.querySelector(".scope-grid");
    if (grid) grid.classList.toggle("is-focus", isFocus);

    for (const chip of container.querySelectorAll("[data-chart-filter]")) {
      const matched = chip.dataset.chartFilter === activeFilter.id;
      chip.className = `chart-chip${matched ? " active" : ""}`;
      chip.setAttribute("aria-pressed", matched ? "true" : "false");
    }

    for (const card of container.querySelectorAll("[data-scope-card]")) {
      const ch = card.dataset.scopeCard;
      const visible = activeFilter.channels.includes(ch);
      card.style.display = visible ? "" : "none";
      card.classList.toggle("is-focus", isFocus && visible);
    }

    requestAnimationFrame(() => oscilloscope.draw());
  }

  let blocklyDirty = false;

  function applyBlocklyUpdate(payload = {}, markDirty = true) {
    if (markDirty) {
      blocklyDirty = true;
      if (state.pythonDetached) {
        state.pythonDetached = false;
        container.querySelector('[data-testid="python-detached-banner"]')?.remove();
      }
      errorPythonLine = null;
    }
    if (payload.thresholds) {
      state.thresholds = { ...DEFAULT_THRESHOLDS, ...payload.thresholds };
      state.lcdGreeting = state.thresholds.lcdLine1 || "Tram Quan Trac";
    }
    if (payload.blocks) {
      state.blocks = { ...DEFAULT_STARTER_BLOCKS, ...payload.blocks };
    }
    if (typeof payload.pythonCode === "string" && !state.pythonDetached) {
      state.pythonCode = payload.pythonCode;
    }
    if (typeof payload.executablePython === "string" && !state.pythonDetached) {
      state.executablePython = payload.executablePython;
    }
    state.thresholdErrors = Array.isArray(payload.errors) ? payload.errors : [];
    if (payload.blocklyState) {
      state.blocklyState = payload.blocklyState;
    }

    oscilloscope.setThresholds(state.thresholds);

    if (!running) {
      const m = state.sensors;
      state.latestFrame.lcdLines = formatLcd1602Lines({
        lcdGreeting: state.lcdGreeting,
        pm25: state.latestFrame.pm25 ?? m.pm25,
        co2: state.latestFrame.co2 ?? m.co2,
        temp: state.latestFrame.temp ?? m.temp,
        humidity: state.latestFrame.humidity ?? m.humidity,
        page: idleLcdPage
      });
      scene3d?.updateState({ lcdLines: state.latestFrame.lcdLines });
      updateHudAndLcd();
    } else if (markDirty) {
      scheduleHotReloadRunningProgram(180);
    }

    updateTabIndicators();
  }

  function cancelHotReloadTimer() {
    if (hotReloadTimer !== null) {
      clearTimeout(hotReloadTimer);
      hotReloadTimer = null;
    }
  }

  function scheduleHotReloadRunningProgram(delayMs = 180) {
    cancelHotReloadTimer();
    if (!running || execMode !== "worker") return;
    hotReloadTimer = setTimeout(() => {
      hotReloadTimer = null;
      if (!running || execMode !== "worker") return;
      errorPythonLine = null;
      activePythonLine = null;
      blocklyHandle?.clearHighlights();
      syncPythonGutterHighlights();
      appendConsoleEntry({
        t: state.latestFrame.t ?? 0,
        kind: "system",
        text: "Đã cập nhật chương trình đang chạy."
      });
      workerRunner.start({
        source: getCurrentProgramSource({ clean: false }),
        cfg: {
          lcdGreeting: state.lcdGreeting,
          wiring: state.wiring,
          envMode: state.envMode,
          manualScrub: true,
          initialValues: { ...state.sensors }
        },
        speed,
        traceLines: editorSubMode === "python" || state.pythonDetached
      });
    }, delayMs);
  }

  function renderLineNumbersHtml(code = "") {
    const count = Math.max(1, String(code).split("\n").length);
    const rows = [];
    for (let i = 1; i <= count; i++) {
      const activeCls = i === activePythonLine ? " is-active" : "";
      const errCls = i === errorPythonLine ? " is-error" : "";
      rows.push(`<div class="ide-ln${activeCls}${errCls}" data-ln="${i}">${i}</div>`);
    }
    return rows.join("");
  }

  function updatePythonLineNumbers(code = state.pythonCode) {
    const gutter = document.getElementById("python-line-numbers");
    if (gutter) {
      gutter.innerHTML = renderLineNumbersHtml(code);
    }
  }

  function syncPythonGutterHighlights() {
    const gutter = document.getElementById("python-line-numbers");
    if (!gutter) return;
    for (const el of gutter.querySelectorAll(".ide-ln")) {
      const ln = Number(el.dataset.ln);
      el.classList.toggle("is-active", ln === activePythonLine);
      el.classList.toggle("is-error", ln === errorPythonLine);
    }
  }

  function bindPythonEditorSync() {
    const ta = document.getElementById("python-code-textarea");
    const gutter = document.getElementById("python-line-numbers");
    if (!ta || !gutter) return;
    gutter.scrollTop = ta.scrollTop;
    ta.addEventListener("scroll", () => {
      gutter.scrollTop = ta.scrollTop;
    });
  }

  function getCurrentProgramSource({ clean = false } = {}) {
    if (editorSubMode === "python" || state.pythonDetached) {
      return state.pythonCode;
    }
    if (blocklyHandle) {
      return clean ? blocklyHandle.getCleanPython() : blocklyHandle.getExecutablePython();
    }
    return clean ? state.pythonCode : state.executablePython || state.pythonCode;
  }

  function formatConsoleEntryHtml(entry) {
    const ts = `[${Number(entry.t ?? 0).toFixed(1)}s]`;
    if (entry.kind === "error" && (entry.lineNo || entry.blockId)) {
      return `
        <button
          type="button"
          class="console-row is-error is-clickable"
          data-jump-line="${entry.lineNo ?? ""}"
          data-jump-block="${escapeHtml(entry.blockId ?? "")}"
          title="Bấm để nhảy tới vị trí lỗi trong code"
        >
          <span class="console-ts mono">${ts}</span>
          <span class="console-msg">${escapeHtml(entry.text)}</span>
          <span class="console-jump">Đi tới →</span>
        </button>`;
    }
    return `
      <div class="console-row is-${escapeHtml(entry.kind || "system")}">
        <span class="console-ts mono">${ts}</span>
        <span class="console-msg">${escapeHtml(entry.text)}</span>
      </div>`;
  }

  function renderConsoleDrawer() {
    const drawer = document.getElementById("studio-console-drawer");
    if (!drawer) return;
    const shell = document.getElementById("studio-ide-shell");
    if (shell) {
      shell.classList.toggle("is-console-collapsed", !consoleOpen);
    }
    drawer.dataset.open = consoleOpen ? "true" : "false";

    const badgeText =
      !consoleOpen && consoleUnread > 0
        ? `${consoleUnread} mục mới`
        : `${consoleEntries.length} mục`;

    const bodyHtml = consoleOpen
      ? `<div class="ide-console-body" id="console-log-list" data-testid="console-log-list">
          ${
            consoleEntries.length === 0
              ? `<div class="console-empty">Chưa có nhật ký — bấm <strong>Chạy</strong> để xem lệnh <code>print()</code>, trạng thái Quạt/Đèn/Còi và lỗi nếu có.</div>`
              : consoleEntries.map((entry) => formatConsoleEntryHtml(entry)).join("")
          }
        </div>`
      : "";

    drawer.innerHTML = `
      <div class="ide-console-header">
        <button
          type="button"
          class="ide-console-toggle"
          data-action="toggle-console-drawer"
          data-testid="toggle-console-btn"
          aria-expanded="${consoleOpen ? "true" : "false"}"
        >
          ${icon("terminal", { size: 13 })}
          <span>Console</span>
          <span class="ide-console-badge${!consoleOpen && consoleUnread > 0 ? " is-unread" : ""}" data-testid="console-badge">${escapeHtml(badgeText)}</span>
          ${icon(consoleOpen ? "chevron-down" : "maximize", { size: 12 })}
        </button>
        <div class="ide-console-actions">
          <button
            type="button"
            class="ide-console-clear"
            data-action="clear-console"
            data-testid="clear-console-btn"
            title="Xoá toàn bộ nội dung Console"
          >Xoá</button>
        </div>
      </div>
      ${bodyHtml}
    `;

    if (consoleOpen) {
      const listEl = document.getElementById("console-log-list");
      if (listEl) {
        listEl.scrollTop = listEl.scrollHeight;
      }
    }
  }

  function appendConsoleEntry({ t = 0, kind = "system", text = "", lineNo = null, blockId = null }) {
    const cleanText = String(text ?? "").trim();
    if (!cleanText) return;
    const entry = {
      id: nextConsoleId++,
      t: Number.isFinite(Number(t)) ? Number(t) : 0,
      kind,
      text: cleanText,
      lineNo: Number.isInteger(lineNo) && lineNo > 0 ? lineNo : null,
      blockId: blockId || null
    };
    consoleEntries.push(entry);
    if (consoleEntries.length > 500) {
      consoleEntries.shift();
    }

    if (kind === "error") {
      consoleOpen = true;
      consoleUnread = 0;
    } else if (!consoleOpen) {
      consoleUnread++;
    }

    const drawer = document.getElementById("studio-console-drawer");
    if (!drawer) return;

    // Fast path: if drawer is open and list already mounted, append DOM row cleanly
    const listEl = document.getElementById("console-log-list");
    if (consoleOpen && listEl) {
      listEl.querySelector(".console-empty")?.remove();
      listEl.insertAdjacentHTML("beforeend", formatConsoleEntryHtml(entry));
      while (listEl.children.length > 500) {
        listEl.firstElementChild?.remove();
      }
      listEl.scrollTop = listEl.scrollHeight;
      const badgeEl = drawer.querySelector('[data-testid="console-badge"]');
      if (badgeEl) {
        badgeEl.textContent = `${consoleEntries.length} mục`;
        badgeEl.classList.remove("is-unread");
      }
      const shell = document.getElementById("studio-ide-shell");
      if (shell?.classList.contains("is-console-collapsed")) {
        shell.classList.remove("is-console-collapsed");
        drawer.dataset.open = "true";
        requestAnimationFrame(() => blocklyHandle?.resize());
      }
      return;
    }

    renderConsoleDrawer();
    if (consoleOpen) {
      requestAnimationFrame(() => blocklyHandle?.resize());
    }
  }

  function jumpToCodeLocation({ lineNo = null, blockId = "" }) {
    if (blockId && editorSubMode === "blockly" && !state.pythonDetached && (!lineNo || !errorPythonLine)) {
      if (blocklyHandle?.focusBlock(blockId)) return;
    }

    const targetLine = Number(lineNo) > 0 ? Number(lineNo) : 1;
    errorPythonLine = targetLine;
    if (editorSubMode !== "python") {
      editorSubMode = "python";
      renderRightTabBody();
    }

    const ta = document.getElementById("python-code-textarea");
    if (ta) {
      const lines = String(ta.value || "").split("\n");
      const clampedIdx = Math.max(0, Math.min(lines.length - 1, targetLine - 1));
      let startOffset = 0;
      for (let i = 0; i < clampedIdx; i++) {
        startOffset += lines[i].length + 1;
      }
      const endOffset = startOffset + lines[clampedIdx].length;
      ta.focus();
      ta.setSelectionRange(startOffset, endOffset);
      const approxLineHeight = 21;
      ta.scrollTop = Math.max(0, clampedIdx * approxLineHeight - ta.clientHeight / 3);
      const gutter = document.getElementById("python-line-numbers");
      if (gutter) gutter.scrollTop = ta.scrollTop;
      syncPythonGutterHighlights();
      updatePythonCodeExplainerForLine(clampedIdx + 1);
    }
  }

  async function submitProgram() {
    sirenAudio.unlock();
    const wiringCheck = validateWiring(state.wiring);
    if (!wiringCheck.valid) {
      activeTab = "wiring";
      renderRightTabBody();
      showToast("Vui lòng xử lý xung đột cổng đấu nối trước khi nộp bài.", "error");
      return;
    }

    const source = getCurrentProgramSource({ clean: true });
    let errText = null;
    let errMeta = {};
    const observedEvents = [];
    const submitSerial = [];
    oscilloscope.setThresholds(state.thresholds);
    oscilloscope.clear();

    const summary = await runStudentProgram({
      source,
      cfg: {
        lcdGreeting: state.lcdGreeting,
        wiring: state.wiring,
        envMode: "auto",
        manualScrub: true
      },
      getSpeed: () => 0,
      maxLoopSteps: 40000,
      onFrames: (buffer, count) => {
        if (count > 0) {
          oscilloscope.pushFrames(new Float32Array(buffer), count);
        }
      },
      onSerial: (t, text) => {
        submitSerial.push(`[${Number(t).toFixed(1).padStart(5, " ")}s] ${text}`);
      },
      onEvent: (ev) => {
        if (ev) observedEvents.push(ev);
      },
      onError: (msg, meta) => {
        errText = msg;
        errMeta = meta || {};
      }
    });

    if (errText || !summary) {
      appendConsoleEntry({
        t: 0,
        kind: "error",
        text: errText || "Chương trình bị lỗi khi chấm bài.",
        lineNo: errMeta?.lineNo ?? null,
        blockId: errMeta?.blockId ?? null
      });
      showToast(errText || "Nộp bài thất bại — xem chi tiết trong Console.", "error");
      return;
    }

    if (submitSerial.length > 0) {
      state.serialLines = submitSerial.slice(-250);
    }
    if (Array.isArray(summary.lcdLines) && summary.lcdLines.length >= 2) {
      state.latestFrame.lcdLines = [...summary.lcdLines];
      scene3d?.updateState({ lcdLines: state.latestFrame.lcdLines });
      updateHudAndLcd();
    }
    state.latestSummary = summary;
    for (let i = 0; i < (summary.results?.length || 0); i++) {
      if (summary.results[i].passed) state.objectivesMask |= 1 << i;
    }
    lastRenderedObjMask = state.objectivesMask;
    updateObjectivesSidebar();
    updateTabIndicators();
    if (activeTab === "grading" || activeTab === "charts") renderRightTabBody();

    const passedCount = summary.results?.filter((r) => r.passed).length || 0;
    appendConsoleEntry({
      t: summary.kpis?.durationS ?? 60,
      kind: summary.passed ? "device" : "warn",
      text: `Nộp bài: ${summary.score}/100 điểm (${passedCount}/4 nhiệm vụ từ ${observedEvents.length} sự kiện thiết bị).`
    });

    if (scenario?.id) {
      try {
        await catalogApi.createRun(scenario.id, {
          dioramaId: targetDioramaId || null,
          source: "SIMULATION",
          passed: summary.passed,
          score: summary.score,
          result: { objectives: summary.results, kpis: summary.kpis }
        });
        const runsRes = await catalogApi.listRuns(scenario.id);
        runsHistory = runsRes.data || [];
        if (activeTab === "grading") renderRightTabBody();
      } catch {
        // non-fatal if offline
      }
    }

    showToast(
      summary.passed
        ? `Nộp bài thành công! Điểm: ${summary.score}/100 (Đạt 4/4 nhiệm vụ).`
        : `Đã chấm bài: ${summary.score}/100 điểm (${passedCount}/4 nhiệm vụ đạt) — xem gợi ý ở tab Kết quả.`,
      summary.passed ? "success" : "warn"
    );
  }

  async function sendLcdGreetingToStation(overrideLine1) {
    const nextGreeting =
      String(overrideLine1 ?? state.lcdGreeting ?? "Tram Quan Trac")
        .trim()
        .slice(0, 32) || "Tram Quan Trac";
    state.lcdGreeting = nextGreeting;
    state.thresholds.lcdLine1 = nextGreeting;

    if (!running) {
      syncIdlePreviewFromManual();
    }
    if (!targetDioramaId) {
      showToast(`Đã cập nhật lời chào "${state.lcdGreeting}" trên LCD mô phỏng.`, "success");
      return;
    }
    try {
      await dioramasApi.patch(targetDioramaId, { lcdGreeting: state.lcdGreeting });
      showToast(`Đã gửi lời chào "${state.lcdGreeting}" lên Trạm 3D & Sa bàn MQTT.`, "success");
    } catch (err) {
      showToast(err.message || "Không lưu được lời chào lên sa bàn.", "error");
    }
  }

  function renderRightTabBody() {
    if (blocklyHandle) {
      blocklyHandle.dispose();
      blocklyHandle = null;
    }

    updateTabIndicators();

    const body = document.getElementById("studio-tab-body");
    if (!body) return;

    if (activeTab === "wiring") {
      body.innerHTML = renderWiringTabBody();
    } else if (activeTab === "code") {
      const isPython = editorSubMode === "python";
      const detachedNoticeHtml = state.pythonDetached
        ? `<div class="alert alert-warn" data-testid="python-detached-banner" style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem;flex-wrap:wrap;margin:0">
             <span>${isPython ? "Bạn đang tự sửa mã Python nên mã đã tách khỏi khối kéo thả. Khi chạy sẽ dùng đoạn mã dưới đây." : "Bạn đã chỉnh sửa thủ công mã Python trước đó. Bấm Đồng bộ hoặc chỉnh sửa một khối bên dưới để dùng khối Scratch."}</span>
             <button type="button" class="btn btn-sm" data-action="sync-blocks-to-python" data-testid="sync-blocks-btn">
               ${icon("refresh", { size: 14 })} <span>Đồng bộ lại từ khối</span>
             </button>
           </div>`
        : "";

      const currentTheme = getTheme();
      const isBusyBurst = running && execMode === "worker" && Number(speed) === 0;
      body.innerHTML = `
        <div class="ide-shell ${currentTheme === "dark" ? "ide-theme-dark" : "ide-theme-light"}${consoleOpen ? "" : " is-console-collapsed"}" id="studio-ide-shell">
          <div class="ide-toolbar">
            <div class="ide-toolbar-left">
              <div class="ide-seg" role="tablist" aria-label="Chế độ lập trình">
                <button
                  class="ide-seg-btn${!isPython ? " active" : ""}"
                  type="button"
                  role="tab"
                  aria-selected="${!isPython ? "true" : "false"}"
                  data-code-mode="blockly"
                  data-testid="code-mode-blockly"
                >
                  ${icon("blocks", { size: 13 })}
                  <span>Khối</span>
                </button>
                <button
                  class="ide-seg-btn${isPython ? " active" : ""}"
                  type="button"
                  role="tab"
                  aria-selected="${isPython ? "true" : "false"}"
                  data-code-mode="python"
                  data-testid="toggle-python-mode-btn"
                >
                  ${icon("code", { size: 13 })}
                  <span>Python</span>
                </button>
              </div>
              <button
                class="ide-btn-template"
                type="button"
                data-action="load-starter-code"
                data-testid="load-template-btn"
                title="Tạo bộ khối lệnh / mã Python mẫu cho Trạm Quan Trắc STEM"
              >
                ${icon("sparkles", { size: 13 })} <span>Code mẫu</span>
              </button>
              <button
                class="ide-btn-clear-code"
                type="button"
                data-action="clear-code"
                data-testid="clear-code-btn"
                title="Xoá tất cả khối lệnh / mã Python để tự tạo lại từ đầu"
              >
                ${icon("trash", { size: 13 })} <span>Xoá tất cả</span>
              </button>
            </div>
            <div class="ide-toolbar-right">
              <button
                class="ide-btn-run${running ? " is-running" : ""}"
                type="button"
                data-action="toggle-run"
                data-testid="ide-run-toggle-btn"
                data-running="${running ? "true" : "false"}"
                data-run-status="${runStatus}"
                ${isBusyBurst ? "disabled" : ""}
                title="${running ? "Dừng chương trình (dùng chung đồng hồ mô phỏng)" : "Chạy chương trình (dùng chung đồng hồ mô phỏng)"}"
              >
                ${running ? `${icon("square", { size: 13 })} <span>Dừng</span>` : `${icon("play", { size: 13 })} <span>Chạy</span>`}
              </button>
              <button
                class="ide-btn-submit"
                type="button"
                data-action="submit-program"
                data-testid="ide-submit-btn"
                title="Chấm điểm 4 nhiệm vụ thực hành theo hành vi mô phỏng và lưu kết quả"
              >
                ${icon("send", { size: 13 })} <span>Nộp bài</span>
              </button>
            </div>
          </div>

          ${detachedNoticeHtml}
          <div id="code-editor-pane" class="ide-editor-pane"></div>
          <div class="ide-console" id="studio-console-drawer" data-testid="code-console-drawer" data-open="${consoleOpen ? "true" : "false"}"></div>
        </div>
      `;

      const pane = document.getElementById("code-editor-pane");
      if (!isPython) {
        let initialLoadDone = false;
        blocklyHandle = mountBlocklyEditor(pane, {
          state,
          onChange: (payload) => {
            applyBlocklyUpdate(payload, initialLoadDone);
            initialLoadDone = true;
          },
          onSendGreeting: (line1) => sendLcdGreetingToStation(line1)
        });
      } else {
        pane.innerHTML = `
          <div class="ide-python-block">
            <div class="ide-python-wrap">
              <div class="ide-line-numbers" id="python-line-numbers" aria-hidden="true">${renderLineNumbersHtml(state.pythonCode)}</div>
              <textarea class="code-editor ide-python-textarea" id="python-code-textarea" data-testid="python-editor" spellcheck="false" wrap="off" aria-label="Trình soạn thảo mã Python">${escapeHtml(state.pythonCode)}</textarea>
            </div>
            <div
              class="code-explainer"
              id="python-code-explainer"
              data-testid="code-explainer"
              aria-live="polite"
            >
              <span class="ide-exp-label">${icon("info", { size: 14 })} Giải thích:</span>
              <span class="code-explainer-body">Nhấn vào một dòng code ở trên hoặc bấm Chạy để xem giải thích từng bước.</span>
            </div>
          </div>
        `;
        bindPythonEditorSync();
      }

      renderConsoleDrawer();
    } else if (activeTab === "charts") {
      const activeFilter = CHART_FILTERS.find((f) => f.id === chartFilter) || CHART_FILTERS[0];
      const isFocus = activeFilter.id !== "all";
      const hasData = oscilloscope.hasWaveformData();
      body.innerHTML = `
        <div style="display:flex;flex-direction:column;gap:0.65rem">
          <div class="chart-toolbar-row">
            <div class="chart-chips" role="group" aria-label="Chọn kênh đồ thị hiển thị">
              ${CHART_FILTERS.map((f) => {
                const matched = f.id === activeFilter.id;
                return `
                  <button
                    type="button"
                    class="chart-chip${matched ? " active" : ""}"
                    data-chart-filter="${f.id}"
                    aria-pressed="${matched ? "true" : "false"}"
                  >${escapeHtml(f.label)}</button>`;
              }).join("")}
            </div>
            <span class="chart-readonly-note">
              ${icon("info", { size: 13 })}
              <span>Các đường ngưỡng tự động cập nhật theo khối lệnh</span>
            </span>
          </div>

          <div
            class="scope-empty-banner"
            id="scope-empty-banner"
            style="${hasData ? "display:none" : ""}"
          >
            ${icon("activity", { size: 16 })}
            <span>Bấm <strong>Chạy thử</strong> để xem biểu đồ nhé!</span>
          </div>

          <div class="scope-grid${isFocus ? " is-focus" : ""}">
            ${["ch1", "ch2", "ch3", "ch4"]
              .map((ch) => {
                const visible = activeFilter.channels.includes(ch);
                return `
                  <div class="scope-card${isFocus && visible ? " is-focus" : ""}" data-scope-card="${ch}" ${visible ? "" : 'style="display:none"'}>
                    <canvas id="scope-${ch}" data-testid="scope-${ch}"></canvas>
                  </div>`;
              })
              .join("")}
          </div>

          <div>
            <div class="row-wrap" style="justify-content:space-between;margin-bottom:0.3rem">
              <strong style="font-size:0.88rem;display:inline-flex;align-items:center;gap:0.35rem">
                ${icon("monitor", { size: 15 })}
                <span>Nhật ký chương trình</span>
              </strong>
              <button class="btn btn-sm" type="button" data-action="clear-serial">
                ${icon("trash", { size: 14 })} <span>Xoá nhật ký</span>
              </button>
            </div>
            <div class="serial-console" id="studio-serial" data-testid="serial-console">${escapeHtml(state.serialLines.join("\n") || "Sẵn sàng ghi lại nhật ký khi chạy chương trình...")}</div>
          </div>
        </div>
      `;
      oscilloscope.setThresholds(state.thresholds);
      oscilloscope.setCanvases({
        ch1: document.getElementById("scope-ch1"),
        ch2: document.getElementById("scope-ch2"),
        ch3: document.getElementById("scope-ch3"),
        ch4: document.getElementById("scope-ch4")
      });
    } else if (activeTab === "criteria") {
      body.innerHTML = `
        <div class="sim-criteria-panel" data-testid="criteria-panel">
          <p class="sim-criteria-intro">
            Chương trình của em được chấm điểm tự động (thang 100) dựa trên <strong>4 tiêu chí</strong> sau khi bấm <strong>Nộp bài</strong>:
          </p>
          <div id="studio-criteria-summary"></div>
          <div id="studio-criteria-list" class="sim-criteria-list"></div>
          <div class="sim-criteria-actions">
            <button class="btn btn-teal-primary" type="button" data-action="submit-program" style="flex:1">
              ${icon("send", { size: 15 })} <span>Chấm điểm ngay (Nộp bài)</span>
            </button>
            <button class="btn" type="button" data-tab="grading">
              ${icon("award", { size: 15 })} <span>Xem Kết quả</span>
            </button>
          </div>
        </div>
      `;
      updateObjectivesSidebar();
    } else if (activeTab === "grading") {
      body.innerHTML = renderGradingTabBody();
    }
  }

  function updateEnvModeButtons() {
    for (const btn of container.querySelectorAll("[data-env-mode]")) {
      btn.classList.toggle("active", btn.dataset.envMode === state.envMode);
    }
  }

  function updatePresetButtons() {
    for (const btn of container.querySelectorAll("[data-sim-preset]")) {
      const matched = btn.dataset.simPreset === activePreset;
      btn.classList.toggle("btn-primary", matched);
      btn.setAttribute("aria-pressed", matched ? "true" : "false");
    }
  }

  function updatePythonCodeExplainerForLine(lineNumber) {
    const box = document.getElementById("python-code-explainer");
    if (!box) return;
    const lines = String(state.pythonCode || "").split("\n");
    const clamped = Math.max(1, Math.min(lines.length, Number(lineNumber) || 1));
    const lineText = lines[clamped - 1] ?? "";
    const explanation = explainPythonLine(lineText);
    const preview = lineText.trim() || "(dòng trống)";
    box.innerHTML = `
      <span class="ide-exp-label">${icon("info", { size: 14 })} Dòng ${clamped}:</span>
      <span class="code-explainer-body">${escapeHtml(explanation)}</span>
      <code class="mono ide-exp-code">${escapeHtml(preview)}</code>
    `;
  }

  function updatePythonCodeExplainer(textarea) {
    if (!textarea) return;
    const { lineNumber } = getTextareaCursorLine(textarea);
    updatePythonCodeExplainerForLine(lineNumber);
  }

  function cancelPresetAnimation() {
    if (presetAnimRaf !== null) {
      cancelAnimationFrame(presetAnimRaf);
      presetAnimRaf = null;
    }
    if (presetAnimResolve) {
      const res = presetAnimResolve;
      presetAnimResolve = null;
      res();
    }
  }

  function animateEnvTo(targetValues, { durationMs = 450, presetKey = "" } = {}) {
    cancelPresetAnimation();
    activePreset = presetKey;
    state.envMode = "manual";
    decreasing.pm25 = false;
    decreasing.co2 = false;
    decreasing.temp = false;
    for (const k of ["pm25", "co2", "temp"]) {
      const badge = container.querySelector(`[data-sim-scrub="${k}"]`);
      if (badge) badge.hidden = true;
    }
    updateEnvModeButtons();
    updatePresetButtons();

    const startVals = { ...state.sensors };
    const endVals = { ...state.sensors, ...targetValues };
    const t0 = performance.now();

    return new Promise((resolve) => {
      presetAnimResolve = resolve;
      const stepFrame = (now) => {
        const progress = durationMs > 0 ? Math.min(1, (now - t0) / durationMs) : 1;
        const eased = 1 - Math.pow(1 - progress, 3);
        const cur = {
          pm25: Math.round((startVals.pm25 + (endVals.pm25 - startVals.pm25) * eased) * 10) / 10,
          co2: Math.round(startVals.co2 + (endVals.co2 - startVals.co2) * eased),
          temp: Math.round((startVals.temp + (endVals.temp - startVals.temp) * eased) * 10) / 10,
          humidity: Math.round(startVals.humidity + (endVals.humidity - startVals.humidity) * eased)
        };
        Object.assign(state.sensors, cur);
        const holdUntil = Date.now() + 400;
        for (const k of Object.keys(dragHoldUntil)) dragHoldUntil[k] = holdUntil;
        for (const [k, v] of Object.entries(cur)) {
          syncSensorInputs(k, v);
        }
        if (running) {
          if (execMode === "worker") {
            workerRunner.injectStimuli({ envMode: "manual", ...cur });
          } else if (progress >= 1) {
            void liveRunner?.injectStimuli({ ...cur });
          }
        } else {
          syncIdlePreviewFromManual();
        }

        if (progress < 1) {
          presetAnimRaf = requestAnimationFrame(stepFrame);
        } else {
          presetAnimRaf = null;
          if (presetAnimResolve === resolve) presetAnimResolve = null;
          resolve();
        }
      };
      presetAnimRaf = requestAnimationFrame(stepFrame);
    });
  }

  async function applyAllManualSensors(nextValues, presetKey = "") {
    cancelPresetAnimation();
    activePreset = presetKey;
    Object.assign(state.sensors, nextValues);
    state.envMode = "manual";
    decreasing.pm25 = false;
    decreasing.co2 = false;
    decreasing.temp = false;
    const holdUntil = Date.now() + 500;
    for (const k of Object.keys(dragHoldUntil)) dragHoldUntil[k] = holdUntil;
    for (const k of ["pm25", "co2", "temp"]) {
      const badge = container.querySelector(`[data-sim-scrub="${k}"]`);
      if (badge) badge.hidden = true;
    }
    updateEnvModeButtons();
    updatePresetButtons();
    for (const [k, v] of Object.entries(state.sensors)) {
      syncSensorInputs(k, v);
    }
    if (running) {
      if (execMode === "worker") {
        workerRunner.injectStimuli({ envMode: "manual", ...state.sensors });
      } else {
        await liveRunner?.injectStimuli({ ...state.sensors });
      }
    } else {
      syncIdlePreviewFromManual();
    }
  }

  function syncSensorInputs(key, val) {
    const rangeEl = container.querySelector(`input[data-sim-stim="${key}"]`);
    const numEl = container.querySelector(`input[data-sim-stim-num="${key}"]`);
    if (rangeEl && draggingSensorKey !== key) {
      rangeEl.value = String(val);
    }
    if (numEl && document.activeElement !== numEl) {
      numEl.value = String(val);
    }
  }

  function syncIdlePreviewFromManual() {
    const m = state.sensors;
    const aqi = computeAqi(m.pm25, m.co2).score;
    state.latestFrame = {
      ...state.latestFrame,
      pm25: m.pm25,
      co2: m.co2,
      temp: m.temp,
      humidity: m.humidity,
      aqi,
      aiVolts: [
        (m.pm25 / 500) * 3.3,
        ((m.co2 - 400) / 4600) * 3.3,
        (m.temp / 50) * 3.3
      ],
      lcdLines: formatLcd1602Lines({
        lcdGreeting: state.lcdGreeting,
        pm25: m.pm25,
        co2: m.co2,
        temp: m.temp,
        humidity: m.humidity,
        page: idleLcdPage
      })
    };
    scene3d?.updateState({
      pm25: state.latestFrame.pm25,
      co2: state.latestFrame.co2,
      temp: state.latestFrame.temp,
      humidity: state.latestFrame.humidity,
      aqi: state.latestFrame.aqi,
      aiVolts: state.latestFrame.aiVolts,
      lcdLines: state.latestFrame.lcdLines
    });
    updateHudAndLcd();
  }

  function applyManualSensorValue(key, rawVal) {
    const bounds = SENSOR_BOUNDS[key];
    if (!bounds || String(rawVal).trim() === "") return;
    const parsed = Number(rawVal);
    if (!Number.isFinite(parsed)) return;
    cancelPresetAnimation();
    const val = Math.min(bounds[1], Math.max(bounds[0], parsed));
    activePreset = "";
    state.sensors[key] = val;
    state.envMode = "manual";
    decreasing[key] = false;
    dragHoldUntil[key] = Date.now() + 450;
    const badge = container.querySelector(`[data-sim-scrub="${key}"]`);
    if (badge) badge.hidden = true;
    updateEnvModeButtons();
    updatePresetButtons();
    syncSensorInputs(key, val);

    if (running) {
      if (execMode === "worker") {
        workerRunner.injectStimuli({
          envMode: "manual",
          [key]: val,
          draggingKey: draggingSensorKey === key ? key : undefined,
          dragging: draggingSensorKey === key
        });
      } else {
        liveRunner?.injectStimuli({ [key]: val });
      }
    } else {
      syncIdlePreviewFromManual();
    }
  }

  async function startExecution() {
    sirenAudio.unlock();
    cancelPresetAnimation();
    const wiringCheck = validateWiring(state.wiring);
    if (!wiringCheck.valid) {
      activeTab = "wiring";
      renderRightTabBody();
      showToast("Vui lòng xử lý xung đột cổng đấu nối trước khi chạy.", "error");
      return;
    }

    if ((state.thresholdErrors?.length || 0) > 0 && !state.pythonDetached) {
      showToast(state.thresholdErrors[0].msg, "warn");
    }

    stopExecution({ logToConsole: false });
    errorPythonLine = null;
    activePythonLine = null;
    syncPythonGutterHighlights();
    state.serialLines = [];
    state.objectivesMask = 0;
    lastRenderedObjMask = -1;
    state.latestSummary = null;
    oscilloscope.setThresholds(state.thresholds);
    oscilloscope.clear();

    const programSource = getCurrentProgramSource({ clean: false });

    setRunStatus("running");
    appendConsoleEntry({ t: 0, kind: "system", text: "Chương trình bắt đầu." });
    updatePlaybackControls();
    updateObjectivesSidebar();
    updateTabIndicators();

    if (execMode === "worker") {
      workerRunner.start({
        source: programSource,
        cfg: {
          lcdGreeting: state.lcdGreeting,
          wiring: state.wiring,
          envMode: state.envMode,
          manualScrub: true,
          initialValues: { ...state.sensors }
        },
        speed,
        traceLines: editorSubMode === "python" || state.pythonDetached
      });
    } else {
      liveRunner = new LiveMqttRun({
        dioramaId: targetDioramaId,
        scenarioId: scenario?.id,
        onFrames: handleRunnerFrames,
        onSerial: handleRunnerSerial,
        onError: (msg) => {
          setRunStatus("error");
          sirenAudio.setBuzzerActive(false);
          blocklyHandle?.clearHighlights();
          clearActuatorsForStop();
          appendConsoleEntry({ t: state.latestFrame.t ?? 0, kind: "error", text: msg });
          updatePlaybackControls();
          updateObjectivesSidebar();
          updateTabIndicators();
          showToast(msg, "error");
        }
      });
      await liveRunner.start({ lcdGreeting: state.lcdGreeting });
    }
  }

  function stopExecution({ logToConsole = true } = {}) {
    const wasRunning = running;
    const stopTime = state.latestFrame.t ?? 0;
    cancelHotReloadTimer();
    workerRunner.stop();
    liveRunner?.stop();
    liveRunner = null;
    setRunStatus("idle");
    sirenAudio.setBuzzerActive(false);
    blocklyHandle?.clearHighlights();
    activePythonLine = null;
    syncPythonGutterHighlights();
    // Preserve current environment values while safely turning OFF Quạt / Đèn / Còi
    clearActuatorsForStop();
    for (const [k, v] of Object.entries(state.sensors)) {
      syncSensorInputs(k, v);
    }
    if (logToConsole && wasRunning) {
      appendConsoleEntry({ t: stopTime, kind: "system", text: "Đã dừng" });
    }
    updatePlaybackControls();
    updateObjectivesSidebar();
    updateTabIndicators();
  }

  function assignWireSlotToPin(slotKey, pin) {
    const slotObj = WIRING_SLOTS.find((s) => s.key === slotKey);
    if (!slotObj) return;
    if (!slotObj.options.includes(pin)) {
      showToast(
        `Cổng ${pin} không tương thích với "${slotObj.label}". Hãy chọn cổng được tô sáng.`,
        "warn"
      );
      return;
    }
    activeWireSlot = slotKey;
    state.wiring[slotKey] = pin;
    renderRightTabBody();
  }

  const onClick = async (e) => {
    if (e.target?.id === "python-code-textarea") {
      updatePythonCodeExplainer(e.target);
      return;
    }

    const camBtn = e.target.closest("[data-cam]");
    if (camBtn) {
      scene3d?.setPreset(camBtn.dataset.cam);
      return;
    }

    const tabBtn = e.target.closest("[data-tab]");
    if (tabBtn) {
      activeTab = tabBtn.dataset.tab;
      drawerOpen = true;
      if (window.innerWidth <= 960) {
        mobileSheetOpen = true;
      }
      updatePanelPresentation();
      renderRightTabBody();
      return;
    }

    const presetBtn = e.target.closest("[data-sim-preset]");
    if (presetBtn) {
      const presetKey = presetBtn.dataset.simPreset;
      const preset = SIM_PRESETS[presetKey];
      if (preset) {
        await animateEnvTo(preset.values, { durationMs: 450, presetKey });
        showToast(
          `Đã chọn tình huống "${preset.label}" (PM2.5=${preset.values.pm25}, CO₂=${preset.values.co2}).`,
          "info"
        );
      }
      return;
    }

    const codeModeBtn = e.target.closest("[data-code-mode]");
    if (codeModeBtn) {
      editorSubMode = codeModeBtn.dataset.codeMode;
      renderRightTabBody();
      return;
    }

    const jumpBtn = e.target.closest("[data-jump-line], [data-jump-block]");
    if (jumpBtn) {
      jumpToCodeLocation({
        lineNo: jumpBtn.dataset.jumpLine ? Number(jumpBtn.dataset.jumpLine) : null,
        blockId: jumpBtn.dataset.jumpBlock || ""
      });
      return;
    }

    const chartChip = e.target.closest("[data-chart-filter]");
    if (chartChip) {
      chartFilter = chartChip.dataset.chartFilter || "all";
      applyChartFilterUi();
      return;
    }

    const boardPinBtn = e.target.closest("[data-board-pin]");
    if (boardPinBtn) {
      assignWireSlotToPin(activeWireSlot, boardPinBtn.dataset.boardPin);
      return;
    }

    const wireSlotRow = e.target.closest("[data-wire-slot-row]");
    if (wireSlotRow) {
      const slotKey = wireSlotRow.dataset.wireSlotRow;
      if (e.target.closest("select")) {
        activeWireSlot = slotKey;
        return;
      }
      if (activeWireSlot !== slotKey) {
        activeWireSlot = slotKey;
        renderRightTabBody();
      }
      return;
    }

    const execBtn = e.target.closest("[data-exec-mode]");
    if (execBtn) {
      const nextMode = execBtn.dataset.execMode === "live" ? "live" : "worker";
      if (nextMode !== execMode) {
        stopExecution();
        execMode = nextMode;
        for (const b of container.querySelectorAll("[data-exec-mode]")) {
          b.classList.toggle("active", b.dataset.execMode === execMode);
        }
        const pickerWrap = document.getElementById("studio-diorama-picker-wrap");
        if (pickerWrap) {
          pickerWrap.style.display = execMode === "live" ? "" : "none";
        }
      }
      return;
    }

    const envModeBtn = e.target.closest("[data-env-mode]");
    if (envModeBtn) {
      state.envMode = envModeBtn.dataset.envMode === "auto" ? "auto" : "manual";
      if (state.envMode === "auto") {
        activePreset = "";
        updatePresetButtons();
      }
      updateEnvModeButtons();
      if (running) {
        if (execMode === "worker") {
          workerRunner.injectStimuli(
            state.envMode === "auto"
              ? { envMode: "auto", clearOverrides: true }
              : { envMode: "manual", ...state.manualSensors }
          );
        } else if (state.envMode === "manual") {
          await liveRunner?.injectStimuli({ ...state.manualSensors });
        }
      }
      showToast(
        state.envMode === "auto"
          ? "Đã chuyển sang Kịch bản biến thiên tự động 60s."
          : "Đã chuyển sang chế độ Nhập số tự do.",
        "info"
      );
      return;
    }

    const btn = e.target.closest("[data-action]");
    if (!btn) return;
    const action = btn.dataset.action;

    if (action === "toggle-run" || action === "run") {
      if (running) {
        stopExecution({ logToConsole: true });
      } else {
        await startExecution();
      }
    } else if (action === "toggle-pause") {
      if (!running || execMode !== "worker") return;
      const nextPaused = !paused;
      setRunStatus(nextPaused ? "paused" : "running");
      workerRunner.setPaused(paused);
      appendConsoleEntry({
        t: state.latestFrame.t ?? 0,
        kind: "system",
        text: paused ? "Tạm dừng" : "Tiếp tục"
      });
      updatePlaybackControls();
    } else if (action === "stop") {
      stopExecution({ logToConsole: true });
    } else if (action === "reset-env") {
      await animateEnvTo(DEFAULT_ENV_SENSORS, { durationMs: 450, presetKey: "" });
      showToast("Đã đặt lại thông số môi trường về mặc định an toàn (PM2.5=38.5, CO₂=520).", "info");
    } else if (action === "reset-wiring") {
      state.wiring = { ...DEFAULT_WIRING };
      renderRightTabBody();
      showToast("Đã khôi phục cấu hình đấu nối mặc định 8 thiết bị.", "success");
    } else if (action === "toggle-drawer") {
      drawerOpen = !drawerOpen;
      updatePanelPresentation();
    } else if (action === "toggle-mobile-sheet") {
      mobileSheetOpen = !mobileSheetOpen;
      updatePanelPresentation();
    } else if (action === "close-mobile-sheet") {
      mobileSheetOpen = false;
      updatePanelPresentation();
    } else if (action === "toggle-audio") {
      sirenAudio.unlock();
      const next = sirenAudio.toggleMuted();
      btn.innerHTML = `${icon(next.muted ? "volume-x" : "volume-2", { size: 14 })} <span>${next.muted ? "Còi: Tắt" : "Còi: Bật"}</span>`;
      btn.setAttribute("aria-label", next.muted ? "Bật âm thanh còi báo động" : "Tắt âm thanh còi báo động");
      btn.setAttribute("aria-pressed", next.muted ? "false" : "true");
    } else if (action === "dismiss-onboard") {
      onboardDismissed = true;
      try {
        window.localStorage.setItem("stem_sim_onboard_dismissed", "1");
      } catch {
        // ignore
      }
      document.getElementById("studio-onboard-tip")?.remove();
    } else if (action === "toggle-console-drawer") {
      consoleOpen = !consoleOpen;
      if (consoleOpen) consoleUnread = 0;
      renderConsoleDrawer();
      requestAnimationFrame(() => blocklyHandle?.resize());
    } else if (action === "clear-console") {
      consoleEntries = [];
      consoleUnread = 0;
      renderConsoleDrawer();
    } else if (action === "load-starter-code") {
      state.thresholds = { ...DEFAULT_THRESHOLDS };
      state.blocks = { ...DEFAULT_STARTER_BLOCKS };
      state.thresholdErrors = [];
      state.pythonDetached = false;
      errorPythonLine = null;
      if (editorSubMode === "blockly" && blocklyHandle) {
        blocklyHandle.resetToStarter(DEFAULT_THRESHOLDS, DEFAULT_STARTER_BLOCKS);
      } else {
        state.blocklyState = null;
        state.pythonCode = DEFAULT_STARTER_PYTHON;
        state.executablePython = DEFAULT_STARTER_PYTHON;
        renderRightTabBody();
      }
      oscilloscope.setThresholds(state.thresholds);
      showToast("Đã tạo code mẫu Trạm Quan Trắc STEM!", "success");
    } else if (action === "clear-code") {
      if (running) {
        stopExecution({ logToConsole: false });
      }
      state.thresholdErrors = [];
      state.pythonDetached = false;
      errorPythonLine = null;
      if (editorSubMode === "blockly" && blocklyHandle) {
        blocklyHandle.clearWorkspace();
      } else {
        state.blocklyState = { blocks: { languageVersion: 0, blocks: [] } };
        state.pythonCode = "";
        state.executablePython = "";
        renderRightTabBody();
      }
      showToast("Đã xoá toàn bộ code — em có thể tự tạo lại từ đầu!", "info");
    } else if (action === "submit-program") {
      await submitProgram();
    } else if (action === "sync-blocks-to-python") {
      state.pythonDetached = false;
      errorPythonLine = null;
      editorSubMode = "blockly";
      renderRightTabBody();
      if (blocklyHandle) {
        state.pythonCode = blocklyHandle.getCleanPython();
        state.executablePython = blocklyHandle.getExecutablePython();
      }
      if (running) scheduleHotReloadRunningProgram(60);
      showToast("Đã đồng bộ lại chương trình từ khối kéo thả.", "success");
    } else if (action === "reset-python") {
      blocklyDirty = false;
      state.pythonDetached = false;
      errorPythonLine = null;
      state.thresholds = { ...DEFAULT_THRESHOLDS };
      state.lcdGreeting = DEFAULT_THRESHOLDS.lcdLine1;
      state.thresholdErrors = [];
      state.blocks = { ...DEFAULT_STARTER_BLOCKS };
      state.blocklyState = null;
      state.pythonCode = scenario?.starterPython || DEFAULT_STARTER_PYTHON;
      oscilloscope.setThresholds(state.thresholds);
      if (!running) syncIdlePreviewFromManual();
      if (activeTab === "code" && editorSubMode === "blockly" && blocklyHandle) {
        blocklyHandle.resetToStarter(state.thresholds, state.blocks);
      } else {
        renderRightTabBody();
      }
      updateTabIndicators();
      if (running) scheduleHotReloadRunningProgram(60);
      showToast("Đã khôi phục khối lệnh & mã Python bài mẫu Kịch bản #11.", "info");
    } else if (action === "clear-serial") {
      state.serialLines = [];
      const consoleEl = document.getElementById("studio-serial");
      if (consoleEl) consoleEl.textContent = "";
    } else if (action === "pulse-di1") {
      scene3d?.updateState({ buttonPressed: true });
      if (running) {
        if (execMode === "worker") workerRunner.injectStimuli({ buttonPress: true });
        else await liveRunner?.injectStimuli({ buttonPress: true });
      } else {
        idleLcdPage = 1 - idleLcdPage;
        syncIdlePreviewFromManual();
      }
    } else if (action === "randomize-stim") {
      const next = {
        pm25: Math.round(Math.random() * 320 * 2) / 2,
        co2: Math.round(420 + Math.random() * 1980),
        temp: Math.round((18 + Math.random() * 24) * 2) / 2,
        humidity: Math.round(30 + Math.random() * 60)
      };
      await animateEnvTo(next, { durationMs: 450, presetKey: "" });
    } else if (action === "save-greeting-db") {
      await sendLcdGreetingToStation();
    }
  };

  const onDragStart = (e) => {
    const row = e.target.closest("[data-wire-slot-row]");
    if (!row) return;
    draggedSlotKey = row.dataset.wireSlotRow;
    activeWireSlot = draggedSlotKey;
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", draggedSlotKey);
    }
    const slotObj = WIRING_SLOTS.find((s) => s.key === draggedSlotKey);
    for (const r of container.querySelectorAll("[data-wire-slot-row]")) {
      r.classList.toggle("active-slot", r.dataset.wireSlotRow === draggedSlotKey);
    }
    if (slotObj) {
      for (const pinEl of container.querySelectorAll("[data-board-pin]")) {
        const compatible = slotObj.options.includes(pinEl.dataset.boardPin);
        pinEl.classList.toggle("selectable", compatible);
        pinEl.dataset.compatible = compatible ? "true" : "false";
      }
    }
  };

  const onDragOver = (e) => {
    const pinEl = e.target.closest("[data-board-pin]");
    if (!pinEl) return;
    e.preventDefault();
    if (e.dataTransfer) {
      e.dataTransfer.dropEffect = pinEl.dataset.compatible === "true" ? "move" : "none";
    }
  };

  const onDrop = (e) => {
    const pinEl = e.target.closest("[data-board-pin]");
    if (!pinEl) return;
    e.preventDefault();
    const slotKey = e.dataTransfer?.getData("text/plain") || draggedSlotKey || activeWireSlot;
    draggedSlotKey = null;
    assignWireSlotToPin(slotKey, pinEl.dataset.boardPin);
  };

  const onDragEnd = () => {
    draggedSlotKey = null;
  };

  const onPointerDown = (e) => {
    const stimKey = e.target?.dataset?.simStim;
    if (!stimKey) return;
    cancelPresetAnimation();
    draggingSensorKey = stimKey;
    decreasing[stimKey] = false;
    dragHoldUntil[stimKey] = Date.now() + 1200;
    const badge = container.querySelector(`[data-sim-scrub="${stimKey}"]`);
    if (badge) badge.hidden = true;
    // Automatically switch Kịch bản 60s -> Tự nhập số while user drags slider
    if (state.envMode !== "manual") {
      state.envMode = "manual";
      updateEnvModeButtons();
    }
    if (running && execMode === "worker") {
      workerRunner.injectStimuli({
        envMode: "manual",
        draggingKey: stimKey,
        dragging: true
      });
    }
  };

  const releaseDrag = () => {
    if (!draggingSensorKey) return;
    const key = draggingSensorKey;
    draggingSensorKey = null;
    dragHoldUntil[key] = Date.now() + 500;
    if (running && execMode === "worker") {
      workerRunner.injectStimuli({
        draggingKey: key,
        dragging: false,
        [key]: state.sensors[key]
      });
    }
  };

  const onInput = (e) => {
    const target = e.target;
    if (target.id === "studio-audio-volume") {
      sirenAudio.unlock();
      sirenAudio.setVolume(Number(target.value) / 100);
      return;
    }

    if (target.id === "python-code-textarea") {
      const wasDetached = state.pythonDetached;
      state.pythonCode = target.value;
      state.pythonDetached = true;
      errorPythonLine = null;
      state.thresholds = extractThresholdsFromPython(target.value, state.thresholds);
      oscilloscope.setThresholds(state.thresholds);
      if (running) scheduleHotReloadRunningProgram(220);
      if (!wasDetached) {
        const cursorPos = target.selectionStart;
        const scrollY = target.scrollTop;
        renderRightTabBody();
        const ta = document.getElementById("python-code-textarea");
        if (ta) {
          ta.focus();
          ta.setSelectionRange(cursorPos, cursorPos);
          ta.scrollTop = scrollY;
          const gutter = document.getElementById("python-line-numbers");
          if (gutter) gutter.scrollTop = scrollY;
          updatePythonCodeExplainer(ta);
        }
        return;
      }
      updatePythonLineNumbers(target.value);
      updatePythonCodeExplainer(target);
      return;
    }

    if (target.id === "studio-scrubber") {
      const idx = Number(target.value);
      const item = workerRunner.getFrameAt(idx);
      if (item) {
        applyFrameToUi(item.frame, item.lcdLines, { forceSliderSync: true });
        const lbl = document.getElementById("studio-scrubber-label");
        if (lbl) lbl.textContent = `${idx + 1} / ${workerRunner.frames.length}`;
      }
      return;
    }

    const stimKey = target.dataset?.simStim || target.dataset?.simStimNum;
    if (stimKey) {
      applyManualSensorValue(stimKey, target.value);
      return;
    }
  };

  const onChange = (e) => {
    const target = e.target;
    const numKey = target.dataset?.simStimNum;
    if (numKey) {
      applyManualSensorValue(numKey, target.value);
      const clamped = state.sensors[numKey];
      if (clamped !== undefined && String(target.value) !== String(clamped)) {
        target.value = String(clamped);
      }
      return;
    }
    if (target.id === "studio-speed") {
      speed = Number(target.value);
      workerRunner.setSpeed(speed);
      updatePlaybackControls();
    } else if (target.id === "studio-diorama-select") {
      targetDioramaId = target.value;
    } else if (target.id === "wiring-controller") {
      state.controllerId = target.value;
    } else if (target.dataset?.wireSlot) {
      activeWireSlot = target.dataset.wireSlot;
      state.wiring[target.dataset.wireSlot] = target.value;
      renderRightTabBody();
    }
  };

  async function initData() {
    try {
      const [scen, dioRes] = await Promise.all([
        catalogApi.getScenario(SCENARIO_11_SLUG),
        dioramasApi.list()
      ]);
      scenario = scen;
      dioramas = dioRes.data || [];
      if (!targetDioramaId && dioramas.length > 0) {
        targetDioramaId = dioramas[0].id;
      }

      const dioSelect = document.getElementById("studio-diorama-select");
      if (dioSelect) {
        dioSelect.innerHTML =
          dioramas.length === 0
            ? `<option value="">-- Chưa có sa bàn --</option>`
            : dioramas
                .map(
                  (d) =>
                    `<option value="${escapeHtml(d.id)}" ${d.id === targetDioramaId ? "selected" : ""}>${escapeHtml(d.name)}</option>`
                )
                .join("");
        const activeDio = dioramas.find((d) => d.id === targetDioramaId);
        if (activeDio?.lcdGreeting && !blocklyDirty && !state.pythonDetached) {
          state.lcdGreeting = activeDio.lcdGreeting;
          state.thresholds.lcdLine1 = activeDio.lcdGreeting;
          state.blocklyState = null;
          state.latestFrame.lcdLines = formatLcd1602Lines({
            lcdGreeting: state.lcdGreeting,
            pm25: state.latestFrame.pm25,
            co2: state.latestFrame.co2
          });
        }
      }

      if (scenario?.id) {
        const runsRes = await catalogApi.listRuns(scenario.id);
        runsHistory = runsRes.data || [];
      }

      updateObjectivesSidebar();
      updateHudAndLcd();
      if (!blocklyDirty) {
        renderRightTabBody();
      }
    } catch (err) {
      showToast(err.message || "Không tải được dữ liệu Kịch bản #11.", "error");
    }
  }

  sirenAudio.preload();
  renderShell();
  const stage = document.getElementById("studio-3d-stage");
  scene3d = new StationScene3D(stage);
  if (preloadedScenario) {
    scene3d.updateState({
      pm25: state.latestFrame.pm25,
      co2: state.latestFrame.co2,
      temp: state.latestFrame.temp,
      humidity: state.latestFrame.humidity,
      aqi: state.latestFrame.aqi,
      lcdLines: state.latestFrame.lcdLines
    });
    updateHudAndLcd();
    showToast(`Đã nạp tình huống: ${preloadedScenario.title} — bấm Chạy thử để quan sát!`, "info");
  }

  if (typeof ResizeObserver !== "undefined") {
    const rightPanelEl = document.getElementById("studio-panel-right");
    if (rightPanelEl) {
      resizeObserver = new ResizeObserver(() => {
        if (activeTab === "charts") oscilloscope.draw();
        if (activeTab === "code") blocklyHandle?.resize();
      });
      resizeObserver.observe(rightPanelEl);
    }
  }

  const onKeyUp = (e) => {
    if (e.target?.id === "python-code-textarea") {
      updatePythonCodeExplainer(e.target);
    }
  };

  const onKeyDown = (e) => {
    if (e.target?.id === "python-code-textarea" && e.key === "Tab") {
      e.preventDefault();
      const ta = e.target;
      const start = ta.selectionStart;
      const end = ta.selectionEnd;
      const nextVal = `${ta.value.slice(0, start)}    ${ta.value.slice(end)}`;
      ta.value = nextVal;
      ta.setSelectionRange(start + 4, start + 4);
      ta.dispatchEvent(new Event("input", { bubbles: true }));
      return;
    }
    if (e.key === "Escape" && (rightExpanded || mobileSheetOpen)) {
      rightExpanded = false;
      mobileSheetOpen = false;
      updatePanelPresentation();
    }
  };

  const topbarTransportEl = document.getElementById("sim-topbar-transport");
  topbarTransportEl?.addEventListener("click", onClick);
  topbarTransportEl?.addEventListener("input", onInput);
  topbarTransportEl?.addEventListener("change", onChange);

  container.addEventListener("click", onClick);
  container.addEventListener("pointerdown", onPointerDown);
  container.addEventListener("touchstart", onPointerDown, { passive: true });
  container.addEventListener("keyup", onKeyUp);
  container.addEventListener("input", onInput);
  container.addEventListener("change", onChange);
  container.addEventListener("dragstart", onDragStart);
  container.addEventListener("dragover", onDragOver);
  container.addEventListener("drop", onDrop);
  container.addEventListener("dragend", onDragEnd);
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("pointerup", releaseDrag);
  window.addEventListener("pointercancel", releaseDrag);
  window.addEventListener("touchend", releaseDrag);

  const unsubTheme = onThemeChange((mode) => {
    const shell = document.getElementById("studio-ide-shell");
    if (shell) {
      shell.classList.toggle("ide-theme-dark", mode === "dark");
      shell.classList.toggle("ide-theme-light", mode === "light");
    }
    if (activeTab === "charts") {
      oscilloscope.draw();
    }
  });

  updateObjectivesSidebar();
  renderRightTabBody();
  initData();

  return () => {
    cancelPresetAnimation();
    cancelHotReloadTimer();
    unsubTheme();
    stopExecution({ logToConsole: false });
    sirenAudio.stopImmediate();
    if (blocklyHandle) {
      blocklyHandle.dispose();
      blocklyHandle = null;
    }
    resizeObserver?.disconnect();
    resizeObserver = null;
    scene3d?.dispose();
    topbarTransportEl?.removeEventListener("click", onClick);
    topbarTransportEl?.removeEventListener("input", onInput);
    topbarTransportEl?.removeEventListener("change", onChange);
    if (topbarTransportEl) topbarTransportEl.innerHTML = "";
    const topbarClockEl = document.getElementById("sim-topbar-clock");
    if (topbarClockEl) topbarClockEl.innerHTML = "";
    container.removeEventListener("click", onClick);
    container.removeEventListener("pointerdown", onPointerDown);
    container.removeEventListener("touchstart", onPointerDown);
    container.removeEventListener("keyup", onKeyUp);
    container.removeEventListener("input", onInput);
    container.removeEventListener("change", onChange);
    container.removeEventListener("dragstart", onDragStart);
    container.removeEventListener("dragover", onDragOver);
    container.removeEventListener("drop", onDrop);
    container.removeEventListener("dragend", onDragEnd);
    window.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("pointerup", releaseDrag);
    window.removeEventListener("pointercancel", releaseDrag);
    window.removeEventListener("touchend", releaseDrag);
  };
}
