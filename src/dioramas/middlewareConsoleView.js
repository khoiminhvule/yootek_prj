import {
  devicesApi,
  escapeHtml,
  gatewaysApi,
  middlewareApi,
  showToast,
  sseClient
} from "../api/client.js";
import { formatBoardModel } from "../data/scenario11.js";
import { icon } from "../icons.js";

const DEVICE_TYPE_LABELS = {
  FAN: { label: "Quạt lọc khí", icon: "fan" },
  LED: { label: "Đèn cảnh báo AQI", icon: "lightbulb" },
  BUZZER: { label: "Còi báo ô nhiễm", icon: "bell" },
  LCD_1602: { label: "Màn hình LCD 1602", icon: "monitor" },
  DUST_PM25: { label: "Cảm biến PM2.5", icon: "wind" },
  CO2_SENSOR: { label: "Cảm biến CO₂", icon: "cloud" },
  TEMP_HUMIDITY: { label: "Nhiệt độ – Độ ẩm", icon: "thermometer" },
  BUTTON: { label: "Nút nhấn vật lý", icon: "circle-dot" }
};

const SENSOR_CHANNEL_ORDER = [3, 4, 6, 7];
const OUTPUT_CHANNEL_ORDER = [1, 5, 8, 2];

function sectionToPath(section) {
  if (section === "devices") return "/devices";
  if (section === "gateways") return "/gateways";
  return "/middleware";
}

