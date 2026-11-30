import { devicesApi, escapeHtml, showToast } from "../api/client.js";
import { DEVICE_TYPE_META } from "../data/scenario11.js";
import { icon } from "../icons.js";

const DEVICE_ICON_MAP = {
  DUST_PM25: "wind",
  CO2_SENSOR: "cloud",
  TEMP_HUMIDITY: "thermometer",
  BUTTON: "circle-dot",
  LCD_1602: "monitor",
  SCREEN: "monitor",
  FAN: "zap",
  LED: "alert-triangle",
  BUZZER: "bell",
  LIGHT: "zap",
  PUMP: "droplets",
  MIST: "droplets",
  SOLAR: "zap",
  WIND: "wind"
};

export function formatPortBadges(attributeMapping = {}) {
  const entries = Object.entries(attributeMapping || {});
  if (entries.length === 0) {
    return `<span class="badge badge-off">Chưa gắn port</span>`;
  }
  return entries
    .map(([attr, label]) => `<span class="port-badge" title="${escapeHtml(attr)}">${escapeHtml(label)}</span>`)
    .join(" ");
}

export function formatDeviceSummary(dev, { showRawVoltage = false } = {}) {
  const attrs = dev.attributes || {};
  switch (dev.deviceType) {
    case "DUST_PM25": {
      const base = `${Number(attrs.value ?? 0).toFixed(1)} µg/m³ · ${escapeHtml(attrs.aqiLevel ?? "Tốt")}`;
      return showRawVoltage ? `${base} (${Number(attrs.volts ?? 0).toFixed(2)} V)` : base;
    }
    case "CO2_SENSOR": {
      const base = `${Math.round(Number(attrs.value ?? 400))} ppm`;
      return showRawVoltage ? `${base} (${Number(attrs.volts ?? 0).toFixed(2)} V)` : base;
    }
    case "TEMP_HUMIDITY":
      return `${Number(attrs.temp ?? 25).toFixed(1)} °C · ${Number(attrs.humidity ?? 60).toFixed(0)}%`;
    case "BUTTON":
      return attrs.status ? "Đang nhấn" : "Chưa nhấn";
    case "LCD_1602":
      return `${escapeHtml((attrs.line1 || "").trim() || "Tram Quan Trac")} | ${escapeHtml((attrs.line2 || "").trim())}`;
    default:
      return attrs.status ? "Đang hoạt động" : "Đang tắt";
  }
}

export function formatStudentStationDesc(desc) {
  const text = String(desc || "").trim();
  if (!text || /8DI\/8DO|MQTT|ESP32/i.test(text)) {
    return "Theo dõi bụi mịn PM2.5, khí CO₂, nhiệt độ, độ ẩm và tự động bật quạt lọc khí, đèn, còi cảnh báo.";
  }
  return text;
}

export function deviceTypeLabel(deviceType) {
  return DEVICE_TYPE_META[deviceType]?.label ?? deviceType;
}

export function deviceTypeIcon(deviceType) {
  const iconName = DEVICE_ICON_MAP[deviceType] || "plug";
  return `<span class="device-svg-icon">${icon(iconName, { size: 18 })}</span>`;
}

export function isToggleableActuator(dev) {
  return dev.kind === "ACTUATOR" && dev.deviceType !== "LCD_1602" && dev.deviceType !== "SCREEN";
}

/**
 * Shared device toggle controller managing
 * Idle ("Bật"/"Tắt") -> "Đang gửi..." -> "Chờ thiết bị..." (8s) -> SSE confirm.
 */
export function createToggleController({ onUpdate }) {
  const pending = new Map();

  function clearPending(deviceId) {
    const entry = pending.get(deviceId);
    if (entry?.timer) clearTimeout(entry.timer);
    pending.delete(deviceId);
  }

  function handleDeviceUpdated(payload) {
    const entry = pending.get(payload?.id);
    if (!entry) return;
    if (Boolean(payload.attributes?.status) === entry.expectedOn) {
      clearPending(payload.id);
      onUpdate();
    }
  }

  function handleCommandUpdated(payload) {
    for (const [deviceId, entry] of pending.entries()) {
      if (payload?.cid && payload.cid === entry.cid && (payload.status === "TIMEOUT" || payload.status === "FAILED")) {
        clearPending(deviceId);
        showToast(payload.error || "Thiết bị không phản hồi đúng hạn.", "warn");
        onUpdate();
      }
    }
  }

  async function toggle(device) {
    if (pending.has(device.id)) return;
    const expectedOn = !Boolean(device.attributes?.status);
    pending.set(device.id, { phase: "sending", expectedOn, timer: null, cid: null });
    onUpdate();

    try {
      const res = await devicesApi.toggle(device.id);
      const timeoutMs = Number(res?.timeoutMs ?? 8000);
      const timer = setTimeout(() => {
        if (pending.has(device.id)) {
          clearPending(device.id);
          showToast(`Hết thời gian chờ thiết bị "${device.name}" (${Math.round(timeoutMs / 1000)}s).`, "warn");
          onUpdate();
        }
      }, timeoutMs);
      pending.set(device.id, { phase: "waiting", expectedOn, timer, cid: res?.cid ?? null });
      onUpdate();
    } catch (err) {
      clearPending(device.id);
      showToast(err.message || "Không thể gửi lệnh điều khiển.", "error");
      onUpdate();
    }
  }

  function getUiState(device) {
    const isOn = Boolean(device.attributes?.status);
    const p = pending.get(device.id);
    if (p?.phase === "sending") {
      return {
        badgeClass: "badge-sending",
        badgeText: "Đang gửi...",
        btnText: "Đang gửi...",
        disabled: true
      };
    }
    if (p?.phase === "waiting") {
      return {
        badgeClass: "badge-waiting",
        badgeText: "Chờ thiết bị...",
        btnText: "Chờ thiết bị...",
        disabled: true
      };
    }
    return {
      badgeClass: isOn ? "badge-on" : "badge-off",
      badgeText: isOn ? "Đang bật" : "Đang tắt",
      btnText: isOn ? "Tắt" : "Bật",
      btnClass: isOn ? "btn-danger" : "btn-success",
      disabled: false
    };
  }

  function dispose() {
    for (const id of [...pending.keys()]) {
      clearPending(id);
    }
  }

  return { toggle, getUiState, handleDeviceUpdated, handleCommandUpdated, dispose };
}
