import {
  catalogApi,
  dioramasApi,
  escapeHtml,
  showToast,
  sseClient
} from "../api/client.js";
import { aqiBadgeMeta, computeAqi, formatLcd1602Lines } from "../data/scenario11.js";
import { sirenAudio } from "../audio/sirenAudio.js";
import { icon } from "../icons.js";
import { StationScene3D } from "../scene/station3d.js";
import {
  createToggleController,
  formatDeviceSummary,
  isToggleableActuator
} from "./deviceUiHelper.js";

const DEVICE_ICON_MAP = {
  DUST_PM25: "wind",
  CO2_SENSOR: "cloud",
  TEMP_HUMIDITY: "thermometer",
  BUTTON: "circle-dot",
  LCD_1602: "monitor",
  FAN: "wind",
  LED: "alert-triangle",
  BUZZER: "volume-2",
  LIGHT: "zap",
  SCREEN: "monitor",
  PUMP: "droplets",
  MIST: "droplets",
  SOLAR: "zap",
  WIND: "wind"
};

const EXPLORER_PARTS = {
  Station_DustSensor: {
    title: "Cảm biến bụi mịn PM2.5",
    role: "Cảm biến",
    icon: "wind",
    port: "AI1",
    summary:
      "Phát hiện và đo nồng độ hạt bụi siêu mịn PM2.5 (µg/m³) lơ lửng trong không khí. Khi bụi vượt ngưỡng, cảm biến gửi tín hiệu để mạch điều khiển tự động bật quạt lọc.",
    components: [
      { name: "Khe hút không khí", description: "Nơi không khí đi vào để cảm biến kiểm tra lượng bụi." },
      { name: "Đầu nối tín hiệu AI1", description: "Truyền kết quả đo về mạch điều khiển trung tâm." }
    ]
  },
  Station_CO2Sensor: {
    title: "Cảm biến khí CO₂",
    role: "Cảm biến",
    icon: "cloud",
    port: "AI2",
    summary:
      "Theo dõi nồng độ khí cacbonic (ppm) trong lớp học hoặc không gian kín. Khi phòng đông người và bí khí, lượng CO₂ tăng giúp trạm biết lúc nào cần thông gió.",
    components: [
      { name: "Lưới thông khí", description: "Cho khí đi vào vùng đo đồng thời chắn bụi lớn." },
      { name: "Đầu nối tín hiệu AI2", description: "Gửi chỉ số CO₂ về mạch điều khiển." }
    ]
  },
  Station_DHT11: {
    title: "Cảm biến Nhiệt độ – Độ ẩm",
    role: "Cảm biến",
    icon: "thermometer",
    port: "AI3 / GPIO4",
    summary:
      "Đo nhiệt độ (°C) và độ ẩm tương đối (%) của không khí xung quanh trạm, giúp theo dõi thời tiết và hỗ trợ bật quạt khi trời quá nóng.",
    components: [
      { name: "Vỏ cảm biến có khe thoáng", description: "Giúp không khí tiếp xúc trực tiếp với đầu đo bên trong." },
      { name: "Cổng AI3 / GPIO4", description: "Truyền đồng thời dữ liệu nhiệt độ và độ ẩm." }
    ]
  },
  Station_LCD1602: {
    title: "Màn hình LCD 1602",
    role: "Hiển thị",
    icon: "monitor",
    port: "I2C 0x27",
    summary:
      "Hiển thị trực tiếp 2 dòng thông số đo được ngay tại trạm (bụi mịn PM2.5, khí CO₂, nhiệt độ, độ ẩm và lời chào của lớp học) để mọi người dễ quan sát.",
    components: [
      { name: "Màn hình 2 dòng × 16 ký tự", description: "Hiển thị trực quan lời chào và chỉ số môi trường." },
      { name: "Cổng giao tiếp I2C (0x27)", description: "Nhận nội dung hiển thị từ mạch điều khiển chỉ với 2 dây tín hiệu." }
    ]
  },
  ESP32_Board: {
    title: "Mạch điều khiển trung tâm",
    role: "Chip xử lý",
    icon: "cpu",
    port: "8DI · 8DO · 4AI",
    summary:
      "Đóng vai trò trung tâm xử lý của toàn bộ trạm: đọc dữ liệu từ các cảm biến, chạy chương trình Scratch/Python để so sánh ngưỡng ô nhiễm và phát lệnh điều khiển quạt, đèn, còi.",
    components: [
      { name: "Vi điều khiển ESP32", description: "Xử lý logic chương trình và truyền dữ liệu trực tiếp qua mạng." },
      { name: "Hàng cổng vào/ra AI · DI · DO", description: "Kết nối gọn gàng với cảm biến và thiết bị chấp hành." }
    ]
  },
  Station_PurifierFan: {
    title: "Quạt thông gió & lọc khí",
    role: "Thiết bị chấp hành",
    icon: "wind",
    port: "DO1",
    summary:
      "Tự động quay để hút bụi mịn, đẩy khí CO₂ ra ngoài và làm dịu nhiệt độ phòng khi các chỉ số môi trường vượt ngưỡng cảnh báo.",
    components: [
      { name: "Cánh quạt & khung bảo vệ", description: "Tạo luồng gió lưu thông qua khoang lọc khí." },
      { name: "Ngõ điều khiển DO1", description: "Nhận lệnh BẬT/TẮT tự động từ mạch điều khiển." }
    ]
  },
  Station_AlertLED: {
    title: "Đèn cảnh báo AQI",
    role: "Thiết bị chấp hành",
    icon: "zap",
    port: "DO2",
    summary:
      "Phát sáng ngay trên nóc trạm khi chất lượng không khí chuyển sang mức kém hoặc ô nhiễm, giúp học sinh nhận biết nguy cơ từ xa.",
    components: [
      { name: "Chụp đèn tín hiệu", description: "Tỏa sáng rõ ràng để cảnh báo trực quan." },
      { name: "Ngõ điều khiển DO2", description: "Bật sáng đồng bộ cùng quạt khi không khí vượt ngưỡng." }
    ]
  },
  Station_Buzzer: {
    title: "Còi báo động",
    role: "Thiết bị chấp hành",
    icon: "bell",
    port: "DO3",
    summary:
      "Phát âm thanh báo động khẩn cấp khi nồng độ bụi mịn PM2.5 hoặc khí CO₂ tăng lên mức nguy hại, nhắc nhở mọi người xử lý kịp thời.",
    components: [
      { name: "Loa phát âm báo", description: "Phát tín hiệu âm thanh cảnh báo rõ ràng." },
      { name: "Ngõ điều khiển DO3", description: "Chỉ kích hoạt khi ô nhiễm vượt ngưỡng nguy hại." }
    ]
  },
  Station_Button: {
    title: "Nút nhấn đổi trang LCD",
    role: "Điều khiển",
    icon: "circle-dot",
    port: "DI1",
    summary:
      "Cho phép người dùng bấm trực tiếp trên mặt trạm để chuyển đổi qua lại giữa trang xem bụi/CO₂ và trang xem nhiệt độ/độ ẩm trên màn hình LCD.",
    components: [
      { name: "Nút nhấn vật lý", description: "Tự đàn hồi sau khi bấm để gửi xung tín hiệu." },
      { name: "Ngõ tín hiệu số DI1", description: "Báo cho mạch điều khiển biết người dùng vừa bấm nút." }
    ]
  }
};

