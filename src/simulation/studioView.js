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
  blocksToPython,
  computeAqi,
  formatLcd1602Lines,
  validateWiring
} from "../data/scenario11.js";
import { icon } from "../icons.js";
import { StationScene3D } from "../scene/station3d.js";
import { F, FRAME_STRIDE } from "../sim/frameLayout.js";
import { LiveMqttRun, WorkerSimRun } from "../sim/simClient.js";
import { mountBlocklyEditor } from "./blocklyEditor.js";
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
  { id: "all", label: "Tất cả (4 kênh)", channels: ["ch1", "ch2", "ch3", "ch4"] },
  { id: "air", label: "PM2.5 & CO₂", channels: ["ch1", "ch2"] },
  { id: "env_io", label: "Nhiệt & Thiết bị", channels: ["ch3", "ch4"] },
  { id: "ch1", label: "Kênh 1", channels: ["ch1"] },
  { id: "ch2", label: "Kênh 2", channels: ["ch2"] },
  { id: "ch3", label: "Kênh 3", channels: ["ch3"] },
  { id: "ch4", label: "Kênh 4", channels: ["ch4"] }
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

const STEP_TO_TAB = {
  1: "wiring",
  2: "code",
  3: "config",
  4: "charts",
  5: "grading"
};

const TAB_TO_STEP = {
  wiring: 1,
  code: 2,
  config: 3,
  charts: 4,
  grading: 5
};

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
    explain: () => "Lấy câu lời chào LCD đã cài ở tab Ngưỡng để chuẩn bị hiển thị lên dòng 1 màn hình."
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

