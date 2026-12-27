import {
  devicesApi,
  escapeHtml,
  formatTimeAgo,
  gatewaysApi,
  showToast,
  sseClient
} from "../api/client.js";
import { DEVICE_TYPE_META } from "../data/scenario11.js";
import { icon } from "../icons.js";
import {
  createToggleController,
  deviceTypeIcon,
  deviceTypeLabel,
  formatDeviceSummary,
  formatPortBadges,
  isToggleableActuator
} from "./deviceUiHelper.js";

const SHARED_BUS_KINDS = new Set(["I2C", "ONEWIRE", "SPI"]);

export function renderDevicesList(container, { navigate }) {
  let devices = [];
  let summary = { total: 0, on: 0 };
  let gateways = [];
  let filters = { kind: "", type: "", gatewayId: "" };
  let showCreateModal = false;
  let loading = true;
  let disposed = false;
  let listRafId = null;
  let unknownReloadTimer = null;

  function scheduleListRender() {
    if (disposed || listRafId != null) return;
    listRafId = requestAnimationFrame(() => {
      listRafId = null;
      if (!disposed) renderListBody();
    });
  }

  function scheduleUnknownReload() {
    if (disposed || unknownReloadTimer) return;
    unknownReloadTimer = setTimeout(() => {
      unknownReloadTimer = null;
      if (!disposed) load();
    }, 400);
  }

  const toggleCtrl = createToggleController({ onUpdate: scheduleListRender });

  function renderShell() {
    container.innerHTML = `
      <div class="page-container">
        <div class="page-header">
          <div>
            <h1 class="page-title">Quản lý Thiết bị IoT</h1>
            <p class="page-subtitle">Theo dõi trạng thái, điều khiển trực tiếp qua MQTT và gán chân vật lý AI/DI/DO/I2C.</p>
          </div>
          <div class="row-wrap">
            <span class="badge" id="dev-summary-total">Tổng: 0</span>
            <span class="badge badge-on" id="dev-summary-on">Đang bật: 0</span>
            <button class="btn btn-primary" data-action="open-create">+ Tạo thiết bị mới</button>
          </div>
        </div>

        <div class="card" style="margin-bottom:1rem" id="dev-filter-bar"></div>
        <div id="devices-list-body"></div>
      </div>
      <div id="devices-modal-root"></div>
    `;
  }

  function renderFilters() {
    const bar = document.getElementById("dev-filter-bar");
    if (!bar) return;
    bar.innerHTML = `
      <div class="row-wrap">
        <select class="select" style="width:auto" data-filter="kind">
          <option value="">Tất cả nhóm (SENSOR / ACTUATOR)</option>
          <option value="SENSOR" ${filters.kind === "SENSOR" ? "selected" : ""}>Cảm biến (SENSOR)</option>
          <option value="ACTUATOR" ${filters.kind === "ACTUATOR" ? "selected" : ""}>Chấp hành & Hiển thị (ACTUATOR)</option>
        </select>
        <select class="select" style="width:auto" data-filter="type">
          <option value="">Tất cả loại thiết bị</option>
          ${Object.entries(DEVICE_TYPE_META)
            .map(
              ([k, meta]) =>
                `<option value="${escapeHtml(k)}" ${filters.type === k ? "selected" : ""}>${escapeHtml(meta.label)} (${escapeHtml(k)})</option>`
            )
            .join("")}
        </select>
        <select class="select" style="width:auto" data-filter="gatewayId">
          <option value="">Tất cả Gateway</option>
          ${gateways
            .map(
              (g) =>
                `<option value="${escapeHtml(g.id)}" ${filters.gatewayId === g.id ? "selected" : ""}>${escapeHtml(g.name)}</option>`
            )
            .join("")}
        </select>
      </div>
    `;
  }

  function renderListBody() {
    const totalEl = document.getElementById("dev-summary-total");
    const onEl = document.getElementById("dev-summary-on");
    if (totalEl) totalEl.textContent = `Tổng: ${summary.total}`;
    if (onEl) onEl.textContent = `Đang bật: ${summary.on}`;

    const body = document.getElementById("devices-list-body");
    if (!body) return;
    body.innerHTML = loading
      ? `<div class="card">Đang tải danh sách thiết bị...</div>`
      : `<div class="grid-cards">
          ${devices
            .map((dev) => {
              const canToggle = isToggleableActuator(dev);
              const ui = canToggle ? toggleCtrl.getUiState(dev) : null;
              return `
              <div class="card">
                <div class="card-header" style="margin-bottom:0.45rem">
                  <a href="/devices/${encodeURIComponent(dev.id)}" data-link>
                    <strong>${deviceTypeIcon(dev.deviceType)} ${escapeHtml(dev.name)}</strong>
                  </a>
                  ${
                    ui
                      ? `<span class="badge ${ui.badgeClass}">${ui.badgeText}</span>`
                      : `<span class="badge badge-off">${dev.kind}</span>`
                  }
                </div>
                <div style="font-size:0.8rem;color:var(--text-muted);margin-bottom:0.45rem">
                  ${escapeHtml(deviceTypeLabel(dev.deviceType))} · ${escapeHtml(dev.gatewayName || "Chưa gắn Gateway")}
                </div>
                <div style="margin-bottom:0.5rem">${formatPortBadges(dev.attributeMapping)}</div>
                <div class="mono" style="font-size:0.84rem;font-weight:600;margin-bottom:0.7rem">
                  ${formatDeviceSummary(dev)}
                </div>
                <div class="row-wrap" style="justify-content:space-between">
                  <div class="row-wrap">
                    ${
                      ui
                        ? `<button class="btn btn-sm ${ui.btnClass || ""}" data-action="toggle" data-id="${escapeHtml(dev.id)}" ${ui.disabled ? "disabled" : ""}>${ui.btnText}</button>`
                        : ""
                    }
                    <a class="btn btn-sm" href="/devices/${encodeURIComponent(dev.id)}" data-link>Cấu hình port</a>
                  </div>
                  <button class="btn btn-sm btn-danger" data-action="delete" data-id="${escapeHtml(dev.id)}" data-name="${escapeHtml(dev.name)}">Xoá</button>
                </div>
              </div>`;
            })
            .join("")}
        </div>`;
  }

  function renderModal() {
    const root = document.getElementById("devices-modal-root");
    if (!root) return;
    if (!showCreateModal) {
      root.innerHTML = "";
      return;
    }

    root.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal-card">
          <div class="card-header">
            <h3 class="card-title">Tạo thiết bị mới</h3>
            <button class="btn btn-sm" data-action="close-modal" aria-label="Đóng hộp thoại">${icon("x", { size: 16 })}</button>
          </div>
          <form class="form-grid" data-form="create-device">
            <div class="field">
              <label>Tên thiết bị *</label>
              <input class="input" name="name" required placeholder="VD: Quạt thông gió phụ" />
            </div>
            <div class="field">
              <label>Loại thiết bị *</label>
              <select class="select" name="deviceType">
                ${Object.entries(DEVICE_TYPE_META)
                  .map(([k, m]) => `<option value="${escapeHtml(k)}">${escapeHtml(m.label)} (${escapeHtml(k)})</option>`)
                  .join("")}
              </select>
            </div>
            <div class="field">
              <label>Gắn Gateway</label>
              <select class="select" name="gatewayId">
                <option value="">-- Chưa gắn Gateway --</option>
                ${gateways.map((g) => `<option value="${escapeHtml(g.id)}">${escapeHtml(g.name)} (${escapeHtml(g.macAddress)})</option>`).join("")}
              </select>
            </div>
            <div class="field">
              <label>Mô tả</label>
              <input class="input" name="description" />
            </div>
            <div class="row-wrap" style="justify-content:flex-end">
              <button type="button" class="btn" data-action="close-modal">Huỷ</button>
              <button type="submit" class="btn btn-primary">Tạo thiết bị</button>
            </div>
          </form>
        </div>
      </div>
    `;
  }

  async function load() {
    try {
      const [devRes, gwRes] = await Promise.all([devicesApi.list(filters), gatewaysApi.list()]);
      if (disposed) return;
      devices = devRes.data || [];
      summary = devRes.summary || { total: devices.length, on: 0 };
      gateways = gwRes.data || [];
    } catch (err) {
      if (!disposed) showToast(err.message || "Không tải được danh sách thiết bị.", "error");
    } finally {
      if (!disposed) {
        loading = false;
        renderFilters();
        renderListBody();
      }
    }
  }

  const onChange = (e) => {
    const key = e.target?.dataset?.filter;
    if (!key) return;
    filters[key] = e.target.value;
    load();
  };

  const onClick = async (e) => {
    const btn = e.target.closest("[data-action]");
    if (!btn) return;
    const action = btn.dataset.action;

    if (action === "open-create") {
      showCreateModal = true;
      renderModal();
    } else if (action === "close-modal") {
      showCreateModal = false;
      renderModal();
    } else if (action === "toggle") {
      const dev = devices.find((d) => d.id === btn.dataset.id);
      if (dev) await toggleCtrl.toggle(dev);
    } else if (action === "delete") {
      if (!window.confirm(`Xoá thiết bị "${btn.dataset.name}"?`)) return;
      try {
        await devicesApi.delete(btn.dataset.id);
        showToast("Đã xoá thiết bị.", "success");
        await load();
      } catch (err) {
        showToast(err.message || "Xoá thiết bị thất bại.", "error");
      }
    }
  };

  const onSubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      const created = await devicesApi.create({
        name: fd.get("name"),
        deviceType: fd.get("deviceType"),
        gatewayId: fd.get("gatewayId") || null,
        description: fd.get("description") || null
      });
      showCreateModal = false;
      renderModal();
      showToast("Đã tạo thiết bị mới.", "success");
      navigate(`/devices/${created.id}`);
    } catch (err) {
      showToast(err.message || "Tạo thiết bị thất bại.", "error");
    }
  };

  renderShell();
  renderListBody();
  container.addEventListener("change", onChange);
  container.addEventListener("click", onClick);
  container.addEventListener("submit", onSubmit);

  const unsubDev = sseClient.on("device.updated", (payload) => {
    const dev = devices.find((d) => d.id === payload?.id);
    if (!dev) {
      scheduleUnknownReload();
      return;
    }
    if (payload.attributes) dev.attributes = payload.attributes;
    if (payload.attributeMapping) dev.attributeMapping = payload.attributeMapping;
    summary.on = devices.filter((d) => Boolean(d.attributes?.status)).length;
    toggleCtrl.handleDeviceUpdated(payload);
    scheduleListRender();
  });
  const unsubCmd = sseClient.on("command.updated", (p) => toggleCtrl.handleCommandUpdated(p));

  load();

  return () => {
    disposed = true;
    if (listRafId != null) {
      cancelAnimationFrame(listRafId);
      listRafId = null;
    }
    if (unknownReloadTimer) {
      clearTimeout(unknownReloadTimer);
      unknownReloadTimer = null;
    }
    toggleCtrl.dispose();
    container.removeEventListener("change", onChange);
    container.removeEventListener("click", onClick);
    container.removeEventListener("submit", onSubmit);
    unsubDev();
    unsubCmd();
  };
}

export function renderDeviceDetail(container, { params }) {
  const deviceId = params.id;
  let device = null;
  let samples = [];
  let loading = true;
  let shellMounted = false;
  let portWaiting = false;
  let portError = "";
  let disposed = false;
  let liveRafId = null;

  function scheduleLiveStatusRender() {
    if (disposed || liveRafId != null) return;
    liveRafId = requestAnimationFrame(() => {
      liveRafId = null;
      if (!disposed) renderLiveStatus();
    });
  }

  const toggleCtrl = createToggleController({ onUpdate: scheduleLiveStatusRender });

  function getDeviceMeta() {
    return (
      DEVICE_TYPE_META[device?.deviceType] || {
        label: device?.deviceType || "",
        allowedPortKinds: ["DI", "DO", "AI", "PWM", "I2C", "ONEWIRE"],
        allowedAttrs: ["status", "value"]
      }
    );
  }

  function renderInitialShell() {
    if (!device) {
      container.innerHTML = loading
        ? `<div class="page-container"><div class="card">Đang tải thông tin thiết bị...</div></div>`
        : `<div class="page-container"><div class="alert alert-error">Không tìm thấy thiết bị.</div></div>`;
      return;
    }

    shellMounted = true;
    const meta = getDeviceMeta();
    const defaultPortKind = meta.allowedPortKinds[0] || "DO";
    const defaultPortIndex = SHARED_BUS_KINDS.has(defaultPortKind) ? 0 : 1;

    container.innerHTML = `
      <div class="page-container">
        <div class="page-header">
          <div>
            <a href="/devices" data-link style="font-size:0.85rem">← Danh sách Thiết bị</a>
            <h1 class="page-title">${deviceTypeIcon(device.deviceType)} ${escapeHtml(device.name)}</h1>
            <p class="page-subtitle">
              ${escapeHtml(meta.label)} · Gateway:
              ${device.gateway ? `<a href="/gateways/${encodeURIComponent(device.gateway.id)}" data-link>${escapeHtml(device.gateway.name)} (${escapeHtml(device.gateway.macAddress)})</a>` : "Chưa gắn Gateway"}
            </p>
          </div>
          <div class="row-wrap" id="dev-header-badges"></div>
        </div>

        <div class="grid-2" style="margin-bottom:1rem">
          <div class="card">
            <div class="card-header">
              <h2 class="card-title">${icon("sliders", { size: 18 })} Điều khiển &amp; Trạng thái trực tiếp</h2>
            </div>

            <div id="dev-live-control"></div>

            ${
              device.deviceType === "LCD_1602"
                ? `<form class="form-grid" data-form="lcd-send" style="margin-bottom:0.85rem">
                    <div class="field">
                      <label>Dòng 1 (tối đa 16 ký tự)</label>
                      <input class="input mono" name="line1" maxlength="16" value="${escapeHtml((device.attributes?.line1 || "Tram Quan Trac").trim())}" />
                    </div>
                    <div class="field">
                      <label>Dòng 2 (tối đa 16 ký tự)</label>
                      <input class="input mono" name="line2" maxlength="16" value="${escapeHtml((device.attributes?.line2 || "PM:38 CO2:520").trim())}" />
                    </div>
                    <button type="submit" class="btn btn-primary btn-sm">${icon("send", { size: 15 })} <span>Gửi nội dung ra LCD 1602</span></button>
                  </form>`
                : ""
            }

            ${
              device.kind === "SENSOR"
                ? `<form class="form-grid" data-form="simulate-sensor" style="margin-bottom:0.85rem">
                    <div class="field">
                      <label>Giả lập giá trị cảm biến (${device.deviceType === "TEMP_HUMIDITY" ? "Nhiệt độ °C" : device.deviceType === "BUTTON" ? "Trạng thái 0/1" : "Giá trị / Điện áp V"})</label>
                      <div class="row-wrap">
                        ${
                          device.deviceType === "BUTTON"
                            ? `<select class="select" name="simStatus" style="width:auto">
                                <option value="true">Đang nhấn (1)</option>
                                <option value="false">Thả (0)</option>
                              </select>`
                            : `<input class="input mono" style="flex:1" type="number" step="0.1" name="simVal" value="${device.deviceType === "TEMP_HUMIDITY" ? Number(device.attributes?.temp ?? 28) : Number(device.attributes?.value ?? 45)}" />`
                        }
                        <button type="submit" class="btn btn-sm btn-primary">Áp dụng giả lập</button>
                      </div>
                    </div>
                  </form>`
                : ""
            }

            <h3 class="card-title" style="margin:0.85rem 0 0.45rem;font-size:0.9rem">Attributes JSON</h3>
            <pre class="code-editor" id="dev-attrs-json" style="min-height:110px;margin:0"></pre>
          </div>

          <div class="card">
            <div class="card-header">
              <h2 class="card-title">${icon("plug", { size: 18 })} Cấu hình port (Gateway ACK tối đa 30s)</h2>
            </div>

            <div id="dev-port-alerts"></div>

            <form class="form-grid" data-form="assign-port">
              <div class="grid-2">
                <div class="field">
                  <label>Thuộc tính (attrKey)</label>
                  <select class="select mono" name="attrKey">
                    ${meta.allowedAttrs.map((a) => `<option value="${escapeHtml(a)}">${escapeHtml(a)}</option>`).join("")}
                  </select>
                </div>
                <div class="field">
                  <label>Loại cổng (portKind)</label>
                  <select class="select mono" name="portKind" id="dev-port-kind-select">
                    ${meta.allowedPortKinds.map((pk) => `<option value="${escapeHtml(pk)}">${escapeHtml(pk)}</option>`).join("")}
                  </select>
                </div>
              </div>
              <div class="grid-2">
                <div class="field">
                  <label>Chỉ số chân (1..8, 0 cho Bus)</label>
                  <input class="input mono" id="dev-port-index-input" type="number" name="portIndex" min="0" max="8" value="${defaultPortIndex}" />
                </div>
                <div class="field">
                  <label>Địa chỉ Bus (nếu I2C / ONEWIRE)</label>
                  <input class="input mono" name="busAddress" placeholder="VD: 0x27 hoặc GPIO4" />
                </div>
              </div>
              <div class="row-wrap">
                <button type="submit" class="btn btn-primary" id="dev-port-submit-btn">Lưu cấu hình port</button>
              </div>
            </form>

            <h3 class="card-title" style="margin:1rem 0 0.45rem;font-size:0.9rem">Các port đang gắn</h3>
            <div id="dev-ports-list" style="display:flex;flex-direction:column;gap:0.35rem;margin-bottom:0.85rem"></div>

            <h3 class="card-title" style="margin:0.65rem 0 0.4rem;font-size:0.88rem">Cổng đang chiếm dụng trên Gateway</h3>
            <div id="dev-used-ports" class="row-wrap"></div>
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <h2 class="card-title" id="dev-telemetry-title">${icon("activity", { size: 18 })} Mẫu Telemetry gần nhất</h2>
          </div>
          <div class="table-wrap" id="dev-telemetry-body"></div>
        </div>
      </div>
    `;

    renderLiveStatus();
    renderPortsSection();
    renderTelemetrySection();
  }

  function renderLiveStatus() {
    if (!device || !shellMounted) return;
    const canToggle = isToggleableActuator(device);
    const ui = canToggle ? toggleCtrl.getUiState(device) : null;

    const headerBadges = document.getElementById("dev-header-badges");
    if (headerBadges) {
      headerBadges.innerHTML = `
        ${formatPortBadges(device.attributeMapping)}
        ${ui ? `<span class="badge ${ui.badgeClass}" data-testid="device-status-badge">${ui.badgeText}</span>` : ""}
      `;
    }

    const liveCtrl = document.getElementById("dev-live-control");
    if (liveCtrl) {
      liveCtrl.innerHTML = `
        <div class="mono" style="font-size:1rem;font-weight:700;margin-bottom:0.85rem;padding:0.75rem;background:var(--surface-alt);border-radius:8px">
          ${formatDeviceSummary(device)}
        </div>
        ${
          ui
            ? `<div class="row-wrap" style="margin-bottom:0.75rem">
                <button class="btn ${ui.btnClass || "btn-primary"}" data-action="toggle" data-testid="device-toggle-btn" ${ui.disabled ? "disabled" : ""}>
                  ${ui.btnText}
                </button>
                <span style="font-size:0.82rem;color:var(--text-muted)">
                  Gửi lệnh <code>down/cmd</code> qua MQTT & chờ xác nhận từ ESP32 (tối đa 8 giây).
                </span>
              </div>`
            : ""
        }
      `;
    }

    const attrsEl = document.getElementById("dev-attrs-json");
    if (attrsEl) {
      attrsEl.textContent = JSON.stringify(device.attributes || {}, null, 2);
    }
  }

  function renderPortsSection() {
    if (!device || !shellMounted) return;

    const alertsEl = document.getElementById("dev-port-alerts");
    if (alertsEl) {
      alertsEl.innerHTML = `
        ${portWaiting ? `<div class="alert alert-info" style="margin-bottom:0.75rem">${icon("info", { size: 16 })} Đang gửi cấu hình xuống gateway, có thể mất tới 30 giây...</div>` : ""}
        ${portError ? `<div class="alert alert-error" style="margin-bottom:0.75rem">${escapeHtml(portError)}</div>` : ""}
      `;
    }

    const submitBtn = document.getElementById("dev-port-submit-btn");
    if (submitBtn) submitBtn.disabled = portWaiting;

    const portsList = document.getElementById("dev-ports-list");
    if (portsList) {
      portsList.innerHTML =
        (device.ports || []).length === 0
          ? `<span style="color:var(--text-light);font-size:0.84rem">Chưa gắn chân nào.</span>`
          : device.ports
              .map(
                (p) => `
              <div class="row-wrap" style="justify-content:space-between;background:var(--surface-alt);padding:0.4rem 0.6rem;border-radius:7px">
                <span class="mono" style="font-size:0.82rem">
                  <strong>${escapeHtml(p.attrKey)}</strong> →
                  <span class="port-badge">${escapeHtml(p.busAddress ? `${p.portKind}:${p.busAddress}` : `${p.portKind}${p.portIndex}`)}</span>
                  ${p.acked ? `<span class="badge badge-on">ACK</span>` : `<span class="badge badge-off">Chưa ACK</span>`}
                </span>
                <button class="btn btn-sm btn-danger" type="button" data-action="clear-port" data-attr="${escapeHtml(p.attrKey)}">Xoá port</button>
              </div>`
              )
              .join("");
    }

    const usedEl = document.getElementById("dev-used-ports");
    if (usedEl) {
      const usedPorts = device.usedPorts || {};
      usedEl.innerHTML =
        Object.entries(usedPorts)
          .map(([slot, info]) => {
            const devName = info?.deviceName ?? info?.label ?? info?.deviceId ?? "";
            return `<span class="badge badge-off mono" title="${escapeHtml(devName)}">${escapeHtml(slot)}: ${escapeHtml(devName)}</span>`;
          })
          .join("") || `<span style="font-size:0.82rem;color:var(--text-light)">Không có.</span>`;
    }
  }

  function renderTelemetrySection() {
    if (!shellMounted) return;
    const titleEl = document.getElementById("dev-telemetry-title");
    if (titleEl) titleEl.innerHTML = `${icon("activity", { size: 18 })} Mẫu Telemetry gần nhất (${samples.length})`;
    const body = document.getElementById("dev-telemetry-body");
    if (!body) return;

    body.innerHTML = `
      <table>
        <thead>
          <tr><th>Thời gian</th><th>Thuộc tính</th><th>Giá trị số</th><th>Chuỗi</th></tr>
        </thead>
        <tbody>
          ${
            samples.length === 0
              ? `<tr><td colspan="4" style="color:var(--text-light)">Chưa có mẫu telemetry nào.</td></tr>`
              : samples
                  .map(
                    (s) => `
                  <tr>
                    <td class="mono">${formatTimeAgo(s.ts)}</td>
                    <td class="mono">${escapeHtml(s.attrKey)}</td>
                    <td class="mono">${s.numValue ?? "—"}</td>
                    <td class="mono">${escapeHtml(s.strValue ?? "")}</td>
                  </tr>`
                  )
                  .join("")
          }
        </tbody>
      </table>
    `;
  }

  async function load() {
    try {
      const [dev, telRes] = await Promise.all([
        devicesApi.get(deviceId),
        devicesApi.telemetry(deviceId, { limit: 15 })
      ]);
      if (disposed) return;
      device = dev;
      samples = telRes.samples || [];
    } catch (err) {
      if (!disposed) showToast(err.message || "Không tải được chi tiết thiết bị.", "error");
    } finally {
      if (disposed) return;
      loading = false;
      if (!shellMounted) {
        renderInitialShell();
      } else {
        renderLiveStatus();
        renderPortsSection();
        renderTelemetrySection();
      }
    }
  }

  const onChange = (e) => {
    if (e.target?.id === "dev-port-kind-select") {
      const idxInput = document.getElementById("dev-port-index-input");
      if (idxInput) {
        idxInput.value = SHARED_BUS_KINDS.has(e.target.value) ? "0" : "1";
      }
    }
  };

  const onClick = async (e) => {
    const btn = e.target.closest("[data-action]");
    if (!btn) return;
    const action = btn.dataset.action;

    if (action === "toggle" && device) {
      await toggleCtrl.toggle(device);
    } else if (action === "clear-port") {
      try {
        await devicesApi.clearPort(deviceId, btn.dataset.attr);
        showToast("Đã gỡ cấu hình port.", "success");
        await load();
      } catch (err) {
        showToast(err.message || "Không gỡ được port.", "error");
      }
    }
  };

  const onSubmit = async (e) => {
    e.preventDefault();
    const form = e.target;
    const fd = new FormData(form);

    if (form.dataset.form === "assign-port") {
      portWaiting = true;
      portError = "";
      renderPortsSection();
      try {
        const busRaw = String(fd.get("busAddress") || "").trim();
        await devicesApi.assignPort(deviceId, fd.get("attrKey"), {
          portKind: fd.get("portKind"),
          portIndex: Number(fd.get("portIndex")),
          busAddress: busRaw || null
        });
        showToast("Gateway đã xác nhận (ACK) cấu hình port thành công.", "success");
        await load();
      } catch (err) {
        portError = err.message || "Cấu hình port thất bại.";
        showToast(portError, "error");
      } finally {
        portWaiting = false;
        renderPortsSection();
      }
    } else if (form.dataset.form === "lcd-send") {
      try {
        await devicesApi.lcd(deviceId, [String(fd.get("line1") || ""), String(fd.get("line2") || "")]);
        showToast("Đã gửi nội dung tới màn hình LCD 1602.", "success");
      } catch (err) {
        showToast(err.message || "Gửi LCD thất bại.", "error");
      }
    } else if (form.dataset.form === "simulate-sensor") {
      try {
        const attrs =
          device.deviceType === "BUTTON"
            ? { status: fd.get("simStatus") === "true" }
            : device.deviceType === "TEMP_HUMIDITY"
              ? { temp: Number(fd.get("simVal")) }
              : { value: Number(fd.get("simVal")) };
        await devicesApi.simulate(deviceId, attrs);
        showToast("Đã cập nhật giá trị giả lập cho cảm biến.", "success");
        await load();
      } catch (err) {
        showToast(err.message || "Không thể giả lập giá trị.", "error");
      }
    }
  };

  renderInitialShell();
  container.addEventListener("change", onChange);
  container.addEventListener("click", onClick);
  container.addEventListener("submit", onSubmit);

  const unsubDev = sseClient.on("device.updated", (payload) => {
    if (payload?.id !== deviceId || !device) return;
    if (payload.attributes) device.attributes = payload.attributes;
    if (payload.attributeMapping) device.attributeMapping = payload.attributeMapping;
    toggleCtrl.handleDeviceUpdated(payload);
    scheduleLiveStatusRender();
  });
  const unsubCmd = sseClient.on("command.updated", (p) => toggleCtrl.handleCommandUpdated(p));

  load();

  return () => {
    disposed = true;
    if (liveRafId != null) {
      cancelAnimationFrame(liveRafId);
      liveRafId = null;
    }
    toggleCtrl.dispose();
    container.removeEventListener("change", onChange);
    container.removeEventListener("click", onClick);
    container.removeEventListener("submit", onSubmit);
    unsubDev();
    unsubCmd();
  };
}