const TOTAL_EXPLORER_PARTS = Object.keys(EXPLORER_PARTS).length;

function renderDeviceIcon(deviceType, size = 16) {
  return icon(DEVICE_ICON_MAP[deviceType] || "plug", { size });
}

export function renderDioramaModelView(container, { params, mode = "view" }) {
  const dioramaId = params.id;
  let viewData = null;
  let allTopics = [];
  let scene3d = null;
  let glbMeta = { objectNames: [], clipNames: [] };
  let selectedObjectName = "";
  let activeTopic = null;
  const discoveredParts = new Set();
  let lcdPage = 0;
  let stationMode = "autonomous";
  let disposed = false;

  // Unified sensor state read by sliders, readouts, LCD, AQI HUD, and 3D station
  const sensors = { pm25: 38.5, co2: 520, temp: 27.8, humidity: 64 };
  const displaySensors = { ...sensors };
  const decreasing = { pm25: false, co2: false, temp: false, humidity: false };
  const dragHoldUntil = { pm25: 0, co2: 0, temp: 0, humidity: 0 };
  let draggingKey = null;
  let smoothRafId = null;
  let dynamicThrottleTimer = null;
  let dynamicRafId = null;
  let pendingStructuralUpdate = false;

  const toggleCtrl = createToggleController({ onUpdate: () => scheduleDynamicUpdate({ structural: false }) });

  function isFanCurrentlyOn() {
    const fan = (viewData?.devices || []).find((d) => d.deviceType === "FAN");
    return Boolean(fan?.attributes?.status);
  }

  function applySensorUpdate(key, rawVal, { initial = false, fanOn = isFanCurrentlyOn() } = {}) {
    const nextVal = Number(rawVal);
    if (!Number.isFinite(nextVal)) return;
    if (!initial && (draggingKey === key || Date.now() < dragHoldUntil[key])) return;
    const delta = nextVal - sensors[key];
    if (key in decreasing) {
      if (!fanOn) decreasing[key] = false;
      else if (delta < -0.15) decreasing[key] = true;
      else if (delta > 0.15) decreasing[key] = false;
    }
    sensors[key] = nextVal;
    if (initial) {
      displaySensors[key] = nextVal;
      decreasing[key] = false;
    }
  }

  function syncStimFromDevices({ initial = false } = {}) {
    const devs = viewData?.devices || [];
    const byType = Object.fromEntries(devs.map((d) => [d.deviceType, d]));
    const fanOn = Boolean(byType.FAN?.attributes?.status);
    if (!fanOn) {
      decreasing.pm25 = false;
      decreasing.co2 = false;
      decreasing.temp = false;
    }
    if (byType.DUST_PM25?.attributes?.value !== undefined) {
      applySensorUpdate("pm25", byType.DUST_PM25.attributes.value, { initial, fanOn });
    }
    if (byType.CO2_SENSOR?.attributes?.value !== undefined) {
      applySensorUpdate("co2", byType.CO2_SENSOR.attributes.value, { initial, fanOn });
    }
    if (byType.TEMP_HUMIDITY?.attributes?.temp !== undefined) {
      applySensorUpdate("temp", byType.TEMP_HUMIDITY.attributes.temp, { initial, fanOn });
    }
    if (byType.TEMP_HUMIDITY?.attributes?.humidity !== undefined) {
      applySensorUpdate("humidity", byType.TEMP_HUMIDITY.attributes.humidity, { initial, fanOn });
    }
    if (!initial) ensureSmoothRaf();
  }

  function renderShell() {
    if (mode === "view") {
      container.innerHTML = `
        <div class="explorer-shell" data-testid="station-explorer-view">
          <div class="explorer-stage" id="diorama-3d-stage">
            <div class="explorer-hud-top">
              <div class="explorer-hud-badge" id="explorer-progress" data-testid="explorer-progress">
                ${icon("compass", { size: 15 })}
                <span>Đã khám phá <strong>0/${TOTAL_EXPLORER_PARTS}</strong> bộ phận</span>
              </div>
              <div class="explorer-hint-pill" id="explorer-hint-pill">
                Xoay mô hình và bấm vào cảm biến, chip hoặc màn hình để xem công dụng
              </div>
            </div>

            <div class="explorer-hover-tip" id="explorer-hover-tip" hidden></div>
            <aside class="explorer-inspect-card" id="topic-drawer" data-testid="explorer-inspect-card" hidden></aside>

            <a
              class="btn btn-primary explorer-next-btn"
              href="/simulation"
              data-link
              data-testid="goto-simulation-btn"
            >
              <span>Thực hành &amp; Lập trình</span>
              ${icon("arrow-right", { size: 16 })}
            </a>
          </div>
        </div>
      `;
      return;
    }

    container.innerHTML = `
      <div class="page-container">
        <div class="page-header">
          <div>
            <h1 class="page-title" id="dio-title">Cấu hình Mô hình 3D (.GLB) &amp; Liên kết</h1>
            <p class="page-subtitle">
              Tải tệp .GLB tùy chỉnh và liên kết từng bộ phận 3D với thiết bị hoặc bài học STEM.
            </p>
          </div>
          <div class="row-wrap">
            <a class="btn btn-primary" href="/dioramas/${encodeURIComponent(dioramaId)}/view" data-link style="min-height:40px">
              ${icon("arrow-left", { size: 16 })}
              <span>Quay lại Trạm 3D</span>
            </a>
          </div>
        </div>

        <div class="diorama-view-layout">
          <div style="display:flex;flex-direction:column;gap:0.9rem;min-width:0">
            <div class="viewport-box" id="diorama-3d-stage">
              <div class="viewport-overlay-top">
                <div class="camera-bar">
                  <button class="cam-btn" type="button" data-cam="overview" style="min-height:40px;display:inline-flex;align-items:center;gap:0.35rem">
                    ${icon("camera", { size: 14 })}
                    <span>Quan sát trạm</span>
                  </button>
                  <button class="cam-btn" type="button" data-cam="lcd" style="min-height:40px;display:inline-flex;align-items:center;gap:0.35rem">
                    ${icon("monitor", { size: 14 })}
                    <span>Xem cảm biến &amp; màn hình</span>
                  </button>
                  <button class="cam-btn" type="button" data-cam="board" style="min-height:40px;display:inline-flex;align-items:center;gap:0.35rem">
                    ${icon("cpu", { size: 14 })}
                    <span>Mạch điều khiển</span>
                  </button>
                </div>
                <div class="row-wrap">
                  <span id="live-aqi-pill" class="aqi-pill aqi-good" title="Trạng thái chất lượng không khí mô phỏng (tính từ PM2.5 và CO₂)">AQI: —</span>
                </div>
              </div>
            </div>

            <div class="card" style="padding:0.85rem 1rem">
              <div class="row-wrap" style="justify-content:space-between;align-items:center">
                <div class="row-wrap" style="gap:0.85rem">
                  <div class="lcd-widget" id="live-lcd">
                    <div class="lcd-line">Tram Quan Trac  </div>
                    <div class="lcd-line">PM:38 CO2:520   </div>
                  </div>
                  <div style="font-size:0.88rem;color:var(--text-muted);line-height:1.45">
                    <div style="color:var(--text)"><strong>Màn hình LCD hiển thị tại trạm</strong></div>
                    <div>Nhấn trực tiếp vào các bộ phận trên mô hình 3D để chọn Mesh cần liên kết.</div>
                  </div>
                </div>
              </div>
            </div>

            ${renderModelUploadBox()}
          </div>

          <div style="display:flex;flex-direction:column;gap:0.9rem" id="right-sidebar">
            <div id="model-bindings-panel">Đang tải...</div>
          </div>
        </div>
      </div>
    `;
  }

  function renderModelUploadBox() {
    return `
      <div class="card">
        <div class="card-header">
          <h2 class="card-title" style="display:inline-flex;align-items:center;gap:0.45rem">
            ${icon("layers", { size: 18 })}
            <span>Tải lên mô hình 3D (.GLB tối đa 50 MB)</span>
          </h2>
          <button class="btn btn-sm btn-danger" type="button" data-action="reset-model" style="min-height:40px">
            ${icon("refresh", { size: 14 })}
            <span>Khôi phục Trạm mặc định</span>
          </button>
        </div>
        <form class="row-wrap" data-form="upload-glb">
          <input class="input" style="flex:1;min-height:40px" type="file" name="file" accept=".glb" required />
          <button class="btn btn-primary" type="submit" style="min-height:40px">
            ${icon("save", { size: 16 })}
            <span>Tải .GLB lên Sa bàn</span>
          </button>
        </form>
        <p style="font-size:0.86rem;color:var(--text-muted);margin:0.55rem 0 0">
          Mặc định dùng mô hình 3D Trạm quan trắc môi trường. Khi tải tệp <code>.glb</code>, hệ thống tự trích xuất danh sách Mesh &amp; AnimationClip để gắn với thiết bị.
        </p>
      </div>
    `;
  }

  function renderSensorControlsAndHud() {
    if (!viewData) return;
    const fanOn = isFanCurrentlyOn();

    // Update HUD & LCD directly from unified displaySensors state
    const aqi = computeAqi(displaySensors.pm25, displaySensors.co2);
    const meta = aqiBadgeMeta(aqi.score);
    const aqiPill = document.getElementById("live-aqi-pill");
    if (aqiPill) {
      aqiPill.className = `aqi-pill ${meta.cls}`;
      aqiPill.textContent = `AQI ${aqi.score} · ${meta.label} (PM2.5 ${Math.round(displaySensors.pm25)} · CO₂ ${Math.round(displaySensors.co2)})`;
    }

    const lcdDev = (viewData.devices || []).find((d) => d.deviceType === "LCD_1602");
    const lcdLines = lcdDev?.attributes?.line1
      ? [lcdDev.attributes.line1, lcdDev.attributes.line2 ?? ""]
      : formatLcd1602Lines({ lcdGreeting: viewData.lcdGreeting, ...displaySensors, page: lcdPage });

    const lcdEl = document.getElementById("live-lcd");
    if (lcdEl) {
      lcdEl.innerHTML = `
        <div class="lcd-line">${escapeHtml(String(lcdLines[0] ?? "").slice(0, 16).padEnd(16, " "))}</div>
        <div class="lcd-line">${escapeHtml(String(lcdLines[1] ?? "").slice(0, 16).padEnd(16, " "))}</div>
      `;
    }

    const setText = (id, text) => {
      const el = document.getElementById(id);
      if (el) el.textContent = text;
    };
    setText("val-pm25", `${displaySensors.pm25.toFixed(1)} µg/m³`);
    setText("val-co2", `${Math.round(displaySensors.co2)} ppm`);
    setText("val-temp", `${displaySensors.temp.toFixed(1)} °C`);
    setText("val-humidity", `${Math.round(displaySensors.humidity)} %RH`);

    for (const [key, val] of Object.entries(displaySensors)) {
      const input = container.querySelector(`input[data-stim="${key}"]`);
      if (input && draggingKey !== key) {
        input.value = String(key === "pm25" || key === "temp" ? Math.round(val * 10) / 10 : Math.round(val));
      }
      const badge = container.querySelector(`[data-scrub-badge="${key}"]`);
      if (badge) {
        const isScrubbing = fanOn && Boolean(decreasing[key]) && draggingKey !== key;
        badge.hidden = !isScrubbing;
      }
    }

    const buzzerDev = (viewData.devices || []).find((d) => d.deviceType === "BUZZER");
    sirenAudio.setBuzzerActive(Boolean(buzzerDev?.attributes?.status));

    scene3d?.updateState({
      pm25: displaySensors.pm25,
      co2: displaySensors.co2,
      temp: displaySensors.temp,
      humidity: displaySensors.humidity,
      aqi: aqi.score
    });
  }

  function ensureSmoothRaf() {
    if (smoothRafId != null) return;
    const tick = () => {
      smoothRafId = null;
      let moving = false;
      for (const key of Object.keys(sensors)) {
        if (draggingKey === key) {
          displaySensors[key] = sensors[key];
          continue;
        }
        const diff = sensors[key] - displaySensors[key];
        if (Math.abs(diff) > 0.08) {
          displaySensors[key] += diff * 0.24;
          moving = true;
        } else {
          displaySensors[key] = sensors[key];
        }
      }
      renderSensorControlsAndHud();
      if (moving) {
        smoothRafId = requestAnimationFrame(tick);
      }
    };
    smoothRafId = requestAnimationFrame(tick);
  }

  function scheduleDynamicUpdate({ structural = false } = {}) {
    if (disposed) return;
    if (structural) pendingStructuralUpdate = true;
    if (dynamicThrottleTimer || dynamicRafId != null) return;
    dynamicThrottleTimer = setTimeout(() => {
      dynamicThrottleTimer = null;
      if (disposed) return;
      dynamicRafId = requestAnimationFrame(() => {
        dynamicRafId = null;
        if (disposed) return;
        const includeBindings = pendingStructuralUpdate;
        pendingStructuralUpdate = false;
        updateDynamicSections({ includeBindings });
      });
    }, 150);
  }

  function updateDynamicSections({ includeBindings = true } = {}) {
    if (disposed || !viewData) return;

    const titleEl = document.getElementById("dio-title");
    const backEl = document.getElementById("dio-back-name");
    if (backEl) backEl.textContent = viewData.name;
    if (titleEl) {
      titleEl.textContent =
        mode === "view" ? `${viewData.name} — 3D Trực tiếp` : `${viewData.name} — Cấu hình Mô hình 3D`;
    }

    renderSensorControlsAndHud();

    scene3d?.syncDeviceBindings({
      devices: viewData.devices || [],
      bindings: viewData.bindings || [],
      animationBindings: viewData.animationBindings || []
    });

    if (mode === "view") {
      renderLiveDevicesCard();
      renderTopicDrawer();
    } else if (includeBindings) {
      renderModelBindingsPanel();
    }
  }

  function renderLiveDevicesCard() {
    const el = document.getElementById("live-devices-card");
    if (!el || !viewData) return;

    const allDevs = viewData.devices || [];
    const sensors = allDevs.filter((d) => d.kind === "SENSOR");
    const actuators = allDevs.filter((d) => isToggleableActuator(d));
    const displays = allDevs.filter((d) => d.kind !== "SENSOR" && !isToggleableActuator(d));

    el.innerHTML = `
      <div class="card-header" style="margin-bottom:0.6rem">
        <h2 class="card-title" style="display:inline-flex;align-items:center;gap:0.45rem">
          ${icon("cpu", { size: 18 })}
          <span>Trạng thái Thiết bị Trạm</span>
        </h2>
        <span class="badge">${allDevs.length} thiết bị</span>
      </div>

      ${
        sensors.length > 0
          ? `<div class="device-section-label" style="display:inline-flex;align-items:center;gap:0.35rem;color:var(--text-muted)">
               ${icon("activity", { size: 14 })}
               <span>Cảm biến đo môi trường</span>
             </div>
             <div class="sensor-mini-grid" style="margin-bottom:0.85rem">
               ${sensors
                 .map(
                   (dev) => `
                 <div class="sensor-mini-card" data-device-row="${escapeHtml(dev.slug || dev.id)}">
                   <div style="font-size:0.84rem;margin-bottom:0.25rem">
                     <a class="subtle-device-link" href="/devices/${encodeURIComponent(dev.id)}" data-link style="display:inline-flex;align-items:center;gap:0.35rem">
                       ${renderDeviceIcon(dev.deviceType, 15)}
                       <span>${escapeHtml(dev.name)}</span>
                     </a>
                   </div>
                   <div class="mono" style="font-size:0.88rem;font-weight:700;color:var(--text)">
                     ${formatDeviceSummary(dev)}
                   </div>
                 </div>`
                 )
                 .join("")}
             </div>`
          : ""
      }

      ${
        actuators.length > 0
          ? `<div class="device-section-label" style="display:inline-flex;align-items:center;gap:0.35rem;color:var(--text-muted)">
               ${icon("sliders", { size: 14 })}
               <span>Thiết bị Cảnh báo &amp; Lọc khí</span>
             </div>
             <div style="display:flex;flex-direction:column;gap:0.5rem;margin-bottom:${displays.length > 0 ? "0.85rem" : "0"}">
               ${actuators
                 .map((dev) => {
                   const ui = toggleCtrl.getUiState(dev);
                   return `
                   <div class="actuator-row" data-device-row="${escapeHtml(dev.slug || dev.id)}">
                     <a class="subtle-device-link" href="/devices/${encodeURIComponent(dev.id)}" data-link style="font-size:0.88rem;display:inline-flex;align-items:center;gap:0.35rem">
                       ${renderDeviceIcon(dev.deviceType, 15)}
                       <span>${escapeHtml(dev.name)}</span>
                     </a>
                     <div class="row-wrap" style="gap:0.4rem;flex-wrap:nowrap">
                       <span class="badge ${ui.badgeClass}" data-badge-slug="${escapeHtml(dev.slug || dev.id)}">${ui.badgeText}</span>
                       <button class="btn btn-sm ${ui.btnClass || ""}" type="button" data-action="toggle-device" data-dev-id="${escapeHtml(dev.id)}" ${ui.disabled ? "disabled" : ""} style="min-height:40px">
                         ${ui.btnText}
                       </button>
                     </div>
                   </div>`;
                 })
                 .join("")}
             </div>`
          : ""
      }

      ${
        displays.length > 0
          ? `<div class="device-section-label" style="display:inline-flex;align-items:center;gap:0.35rem;color:var(--text-muted)">
               ${icon("monitor", { size: 14 })}
               <span>Hiển thị tại trạm</span>
             </div>
             <div style="display:flex;flex-direction:column;gap:0.45rem">
               ${displays
                 .map(
                   (dev) => `
                 <div class="sensor-mini-card" data-device-row="${escapeHtml(dev.slug || dev.id)}">
                   <div style="font-size:0.85rem;margin-bottom:0.2rem">
                     <a class="subtle-device-link" href="/devices/${encodeURIComponent(dev.id)}" data-link style="display:inline-flex;align-items:center;gap:0.35rem">
                       ${renderDeviceIcon(dev.deviceType, 15)}
                       <span>${escapeHtml(dev.name)}</span>
                     </a>
                   </div>
                   <div class="mono" style="font-size:0.82rem;color:var(--text-muted)">${formatDeviceSummary(dev)}</div>
                 </div>`
                 )
                 .join("")}
             </div>`
          : ""
      }
    `;
  }

  function updateExplorerProgress() {
    const badge = document.getElementById("explorer-progress");
    if (badge) {
      const count = discoveredParts.size;
      badge.classList.toggle("is-complete", count >= TOTAL_EXPLORER_PARTS);
      badge.innerHTML = `
        ${icon(count >= TOTAL_EXPLORER_PARTS ? "check" : "compass", { size: 15 })}
        <span>${count >= TOTAL_EXPLORER_PARTS ? `Hoàn thành khám phá ${count}/${TOTAL_EXPLORER_PARTS} bộ phận!` : `Đã khám phá <strong>${count}/${TOTAL_EXPLORER_PARTS}</strong> bộ phận`}</span>
      `;
    }
    const hint = document.getElementById("explorer-hint-pill");
    if (hint && discoveredParts.size > 0) {
      hint.hidden = true;
    }
  }

  function resolvePartInfo(objectName) {
    const fallback = EXPLORER_PARTS[objectName] || null;
    let dbTopic = null;
    if (viewData) {
      const link = (viewData.objectTopics || []).find((ot) => ot.objectName === objectName);
      if (link) {
        dbTopic = (viewData.topics || []).find((t) => t.id === link.topicId) || null;
      } else {
        const objBind = (viewData.bindings || []).find((b) => b.objectName === objectName);
        const dev = objBind ? viewData.devices.find((d) => d.id === objBind.deviceId) : null;
        dbTopic = dev ? (viewData.topics || []).find((t) => t.deviceType === dev.deviceType) || null : null;
      }
    }
    if (!fallback && !dbTopic) return null;
    const components =
      Array.isArray(dbTopic?.components) && dbTopic.components.length > 0
        ? dbTopic.components
        : fallback?.components || [];
    return {
      objectName,
      title: dbTopic?.title || fallback?.title || objectName,
      role: fallback?.role || "Thiết bị trạm",
      iconName: fallback?.icon || "cpu",
      port: fallback?.port || "",
      summary: dbTopic?.summary || fallback?.summary || "",
      components
    };
  }

  function renderTopicDrawer() {
    const el = document.getElementById("topic-drawer");
    if (!el) return;
    if (!activeTopic) {
      el.hidden = true;
      el.innerHTML = "";
      return;
    }

    el.hidden = false;
    el.innerHTML = `
      <div class="explorer-card-head">
        <div class="explorer-card-title-row">
          <span class="explorer-part-icon" aria-hidden="true">${icon(activeTopic.iconName || "cpu", { size: 18 })}</span>
          <div style="min-width:0">
            <div class="explorer-part-role">${escapeHtml(activeTopic.role || "Thiết bị")}</div>
            <h2 class="explorer-part-title">${escapeHtml(activeTopic.title)}</h2>
          </div>
        </div>
        <button class="explorer-close-btn" type="button" data-action="close-topic" aria-label="Đóng thẻ thông tin">
          ${icon("x", { size: 16 })}
        </button>
      </div>
      <p class="explorer-part-summary">${escapeHtml(activeTopic.summary || "")}</p>
      ${
        (activeTopic.components || []).length > 0
          ? `<div class="explorer-part-details">
              <div class="explorer-details-label">Các bộ phận cần nhận biết</div>
              <ul class="explorer-details-list">
                ${activeTopic.components
                  .map((c) => `<li><strong>${escapeHtml(c.name)}:</strong> ${escapeHtml(c.description || "")}</li>`)
                  .join("")}
              </ul>
            </div>`
          : ""
      }
      ${
        activeTopic.port
          ? `<div class="explorer-card-foot">
              <span class="port-badge">${escapeHtml(activeTopic.port)}</span>
              <span class="explorer-foot-hint">Bấm ra vùng trống để xem toàn trạm</span>
            </div>`
          : ""
      }
    `;
  }

  function renderModelBindingsPanel() {
    const el = document.getElementById("model-bindings-panel");
    if (!el || !viewData) return;

    const knownObjects = [
      ...new Set([
        ...glbMeta.objectNames,
        "Station_DustSensor",
        "Station_CO2Sensor",
        "Station_DHT11",
        "Station_Button",
        "Station_LCD1602",
        "Station_PurifierFan",
        "Station_AlertLED",
        "Station_Buzzer",
        ...(viewData.bindings || []).map((b) => b.objectName)
      ])
    ];

    const knownClips = [
      ...new Set([
        ...glbMeta.clipNames,
        "Fan_Spin",
        "AlertLED_Glow",
        "Buzzer_Ring",
        "LCD_Update",
        ...(viewData.animationBindings || []).map((a) => a.clipName)
      ])
    ];

    const devById = Object.fromEntries(viewData.devices.map((d) => [d.id, d]));
    const topicById = Object.fromEntries(allTopics.map((t) => [t.id, t]));

    el.innerHTML = `
      <div class="card" style="margin-bottom:0.85rem">
        <div class="card-header">
          <h3 class="card-title" style="display:inline-flex;align-items:center;gap:0.45rem">
            ${icon("plug", { size: 17 })}
            <span>Gắn Mesh 3D → Thiết bị</span>
          </h3>
        </div>
        <form class="form-grid" data-form="bind-object">
          <div class="field">
            <label style="font-size:0.92rem">Tên Node / Mesh 3D ${selectedObjectName ? `(đang chọn: ${escapeHtml(selectedObjectName)})` : ""}</label>
            <select class="select mono" name="objectName" style="min-height:40px">
              ${knownObjects
                .map(
                  (name) =>
                    `<option value="${escapeHtml(name)}" ${name === selectedObjectName ? "selected" : ""}>${escapeHtml(name)}</option>`
                )
                .join("")}
            </select>
          </div>
          <div class="field">
            <label style="font-size:0.92rem">Thiết bị điều khiển / hiển thị</label>
            <select class="select" name="deviceId" style="min-height:40px">
              ${viewData.devices.map((d) => `<option value="${escapeHtml(d.id)}">${escapeHtml(d.name)}</option>`).join("")}
            </select>
          </div>
          <button class="btn btn-primary btn-sm" type="submit" style="min-height:40px">
            ${icon("save", { size: 15 })}
            <span>Lưu liên kết Mesh</span>
          </button>
        </form>

        <div style="margin-top:0.75rem;display:flex;flex-direction:column;gap:0.4rem">
          ${viewData.bindings
            .map(
              (b) => `
            <div class="row-wrap" style="justify-content:space-between;font-size:0.85rem;border-bottom:1px solid var(--border);padding-bottom:0.35rem">
              <span><code class="mono">${escapeHtml(b.objectName)}</code> → ${escapeHtml(devById[b.deviceId]?.name || b.deviceId)}</span>
              <button class="btn btn-sm btn-danger" type="button" data-action="unbind-obj" data-obj="${escapeHtml(b.objectName)}" style="min-height:40px">
                ${icon("trash", { size: 14 })}
                <span>Gỡ</span>
              </button>
            </div>`
            )
            .join("")}
        </div>
      </div>

      <div class="card" style="margin-bottom:0.85rem">
        <div class="card-header">
          <h3 class="card-title" style="display:inline-flex;align-items:center;gap:0.45rem">
            ${icon("play", { size: 17 })}
            <span>Gắn AnimationClip → Thiết bị</span>
          </h3>
        </div>
        <form class="form-grid" data-form="bind-anim">
          <div class="field">
            <label style="font-size:0.92rem">Clip Name</label>
            <select class="select mono" name="clipName" style="min-height:40px">
              ${knownClips.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("")}
            </select>
          </div>
          <div class="grid-2">
            <div class="field">
              <label style="font-size:0.92rem">Thiết bị</label>
              <select class="select" name="deviceId" style="min-height:40px">
                ${viewData.devices.map((d) => `<option value="${escapeHtml(d.id)}">${escapeHtml(d.name)}</option>`).join("")}
              </select>
            </div>
            <div class="field">
              <label style="font-size:0.92rem">Trigger</label>
              <select class="select" name="trigger" style="min-height:40px">
                <option value="WHILE_ON">WHILE_ON</option>
                <option value="ON_TURN_ON">ON_TURN_ON</option>
                <option value="ON_TURN_OFF">ON_TURN_OFF</option>
              </select>
            </div>
          </div>
          <button class="btn btn-primary btn-sm" type="submit" style="min-height:40px">
            ${icon("save", { size: 15 })}
            <span>Lưu Animation</span>
          </button>
        </form>
        <div style="margin-top:0.75rem;display:flex;flex-direction:column;gap:0.4rem">
          ${viewData.animationBindings
            .map(
              (a) => `
            <div class="row-wrap" style="justify-content:space-between;font-size:0.85rem;border-bottom:1px solid var(--border);padding-bottom:0.35rem">
              <span><code class="mono">${escapeHtml(a.clipName)}</code> (${escapeHtml(a.trigger)}) → ${escapeHtml(devById[a.deviceId]?.name || a.deviceId)}</span>
              <button class="btn btn-sm btn-danger" type="button" data-action="unbind-anim" data-clip="${escapeHtml(a.clipName)}" style="min-height:40px">
                ${icon("trash", { size: 14 })}
                <span>Gỡ</span>
              </button>
            </div>`
            )
            .join("")}
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <h3 class="card-title" style="display:inline-flex;align-items:center;gap:0.45rem">
            ${icon("book", { size: 17 })}
            <span>Gắn Mesh → Bài học STEM</span>
          </h3>
        </div>
        <form class="form-grid" data-form="bind-topic">
          <div class="field">
            <label style="font-size:0.92rem">Mesh 3D</label>
            <select class="select mono" name="objectName" style="min-height:40px">
              ${knownObjects.map((name) => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`).join("")}
            </select>
          </div>
          <div class="field">
            <label style="font-size:0.92rem">Chủ đề kiến thức</label>
            <select class="select" name="topicId" style="min-height:40px">
              <option value="">-- Gỡ chủ đề --</option>
              ${allTopics.map((t) => `<option value="${escapeHtml(t.id)}">${escapeHtml(t.title)}</option>`).join("")}
            </select>
          </div>
          <button class="btn btn-primary btn-sm" type="submit" style="min-height:40px">
            ${icon("save", { size: 15 })}
            <span>Lưu Chủ đề</span>
          </button>
        </form>
        <div style="margin-top:0.65rem;display:flex;flex-direction:column;gap:0.3rem;font-size:0.84rem">
          ${(viewData.objectTopics || [])
            .map(
              (ot) => `<div><code class="mono">${escapeHtml(ot.objectName)}</code> → ${escapeHtml(topicById[ot.topicId]?.title || ot.topicId)}</div>`
            )
            .join("")}
        </div>
      </div>
    `;
  }

  async function loadView({ loadModelIfGlb = false } = {}) {
    try {
      const wasLoaded = Boolean(viewData);
      const requests = [dioramasApi.getView(dioramaId)];
      if (mode === "model" && allTopics.length === 0) {
        requests.push(catalogApi.listTopics());
      }
      const [v, topicsRes] = await Promise.all(requests);
      if (disposed) return;
      viewData = v;
      if (topicsRes?.data) allTopics = topicsRes.data;
      syncStimFromDevices({ initial: !wasLoaded });

      if (loadModelIfGlb && viewData.sceneType === "glb" && viewData.modelUrl && scene3d) {
        try {
          glbMeta = await scene3d.loadGlb(viewData.modelUrl);
          if (disposed) return;
        } catch (err) {
          if (!disposed) showToast(`Không tải được tệp GLB: ${err.message}`, "warn");
        }
      }
      updateDynamicSections({ includeBindings: true });
    } catch (err) {
      if (!disposed) showToast(err.message || "Không tải được giao diện 3D sa bàn.", "error");
    }
  }

  let stimTimer = null;
  function queueStimulus(payload) {
    if (stimTimer) clearTimeout(stimTimer);
    stimTimer = setTimeout(async () => {
      try {
        await dioramasApi.sendStimuli(dioramaId, payload);
      } catch (err) {
        showToast(err.message || "Không gửi được giá trị môi trường.", "error");
      }
    }, 90);
  }

  const onClick = async (e) => {
    const camBtn = e.target.closest("[data-cam]");
    if (camBtn) {
      scene3d?.setPreset(camBtn.dataset.cam);
      return;
    }

    const presetBtn = e.target.closest("[data-preset]");
    if (presetBtn) {
      const p = presetBtn.dataset.preset;
      let nextPreset = null;
      if (p === "clean") nextPreset = { pm25: 38.5, co2: 520, temp: 27.8, humidity: 64 };
      else if (p === "warn") nextPreset = { pm25: 125, co2: 1150, temp: 30, humidity: 68 };
      else if (p === "danger") nextPreset = { pm25: 185, co2: 1650, temp: 33, humidity: 72 };
      if (nextPreset) {
        Object.assign(sensors, nextPreset);
        Object.assign(displaySensors, nextPreset);
        decreasing.pm25 = false;
        decreasing.co2 = false;
        decreasing.temp = false;
        const holdUntil = Date.now() + 700;
        for (const k of Object.keys(dragHoldUntil)) dragHoldUntil[k] = holdUntil;
        if (stimTimer) {
          clearTimeout(stimTimer);
          stimTimer = null;
        }
      }
      updateDynamicSections();
      try {
        await dioramasApi.sendStimuli(dioramaId, { ...sensors, dragging: false });
      } catch (err) {
        showToast(err.message || "Không gửi được preset môi trường.", "error");
      }
      return;
    }

    const btn = e.target.closest("[data-action]");
    if (!btn) return;
    const action = btn.dataset.action;

    if (action === "toggle-device") {
      const dev = viewData?.devices?.find((d) => d.id === btn.dataset.devId);
      if (dev) await toggleCtrl.toggle(dev);
    } else if (action === "set-station-mode") {
      const nextMode = btn.dataset.mode === "manual" ? "manual" : "autonomous";
      stationMode = nextMode;
      for (const mBtn of container.querySelectorAll("[data-action='set-station-mode']")) {
        mBtn.classList.toggle("active", mBtn.dataset.mode === stationMode);
      }
      if (viewData?.scenario?.id) {
        try {
          await dioramasApi.activateScenario(dioramaId, viewData.scenario.id, nextMode);
          showToast(
            nextMode === "autonomous"
              ? "Trạm đã chuyển sang chế độ Tự động theo mức độ AQI."
              : "Trạm đã chuyển sang chế độ Tự bật / tắt thiết bị bằng tay.",
            "success"
          );
        } catch (err) {
          showToast(err.message || "Không đổi được chế độ hoạt động.", "error");
        }
      }
    } else if (action === "pulse-button") {
      lcdPage = (lcdPage + 1) % 2;
      scene3d?.updateState({ buttonPressed: true });
      try {
        await dioramasApi.sendStimuli(dioramaId, { buttonPress: true });
        showToast("Đã chuyển trang hiển thị trên màn hình LCD.", "info");
      } catch (err) {
        showToast(err.message || "Không chuyển được trang màn hình.", "error");
      }
    } else if (action === "toggle-siren") {
      sirenAudio.unlock();
      const next = sirenAudio.toggleMuted();
      btn.innerHTML = `${icon(next.muted ? "volume-x" : "volume-2", { size: 15 })} <span>${next.muted ? "Âm còi: Tắt" : "Âm còi: Bật"}</span>`;
      btn.setAttribute("aria-pressed", next.muted ? "false" : "true");
    } else if (action === "close-topic") {
      activeTopic = null;
      selectedObjectName = "";
      scene3d?.highlightObject(null);
      scene3d?.setPreset("overview");
      renderTopicDrawer();
    } else if (action === "reset-model") {
      try {
        await dioramasApi.deleteModel(dioramaId);
        scene3d?.clearGlb();
        glbMeta = { objectNames: [], clipNames: [] };
        showToast("Đã khôi phục mô hình 3D Trạm quan trắc mặc định.", "success");
        await loadView();
      } catch (err) {
        showToast(err.message || "Không khôi phục được mô hình.", "error");
      }
    } else if (action === "unbind-obj") {
      try {
        await dioramasApi.unbindObject(dioramaId, btn.dataset.obj);
        showToast("Đã gỡ liên kết Mesh 3D.", "success");
        await loadView();
      } catch (err) {
        showToast(err.message || "Không gỡ được liên kết Mesh.", "error");
      }
    } else if (action === "unbind-anim") {
      try {
        await dioramasApi.unbindAnimation(dioramaId, btn.dataset.clip);
        showToast("Đã gỡ liên kết AnimationClip.", "success");
        await loadView();
      } catch (err) {
        showToast(err.message || "Không gỡ được AnimationClip.", "error");
      }
    }
  };

  const onPointerDown = (e) => {
    const key = e.target?.dataset?.stim;
    if (!key) return;
    draggingKey = key;
    decreasing[key] = false;
    dragHoldUntil[key] = Date.now() + 1200;
    dioramasApi.sendStimuli(dioramaId, { dragging: true }).catch(() => {});
  };

  const releaseDrag = () => {
    if (!draggingKey) return;
    const key = draggingKey;
    draggingKey = null;
    dragHoldUntil[key] = Date.now() + 650;
    if (stimTimer) {
      clearTimeout(stimTimer);
      stimTimer = null;
    }
    dioramasApi.sendStimuli(dioramaId, { [key]: sensors[key], dragging: false }).catch(() => {});
  };

  const onInput = (e) => {
    if (e.target?.dataset?.action === "siren-volume") {
      sirenAudio.unlock();
      sirenAudio.setVolume(Number(e.target.value) / 100);
      return;
    }
    const key = e.target?.dataset?.stim;
    if (!key) return;
    const val = Number(e.target.value);
    sensors[key] = val;
    displaySensors[key] = val;
    decreasing[key] = false;
    dragHoldUntil[key] = Date.now() + 650;
    renderSensorControlsAndHud();
    queueStimulus({ [key]: sensors[key], dragging: draggingKey === key });
  };

  const onChange = (e) => {
    const key = e.target?.dataset?.stim;
    if (!key) return;
    const val = Number(e.target.value);
    sensors[key] = val;
    displaySensors[key] = val;
    dragHoldUntil[key] = Date.now() + 650;
    if (draggingKey === key) draggingKey = null;
    if (stimTimer) {
      clearTimeout(stimTimer);
      stimTimer = null;
    }
    renderSensorControlsAndHud();
    dioramasApi.sendStimuli(dioramaId, { [key]: sensors[key], dragging: false }).catch(() => {});
  };

  const onSubmit = async (e) => {
    e.preventDefault();
    const form = e.target;
    const fd = new FormData(form);
    try {
      if (form.dataset.form === "upload-glb") {
        const file = fd.get("file");
        if (!file || !file.name) return;
        const res = await dioramasApi.uploadModel(dioramaId, file);
        showToast("Đã tải mô hình .GLB lên thành công.", "success");
        if (res.modelUrl && scene3d) {
          glbMeta = await scene3d.loadGlb(res.modelUrl);
        }
        await loadView();
      } else if (form.dataset.form === "bind-object") {
        await dioramasApi.bindObject(dioramaId, fd.get("objectName"), fd.get("deviceId"));
        showToast("Đã gắn Mesh 3D vào thiết bị.", "success");
        await loadView();
      } else if (form.dataset.form === "bind-anim") {
        await dioramasApi.bindAnimation(dioramaId, fd.get("clipName"), fd.get("deviceId"), fd.get("trigger"));
        showToast("Đã gắn AnimationClip.", "success");
        await loadView();
      } else if (form.dataset.form === "bind-topic") {
        const topicId = fd.get("topicId") || null;
        await dioramasApi.bindTopic(dioramaId, fd.get("objectName"), topicId);
        showToast("Đã cập nhật chủ đề STEM cho Mesh.", "success");
        await loadView();
      }
    } catch (err) {
      showToast(err.message || "Thao tác thất bại.", "error");
    }
  };

  // Mount persistent shell + Three.js scene
  sirenAudio.preload();
  renderShell();
  const stage = document.getElementById("diorama-3d-stage");
  scene3d = new StationScene3D(stage, {
    onObjectClick: (objectName) => {
      selectedObjectName = objectName;
      scene3d?.highlightObject(objectName);
      if (mode === "view") {
        const info = resolvePartInfo(objectName);
        if (info) {
          activeTopic = info;
          if (EXPLORER_PARTS[objectName]) discoveredParts.add(objectName);
          scene3d?.focusObject(objectName);
          updateExplorerProgress();
          renderTopicDrawer();
        }
      } else if (mode === "model") {
        renderModelBindingsPanel();
      }
    },
    onBackgroundClick: () => {
      if (mode === "view" && activeTopic) {
        activeTopic = null;
        selectedObjectName = "";
        scene3d?.highlightObject(null);
        scene3d?.setPreset("overview");
        renderTopicDrawer();
      }
    },
    onObjectHover: (objectName, pos) => {
      if (mode !== "view") return;
      const tip = document.getElementById("explorer-hover-tip");
      if (!tip) return;
      const part = objectName ? EXPLORER_PARTS[objectName] : null;
      if (!part || !stage) {
        tip.hidden = true;
        return;
      }
      const rect = stage.getBoundingClientRect();
      tip.textContent = part.title;
      tip.style.left = `${Math.min(rect.width - 180, Math.max(12, pos.clientX - rect.left + 14))}px`;
      tip.style.top = `${Math.max(12, pos.clientY - rect.top - 36)}px`;
      tip.hidden = false;
    }
  });

  container.addEventListener("click", onClick);
  container.addEventListener("pointerdown", onPointerDown);
  container.addEventListener("touchstart", onPointerDown, { passive: true });
  container.addEventListener("input", onInput);
  container.addEventListener("change", onChange);
  container.addEventListener("submit", onSubmit);
  window.addEventListener("pointerup", releaseDrag);
  window.addEventListener("pointercancel", releaseDrag);
  window.addEventListener("touchend", releaseDrag);

  const unsubDev = sseClient.on("device.updated", (payload) => {
    if (disposed || !viewData) return;
    const dev = viewData.devices.find((d) => d.id === payload?.id);
    if (!dev) return;
    if (payload.attributes) {
      dev.attributes = payload.attributes;
      dev.status = Boolean(payload.attributes.status);
    }
    if (payload.attributeMapping) dev.attributeMapping = payload.attributeMapping;
    syncStimFromDevices();
    toggleCtrl.handleDeviceUpdated(payload);
    scheduleDynamicUpdate({ structural: false });
  });

  const unsubTel = sseClient.on("telemetry", (payload) => {
    if (disposed || !viewData) return;
    const allowedGateways = new Set([
      ...(viewData.gatewayIds || []),
      ...(viewData.devices || []).map((d) => d.gatewayId).filter(Boolean)
    ]);
    if (payload?.gatewayId && allowedGateways.size > 0 && !allowedGateways.has(payload.gatewayId)) {
      return;
    }
    const fanOn = Array.isArray(payload.do) ? Boolean(payload.do[0]) : isFanCurrentlyOn();
    if (!fanOn) {
      decreasing.pm25 = false;
      decreasing.co2 = false;
      decreasing.temp = false;
    }
    if (typeof payload.pm25 === "number") applySensorUpdate("pm25", payload.pm25, { fanOn });
    if (typeof payload.co2 === "number") applySensorUpdate("co2", payload.co2, { fanOn });
    if (typeof payload.temp === "number") applySensorUpdate("temp", payload.temp, { fanOn });
    if (typeof payload.humidity === "number") applySensorUpdate("humidity", payload.humidity, { fanOn });
    if (Array.isArray(payload.do)) {
      sirenAudio.setBuzzerActive(Boolean(payload.do[2]));
    }
    ensureSmoothRaf();
    scheduleDynamicUpdate({ structural: false });
  });

  const unsubCmd = sseClient.on("command.updated", (payload) => toggleCtrl.handleCommandUpdated(payload));
  const unsubDio = sseClient.on("diorama.updated", (payload) => {
    if (payload?.id === dioramaId && !payload.deleted) loadView();
  });

  loadView({ loadModelIfGlb: true });

  return () => {
    disposed = true;
    sirenAudio.stopImmediate();
    if (stimTimer) clearTimeout(stimTimer);
    if (smoothRafId != null) cancelAnimationFrame(smoothRafId);
    if (dynamicThrottleTimer) {
      clearTimeout(dynamicThrottleTimer);
      dynamicThrottleTimer = null;
    }
    if (dynamicRafId != null) {
      cancelAnimationFrame(dynamicRafId);
      dynamicRafId = null;
    }
    toggleCtrl.dispose();
    scene3d?.dispose();
    container.removeEventListener("click", onClick);
    container.removeEventListener("pointerdown", onPointerDown);
    container.removeEventListener("touchstart", onPointerDown);
    container.removeEventListener("input", onInput);
    container.removeEventListener("change", onChange);
    container.removeEventListener("submit", onSubmit);
    window.removeEventListener("pointerup", releaseDrag);
    window.removeEventListener("pointercancel", releaseDrag);
    window.removeEventListener("touchend", releaseDrag);
    unsubDev();
    unsubTel();
    unsubCmd();
    unsubDio();
  };
}