export function renderSimulationStudio(container) {
  const urlParams = new URLSearchParams(window.location.search);
  let targetDioramaId = urlParams.get("dioramaId") || "";

  let scenario = null;
  let dioramas = [];
  let runsHistory = [];
  let scene3d = null;
  let cleanupBlockly = null;
  let resizeObserver = null;
  let activeTab = "code"; // "wiring" | "code" | "config" | "charts" | "grading"
  let editorSubMode = "blockly"; // "blockly" | "python"
  let execMode = "worker"; // "worker" | "live"
  let running = false;
  let speed = 1;
  let audioEnabled = false;
  let audioCtx = null;
  let lastBeepMs = 0;
  let lastRenderedObjMask = -1;
  let rightExpanded = false;
  let mobileSheetOpen = false;
  let currentStep = 2;
  let activePreset = "";
  let activeWireSlot = WIRING_SLOTS[0].key;
  let chartFilter = "all";
  let draggedSlotKey = null;

  const state = {
    controllerId: CONTROLLERS[0].id,
    wiring: { ...DEFAULT_WIRING },
    lcdGreeting: "Tram Quan Trac",
    envMode: "manual",
    manualSensors: {
      pm25: 38.5,
      co2: 520,
      temp: 27.8,
      humidity: 64
    },
    blocks: { ...DEFAULT_STARTER_BLOCKS },
    pythonCode: DEFAULT_STARTER_PYTHON,
    objectivesMask: 0,
    latestSummary: null,
    serialLines: [],
    latestFrame: {
      t: 0,
      pm25: 38.5,
      co2: 520,
      temp: 27.8,
      humidity: 64,
      aqi: 39,
      fanOn: false,
      ledOn: false,
      buzzerOn: false,
      diMask: 0,
      doMask: 0,
      aiVolts: [0.25, 0.09, 1.83],
      lcdLines: ["Tram Quan Trac  ", "PM:38 CO2:520   "]
    }
  };

  const SENSOR_BOUNDS = {
    pm25: [0, 500],
    co2: [400, 5000],
    temp: [0, 50],
    humidity: [20, 100]
  };

  const oscilloscope = new OscilloscopePanel();
  oscilloscope.setThresholds(state.blocks);

  const workerRunner = new WorkerSimRun({
    onFrames: handleRunnerFrames,
    onSerial: handleRunnerSerial,
    onDone: handleRunnerDone,
    onError: (msg) => {
      running = false;
      updatePlaybackControls();
      updateObjectivesSidebar();
      updateStepper();
      showToast(msg || "Lỗi chạy mô phỏng.", "error");
    }
  });

  let liveRunner = null;

  function maybePlayBuzzer(buzzerOn) {
    if (!audioEnabled || !buzzerOn) return;
    const now = performance.now();
    if (now - lastBeepMs < 650) return;
    lastBeepMs = now;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!audioCtx) audioCtx = new Ctx();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = "square";
      osc.frequency.value = 1760;
      gain.gain.value = 0.03;
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.14);
    } catch {
      // ignore audio context block
    }
  }

  function applyFrameToUi(frame, lcdLines) {
    state.latestFrame = {
      t: frame[F.T],
      pm25: frame[F.PM25],
      co2: frame[F.CO2],
      temp: frame[F.TEMP_C],
      humidity: frame[F.HUM_PCT],
      aqi: frame[F.AQI],
      fanOn: frame[F.FAN_SPEED] > 0.5,
      ledOn: frame[F.LED_ON] > 0.5,
      buzzerOn: frame[F.BUZZER_ON] > 0.5,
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

    maybePlayBuzzer(state.latestFrame.buzzerOn);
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
  }

  async function handleRunnerDone(summary) {
    running = false;
    state.latestSummary = summary;
    for (let i = 0; i < (summary?.results?.length || 0); i++) {
      if (summary.results[i].passed) state.objectivesMask |= 1 << i;
    }
    lastRenderedObjMask = state.objectivesMask;
    updatePlaybackControls();
    updateObjectivesSidebar();
    updateStepper();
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

  function renderStepperHtml() {
    const wiringValid = validateWiring(state.wiring).valid;
    const hasRan = Boolean(state.latestSummary || workerRunner.frames.length > 0);
    const allPassed = Boolean(state.latestSummary?.passed);

    const steps = [
      {
        num: 1,
        label: "1. Khám phá",
        active: activeTab === "wiring" && !running,
        done: wiringValid
      },
      {
        num: 2,
        label: "2. Lập trình",
        active: activeTab === "code" && !running,
        done:
          Boolean(state.pythonCode?.trim()) &&
          (hasRan || running || activeTab === "config" || activeTab === "charts" || activeTab === "grading")
      },
      {
        num: 3,
        label: "3. Đặt ngưỡng",
        active: activeTab === "config" && !running,
        done: hasRan || activeTab === "charts" || activeTab === "grading"
      },
      {
        num: 4,
        label: "4. Chạy thử",
        active: running || activeTab === "charts",
        done: hasRan && !running
      },
      {
        num: 5,
        label: "5. Kết quả",
        active: activeTab === "grading" && !running,
        done: allPassed
      }
    ];

    return steps
      .map(
        (st) => `
      <button
        type="button"
        class="stepper-item${st.active ? " active" : st.done ? " done" : ""}"
        data-step="${st.num}"
        aria-current="${st.active ? "step" : "false"}"
      >
        ${st.done && !st.active ? icon("check", { size: 14 }) : ""}
        <span>${escapeHtml(st.label)}</span>
      </button>`
      )
      .join("");
  }

  function updateStepper() {
    const el = document.getElementById("studio-stepper");
    if (el) el.innerHTML = renderStepperHtml();
  }

  function updatePanelPresentation() {
    const rightPanel = document.getElementById("studio-panel-right");
    if (rightPanel) {
      rightPanel.classList.toggle("is-expanded", rightExpanded);
      rightPanel.classList.toggle("mobile-open", mobileSheetOpen);
    }

    const expandBtn = container.querySelector("[data-action='toggle-expand-editor']");
    if (expandBtn) {
      expandBtn.innerHTML = `${icon(rightExpanded ? "minimize" : "maximize", { size: 16 })} <span>${rightExpanded ? "Thu gọn" : "Mở rộng"}</span>`;
      expandBtn.setAttribute("aria-label", rightExpanded ? "Thu gọn khung thực hành" : "Mở rộng khung thực hành toàn màn hình");
      expandBtn.setAttribute("aria-pressed", rightExpanded ? "true" : "false");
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

    if (activeTab === "charts") {
      requestAnimationFrame(() => oscilloscope.draw());
    }
  }

  function renderShell() {
    container.innerHTML = `
      <div class="studio-layout-2col">
        <!-- LEFT PANEL: 3D Station, Playback, LCD+HUD, Environmental Controls, Execution Mode & Mission Progress -->
        <section class="studio-panel-left">
          <div class="card" style="padding:0.65rem 0.85rem">
            <div class="row-wrap" style="justify-content:space-between;gap:0.5rem">
              <div style="min-width:0;flex:1">
                <div class="row-wrap" style="gap:0.45rem;margin-bottom:0.25rem">
                  <span class="badge badge-on">Thử thách STEM · Khoa học tự nhiên · Lớp 6–9</span>
                </div>
                <h2 style="margin:0 0 0.25rem;font-size:1.02rem" id="studio-mission-title">Trạm quan trắc môi trường – Người bảo vệ không khí sạch</h2>
                <p style="font-size:0.8rem;color:var(--text-muted);margin:0;line-height:1.45" id="studio-mission-story">
                  Bụi mịn và khí CO₂ tích tụ trong lớp học không thể nhìn thấy bằng mắt thường. Hãy lập trình trạm thu thập PM2.5, CO₂, nhiệt độ, độ ẩm, hiển thị lên màn hình LCD và tự động điều khiển quạt, đèn, còi khi chất lượng không khí thay đổi.
                </p>
              </div>
            </div>
          </div>

          <div class="viewport-box studio-viewport" id="studio-3d-stage">
            <div class="viewport-overlay-top">
              <div class="camera-bar">
                <button class="cam-btn" type="button" data-cam="overview">${icon("camera", { size: 14 })} <span>Quan sát trạm</span></button>
                <button class="cam-btn" type="button" data-cam="lcd">${icon("monitor", { size: 14 })} <span>Xem cảm biến &amp; màn hình</span></button>
                <button class="cam-btn" type="button" data-cam="board">${icon("cpu", { size: 14 })} <span>Bộ não ESP32</span></button>
              </div>
              <span
                id="studio-aqi-pill"
                class="aqi-pill aqi-good"
                title="Trạng thái chất lượng không khí mô phỏng (tính từ PM2.5 và CO₂)"
              >AQI 39 · Tốt</span>
            </div>
          </div>

          <div class="studio-toolbar">
            <div class="row-wrap" id="studio-playback" style="gap:0.45rem">
              <button
                class="btn ${running ? "btn-danger-solid" : "btn-success"}"
                type="button"
                data-action="toggle-run"
                data-testid="run-sim-btn"
                data-running="${running ? "true" : "false"}"
              >
                ${running ? `${icon("square", { size: 16 })} <span>Dừng mô phỏng</span>` : `${icon("play", { size: 16 })} <span>Chạy thử chương trình</span>`}
              </button>
              <select class="select" style="width:auto;min-height:40px;padding:0.35rem 0.6rem;font-size:0.84rem" id="studio-speed" title="Tốc độ mô phỏng" aria-label="Tốc độ mô phỏng">
                <option value="0.5">0.5×</option>
                <option value="1" selected>1×</option>
                <option value="2">2×</option>
                <option value="4">4×</option>
                <option value="0">Tức thì</option>
              </select>
            </div>
            <div class="row-wrap" style="gap:0.45rem">
              <button class="btn" type="button" data-action="pulse-di1">
                ${icon("circle-dot", { size: 16 })} <span>Đổi trang LCD</span>
              </button>
              <button
                class="btn"
                type="button"
                data-action="toggle-audio"
                id="btn-audio-toggle"
                aria-label="${audioEnabled ? "Tắt âm thanh còi báo động" : "Bật âm thanh còi báo động"}"
                aria-pressed="${audioEnabled ? "true" : "false"}"
              >
                ${icon(audioEnabled ? "volume-2" : "volume-x", { size: 16 })} <span>${audioEnabled ? "Âm còi: Bật" : "Âm còi: Tắt"}</span>
              </button>
            </div>
            <div class="row-wrap" id="studio-scrubber-wrap" style="display:none;width:100%;margin-top:0.2rem">
              <span style="font-size:0.78rem;color:var(--text-muted);font-weight:600">Tiến trình mô phỏng:</span>
              <input type="range" id="studio-scrubber" min="0" max="0" value="0" style="flex:1" disabled aria-label="Thanh tua lại mô phỏng" />
              <span class="mono" id="studio-scrubber-label" style="font-size:0.78rem">0 / 0</span>
            </div>
          </div>

          <div class="studio-lcd-hud">
            <div class="lcd-widget" id="studio-lcd">
              <div class="lcd-line">Tram Quan Trac  </div>
              <div class="lcd-line">PM:38 CO2:520   </div>
            </div>
            <div class="hud-strip" id="studio-hud">
              <div class="hud-metric"><div class="hud-label">Lượng bụi mịn</div><div class="hud-val" id="hud-pm25">38.5 µg/m³</div></div>
              <div class="hud-metric"><div class="hud-label">Lượng khí CO₂</div><div class="hud-val" id="hud-co2">520 ppm</div></div>
              <div class="hud-metric"><div class="hud-label">Nóng–lạnh / Ẩm</div><div class="hud-val" id="hud-th">27.8°C · 64%</div></div>
              <div class="hud-metric" title="Quạt (DO1) / Đèn (DO2) / Còi (DO3)"><div class="hud-label">Trạng thái thiết bị</div><div class="hud-val" id="hud-do" title="Quạt (DO1) / Đèn (DO2) / Còi (DO3)">0 / 0 / 0</div></div>
              <div class="hud-metric"><div class="hud-label">Thời gian mô phỏng</div><div class="hud-val" id="hud-t">0.0 s</div></div>
            </div>
          </div>

          <div class="card" style="padding:0.7rem 0.85rem">
            <div class="card-header" style="margin-bottom:0.35rem;gap:0.45rem;flex-wrap:wrap">
              <h3 class="card-title" style="font-size:0.9rem;display:inline-flex;align-items:center;gap:0.4rem">
                ${icon("wind", { size: 17 })}
                <span>Thử thay đổi môi trường</span>
              </h3>
              <div class="row-wrap" style="gap:0.4rem">
                <div class="seg-group" role="group" aria-label="Chế độ thông số môi trường">
                  <button class="seg-btn ${state.envMode === "manual" ? "active" : ""}" type="button" data-env-mode="manual" data-testid="env-mode-manual">
                    ${icon("sliders", { size: 14 })} <span>Tự nhập số</span>
                  </button>
                  <button class="seg-btn ${state.envMode === "auto" ? "active" : ""}" type="button" data-env-mode="auto" data-testid="env-mode-auto">
                    ${icon("activity", { size: 14 })} <span>Kịch bản 60s</span>
                  </button>
                </div>
                <button class="btn btn-sm" type="button" data-action="randomize-stim" data-testid="randomize-stim-btn">
                  ${icon("shuffle", { size: 14 })} <span>Ngẫu nhiên</span>
                </button>
              </div>
            </div>
            <p style="font-size:0.8rem;color:var(--text-muted);margin:0 0 0.5rem">
              Thay đổi thông số bên dưới hoặc chọn nhanh một tình huống để xem quạt, đèn và còi phản ứng thế nào!
            </p>
            <div class="env-presets row-wrap" style="margin-bottom:0.55rem;gap:0.4rem" role="group" aria-label="Chọn nhanh tình huống môi trường">
              ${Object.entries(SIM_PRESETS)
                .map(
                  ([key, p]) => `
                <button
                  class="btn btn-sm${activePreset === key ? " btn-primary" : ""}"
                  type="button"
                  data-sim-preset="${key}"
                  aria-pressed="${activePreset === key ? "true" : "false"}"
                >
                  ${icon(p.icon, { size: 14 })} <span>${escapeHtml(p.label)}</span>
                </button>`
                )
                .join("")}
            </div>
            <div class="stimuli-grid">
              <div class="slider-card">
                <div class="slider-head">
                  <span style="display:inline-flex;align-items:center;gap:0.3rem">${icon("wind", { size: 14 })} PM2.5 (µg/m³)</span>
                  <input class="input mono" type="number" min="0" max="500" step="0.5" value="${state.manualSensors.pm25}" data-sim-stim-num="pm25" data-testid="stim-num-pm25" aria-label="PM2.5" style="width:82px;padding:0.2rem 0.4rem;font-size:0.82rem" />
                </div>
                <input type="range" min="0" max="500" step="1" value="${state.manualSensors.pm25}" data-sim-stim="pm25" aria-label="Thanh trượt PM2.5" />
              </div>
              <div class="slider-card">
                <div class="slider-head">
                  <span style="display:inline-flex;align-items:center;gap:0.3rem">${icon("cloud", { size: 14 })} CO₂ (ppm)</span>
                  <input class="input mono" type="number" min="400" max="5000" step="10" value="${state.manualSensors.co2}" data-sim-stim-num="co2" data-testid="stim-num-co2" aria-label="CO2" style="width:82px;padding:0.2rem 0.4rem;font-size:0.82rem" />
                </div>
                <input type="range" min="400" max="5000" step="10" value="${state.manualSensors.co2}" data-sim-stim="co2" aria-label="Thanh trượt CO2" />
              </div>
              <div class="slider-card">
                <div class="slider-head">
                  <span style="display:inline-flex;align-items:center;gap:0.3rem">${icon("thermometer", { size: 14 })} Nhiệt độ (°C)</span>
                  <input class="input mono" type="number" min="0" max="50" step="0.5" value="${state.manualSensors.temp}" data-sim-stim-num="temp" data-testid="stim-num-temp" aria-label="Nhiệt độ" style="width:82px;padding:0.2rem 0.4rem;font-size:0.82rem" />
                </div>
                <input type="range" min="0" max="50" step="0.5" value="${state.manualSensors.temp}" data-sim-stim="temp" aria-label="Thanh trượt Nhiệt độ" />
              </div>
              <div class="slider-card">
                <div class="slider-head">
                  <span style="display:inline-flex;align-items:center;gap:0.3rem">${icon("droplets", { size: 14 })} Độ ẩm (%)</span>
                  <input class="input mono" type="number" min="20" max="100" step="1" value="${state.manualSensors.humidity}" data-sim-stim-num="humidity" data-testid="stim-num-humidity" aria-label="Độ ẩm" style="width:82px;padding:0.2rem 0.4rem;font-size:0.82rem" />
                </div>
                <input type="range" min="20" max="100" step="1" value="${state.manualSensors.humidity}" data-sim-stim="humidity" aria-label="Thanh trượt Độ ẩm" />
              </div>
            </div>
          </div>

          <div class="card" style="padding:0.75rem 0.85rem">
            <div class="row-wrap" style="justify-content:space-between;align-items:flex-end;gap:0.65rem;margin-bottom:0.75rem">
              <div class="field" style="flex:1;min-width:220px">
                <label>Chế độ chạy</label>
                <div class="seg-group" role="group" aria-label="Chế độ chạy">
                  <button
                    class="seg-btn ${execMode === "worker" ? "active" : ""}"
                    type="button"
                    data-exec-mode="worker"
                    title="Chạy thử trạm mà không cần kết nối thiết bị thật"
                  >
                    ${icon("cpu", { size: 15 })} <span>Chế độ mô phỏng</span>
                  </button>
                  <button class="seg-btn ${execMode === "live" ? "active" : ""}" type="button" data-exec-mode="live">
                    ${icon("wifi", { size: 15 })} <span>Kết nối thiết bị thật</span>
                  </button>
                </div>
              </div>

              <div class="field" style="flex:1;min-width:210px;${execMode === "live" ? "" : "display:none"}" id="studio-diorama-picker-wrap">
                <label for="studio-diorama-select">Chọn Trạm 3D kết nối</label>
                <select class="select" id="studio-diorama-select"></select>
              </div>
            </div>

            <div id="studio-objectives-summary" style="margin-bottom:0.65rem"></div>
            <div id="studio-objectives" style="display:flex;flex-direction:column;gap:0.42rem"></div>
            <p class="sim-disclaimer" style="margin:0.55rem 0 0;font-size:0.78rem;line-height:1.45;color:var(--text-muted);background:var(--surface-alt);border:1px solid var(--border);border-radius:var(--radius-sm);padding:0.45rem 0.65rem">
              ${escapeHtml(SIM_DISCLAIMER_TEXT)}
            </p>
          </div>
        </section>

        <!-- RIGHT PANEL: Stepper, Expand/Mobile Header & 5 Tabs in 1 Row -->
        <aside class="studio-panel-right" id="studio-panel-right">
          <div class="studio-right-header" style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem">
            <div class="stepper-bar" id="studio-stepper" style="flex:1;min-width:0" aria-label="Tiến trình học tập 5 bước"></div>
            <div class="row-wrap" style="gap:0.35rem;flex-shrink:0;flex-wrap:nowrap">
              <button
                type="button"
                class="btn btn-sm"
                data-action="toggle-expand-editor"
                aria-label="Mở rộng khung thực hành toàn màn hình"
                aria-pressed="false"
              >
                ${icon("maximize", { size: 16 })} <span>Mở rộng</span>
              </button>
              <button
                type="button"
                class="btn btn-sm studio-mobile-close"
                data-action="close-mobile-sheet"
                aria-label="Đóng bảng lập trình"
                style="display:none"
              >
                ${icon("x", { size: 16 })}
              </button>
            </div>
          </div>

          <div class="tab-bar" id="studio-tabs" style="flex-wrap:nowrap;overflow-x:auto">
            <button class="tab-btn" type="button" data-tab="wiring" style="padding:0.38rem 0.45rem;font-size:0.8125rem">${icon("plug", { size: 15 })} <span>Đấu nối</span></button>
            <button class="tab-btn active" type="button" data-tab="code" style="padding:0.38rem 0.45rem;font-size:0.8125rem">${icon("code", { size: 15 })} <span>Lập trình</span></button>
            <button class="tab-btn" type="button" data-tab="config" style="padding:0.38rem 0.45rem;font-size:0.8125rem">${icon("sliders", { size: 15 })} <span>Ngưỡng</span></button>
            <button class="tab-btn" type="button" data-tab="charts" style="padding:0.38rem 0.45rem;font-size:0.8125rem">${icon("activity", { size: 15 })} <span>Đồ thị</span></button>
            <button class="tab-btn" type="button" data-tab="grading" style="padding:0.38rem 0.45rem;font-size:0.8125rem">${icon("award", { size: 15 })} <span>Kết quả</span></button>
          </div>
          <div id="studio-tab-body" style="padding-top:0.25rem"></div>
        </aside>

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
    setEl("hud-do", `${f.fanOn ? 1 : 0} / ${f.ledOn ? 1 : 0} / ${f.buzzerOn ? 1 : 0}`);
    setEl("hud-t", `${Number(f.t).toFixed(1)} s`);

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
  }

  function updatePlaybackControls() {
    const runBtn = container.querySelector('[data-testid="run-sim-btn"]');
    if (!runBtn) return;
    runBtn.className = `btn ${running ? "btn-danger-solid" : "btn-success"}`;
    runBtn.dataset.running = running ? "true" : "false";
    runBtn.innerHTML = running
      ? `${icon("square", { size: 16 })} <span>Dừng mô phỏng</span>`
      : `${icon("play", { size: 16 })} <span>Chạy thử chương trình</span>`;
    // Keep Stop clickable during interactive playback & live mode; only lock during instant burst (speed === 0).
    runBtn.disabled = running && execMode === "worker" && Number(speed) === 0;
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

    return `
      <div style="display:flex;flex-direction:column;gap:0.75rem">
        <div class="field">
          <label for="wiring-controller">Bo mạch điều khiển</label>
          <select class="select" id="wiring-controller">
            ${CONTROLLERS.map(
              (c) => `<option value="${escapeHtml(c.id)}" ${c.id === state.controllerId ? "selected" : ""}>${escapeHtml(c.name)}</option>`
            ).join("")}
          </select>
        </div>

        <div class="alert ${check.valid ? "alert-success" : "alert-error"}" data-testid="wiring-status">
          ${
            check.valid
              ? `<span style="display:inline-flex;align-items:center;gap:0.4rem;font-weight:600">${icon("check", { size: 16 })} <span>Đấu nối hợp lệ — Sẵn sàng thực hành Kịch bản #11.</span></span>`
              : check.issues
                  .map(
                    (i) =>
                      `<div style="display:flex;align-items:center;gap:0.4rem">${icon("alert-triangle", { size: 15 })} <span>${escapeHtml(i.msg)}</span></div>`
                  )
                  .join("")
          }
        </div>

        <div class="board-diagram" aria-label="Sơ đồ chân ESP32 8DI/8DO/4AI">
          <div class="row-wrap" style="justify-content:space-between;gap:0.4rem">
            <strong style="font-size:0.875rem;display:inline-flex;align-items:center;gap:0.35rem;color:#f8fafc">
              ${icon("cpu", { size: 16 })}
              <span>Sơ đồ chân ESP32 8DI/8DO/4AI</span>
            </strong>
            <span class="badge badge-waiting">
              Đang chọn: ${escapeHtml(SLOT_SHORT_LABELS[activeSlotObj.key] || activeSlotObj.label)} (${escapeHtml(state.wiring[activeSlotObj.key] || "—")})
            </span>
          </div>
          <p style="font-size:0.8rem;color:#cbd5e1;margin:0">
            Chọn thiết bị bên dưới hoặc kéo thả thiết bị lên các chân được tô sáng để gán cổng.
          </p>
          <div class="board-grid">
            <div class="board-bank">
              <div style="font-size:0.75rem;font-weight:700;color:#94a3b8;text-transform:uppercase;letter-spacing:0.03em">Cổng vào &amp; Bus</div>
              ${LEFT_BOARD_PINS.map((pin) => renderBoardPinButton(pin, activeSlotObj)).join("")}
            </div>
            <div class="board-bank">
              <div style="font-size:0.75rem;font-weight:700;color:#94a3b8;text-transform:uppercase;letter-spacing:0.03em">Cổng ra Relay (DO1–DO8)</div>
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
                <span>Chọn chế độ <strong>Kịch bản 60s</strong> rồi nhấn nút <strong>Chạy thử chương trình</strong> để hệ thống tự động chấm điểm 4 tiêu chí.</span>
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

  function renderRightTabBody() {
    if (cleanupBlockly) {
      cleanupBlockly();
      cleanupBlockly = null;
    }

    const tabBtns = container.querySelectorAll("#studio-tabs .tab-btn");
    for (const btn of tabBtns) {
      btn.classList.toggle("active", btn.dataset.tab === activeTab);
    }
    updateStepper();

    const body = document.getElementById("studio-tab-body");
    if (!body) return;

    if (activeTab === "wiring") {
      body.innerHTML = renderWiringTabBody();
    } else if (activeTab === "code") {
      body.innerHTML = `
        <div style="display:flex;flex-direction:column;gap:0.65rem">
          <div class="row-wrap" style="justify-content:space-between">
            <div class="seg-group" role="group" aria-label="Chế độ soạn thảo">
              <button class="seg-btn ${editorSubMode === "blockly" ? "active" : ""}" type="button" data-code-mode="blockly">
                ${icon("blocks", { size: 15 })} <span>Blockly · Người mới</span>
              </button>
              <button class="seg-btn ${editorSubMode === "python" ? "active" : ""}" type="button" data-code-mode="python">
                ${icon("code", { size: 15 })} <span>Python · Nâng cao</span>
              </button>
            </div>
            <button class="btn btn-sm" type="button" data-action="reset-python">
              ${icon("refresh", { size: 15 })} <span>Bài mẫu</span>
            </button>
          </div>

          <div id="code-editor-pane"></div>
        </div>
      `;
      const pane = document.getElementById("code-editor-pane");
      if (editorSubMode === "blockly") {
        cleanupBlockly = mountBlocklyEditor(pane, {
          state,
          onChange: (nextBlocks, generatedPy) => {
            state.blocks = nextBlocks;
            state.pythonCode = generatedPy;
          },
          onGotoConfig: () => {
            activeTab = "config";
            currentStep = 3;
            renderRightTabBody();
          }
        });
      } else {
        pane.innerHTML = `
          <div style="display:flex;flex-direction:column;gap:0.6rem">
            <textarea class="code-editor" id="python-code-textarea" data-testid="python-editor" spellcheck="false" aria-label="Trình soạn thảo mã Python">${escapeHtml(state.pythonCode)}</textarea>
            <div
              class="code-explainer"
              id="python-code-explainer"
              data-testid="code-explainer"
              aria-live="polite"
              style="background:var(--surface-alt);border:1px solid var(--border);border-left:4px solid var(--primary);border-radius:var(--radius-sm);padding:0.65rem 0.85rem;font-size:0.875rem;color:var(--text)"
            >
              <div style="display:flex;align-items:center;gap:0.4rem;font-weight:700;margin-bottom:0.25rem;color:var(--primary)">
                ${icon("info", { size: 16 })}
                <span>Giải thích đoạn code</span>
              </div>
              <div class="code-explainer-body" style="color:var(--text-muted);line-height:1.5">
                Nhấn vào bất kỳ dòng lệnh Python nào ở trên để xem giải thích từng bước bằng tiếng Việt dễ hiểu.
              </div>
            </div>
          </div>
        `;
      }
    } else if (activeTab === "config") {
      body.innerHTML = `
        <div style="display:flex;flex-direction:column;gap:0.75rem">
          <div class="alert alert-info" style="display:flex;align-items:flex-start;gap:0.5rem">
            ${icon("info", { size: 18 })}
            <span>
              <strong>Nguồn cấu hình ngưỡng duy nhất:</strong> Các ngưỡng cảnh báo và lời chào LCD tại đây được đồng bộ tự động sang cả <em>Blockly · Người mới</em> và <em>Python · Nâng cao</em>.
            </span>
          </div>

          <div
            class="logic-flow-bar"
            aria-label="Luồng xử lý của trạm"
            style="display:flex;flex-wrap:wrap;align-items:center;gap:0.35rem;padding:0.5rem 0.65rem;background:var(--surface-alt);border:1px solid var(--border);border-radius:var(--radius-sm);font-size:0.8125rem;font-weight:600;color:var(--text)"
          >
            ${icon("cpu", { size: 15 })}
            <span>Cảm biến → ESP32 → Kiểm tra điều kiện → Quạt/Đèn/Còi → LCD</span>
          </div>

          <form class="form-grid" data-form="studio-config">
            <div class="field">
              <label for="studio-lcd-greeting-input">Lời chào dòng 1 trên màn hình LCD</label>
              <input id="studio-lcd-greeting-input" class="input mono" name="lcdGreeting" data-testid="lcd-greeting-input" maxlength="32" value="${escapeHtml(state.lcdGreeting)}" />
            </div>
            <div class="grid-2">
              <div class="field">
                <label for="cfg-pm-warn">Ngưỡng PM2.5 Cảnh báo (µg/m³)</label>
                <input id="cfg-pm-warn" class="input mono" type="number" name="pmWarn" value="${state.blocks.pmWarn}" />
              </div>
              <div class="field">
                <label for="cfg-pm-danger">Ngưỡng PM2.5 Nguy hại (µg/m³)</label>
                <input id="cfg-pm-danger" class="input mono" type="number" name="pmDanger" value="${state.blocks.pmDanger}" />
              </div>
            </div>
            <div class="grid-2">
              <div class="field">
                <label for="cfg-co2-warn">Ngưỡng CO₂ Cảnh báo (ppm)</label>
                <input id="cfg-co2-warn" class="input mono" type="number" name="co2Warn" value="${state.blocks.co2Warn}" />
              </div>
              <div class="field">
                <label for="cfg-co2-danger">Ngưỡng CO₂ Nguy hại (ppm)</label>
                <input id="cfg-co2-danger" class="input mono" type="number" name="co2Danger" value="${state.blocks.co2Danger}" />
              </div>
            </div>
            <div class="field">
              <label for="cfg-temp-warn">Ngưỡng Nhiệt độ bật quạt (°C)</label>
              <input id="cfg-temp-warn" class="input mono" type="number" step="0.5" name="tempWarn" value="${state.blocks.tempWarn}" />
            </div>
            <div class="row-wrap">
              <button class="btn btn-primary" type="submit">
                ${icon("save", { size: 16 })} <span>Áp dụng ngưỡng cảnh báo</span>
              </button>
              <button class="btn" type="button" data-action="save-greeting-db">
                ${icon("send", { size: 16 })} <span>Gửi lời chào ra Trạm 3D</span>
              </button>
            </div>
          </form>

          <p class="sim-disclaimer" style="margin:0;font-size:0.78rem;line-height:1.45;color:var(--text-muted);background:var(--surface-alt);border:1px solid var(--border);border-radius:var(--radius-sm);padding:0.45rem 0.65rem">
            ${escapeHtml(SIM_DISCLAIMER_TEXT)}
          </p>
        </div>
      `;
    } else if (activeTab === "charts") {
      const activeFilter = CHART_FILTERS.find((f) => f.id === chartFilter) || CHART_FILTERS[0];
      const isFocus = activeFilter.id !== "all";
      body.innerHTML = `
        <div style="display:flex;flex-direction:column;gap:0.65rem">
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
              <strong style="font-size:0.84rem;display:inline-flex;align-items:center;gap:0.35rem">
                ${icon("monitor", { size: 15 })}
                <span>Serial Console (print)</span>
              </strong>
              <button class="btn btn-sm" type="button" data-action="clear-serial">
                ${icon("trash", { size: 14 })} <span>Xoá log</span>
              </button>
            </div>
            <div class="serial-console" id="studio-serial" data-testid="serial-console">${escapeHtml(state.serialLines.join("\n") || "Sẵn sàng chạy chương trình Python...")}</div>
          </div>
        </div>
      `;
      oscilloscope.setThresholds(state.blocks);
      oscilloscope.setCanvases({
        ch1: document.getElementById("scope-ch1"),
        ch2: document.getElementById("scope-ch2"),
        ch3: document.getElementById("scope-ch3"),
        ch4: document.getElementById("scope-ch4")
      });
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

  function updatePythonCodeExplainer(textarea) {
    const box = document.getElementById("python-code-explainer");
    if (!box || !textarea) return;
    const { lineNumber, lineText } = getTextareaCursorLine(textarea);
    const explanation = explainPythonLine(lineText);
    const preview = lineText.trim() || "(dòng trống)";
    box.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem;flex-wrap:wrap;margin-bottom:0.3rem">
        <span style="display:inline-flex;align-items:center;gap:0.4rem;font-weight:700;color:var(--primary)">
          ${icon("info", { size: 16 })}
          <span>Giải thích đoạn code · Dòng ${lineNumber}</span>
        </span>
        <code class="mono" style="background:var(--dark-bg);color:#e2e8f0;padding:0.15rem 0.5rem;border-radius:6px;font-size:0.8rem;max-width:100%;overflow-x:auto">${escapeHtml(preview)}</code>
      </div>
      <div class="code-explainer-body" style="color:var(--text);line-height:1.5">
        ${escapeHtml(explanation)}
      </div>
    `;
  }

  async function applyAllManualSensors(nextValues, presetKey = "") {
    activePreset = presetKey;
    state.manualSensors = { ...nextValues };
    state.envMode = "manual";
    updateEnvModeButtons();
    updatePresetButtons();
    for (const [k, v] of Object.entries(state.manualSensors)) {
      syncSensorInputs(k, v);
    }
    if (running) {
      if (execMode === "worker") {
        workerRunner.injectStimuli({ envMode: "manual", ...state.manualSensors });
      } else {
        await liveRunner?.injectStimuli({ ...state.manualSensors });
      }
    } else {
      syncIdlePreviewFromManual();
    }
  }

  function syncSensorInputs(key, val) {
    const rangeEl = container.querySelector(`input[data-sim-stim="${key}"]`);
    const numEl = container.querySelector(`input[data-sim-stim-num="${key}"]`);
    if (rangeEl && document.activeElement !== rangeEl) rangeEl.value = String(val);
    if (numEl && document.activeElement !== numEl) numEl.value = String(val);
  }

  function syncIdlePreviewFromManual() {
    const m = state.manualSensors;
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
        humidity: m.humidity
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
    const val = Math.min(bounds[1], Math.max(bounds[0], parsed));
    activePreset = "";
    state.manualSensors[key] = val;
    state.envMode = "manual";
    updateEnvModeButtons();
    updatePresetButtons();
    syncSensorInputs(key, val);

    if (running) {
      if (execMode === "worker") {
        workerRunner.injectStimuli({ envMode: "manual", [key]: val });
      } else {
        liveRunner?.injectStimuli({ [key]: val });
      }
    } else {
      syncIdlePreviewFromManual();
    }
  }

  async function startExecution() {
    const wiringCheck = validateWiring(state.wiring);
    if (!wiringCheck.valid) {
      activeTab = "wiring";
      currentStep = 1;
      renderRightTabBody();
      showToast("Vui lòng xử lý xung đột cổng đấu nối trước khi chạy.", "error");
      return;
    }

    stopExecution();
    state.serialLines = [];
    state.objectivesMask = 0;
    lastRenderedObjMask = -1;
    state.latestSummary = null;
    oscilloscope.setThresholds(state.blocks);
    oscilloscope.clear();

    running = true;
    currentStep = 4;
    updatePlaybackControls();
    updateObjectivesSidebar();
    updateStepper();

    if (execMode === "worker") {
      workerRunner.start({
        source: state.pythonCode,
        cfg: {
          lcdGreeting: state.lcdGreeting,
          wiring: state.wiring,
          envMode: state.envMode,
          initialValues: { ...state.manualSensors }
        },
        speed
      });
    } else {
      liveRunner = new LiveMqttRun({
        dioramaId: targetDioramaId,
        scenarioId: scenario?.id,
        onFrames: handleRunnerFrames,
        onSerial: handleRunnerSerial,
        onError: (msg) => {
          running = false;
          updatePlaybackControls();
          updateObjectivesSidebar();
          updateStepper();
          showToast(msg, "error");
        }
      });
      await liveRunner.start({ lcdGreeting: state.lcdGreeting });
    }
  }

  function stopExecution() {
    workerRunner.stop();
    liveRunner?.stop();
    liveRunner = null;
    running = false;
    updatePlaybackControls();
    updateObjectivesSidebar();
    updateStepper();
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

    const stepBtn = e.target.closest("[data-step]");
    if (stepBtn) {
      const stepNum = Number(stepBtn.dataset.step);
      const nextTab = STEP_TO_TAB[stepNum];
      if (!nextTab) return;
      currentStep = stepNum;
      activeTab = nextTab;
      if (window.innerWidth <= 960) {
        mobileSheetOpen = nextTab !== "charts";
      }
      updatePanelPresentation();
      renderRightTabBody();
      if (nextTab === "charts") {
        container.querySelector('[data-testid="run-sim-btn"]')?.focus();
      }
      return;
    }

    const tabBtn = e.target.closest("[data-tab]");
    if (tabBtn) {
      activeTab = tabBtn.dataset.tab;
      currentStep = TAB_TO_STEP[activeTab] || 2;
      renderRightTabBody();
      return;
    }

    const presetBtn = e.target.closest("[data-sim-preset]");
    if (presetBtn) {
      const presetKey = presetBtn.dataset.simPreset;
      const preset = SIM_PRESETS[presetKey];
      if (preset) {
        await applyAllManualSensors(preset.values, presetKey);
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
        stopExecution();
      } else {
        await startExecution();
      }
    } else if (action === "stop") {
      stopExecution();
    } else if (action === "toggle-expand-editor") {
      rightExpanded = !rightExpanded;
      updatePanelPresentation();
    } else if (action === "toggle-mobile-sheet") {
      mobileSheetOpen = !mobileSheetOpen;
      updatePanelPresentation();
    } else if (action === "close-mobile-sheet") {
      mobileSheetOpen = false;
      updatePanelPresentation();
    } else if (action === "toggle-audio") {
      audioEnabled = !audioEnabled;
      btn.innerHTML = `${icon(audioEnabled ? "volume-2" : "volume-x", { size: 16 })} <span>${audioEnabled ? "Âm còi: Bật" : "Âm còi: Tắt"}</span>`;
      btn.setAttribute("aria-label", audioEnabled ? "Tắt âm thanh còi báo động" : "Bật âm thanh còi báo động");
      btn.setAttribute("aria-pressed", audioEnabled ? "true" : "false");
    } else if (action === "reset-python") {
      state.pythonCode = scenario?.starterPython || DEFAULT_STARTER_PYTHON;
      state.blocks = { ...DEFAULT_STARTER_BLOCKS };
      oscilloscope.setThresholds(state.blocks);
      renderRightTabBody();
      showToast("Đã khôi phục mã Python mẫu Kịch bản #11.", "info");
    } else if (action === "clear-serial") {
      state.serialLines = [];
      const consoleEl = document.getElementById("studio-serial");
      if (consoleEl) consoleEl.textContent = "";
    } else if (action === "pulse-di1") {
      scene3d?.updateState({ buttonPressed: true });
      if (execMode === "worker") workerRunner.injectStimuli({ buttonPress: true });
      else await liveRunner?.injectStimuli({ buttonPress: true });
    } else if (action === "randomize-stim") {
      const next = {
        pm25: Math.round(Math.random() * 320 * 2) / 2,
        co2: Math.round(420 + Math.random() * 1980),
        temp: Math.round((18 + Math.random() * 24) * 2) / 2,
        humidity: Math.round(30 + Math.random() * 60)
      };
      await applyAllManualSensors(next, "");
    } else if (action === "save-greeting-db") {
      if (!targetDioramaId) {
        showToast("Không có sa bàn gắn để lưu MQTT.", "warn");
        return;
      }
      try {
        await dioramasApi.patch(targetDioramaId, { lcdGreeting: state.lcdGreeting });
        showToast(`Đã gửi lời chào "${state.lcdGreeting}" lên Sa bàn MQTT.`, "success");
      } catch (err) {
        showToast(err.message || "Không lưu được lên sa bàn.", "error");
      }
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

  const onInput = (e) => {
    const target = e.target;
    if (target.id === "python-code-textarea") {
      state.pythonCode = target.value;
      updatePythonCodeExplainer(target);
      return;
    }

    if (target.id === "studio-scrubber") {
      const idx = Number(target.value);
      const item = workerRunner.getFrameAt(idx);
      if (item) {
        applyFrameToUi(item.frame, item.lcdLines);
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

    const configForm = target.closest("[data-form='studio-config']");
    if (configForm) {
      const fd = new FormData(configForm);
      const greeting = String(fd.get("lcdGreeting") ?? "").trim();
      if (greeting) state.lcdGreeting = greeting;
      const pmWarn = Number(fd.get("pmWarn"));
      const pmDanger = Number(fd.get("pmDanger"));
      const co2Warn = Number(fd.get("co2Warn"));
      const co2Danger = Number(fd.get("co2Danger"));
      const tempWarn = Number(fd.get("tempWarn"));
      state.blocks = {
        ...state.blocks,
        ...(Number.isFinite(pmWarn) && pmWarn >= 0 ? { pmWarn } : {}),
        ...(Number.isFinite(pmDanger) && pmDanger >= 0 ? { pmDanger } : {}),
        ...(Number.isFinite(co2Warn) && co2Warn >= 0 ? { co2Warn } : {}),
        ...(Number.isFinite(co2Danger) && co2Danger >= 0 ? { co2Danger } : {}),
        ...(Number.isFinite(tempWarn) ? { tempWarn } : {})
      };
      state.pythonCode = blocksToPython(state.blocks, { lcdGreeting: state.lcdGreeting });
      oscilloscope.setThresholds(state.blocks);
      return;
    }
  };

  const onChange = (e) => {
    const target = e.target;
    const numKey = target.dataset?.simStimNum;
    if (numKey) {
      applyManualSensorValue(numKey, target.value);
      const clamped = state.manualSensors[numKey];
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

  const onSubmit = (e) => {
    e.preventDefault();
    if (e.target.dataset?.form !== "studio-config") return;
    const fd = new FormData(e.target);
    state.lcdGreeting = String(fd.get("lcdGreeting") || "Tram Quan Trac").trim() || "Tram Quan Trac";
    const pmWarn = Number(fd.get("pmWarn"));
    const pmDanger = Number(fd.get("pmDanger"));
    const co2Warn = Number(fd.get("co2Warn"));
    const co2Danger = Number(fd.get("co2Danger"));
    const tempWarn = Number(fd.get("tempWarn"));
    state.blocks = {
      ...state.blocks,
      ...(Number.isFinite(pmWarn) && pmWarn >= 0 ? { pmWarn } : {}),
      ...(Number.isFinite(pmDanger) && pmDanger >= 0 ? { pmDanger } : {}),
      ...(Number.isFinite(co2Warn) && co2Warn >= 0 ? { co2Warn } : {}),
      ...(Number.isFinite(co2Danger) && co2Danger >= 0 ? { co2Danger } : {}),
      ...(Number.isFinite(tempWarn) ? { tempWarn } : {})
    };
    state.pythonCode = blocksToPython(state.blocks, { lcdGreeting: state.lcdGreeting });
    oscilloscope.setThresholds(state.blocks);
    scene3d?.updateState({
      lcdLines: formatLcd1602Lines({
        lcdGreeting: state.lcdGreeting,
        pm25: state.latestFrame.pm25,
        co2: state.latestFrame.co2
      })
    });
    updateHudAndLcd();
    showToast("Đã cập nhật cấu hình ngưỡng & LCD vào chương trình Python.", "success");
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

      if (scenario?.starterPython) {
        state.pythonCode = scenario.starterPython;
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
        if (activeDio?.lcdGreeting) {
          state.lcdGreeting = activeDio.lcdGreeting;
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
      renderRightTabBody();
    } catch (err) {
      showToast(err.message || "Không tải được dữ liệu Kịch bản #11.", "error");
    }
  }

  renderShell();
  const stage = document.getElementById("studio-3d-stage");
  scene3d = new StationScene3D(stage);

  if (typeof ResizeObserver !== "undefined") {
    const rightPanelEl = document.getElementById("studio-panel-right");
    if (rightPanelEl) {
      resizeObserver = new ResizeObserver(() => {
        if (activeTab === "charts") oscilloscope.draw();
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
    if (e.key === "Escape" && (rightExpanded || mobileSheetOpen)) {
      rightExpanded = false;
      mobileSheetOpen = false;
      updatePanelPresentation();
    }
  };

  container.addEventListener("click", onClick);
  container.addEventListener("keyup", onKeyUp);
  container.addEventListener("input", onInput);
  container.addEventListener("change", onChange);
  container.addEventListener("submit", onSubmit);
  container.addEventListener("dragstart", onDragStart);
  container.addEventListener("dragover", onDragOver);
  container.addEventListener("drop", onDrop);
  container.addEventListener("dragend", onDragEnd);
  window.addEventListener("keydown", onKeyDown);

  updateObjectivesSidebar();
  renderRightTabBody();
  initData();

  return () => {
    stopExecution();
    if (cleanupBlockly) cleanupBlockly();
    resizeObserver?.disconnect();
    resizeObserver = null;
    scene3d?.dispose();
    if (audioCtx) {
      audioCtx.close().catch(() => {});
      audioCtx = null;
    }
    container.removeEventListener("click", onClick);
    container.removeEventListener("keyup", onKeyUp);
    container.removeEventListener("input", onInput);
    container.removeEventListener("change", onChange);
    container.removeEventListener("submit", onSubmit);
    container.removeEventListener("dragstart", onDragStart);
    container.removeEventListener("dragover", onDragOver);
    container.removeEventListener("drop", onDrop);
    container.removeEventListener("dragend", onDragEnd);
    window.removeEventListener("keydown", onKeyDown);
  };
}