function normalizeSearchText(str) {
  return String(str ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .trim();
}

function formatViDecimal(val, digits = 1) {
  const num = Number(val);
  if (!Number.isFinite(num)) return "—";
  return num.toFixed(digits).replace(".", ",");
}

function cloneRuntime(rt) {
  const src = rt || { intervalS: 10, lcdGreet: "YooLab STEM #11", calib: {} };
  const c = src.calib || {};
  return {
    intervalS: Number(src.intervalS ?? 10),
    lcdGreet: String(src.lcdGreet ?? "YooLab STEM #11"),
    calib: {
      AI1: [...(c.AI1 || [0, 500, 0, 1])],
      AI2: [...(c.AI2 || [400, 5000, 0, 1])],
      AI3: [...(c.AI3 || [0, 50, -0.5, 1])]
    }
  };
}

function isLoopbackHost(host) {
  const h = String(host || "").trim().toLowerCase();
  return h === "127.0.0.1" || h === "localhost" || h === "::1";
}

/**
 * Teacher & student-friendly ESP32 Connection, Channels (1–8), Devices & Gateways console.
 * Consolidates /middleware, /devices, and /gateways with surgical SSE DOM patching,
 * single sticky Save/Cancel bar, collapsible Broker summary, Sensor/Output grouping,
 * and hidden Advanced settings (Topic/Key & ADC Calibration).
 */
export function renderMiddlewareConsole(container, { navigate, initialSection = "config" }) {
  let disposed = false;

  const state = {
    section: initialSection,
    mobileMenuOpen: false,
    loading: true,
    saving: false,
    editingBroker: false,
    advancedOpen: false,
    confirmResetOpen: false,
    showBrokerPassword: false,
    config: null,
    draftBroker: null,
    draftPorts: [],
    draftRuntime: null,
    devices: [],
    gateways: [],
    search: "",
    typeFilter: "",
    togglingIds: new Set(),
    rescanningIds: new Set()
  };

  // Coalesced surgical SSE updates + tracked timers
  const pendingDeviceIds = new Set();
  const pendingGatewayIds = new Set();
  let flushTimerId = null;
  let flushRafId = null;
  const activeTimers = new Set();

  function scheduleTimeout(fn, ms) {
    const id = setTimeout(() => {
      activeTimers.delete(id);
      if (!disposed) fn();
    }, ms);
    activeTimers.add(id);
    return id;
  }

  function isBrokerDirty() {
    if (!state.config?.broker || !state.draftBroker) return false;
    const orig = state.config.broker;
    const cur = state.draftBroker;
    return (
      String(cur.protocol || "mqtt") !== String(orig.protocol || "mqtt") ||
      String(cur.host || "").trim() !== String(orig.host || "").trim() ||
      Number(cur.port || 1883) !== Number(orig.port || 1883) ||
      String(cur.clientId || "").trim() !== String(orig.clientId || "").trim() ||
      String(cur.username || "").trim() !== String(orig.username || "").trim() ||
      String(cur.password ?? "") !== String(orig.password ?? "") ||
      Number(cur.keepaliveS || 30) !== Number(orig.keepaliveS || 30)
    );
  }

  function countBrokerChanges() {
    if (!state.config?.broker || !state.draftBroker) return 0;
    const orig = state.config.broker;
    const cur = state.draftBroker;
    let n = 0;
    if (String(cur.protocol || "mqtt") !== String(orig.protocol || "mqtt")) n++;
    if (String(cur.host || "").trim() !== String(orig.host || "").trim()) n++;
    if (Number(cur.port || 1883) !== Number(orig.port || 1883)) n++;
    if (String(cur.clientId || "").trim() !== String(orig.clientId || "").trim()) n++;
    if (String(cur.username || "").trim() !== String(orig.username || "").trim()) n++;
    if (String(cur.password ?? "") !== String(orig.password ?? "")) n++;
    if (Number(cur.keepaliveS || 30) !== Number(orig.keepaliveS || 30)) n++;
    return n;
  }

  function countPortChanges() {
    if (!state.config?.ports || !state.draftPorts.length) return 0;
    let n = 0;
    for (const row of state.draftPorts) {
      const orig = state.config.ports.find((p) => p.port === row.port);
      if (!orig) continue;
      if (String(row.name || "").trim() !== String(orig.name || "").trim()) n++;
      if (String(row.physicalPort || "") !== String(orig.physicalPort || "")) n++;
      if (String(row.topic || "").trim() !== String(orig.topic || "").trim()) n++;
      if (String(row.key || "").trim() !== String(orig.key || "").trim()) n++;
    }
    return n;
  }

  function countRuntimeChanges() {
    if (!state.config?.runtime || !state.draftRuntime) return 0;
    const orig = cloneRuntime(state.config.runtime);
    const cur = state.draftRuntime;
    let n = 0;
    if (Number(cur.intervalS) !== Number(orig.intervalS)) n++;
    if (String(cur.lcdGreet || "") !== String(orig.lcdGreet || "")) n++;
    for (const ch of ["AI1", "AI2", "AI3"]) {
      for (let i = 0; i < 4; i++) {
        if (Number(cur.calib[ch]?.[i] ?? 0) !== Number(orig.calib[ch]?.[i] ?? 0)) n++;
      }
    }
    return n;
  }

  function getTotalUnsavedChanges() {
    return countBrokerChanges() + countPortChanges() + countRuntimeChanges();
  }

  function syncFromConfig(cfg, { forceOverwriteDrafts = false } = {}) {
    const brokerDirty = !forceOverwriteDrafts && isBrokerDirty();
    const portsDirty = !forceOverwriteDrafts && countPortChanges() > 0;
    const runtimeDirty = !forceOverwriteDrafts && countRuntimeChanges() > 0;

    state.config = cfg;
    if (!portsDirty || state.draftPorts.length === 0) {
      state.draftPorts = (cfg?.ports || []).map((p) => ({ ...p }));
    }
    if (!brokerDirty || !state.draftBroker) {
      state.draftBroker = { ...(cfg?.broker || {}) };
    }
    if (!runtimeDirty || !state.draftRuntime) {
      state.draftRuntime = cloneRuntime(cfg?.runtime);
    }
  }

  function formatLiveChannelValueHtml(portRow) {
    const dev = state.devices.find((d) => (d.deviceType || d.type) === portRow.deviceType);
    const attrs = dev?.attributes || null;

    if (portRow.deviceType === "TEMP_HUMIDITY") {
      if (portRow.attrKey === "humidity") {
        const hum = attrs?.humidity ?? portRow.sampleValue;
        return `<span class="mw-live-val">${Math.round(Number(hum ?? 0))} %</span>`;
      }
      const temp = attrs?.temp ?? portRow.sampleValue;
      return `<span class="mw-live-val">${formatViDecimal(temp, 1)} °C</span>`;
    }
    if (portRow.deviceType === "CO2_SENSOR") {
      const co2 = attrs?.value ?? portRow.sampleValue;
      return `<span class="mw-live-val">${Math.round(Number(co2 ?? 0))} ppm</span>`;
    }
    if (portRow.deviceType === "DUST_PM25") {
      const pm = attrs?.value ?? portRow.sampleValue;
      return `<span class="mw-live-val">${formatViDecimal(pm, 1)} µg/m³</span>`;
    }
    if (["FAN", "LED", "BUZZER"].includes(portRow.deviceType)) {
      const isOn = attrs ? Boolean(attrs.status) : Boolean(portRow.sampleValue);
      return `<span class="mw-badge ${isOn ? "mw-badge-on" : ""}">${isOn ? "Đang bật" : "Tắt"}</span>`;
    }
    if (portRow.deviceType === "LCD_1602") {
      const l1 = attrs?.line1 ?? attrs?.lines?.[0] ?? String(portRow.sampleValue || "").split("\n")[0] ?? "";
      const l2 = attrs?.line2 ?? attrs?.lines?.[1] ?? String(portRow.sampleValue || "").split("\n")[1] ?? "";
      const text = [String(l1).trim(), String(l2).trim()].filter(Boolean).join(" · ") || "Trống";
      return `<span class="mw-live-lcd mono" title="${escapeHtml(text)}">${escapeHtml(text)}</span>`;
    }
    return `<span class="mw-live-val">${escapeHtml(String(portRow.sampleValue ?? "—"))}</span>`;
  }

  function updateDirtyBarDom() {
    const bar = container.querySelector("#mw-dirty-bar");
    if (!bar) return;
    const count = getTotalUnsavedChanges();
    if (count > 0) {
      bar.classList.add("is-visible");
      bar.setAttribute("aria-hidden", "false");
      const label = bar.querySelector('[data-slot="dirty-count"]');
      if (label) label.textContent = `Có ${count} thay đổi chưa lưu`;
    } else {
      bar.classList.remove("is-visible");
      bar.setAttribute("aria-hidden", "true");
    }
  }

  function updateChannelLiveValuesDom(changedDeviceIds) {
    if (state.section !== "config") return;
    for (const devId of changedDeviceIds) {
      const dev = state.devices.find((d) => d.id === devId);
      if (!dev) continue;
      const devType = dev.deviceType || dev.type;
      for (const p of state.draftPorts) {
        if (p.deviceType !== devType) continue;
        const cell = container.querySelector(`[data-live-channel="${p.port}"]`);
        if (cell) {
          cell.innerHTML = formatLiveChannelValueHtml(p);
        }
      }
    }
  }

  function getDeviceDisplayState(d) {
    const devType = d.deviceType || d.type;
    const attrs = d.attributes || {};
    const isActuator = ["FAN", "LED", "BUZZER"].includes(devType);
    const isOn = Boolean(attrs.status);
    const isBusy = state.togglingIds.has(d.id);

    let reading = "";
    if (devType === "DUST_PM25") reading = `Bụi mịn PM2.5: <strong>${formatViDecimal(attrs.value ?? 0, 1)} µg/m³</strong>`;
    else if (devType === "CO2_SENSOR") reading = `Khí CO₂: <strong>${Math.round(attrs.value ?? 0)} ppm</strong>`;
    else if (devType === "TEMP_HUMIDITY")
      reading = `Nhiệt độ: <strong>${formatViDecimal(attrs.temp ?? 0, 1)} °C</strong> · Độ ẩm: <strong>${Math.round(attrs.humidity ?? 0)} %</strong>`;
    else if (devType === "LCD_1602") {
      const line1 = String(attrs.line1 || attrs.lines?.[0] || "Tram Quan Trac").trim();
      const line2 = String(attrs.line2 || attrs.lines?.[1] || "").trim();
      reading = `<span class="mono">${escapeHtml([line1, line2].filter(Boolean).join(" / "))}</span>`;
    } else if (devType === "BUTTON") {
      reading = `Nút nhấn DI1: <strong>${attrs.status ? "Đang nhấn" : "Nhả"}</strong>`;
    }

    const badgeText = isActuator
      ? isOn
        ? "Đang bật"
        : "Tắt"
      : devType === "LCD_1602"
        ? "Hiển thị"
        : devType === "BUTTON"
          ? "Nút nhấn"
          : "Cảm biến";

    return { devType, isActuator, isOn, isBusy, reading, badgeText };
  }

  function updateDeviceCardDom(d) {
    const card = container.querySelector(`[data-device-card="${CSS.escape(d.id)}"]`);
    if (!card) return;
    const { isActuator, isOn, isBusy, reading, badgeText } = getDeviceDisplayState(d);

    const iconBox = card.querySelector('[data-slot="icon"]');
    if (iconBox) iconBox.classList.toggle("is-on", isOn);

    const badge = card.querySelector('[data-slot="badge"]');
    if (badge) {
      badge.className = `mw-badge ${isOn && isActuator ? "mw-badge-on" : ""}`;
      badge.textContent = badgeText;
    }

    const readingEl = card.querySelector('[data-slot="reading"]');
    if (readingEl) {
      readingEl.innerHTML = reading;
      readingEl.style.display = reading ? "" : "none";
    }

    const toggleBtn = card.querySelector('[data-slot="toggle-btn"]');
    if (toggleBtn && isActuator) {
      toggleBtn.className = `mw-btn mw-btn-sm ${isOn ? "" : "mw-btn-primary"}`;
      toggleBtn.disabled = isBusy;
      toggleBtn.textContent = isBusy ? "Đang gửi..." : isOn ? "Tắt" : "Bật";
    }
  }

  function updateDevicesActiveCountDom() {
    const countEl = container.querySelector('[data-slot="active-count"]');
    if (!countEl) return;
    const activeCount = state.devices.filter((d) => Boolean(d.attributes?.status)).length;
    countEl.textContent = `${state.devices.length} thiết bị phần cứng · ${activeCount} đang bật`;
  }

  function updateGatewayCardDom(g) {
    const card = container.querySelector(`[data-gateway-card="${CSS.escape(g.id)}"]`);
    if (!card) return;
    const busy = state.rescanningIds.has(g.id);

    const iconBox = card.querySelector('[data-slot="icon"]');
    if (iconBox) iconBox.classList.toggle("is-on", Boolean(g.online));

    const badge = card.querySelector('[data-slot="badge"]');
    if (badge) {
      badge.className = `mw-badge ${g.online ? "mw-badge-on" : "mw-badge-err"}`;
      badge.textContent = g.online ? "● Đã kết nối" : "● Mất kết nối";
    }

    const rescanBtn = card.querySelector('[data-slot="rescan-btn"]');
    if (rescanBtn) {
      rescanBtn.disabled = busy;
      const span = rescanBtn.querySelector("span");
      if (span) span.textContent = busy ? "Đang quét..." : "Quét lại";
    }
  }

  function scheduleSseFlush() {
    if (disposed || flushTimerId !== null) return;
    flushTimerId = setTimeout(() => {
      flushTimerId = null;
      if (disposed) return;
      flushRafId = requestAnimationFrame(() => {
        flushRafId = null;
        if (disposed) return;

        if (pendingDeviceIds.size > 0) {
          const ids = [...pendingDeviceIds];
          pendingDeviceIds.clear();
          if (state.section === "devices") {
            for (const id of ids) {
              const dev = state.devices.find((d) => d.id === id);
              if (dev) updateDeviceCardDom(dev);
            }
            updateDevicesActiveCountDom();
          } else if (state.section === "config") {
            updateChannelLiveValuesDom(ids);
          }
        }

        if (pendingGatewayIds.size > 0) {
          const ids = [...pendingGatewayIds];
          pendingGatewayIds.clear();
          if (state.section === "gateways") {
            for (const id of ids) {
              const gw = state.gateways.find((g) => g.id === id);
              if (gw) updateGatewayCardDom(gw);
            }
          }
        }
      });
    }, 100);
  }

  async function fetchAllData({ silent = false, forceOverwriteDrafts = false } = {}) {
    if (!silent) {
      state.loading = true;
      render();
    }
    try {
      const [cfgRes, devRes, gwRes] = await Promise.all([
        middlewareApi.getConfig(),
        devicesApi.list(),
        gatewaysApi.list()
      ]);
      if (disposed) return;
      syncFromConfig(cfgRes.data, { forceOverwriteDrafts });
      state.devices = devRes.data || [];
      state.gateways = gwRes.data || [];
    } catch (err) {
      if (!disposed) {
        showToast(`Không tải được dữ liệu kết nối: ${err.message}`, "error");
      }
    } finally {
      if (!disposed) {
        state.loading = false;
        if (silent && state.section === "devices") {
          for (const d of state.devices) updateDeviceCardDom(d);
          updateDevicesActiveCountDom();
        } else if (silent && state.section === "gateways") {
          for (const g of state.gateways) updateGatewayCardDom(g);
        } else if (silent && state.section === "config") {
          updateChannelLiveValuesDom(state.devices.map((d) => d.id));
          updateDirtyBarDom();
        } else {
          render();
        }
      }
    }
  }

  function renderSidebar() {
    const navItems = [
      { id: "config", label: "Đồng bộ & Kênh (1–8)", icon: "plug" },
      { id: "devices", label: "Thiết bị", icon: "cpu" },
      { id: "gateways", label: "Bộ điều khiển", icon: "radio" }
    ];

    return `
      <div class="mw-mobile-bar">
        <div class="mw-mobile-title">
          <span class="mw-brand-icon">${icon("server", { size: 16 })}</span>
          <span>Đồng bộ hệ thống</span>
        </div>
        <button class="mw-btn mw-btn-sm" type="button" data-action="toggle-mobile-menu">
          ${icon(state.mobileMenuOpen ? "x" : "settings", { size: 14 })}
          <span>${state.mobileMenuOpen ? "Đóng" : "Danh mục"}</span>
        </button>
      </div>

      <aside class="mw-sidebar ${state.mobileMenuOpen ? "is-open" : ""}" aria-label="Điều hướng đồng bộ và phần cứng">
        <div>
          <div class="mw-brand">
            <span class="mw-brand-icon">${icon("wifi", { size: 18 })}</span>
            <span class="mw-brand-text">
              <span class="mw-brand-title">Đồng bộ hệ thống</span>
              <span class="mw-brand-sub">Cầu nối Web mẹ ↔ Trạm STEM</span>
            </span>
          </div>

          <nav class="mw-nav">
            ${navItems
              .map(
                (item) => `
              <a
                class="mw-nav-item ${state.section === item.id ? "active" : ""}"
                href="${sectionToPath(item.id)}"
                data-mw-nav="${item.id}"
                data-testid="mw-nav-${item.id}"
              >
                ${icon(item.icon, { size: 16 })}
                <span>${item.label}</span>
              </a>`
              )
              .join("")}
          </nav>
        </div>

        <div class="mw-sidebar-footer">
          <div class="mw-sidebar-stat">
            <span>Mã mạch</span>
            <strong class="mono">${escapeHtml(state.config?.gatewayId || "STEM-ENV-01")}</strong>
          </div>
          <div class="mw-sidebar-stat">
            <span>Máy chủ</span>
            <span class="mw-badge ${state.config?.mqttConnected ? "mw-badge-on" : "mw-badge-err"}">
              ${state.config?.mqttConnected ? "Đã kết nối" : "Chưa kết nối"}
            </span>
          </div>
        </div>
      </aside>
    `;
  }

  function renderBrokerCard(cfg) {
    const b = state.draftBroker || cfg.broker || {
      protocol: "mqtt",
      host: "127.0.0.1",
      port: 1883,
      username: "",
      password: "",
      clientId: cfg.gatewayId || "STEM-ENV-01",
      keepaliveS: 30
    };
    const isLocalLoopback = isLoopbackHost(b.host);
    const lanIp = cfg.lanIp || null;
    const expanded = state.editingBroker || !cfg.mqttConnected || isBrokerDirty();

    if (!expanded) {
      return `
        <section class="mw-card mw-broker-compact-card" data-testid="mw-broker-card">
          <div class="mw-broker-compact-row">
            <div class="mw-broker-compact-info">
              <span class="mw-badge mw-badge-on" data-testid="mw-mqtt-status">● Đã kết nối</span>
              <span class="mw-broker-dot" aria-hidden="true">·</span>
              <strong class="mono">${escapeHtml(b.host || "127.0.0.1")}:${escapeHtml(b.port ?? 1883)}</strong>
              ${b.username ? `<span class="mw-broker-dot" aria-hidden="true">·</span><span class="mono mw-muted-txt">${escapeHtml(b.username)}</span>` : ""}
            </div>
            <button
              class="mw-btn mw-btn-sm"
              type="button"
              data-action="expand-broker"
              data-testid="mw-broker-edit-btn"
            >Sửa</button>
          </div>
          ${
            isLocalLoopback && lanIp
              ? `<div class="mw-lan-hint" data-testid="mw-lan-hint">
                  ${icon("info", { size: 15 })}
                  <span>Địa chỉ <code class="mono">127.0.0.1</code> chỉ dùng trên máy tính này. Khi nạp cho mạch ESP32 thật qua Wi-Fi, hãy đổi sang IP mạng LAN (<code class="mono">${escapeHtml(lanIp)}</code>).</span>
                  <button class="mw-btn mw-btn-sm" type="button" data-action="use-lan-ip" data-testid="mw-use-lan-btn">Dùng ${escapeHtml(lanIp)}</button>
                </div>`
              : ""
          }
        </section>
      `;
    }

    return `
      <section class="mw-card" data-testid="mw-broker-card">
        <div class="mw-card-head">
          <div>
            <h2 class="mw-card-title">${icon("server", { size: 17 })} Máy chủ đồng bộ (Web mẹ ↔ Trạm STEM)</h2>
            <p class="mw-card-desc">
              Địa chỉ máy chủ trung gian truyền nhận dữ liệu giữa Web quản lý trung tâm, trang Trạm Quan Trắc và mạch điều khiển. Thay đổi được lưu cùng thanh <strong>Lưu</strong> phía dưới.
            </p>
          </div>
          <div class="mw-row">
            <span class="mw-badge ${cfg.mqttConnected ? "mw-badge-on" : "mw-badge-err"}" data-testid="mw-mqtt-status">
              ${cfg.mqttConnected ? "● Đã kết nối" : "● Chưa kết nối"}
            </span>
            ${
              cfg.mqttConnected && !isBrokerDirty()
                ? `<button class="mw-btn mw-btn-sm" type="button" data-action="collapse-broker">Thu gọn</button>`
                : ""
            }
          </div>
        </div>

        ${
          cfg.brokerError
            ? `<div class="mw-alert-err" data-testid="mw-broker-error">${icon("alert-triangle", { size: 15 })} <span>${escapeHtml(cfg.brokerError)}</span></div>`
            : ""
        }

        ${
          isLocalLoopback && lanIp
            ? `<div class="mw-lan-hint" style="margin-bottom:12px" data-testid="mw-lan-hint">
                ${icon("info", { size: 15 })}
                <span><strong>Lưu ý khi nạp ESP32 thật:</strong> <code class="mono">127.0.0.1</code> chỉ trỏ về chính mạch. Hãy dùng IP mạng LAN của máy này (<code class="mono">${escapeHtml(lanIp)}</code>).</span>
                <button class="mw-btn mw-btn-sm" type="button" data-action="use-lan-ip" data-testid="mw-use-lan-btn">Dùng IP LAN (${escapeHtml(lanIp)})</button>
              </div>`
            : ""
        }

        <div class="mw-broker-grid">
          <div class="mw-field">
            <label for="mw-broker-proto">Giao thức</label>
            <select class="mw-select mono" id="mw-broker-proto" name="protocol" data-broker-field="protocol">
              <option value="mqtt" ${b.protocol !== "mqtts" ? "selected" : ""}>mqtt:// (TCP)</option>
              <option value="mqtts" ${b.protocol === "mqtts" ? "selected" : ""}>mqtts:// (TLS)</option>
            </select>
          </div>

          <div class="mw-field">
            <label for="mw-broker-host">Địa chỉ máy chủ (Host / IP)</label>
            <input
              class="mw-input mono"
              id="mw-broker-host"
              name="host"
              data-broker-field="host"
              value="${escapeHtml(b.host || "127.0.0.1")}"
              placeholder="VD: 192.168.1.10"
              required
            />
          </div>

          <div class="mw-field">
            <label for="mw-broker-port">Cổng mạng</label>
            <input
              class="mw-input mono"
              id="mw-broker-port"
              name="port"
              type="number"
              min="1"
              max="65535"
              data-broker-field="port"
              value="${escapeHtml(b.port ?? 1883)}"
              required
            />
          </div>

          <div class="mw-field">
            <label for="mw-broker-client">Mã mạch ESP32</label>
            <input
              class="mw-input mono"
              id="mw-broker-client"
              name="clientId"
              data-broker-field="clientId"
              value="${escapeHtml(b.clientId || cfg.gatewayId || "STEM-ENV-01")}"
              required
            />
          </div>

          <div class="mw-field">
            <label for="mw-broker-user">Tên đăng nhập</label>
            <input
              class="mw-input mono"
              id="mw-broker-user"
              name="username"
              data-broker-field="username"
              value="${escapeHtml(b.username || "")}"
              placeholder="VD: yoolab_env01"
              autocomplete="off"
            />
          </div>

          <div class="mw-field mw-broker-pw-col">
            <label for="mw-broker-pass">Mật khẩu</label>
            <div class="mw-pw-wrap">
              <input
                class="mw-input mono mw-pw-input"
                id="mw-broker-pass"
                name="password"
                type="${state.showBrokerPassword ? "text" : "password"}"
                data-broker-field="password"
                data-testid="mw-broker-password-input"
                value="${escapeHtml(b.password || "")}"
                placeholder="Nhập mật khẩu..."
                autocomplete="new-password"
              />
              <button
                type="button"
                class="mw-pw-eye"
                data-action="toggle-broker-password"
                data-testid="mw-broker-pw-toggle"
                aria-label="${state.showBrokerPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}"
                aria-pressed="${state.showBrokerPassword ? "true" : "false"}"
                title="${state.showBrokerPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}"
              >
                ${icon(state.showBrokerPassword ? "eye-off" : "eye", { size: 16 })}
              </button>
            </div>
          </div>

          <div class="mw-field">
            <label for="mw-broker-keepalive">Giữ kết nối (giây)</label>
            <input
              class="mw-input mono"
              id="mw-broker-keepalive"
              name="keepaliveS"
              type="number"
              min="5"
              max="300"
              data-broker-field="keepaliveS"
              value="${escapeHtml(b.keepaliveS ?? 30)}"
            />
          </div>
        </div>
      </section>
    `;
  }

  function renderChannelRows(orderList, physOptions) {
    return orderList
      .map((chNum) => {
        const p = state.draftPorts.find((row) => row.port === chNum);
        if (!p) return "";
        const opts = physOptions.includes(p.physicalPort)
          ? physOptions
          : [p.physicalPort, ...physOptions];
        return `
          <tr data-mw-port-row="${p.port}">
            <td><span class="mw-port-pill">${p.port}</span></td>
            <td>
              <input
                class="mw-input"
                type="text"
                value="${escapeHtml(p.name)}"
                data-port="${p.port}"
                data-field="name"
                aria-label="Tên thiết bị Kênh ${p.port}"
              />
            </td>
            <td data-live-channel="${p.port}">
              ${formatLiveChannelValueHtml(p)}
            </td>
            <td>
              <select
                class="mw-select"
                data-port="${p.port}"
                data-field="physicalPort"
                aria-label="Chân ESP32 Kênh ${p.port}"
              >
                ${opts
                  .map(
                    (opt) =>
                      `<option value="${escapeHtml(opt)}" ${opt === p.physicalPort ? "selected" : ""}>${escapeHtml(opt)}</option>`
                  )
                  .join("")}
              </select>
            </td>
          </tr>`;
      })
      .join("");
  }

  function renderConfigSection() {
    const cfg = state.config;
    if (!cfg) return `<div class="mw-card">Không có dữ liệu cấu hình.</div>`;

    const physOptions = cfg.physicalPortOptions || [];
    const runtime = state.draftRuntime || cloneRuntime(cfg.runtime);
    const calib = runtime.calib;
    const unsavedCount = getTotalUnsavedChanges();

    return `
      <div class="mw-page-head">
        <div>
          <h1 class="mw-page-title">Đồng bộ dữ liệu &amp; Kênh (1–8)</h1>
          <p class="mw-page-meta">
            Cầu nối đồng bộ dữ liệu hai chiều giữa Web quản lý trung tâm và Trạm Quan Trắc STEM (<strong class="mono">${escapeHtml(cfg.gatewayId)}</strong>).
          </p>
        </div>
      </div>

      <div class="mw-stack">
        ${renderBrokerCard(cfg)}

        <!-- Bảng Kênh 1–8 chia 2 nhóm: Cảm biến & Thiết bị đầu ra -->
        <section class="mw-card">
          <div class="mw-card-head">
            <div>
              <h2 class="mw-card-title">${icon("plug", { size: 17 })} Bảng ánh xạ Kênh 1–8 (Web mẹ ↔ Thiết bị trạm)</h2>
              <p class="mw-card-desc">
                Ánh xạ từng kênh dữ liệu với cảm biến, thiết bị đầu ra và chân cắm trên mạch. Hệ thống tự động tránh trùng chân cắm; cảm biến nhiệt độ &amp; độ ẩm (DHT) dùng chung chân <code>ONEWIRE (GPIO4)</code>.
              </p>
            </div>
          </div>

          <div class="mw-table-wrap">
            <table class="mw-table mw-channel-table" data-testid="mw-port-table">
              <thead>
                <tr>
                  <th style="width:68px">Kênh</th>
                  <th>Tên thiết bị</th>
                  <th style="width:210px">Giá trị hiện tại</th>
                  <th style="width:205px">Chân ESP32</th>
                </tr>
              </thead>
              <tbody>
                <tr class="mw-group-row">
                  <td colspan="4">
                    <span class="mw-group-label">${icon("thermometer", { size: 14 })} Cảm biến (Đầu vào)</span>
                  </td>
                </tr>
                ${renderChannelRows(SENSOR_CHANNEL_ORDER, physOptions)}
                <tr class="mw-group-row">
                  <td colspan="4">
                    <span class="mw-group-label">${icon("fan", { size: 14 })} Thiết bị đầu ra &amp; Hiển thị</span>
                  </td>
                </tr>
                ${renderChannelRows(OUTPUT_CHANNEL_ORDER, physOptions)}
              </tbody>
            </table>
          </div>
        </section>

        <!-- Mục Nâng cao: Topic/Key, Chu kỳ gửi, Lời chào LCD & Hiệu chuẩn cảm biến -->
        <details class="mw-card mw-advanced-details" data-testid="mw-advanced-section" ${state.advancedOpen ? "open" : ""}>
          <summary class="mw-advanced-summary">
            <span class="mw-card-title">${icon("sliders", { size: 17 })} Cài đặt nâng cao</span>
            <span class="mw-advanced-hint">Chu kỳ gửi, lời chào LCD, hiệu chuẩn cảm biến &amp; Topic/Key kỹ thuật</span>
            ${icon("chevron-down", { size: 16, className: "mw-advanced-chevron" })}
          </summary>

          <div class="mw-advanced-body">
            <!-- Chu kỳ & Lời chào LCD -->
            <div class="mw-adv-block">
              <h3 class="mw-adv-title">Vận hành mạch &amp; Màn hình LCD</h3>
              <div class="mw-grid-2" style="gap:12px">
                <div class="mw-field">
                  <label for="mw-interval">Chu kỳ gửi dữ liệu (giây)</label>
                  <input
                    class="mw-input mono"
                    id="mw-interval"
                    name="intervalS"
                    type="number"
                    min="1"
                    max="300"
                    data-runtime-field="intervalS"
                    value="${escapeHtml(runtime.intervalS)}"
                  />
                </div>
                <div class="mw-field">
                  <label for="mw-lcd-greet">Lời chào màn hình LCD (≤ 16 ký tự)</label>
                  <input
                    class="mw-input mono"
                    id="mw-lcd-greet"
                    name="lcdGreet"
                    maxlength="16"
                    data-runtime-field="lcdGreet"
                    value="${escapeHtml(runtime.lcdGreet)}"
                  />
                </div>
              </div>
            </div>

            <!-- Hiệu chuẩn 3 kênh cảm biến analog với đủ 4 nhãn cột -->
            <div class="mw-adv-block">
              <h3 class="mw-adv-title">Hiệu chuẩn cảm biến (AI1–AI3)</h3>
              <p class="mw-card-desc" style="margin-bottom:10px">
                Quy đổi tín hiệu điện áp cảm biến sang giá trị thực theo công thức tuyến tính.
              </p>
              <div class="mw-calib-row mw-calib-head-row">
                <span>Kênh cảm biến</span>
                <span>Min</span>
                <span>Max</span>
                <span>Bù</span>
                <span>Hệ số</span>
              </div>
              ${["AI1", "AI2", "AI3"]
                .map((ch) => {
                  const arr = calib[ch] || [0, 100, 0, 1];
                  const labels = { AI1: "AI1 · PM2.5", AI2: "AI2 · CO₂", AI3: "AI3 · Nhiệt độ" };
                  return `
                    <div class="mw-calib-row">
                      <span class="mono mw-calib-label">${labels[ch]}</span>
                      <input class="mw-input mono" type="number" step="0.1" data-calib-ch="${ch}" data-calib-idx="0" value="${arr[0]}" aria-label="${ch} Min" />
                      <input class="mw-input mono" type="number" step="0.1" data-calib-ch="${ch}" data-calib-idx="1" value="${arr[1]}" aria-label="${ch} Max" />
                      <input class="mw-input mono" type="number" step="0.1" data-calib-ch="${ch}" data-calib-idx="2" value="${arr[2]}" aria-label="${ch} Bù" />
                      <input class="mw-input mono" type="number" step="0.01" data-calib-ch="${ch}" data-calib-idx="3" value="${arr[3]}" aria-label="${ch} Hệ số" />
                    </div>`;
                })
                .join("")}
            </div>

            <!-- Topic & Key kỹ thuật (Kênh 1–8) -->
            <div class="mw-adv-block">
              <h3 class="mw-adv-title">Topic &amp; Key kỹ thuật (Kênh 1–8)</h3>
              <p class="mw-card-desc" style="margin-bottom:10px">
                Chỉ thay đổi khi cần khớp địa chỉ bản tin với hệ thống máy chủ bên ngoài; không được trùng cặp Topic + Key giữa hai kênh.
              </p>
              <div class="mw-table-wrap">
                <table class="mw-table" data-testid="mw-advanced-topic-table">
                  <thead>
                    <tr>
                      <th style="width:68px">Kênh</th>
                      <th style="width:180px">Tên thiết bị</th>
                      <th>Topic</th>
                      <th style="width:120px">Key</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${state.draftPorts
                      .map(
                        (p) => `
                      <tr>
                        <td><span class="mw-port-pill">${p.port}</span></td>
                        <td class="mw-adv-dev-name" data-adv-name="${p.port}">${escapeHtml(p.name)}</td>
                        <td>
                          <input
                            class="mw-input mono"
                            type="text"
                            value="${escapeHtml(p.topic)}"
                            data-port="${p.port}"
                            data-field="topic"
                            data-testid="mw-topic-port-${p.port}"
                            aria-label="Topic Kênh ${p.port}"
                          />
                        </td>
                        <td>
                          <input
                            class="mw-input mono"
                            type="text"
                            value="${escapeHtml(p.key)}"
                            data-port="${p.port}"
                            data-field="key"
                            data-testid="mw-key-port-${p.port}"
                            aria-label="Key Kênh ${p.port}"
                          />
                        </td>
                      </tr>`
                      )
                      .join("")}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </details>

        <!-- Vùng khôi phục mặc định đặt tách riêng ở cuối trang -->
        <section class="mw-reset-zone">
          <div>
            <strong>Khôi phục cấu hình mặc định</strong>
            <p class="mw-card-desc">Đưa tên kênh, chân ESP32 và thông số về mặc định ban đầu (giữ nguyên thông tin kết nối máy chủ).</p>
          </div>
          <button
            class="mw-btn mw-btn-danger-outline"
            type="button"
            data-action="open-reset-confirm"
            data-testid="mw-reset-btn"
            ${state.saving ? "disabled" : ""}
          >
            ${icon("refresh", { size: 15 })} <span>Khôi phục mặc định</span>
          </button>
        </section>
      </div>

      <!-- Thanh Lưu / Huỷ cố định ở dưới khi có thay đổi chưa lưu -->
      <div
        id="mw-dirty-bar"
        class="mw-dirty-bar ${unsavedCount > 0 ? "is-visible" : ""}"
        data-testid="mw-dirty-bar"
        aria-hidden="${unsavedCount > 0 ? "false" : "true"}"
      >
        <div class="mw-dirty-bar-inner">
          <span class="mw-dirty-text">
            <span class="mw-dirty-dot" aria-hidden="true"></span>
            <strong data-slot="dirty-count">Có ${unsavedCount} thay đổi chưa lưu</strong>
          </span>
          <div class="mw-row">
            <button
              class="mw-btn mw-btn-sm"
              type="button"
              data-action="discard-changes"
              data-testid="mw-discard-btn"
              ${state.saving ? "disabled" : ""}
            >Huỷ</button>
            <button
              class="mw-btn mw-btn-sm mw-btn-primary"
              type="button"
              data-action="save-all-changes"
              data-testid="mw-save-all-btn"
              ${state.saving ? "disabled" : ""}
            >${icon("check", { size: 14 })} <span>${state.saving ? "Đang lưu..." : "Lưu"}</span></button>
          </div>
        </div>
      </div>

      ${
        state.confirmResetOpen
          ? `<div class="mw-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="mw-reset-modal-title" data-testid="mw-reset-confirm-modal">
              <div class="mw-modal-card">
                <h3 id="mw-reset-modal-title" class="mw-card-title">${icon("alert-triangle", { size: 18 })} Xác nhận khôi phục mặc định?</h3>
                <p class="mw-card-desc" style="margin-top:8px">
                  Toàn bộ tên kênh, chân ESP32 và thông số nâng cao sẽ quay về mặc định ban đầu. Thông tin địa chỉ máy chủ và mật khẩu vẫn được giữ nguyên.
                </p>
                <div class="mw-row" style="justify-content:flex-end;margin-top:16px">
                  <button class="mw-btn" type="button" data-action="cancel-reset-confirm">Huỷ</button>
                  <button class="mw-btn mw-btn-danger" type="button" data-action="confirm-reset" data-testid="mw-confirm-reset-btn">
                    Khôi phục mặc định
                  </button>
                </div>
              </div>
            </div>`
          : ""
      }
    `;
  }

  function getFilteredDevices() {
    const query = normalizeSearchText(state.search);
    return state.devices.filter((d) => {
      const devType = d.deviceType || d.type;
      const meta = DEVICE_TYPE_LABELS[devType];
      if (query) {
        const haystack = normalizeSearchText(`${d.name} ${meta?.label || ""} ${devType || ""}`);
        if (!haystack.includes(query)) return false;
      }
      if (state.typeFilter && devType !== state.typeFilter) return false;
      return true;
    });
  }

  function renderDeviceCardsHtml(filtered) {
    const cfg = state.config;
    const ports = cfg?.ports || [];
    if (filtered.length === 0) {
      return `<div class="mw-card" style="grid-column:1/-1;text-align:center;color:var(--text-muted)">Không tìm thấy thiết bị phù hợp.</div>`;
    }
    return filtered
      .map((d) => {
        const { devType, isActuator, isOn, isBusy, reading, badgeText } = getDeviceDisplayState(d);
        const meta = DEVICE_TYPE_LABELS[devType] || { label: devType || "Thiết bị", icon: "cpu" };
        const mappedPorts = ports.filter((p) => p.deviceType === devType);
        const gwName = d.gateway?.macAddress || cfg?.gatewayId || "STEM-ENV-01";

        return `
          <article class="mw-device-card" data-device-card="${escapeHtml(d.id)}">
            <div class="mw-device-card-top">
              <div class="mw-device-ident">
                <span class="mw-device-icon-box ${isOn ? "is-on" : ""}" data-slot="icon">${icon(meta.icon, { size: 18 })}</span>
                <div style="min-width:0">
                  <a class="mw-device-name" href="/devices/${encodeURIComponent(d.id)}" data-link title="${escapeHtml(d.name)}">${escapeHtml(d.name)}</a>
                  <div class="mw-device-sub">${escapeHtml(meta.label)} · ${escapeHtml(gwName)}</div>
                </div>
              </div>
              <span class="mw-badge ${isOn && isActuator ? "mw-badge-on" : ""}" data-slot="badge">
                ${badgeText}
              </span>
            </div>

            <div class="mw-device-telemetry">
              ${
                mappedPorts.length
                  ? mappedPorts
                      .map(
                        (mp) =>
                          `<span class="mw-badge mw-badge-blue">Kênh ${mp.port} · ${escapeHtml(mp.physicalPort)}</span>`
                      )
                      .join("")
                  : `<span class="mw-badge">DI1 · Nút nhấn trực tiếp</span>`
              }
              <div style="width:100%${reading ? "" : ";display:none"}" data-slot="reading">${reading}</div>
            </div>

            <div class="mw-device-actions">
              <a class="mw-btn mw-btn-sm" href="/devices/${encodeURIComponent(d.id)}" data-link>Chi tiết</a>
              ${
                isActuator
                  ? `<button
                      class="mw-btn mw-btn-sm ${isOn ? "" : "mw-btn-primary"}"
                      type="button"
                      data-action="toggle-device"
                      data-slot="toggle-btn"
                      data-device-id="${escapeHtml(d.id)}"
                      ${isBusy ? "disabled" : ""}
                    >${isBusy ? "Đang gửi..." : isOn ? "Tắt" : "Bật"}</button>`
                  : `<a class="mw-btn mw-btn-sm" href="/middleware" data-mw-nav="config">Đổi chân cắm</a>`
              }
            </div>
          </article>`;
      })
      .join("");
  }

  function renderDevicesSection() {
    const filtered = getFilteredDevices();
    const activeCount = state.devices.filter((d) => Boolean(d.attributes?.status)).length;

    return `
      <div class="mw-page-head">
        <div>
          <h1 class="mw-page-title">Thiết bị</h1>
          <div class="mw-page-meta">
            <span data-slot="active-count">${state.devices.length} thiết bị phần cứng · ${activeCount} đang bật</span>
          </div>
        </div>
        <a class="mw-btn mw-btn-primary" href="/middleware" data-mw-nav="config">
          ${icon("plug", { size: 15 })} <span>Đồng bộ &amp; Kênh (1–8)</span>
        </a>
      </div>

      <div class="mw-filter-bar">
        <input
          class="mw-input"
          type="search"
          placeholder="Tìm theo tên thiết bị..."
          value="${escapeHtml(state.search)}"
          data-filter="search"
        />
        <select class="mw-select" data-filter="type">
          <option value="">Tất cả loại thiết bị</option>
          ${Object.entries(DEVICE_TYPE_LABELS)
            .map(
              ([k, v]) =>
                `<option value="${k}" ${state.typeFilter === k ? "selected" : ""}>${escapeHtml(v.label)}</option>`
            )
            .join("")}
        </select>
      </div>

      <div class="mw-device-grid" data-testid="mw-devices-grid">
        ${renderDeviceCardsHtml(filtered)}
      </div>
    `;
  }

  function renderGatewaysSection() {
    const cfg = state.config;
    const b = cfg?.broker || {};
    const brokerLabel = `${b.host || "127.0.0.1"}:${b.port || 1883}`;

    return `
      <div class="mw-page-head">
        <div>
          <h1 class="mw-page-title">Bộ điều khiển ESP32</h1>
          <p class="mw-page-meta">
            Đang kết nối qua máy chủ <strong class="mono">${escapeHtml(brokerLabel)}</strong>
          </p>
        </div>
        <div class="mw-row">
          <a class="mw-btn mw-btn-primary" href="/middleware" data-mw-nav="config">${icon("server", { size: 15 })} <span>Cài đặt kết nối</span></a>
        </div>
      </div>

      <div class="mw-device-grid mw-gw-grid" data-testid="mw-gateways-grid">
        ${state.gateways
          .map((g) => {
            const busy = state.rescanningIds.has(g.id);
            return `
            <article class="mw-card" data-gateway-card="${escapeHtml(g.id)}">
              <div class="mw-device-card-top" style="margin-bottom:10px">
                <div class="mw-device-ident">
                  <span class="mw-device-icon-box ${g.online ? "is-on" : ""}" data-slot="icon">${icon("cpu", { size: 19 })}</span>
                  <div>
                    <a class="mw-device-name" href="/gateways/${encodeURIComponent(g.id)}" data-link>${escapeHtml(g.name)}</a>
                    <div class="mw-device-sub mono">${escapeHtml(g.macAddress)} · ${escapeHtml(formatBoardModel(g.boardModel))}</div>
                  </div>
                </div>
                <span class="mw-badge ${g.online ? "mw-badge-on" : "mw-badge-err"}" data-slot="badge">${g.online ? "● Đã kết nối" : "● Mất kết nối"}</span>
              </div>
              <div class="mw-device-telemetry" style="margin-bottom:14px">
                <span>Thiết bị gắn: <strong>${g.deviceCount}</strong></span>
                <span>·</span>
                <span>Firmware: <strong class="mono">${escapeHtml(g.firmware || "1.2.0")}</strong></span>
              </div>
              <div class="mw-row">
                <a class="mw-btn mw-btn-sm mw-btn-primary" href="/gateways/${encodeURIComponent(g.id)}" data-link>Chi tiết chân cắm</a>
                <button class="mw-btn mw-btn-sm" type="button" data-action="rescan" data-slot="rescan-btn" data-id="${escapeHtml(g.id)}" ${busy ? "disabled" : ""}>
                  ${icon("refresh", { size: 14 })} <span>${busy ? "Đang quét..." : "Quét lại"}</span>
                </button>
              </div>
            </article>`;
          })
          .join("")}
      </div>
    `;
  }

  function render() {
    let bodyHtml = "";
    if (state.loading && !state.config) {
      bodyHtml = `<div class="mw-card">Đang tải dữ liệu thiết bị &amp; kết nối...</div>`;
    } else if (state.section === "devices") {
      bodyHtml = renderDevicesSection();
    } else if (state.section === "gateways") {
      bodyHtml = renderGatewaysSection();
    } else {
      bodyHtml = renderConfigSection();
    }

    container.innerHTML = `
      <div class="mw-shell" data-testid="unified-middleware-console">
        ${renderSidebar()}
        <main class="mw-main">
          ${bodyHtml}
        </main>
      </div>
    `;
  }

  function switchSection(sec) {
    state.section = sec;
    state.mobileMenuOpen = false;
    const target = sectionToPath(sec);
    if (window.location.pathname !== target) {
      window.history.pushState(null, "", target);
    }
    render();
  }

  const onInput = (e) => {
    const t = e.target;
    if (t.dataset?.filter === "search") {
      state.search = t.value;
      const grid = container.querySelector('[data-testid="mw-devices-grid"]');
      if (grid) {
        grid.innerHTML = renderDeviceCardsHtml(getFilteredDevices());
      } else {
        render();
      }
      return;
    }

    const brokerField = t.dataset?.brokerField;
    if (brokerField && state.draftBroker) {
      state.draftBroker[brokerField] =
        brokerField === "port" || brokerField === "keepaliveS" ? Number(t.value) : t.value;
      updateDirtyBarDom();
      return;
    }

    const rtField = t.dataset?.runtimeField;
    if (rtField && state.draftRuntime) {
      state.draftRuntime[rtField] = rtField === "intervalS" ? Number(t.value) : t.value;
      updateDirtyBarDom();
      return;
    }

    const calibCh = t.dataset?.calibCh;
    if (calibCh && state.draftRuntime?.calib?.[calibCh]) {
      const idx = Number(t.dataset.calibIdx);
      state.draftRuntime.calib[calibCh][idx] = Number(t.value);
      updateDirtyBarDom();
      return;
    }

    const portNum = Number(t.dataset?.port);
    const field = t.dataset?.field;
    if (!portNum || !field) return;
    const row = state.draftPorts.find((p) => p.port === portNum);
    if (row) {
      row[field] = t.value;
      if (field === "name") {
        const advName = container.querySelector(`[data-adv-name="${portNum}"]`);
        if (advName) advName.textContent = t.value;
      }
      updateDirtyBarDom();
    }
  };

  const onChange = (e) => {
    const t = e.target;
    if (t.dataset?.filter === "type") {
      state.typeFilter = t.value;
      const grid = container.querySelector('[data-testid="mw-devices-grid"]');
      if (grid) {
        grid.innerHTML = renderDeviceCardsHtml(getFilteredDevices());
      } else {
        render();
      }
      return;
    }

    const brokerField = t.dataset?.brokerField;
    if (brokerField && state.draftBroker) {
      state.draftBroker[brokerField] =
        brokerField === "port" || brokerField === "keepaliveS" ? Number(t.value) : t.value;
      updateDirtyBarDom();
      return;
    }

    const portNum = Number(t.dataset?.port);
    const field = t.dataset?.field;
    if (!portNum || !field) return;
    const row = state.draftPorts.find((p) => p.port === portNum);
    if (row) {
      row[field] = t.value;
      updateDirtyBarDom();
    }
  };

  const onToggle = (e) => {
    if (e.target?.matches?.('[data-testid="mw-advanced-section"]')) {
      state.advancedOpen = Boolean(e.target.open);
    }
  };

  async function saveAllPendingChanges() {
    const brokerChanged = isBrokerDirty();
    const portsChanged = countPortChanges() > 0;
    const runtimeChanged = countRuntimeChanges() > 0;
    if (!brokerChanged && !portsChanged && !runtimeChanged) return;

    state.saving = true;
    render();
    try {
      let latestCfg = state.config;

      if (brokerChanged && state.draftBroker) {
        const b = state.draftBroker;
        const res = await middlewareApi.updateBroker({
          protocol: String(b.protocol || "mqtt"),
          host: String(b.host || "127.0.0.1").trim(),
          port: Number(b.port || 1883),
          username: String(b.username || "").trim(),
          password: String(b.password ?? ""),
          clientId: String(b.clientId || state.config?.gatewayId || "STEM-ENV-01").trim(),
          keepaliveS: Number(b.keepaliveS || 30)
        });
        latestCfg = res.data;
      }

      if (portsChanged) {
        const res = await middlewareApi.updateAllPorts(
          state.draftPorts.map((p) => ({
            port: p.port,
            name: p.name,
            physicalPort: p.physicalPort,
            topic: p.topic,
            key: p.key
          }))
        );
        latestCfg = res.data;
      }

      if (runtimeChanged && state.draftRuntime) {
        const res = await middlewareApi.updateRuntime({
          intervalS: Number(state.draftRuntime.intervalS || 10),
          lcdGreet: String(state.draftRuntime.lcdGreet || "").slice(0, 16),
          calib: state.draftRuntime.calib
        });
        latestCfg = res.data;
      }

      syncFromConfig(latestCfg, { forceOverwriteDrafts: true });
      if (latestCfg?.mqttConnected) {
        state.editingBroker = false;
      }
      showToast("Đã lưu toàn bộ thay đổi thành công.", "success");
    } catch (err) {
      showToast(err.message || "Lưu thay đổi thất bại.", "error");
    } finally {
      state.saving = false;
      if (!disposed) render();
    }
  }

  const onClick = async (e) => {
    const navEl = e.target.closest("[data-mw-nav]");
    if (navEl) {
      e.preventDefault();
      switchSection(navEl.dataset.mwNav);
      return;
    }

    const btn = e.target.closest("[data-action]");
    if (!btn) return;
    const action = btn.dataset.action;

    try {
      if (action === "toggle-mobile-menu") {
        state.mobileMenuOpen = !state.mobileMenuOpen;
        render();
      } else if (action === "expand-broker") {
        state.editingBroker = true;
        render();
      } else if (action === "collapse-broker") {
        state.editingBroker = false;
        render();
      } else if (action === "use-lan-ip") {
        if (state.config?.lanIp && state.draftBroker) {
          state.draftBroker.host = state.config.lanIp;
          state.editingBroker = true;
          render();
          showToast(`Đã điền IP mạng LAN ${state.config.lanIp} — bấm Lưu ở thanh dưới để áp dụng.`, "info");
        }
      } else if (action === "toggle-broker-password") {
        state.showBrokerPassword = !state.showBrokerPassword;
        const pwInput = container.querySelector('[data-testid="mw-broker-password-input"]');
        if (pwInput) {
          pwInput.type = state.showBrokerPassword ? "text" : "password";
          btn.setAttribute("aria-pressed", state.showBrokerPassword ? "true" : "false");
          btn.setAttribute("aria-label", state.showBrokerPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu");
          btn.setAttribute("title", state.showBrokerPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu");
          btn.innerHTML = icon(state.showBrokerPassword ? "eye-off" : "eye", { size: 16 });
        } else {
          render();
        }
      } else if (action === "save-all-changes") {
        await saveAllPendingChanges();
      } else if (action === "discard-changes") {
        syncFromConfig(state.config, { forceOverwriteDrafts: true });
        if (state.config?.mqttConnected) state.editingBroker = false;
        render();
        showToast("Đã huỷ các thay đổi chưa lưu.", "info");
      } else if (action === "open-reset-confirm") {
        state.confirmResetOpen = true;
        render();
      } else if (action === "cancel-reset-confirm") {
        state.confirmResetOpen = false;
        render();
      } else if (action === "confirm-reset") {
        state.confirmResetOpen = false;
        state.saving = true;
        render();
        const res = await middlewareApi.reset();
        syncFromConfig(res.data, { forceOverwriteDrafts: true });
        showToast("Đã khôi phục cấu hình Kênh 1–8 về mặc định.", "info");
      } else if (action === "toggle-device") {
        const id = btn.dataset.deviceId;
        if (!id) return;
        state.togglingIds.add(id);
        const targetDev = state.devices.find((d) => d.id === id);
        if (targetDev) updateDeviceCardDom(targetDev);
        await devicesApi.toggle(id);
        showToast("Đã gửi lệnh điều khiển thiết bị.", "success");
        scheduleTimeout(() => {
          state.togglingIds.delete(id);
          fetchAllData({ silent: true, forceOverwriteDrafts: false });
        }, 400);
      } else if (action === "rescan") {
        const id = btn.dataset.id;
        if (!id) return;
        state.rescanningIds.add(id);
        const targetGw = state.gateways.find((g) => g.id === id);
        if (targetGw) updateGatewayCardDom(targetGw);
        try {
          await gatewaysApi.rescan(id);
          showToast("Đã quét lại cấu hình bộ điều khiển thành công.", "success");
          await fetchAllData({ silent: true, forceOverwriteDrafts: false });
        } finally {
          state.rescanningIds.delete(id);
          if (!disposed) {
            const refreshedGw = state.gateways.find((g) => g.id === id);
            if (refreshedGw) updateGatewayCardDom(refreshedGw);
          }
        }
      }
    } catch (err) {
      showToast(err.message || "Thao tác thất bại.", "error");
    } finally {
      state.saving = false;
      if (!disposed && state.section === "config" && action === "confirm-reset") {
        render();
      }
    }
  };

  container.addEventListener("input", onInput);
  container.addEventListener("change", onChange);
  container.addEventListener("click", onClick);
  container.addEventListener("toggle", onToggle, true);

  const unsubDev = sseClient.on("device.updated", (payload) => {
    const dev = state.devices.find((d) => d.id === payload?.id);
    if (!dev) return;
    if (payload.attributes) dev.attributes = payload.attributes;
    pendingDeviceIds.add(dev.id);
    scheduleSseFlush();
  });

  const unsubGw = sseClient.on("gateway.updated", (payload) => {
    const gw = state.gateways.find((g) => g.id === payload?.id);
    if (!gw) return;
    if (payload.online !== undefined) gw.online = payload.online;
    pendingGatewayIds.add(gw.id);
    scheduleSseFlush();
  });

  const unsubCfg = sseClient.on("middleware.config.updated", (nextCfg) => {
    if (!nextCfg) return;
    syncFromConfig(nextCfg, { forceOverwriteDrafts: false });
    if (state.section === "config" && getTotalUnsavedChanges() === 0 && !state.saving) {
      render();
    }
  });

  render();
  fetchAllData();

  return () => {
    disposed = true;
    if (flushTimerId !== null) clearTimeout(flushTimerId);
    if (flushRafId !== null) cancelAnimationFrame(flushRafId);
    for (const id of activeTimers) clearTimeout(id);
    activeTimers.clear();
    container.removeEventListener("input", onInput);
    container.removeEventListener("change", onChange);
    container.removeEventListener("click", onClick);
    container.removeEventListener("toggle", onToggle, true);
    unsubDev();
    unsubGw();
    unsubCfg();
  };
}
