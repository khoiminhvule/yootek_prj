import { devicesApi, escapeHtml, showToast } from "../api/client.js";
import { DEVICE_TYPE_META } from "../data/scenario11.js";

export function formatPortBadges(attributeMapping = {}) {
  const entries = Object.entries(attributeMapping || {});
  if (entries.length === 0) {
    return `<span class="badge badge-off">Chưa gắn port</span>`;
  }
  return entries
    .map(([attr, label]) => `<span class="port-badge" title="${escapeHtml(attr)}">${escapeHtml(label)}</span>`)
    .join(" ");
}

export function formatDeviceSummary(dev) {
  const attrs = dev.attributes || {};
  switch (dev.deviceType) {
    case "DUST_PM25":
      return `${Number(attrs.value ?? 0).toFixed(1)} µg/m³ · ${escapeHtml(attrs.aqiLevel ?? "Tốt")} (${Number(attrs.volts ?? 0).toFixed(2)} V)`;
    case "CO2_SENSOR":
      return `${Math.round(Number(attrs.value ?? 400))} ppm (${Number(attrs.volts ?? 0).toFixed(2)} V)`;
    case "TEMP_HUMIDITY":
      return `${Number(attrs.temp ?? 25).toFixed(1)} °C · ${Number(attrs.humidity ?? 60).toFixed(0)} %RH`;
    case "BUTTON":
      return attrs.status ? "Đang nhấn (1)" : "Thả (0)";
    case "LCD_1602":
      return `${escapeHtml((attrs.line1 || "").trim() || "Tram Quan Trac")} | ${escapeHtml((attrs.line2 || "").trim())}`;
    default:
      return attrs.status ? "Đang hoạt động" : "Đang tắt";
  }
}

export function deviceTypeLabel(deviceType) {
  return DEVICE_TYPE_META[deviceType]?.label ?? deviceType;
}

export function deviceTypeIcon(deviceType) {
  return DEVICE_TYPE_META[deviceType]?.icon ?? "🔌";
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
