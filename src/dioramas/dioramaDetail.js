import {
  dioramasApi,
  escapeHtml,
  formatTimeAgo,
  gatewaysApi,
  showToast,
  sseClient
} from "../api/client.js";
import { formatBoardModel } from "../data/scenario11.js";
import { icon } from "../icons.js";
import {
  createToggleController,
  deviceTypeLabel,
  formatDeviceSummary,
  formatPortBadges,
  formatStudentStationDesc,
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

function renderDeviceIcon(deviceType, size = 17) {
  return icon(DEVICE_ICON_MAP[deviceType] || "plug", { size });
}

export function renderDioramaDetail(container, { params }) {
  const dioramaId = params.id;
  let diorama = null;
  let unassignedGateways = [];
  let scenarioMode = "autonomous";
  let loading = true;
  let shellMounted = false;
  let disposed = false;
  let devicesRafId = null;

  function scheduleDevicesRender() {
    if (disposed || devicesRafId != null) return;
    devicesRafId = requestAnimationFrame(() => {
      devicesRafId = null;
      if (!disposed) renderDevicesSection();
    });
  }

  const toggleCtrl = createToggleController({ onUpdate: scheduleDevicesRender });

  function findDeviceById(deviceId) {
    for (const gw of diorama?.gateways || []) {
      for (const dev of gw.devices || []) {
        if (dev.id === deviceId) return dev;
      }
    }
    return null;
  }

  function renderInitialShell() {
    if (!diorama) {
      container.innerHTML = loading
        ? `<div class="page-container"><div class="card" style="font-size:0.95rem;color:var(--text-muted)">Đang tải chi tiết sa bàn...</div></div>`
        : `<div class="page-container"><div class="alert alert-error">Không tìm thấy sa bàn.</div></div>`;
      return;
    }

    shellMounted = true;
    container.innerHTML = `
      <div class="page-container">
        <div class="page-header">
          <div>
            <h1 class="page-title" id="dio-detail-name">${escapeHtml(diorama.name)}</h1>
            <p class="page-subtitle" id="dio-detail-desc">${escapeHtml(formatStudentStationDesc(diorama.description))}</p>
          </div>
          <div class="row-wrap">
            <a class="btn btn-primary" href="/dioramas/${encodeURIComponent(diorama.id)}/view" data-link style="min-height:40px">
              ${icon("arrow-left", { size: 16 })}
              ${icon("eye", { size: 16 })}
              <span>Quay lại Trạm 3D</span>
            </a>
            <a class="btn" href="/dioramas/${encodeURIComponent(diorama.id)}/model" data-link style="min-height:40px">
              ${icon("layers", { size: 16 })}
              <span>Đổi mô hình 3D (.GLB)</span>
            </a>
          </div>
        </div>

        <div class="grid-2" style="margin-bottom:1rem">
          <div class="card">
            <div class="card-header">
              <h2 class="card-title" style="display:inline-flex;align-items:center;gap:0.45rem">
                ${icon("monitor", { size: 18 })}
                <span>Lời chào trên màn hình LCD</span>
              </h2>
            </div>
            <form data-form="lcd-greeting">
              <label for="dio-lcd-greeting-input" style="display:block;font-size:0.95rem;font-weight:600;color:var(--text);margin-bottom:0.45rem">
                Nội dung dòng 1 (tối đa 16 ký tự)
              </label>
              <div class="row-wrap">
                <input
                  class="input mono"
                  id="dio-lcd-greeting-input"
                  style="flex:1;min-width:180px;min-height:40px"
                  name="lcdGreeting"
                  maxlength="32"
                  value="${escapeHtml(diorama.lcdGreeting || "Tram Quan Trac")}"
                />
                <button type="submit" class="btn btn-primary" style="min-height:40px">
                  ${icon("save", { size: 16 })}
                  <span>Lưu lời chào</span>
                </button>
              </div>
            </form>
            <p style="font-size:0.88rem;color:var(--text-muted);margin:0.6rem 0 0;line-height:1.5">
              Hiển thị ở dòng đầu tiên trên màn hình xanh của trạm (tối đa 16 ký tự).
            </p>
          </div>

          <div class="card" id="dio-mode-card"></div>
        </div>

        <div class="card" style="margin-bottom:1rem" id="dio-devices-card"></div>
        <details class="card" id="dio-gateways-card">
          <summary style="cursor:pointer;font-weight:700;font-size:0.98rem;min-height:40px;display:flex;align-items:center;gap:0.5rem">
            ${icon("cpu", { size: 18 })}
            <span>Thông tin Bộ điều khiển (Dành cho Giáo viên)</span>
          </summary>
          <div id="dio-gateways-body" style="margin-top:0.85rem"></div>
        </details>
      </div>
    `;
    renderModeSection();
    renderGatewaysSection();
    renderDevicesSection();
  }

  function renderModeSection() {
    const el = document.getElementById("dio-mode-card");
    if (!el || !diorama) return;
    el.innerHTML = `
      <div class="card-header">
        <h2 class="card-title" style="display:inline-flex;align-items:center;gap:0.45rem">
          ${icon("settings", { size: 18 })}
          <span>Chế độ hoạt động của Trạm</span>
        </h2>
        <span class="badge ${scenarioMode === "autonomous" ? "badge-on" : "badge-off"}">
          ${scenarioMode === "autonomous" ? "Tự động AQI" : "Thủ công"}
        </span>
      </div>
      <div class="seg-group" role="group" aria-label="Chế độ hoạt động của Trạm">
        <button
          type="button"
          class="seg-btn ${scenarioMode === "autonomous" ? "active" : ""}"
          data-action="set-mode"
          data-mode="autonomous"
          ${!diorama.scenarioId ? "disabled" : ""}
          style="min-height:40px;display:inline-flex;align-items:center;gap:0.4rem;font-size:0.94rem"
        >
          ${icon("cpu", { size: 16 })}
          <span>Tự động theo AQI</span>
        </button>
        <button
          type="button"
          class="seg-btn ${scenarioMode === "manual" ? "active" : ""}"
          data-action="set-mode"
          data-mode="manual"
          ${!diorama.scenarioId ? "disabled" : ""}
          style="min-height:40px;display:inline-flex;align-items:center;gap:0.4rem;font-size:0.94rem"
        >
          ${icon("settings", { size: 16 })}
          <span>Tự bật / tắt bằng tay</span>
        </button>
      </div>
      <p style="font-size:0.88rem;color:var(--text-muted);margin:0.65rem 0 0;line-height:1.5">
        ${diorama.scenario ? `Bài thực hành đang gắn: <strong style="color:var(--text)">${escapeHtml(diorama.scenario.title)}</strong>` : "Chưa gắn bài thực hành tự động."}
      </p>
    `;
  }

  function renderGatewaysSection() {
    const el = document.getElementById("dio-gateways-body");
    if (!el || !diorama) return;
    el.innerHTML = `
      <div class="row-wrap" style="justify-content:space-between;margin-bottom:0.75rem">
        <span style="font-size:0.94rem;color:var(--text-muted)">Số bộ điều khiển đang gắn: <strong style="color:var(--text)">${diorama.gateways.length}</strong></span>
        ${
          unassignedGateways.length > 0
            ? `<form class="row-wrap" data-form="attach-gateway">
                <select class="select" name="gatewayId" style="width:auto;min-height:40px">
                  ${unassignedGateways
                    .map((g) => `<option value="${escapeHtml(g.id)}">${escapeHtml(g.name)} (${escapeHtml(g.macAddress)})</option>`)
                    .join("")}
                </select>
                <button type="submit" class="btn btn-sm btn-primary" style="min-height:40px">
                  ${icon("plus", { size: 15 })}
                  <span>Gắn Bộ điều khiển</span>
                </button>
              </form>`
            : `<a class="btn btn-sm" href="/gateways" data-link style="min-height:40px">Quản lý Bộ điều khiển</a>`
        }
      </div>
      ${
        diorama.gateways.length === 0
          ? `<p style="font-size:0.94rem;color:var(--text-muted);margin:0">Chưa có bộ điều khiển nào gắn vào trạm này.</p>`
          : `<div class="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Tên Bộ điều khiển</th>
                    <th>Mã định danh</th>
                    <th>Bo mạch</th>
                    <th>Trạng thái</th>
                    <th>Cập nhật cuối</th>
                    <th>Hành động</th>
                  </tr>
                </thead>
                <tbody>
                  ${diorama.gateways
                    .map(
                      (g) => `
                    <tr>
                      <td><a href="/gateways/${encodeURIComponent(g.id)}" data-link><strong>${escapeHtml(g.name)}</strong></a></td>
                      <td class="mono">${escapeHtml(g.macAddress)}</td>
                      <td>${escapeHtml(formatBoardModel(g.boardModel))}</td>
                      <td><span class="badge ${g.online ? "badge-online" : "badge-offline"}">${g.online ? "Trực tuyến" : "Ngoại tuyến"}</span></td>
                      <td class="mono">${formatTimeAgo(g.lastSeenAt)}</td>
                      <td>
                        <button type="button" class="btn btn-sm btn-danger" data-action="detach-gw" data-gw-id="${escapeHtml(g.id)}" style="min-height:40px">
                          ${icon("trash", { size: 14 })}
                          <span>Gỡ khỏi trạm</span>
                        </button>
                      </td>
                    </tr>`
                    )
                    .join("")}
                </tbody>
              </table>
            </div>`
      }
    `;
  }

  function renderDevicesSection() {
    const el = document.getElementById("dio-devices-card");
    if (!el || !diorama) return;
    const allDevices = (diorama.gateways || []).flatMap((g) =>
      (g.devices || []).map((dev) => ({ ...dev, gatewayName: g.name, gatewayOnline: g.online }))
    );
    const sensors = allDevices.filter((d) => d.kind === "SENSOR");
    const controls = allDevices.filter((d) => d.kind !== "SENSOR");

    const renderDeviceCard = (dev) => {
      const canToggle = isToggleableActuator(dev);
      const ui = canToggle ? toggleCtrl.getUiState(dev) : null;
      const typeLabel = deviceTypeLabel(dev.deviceType);
      const showSubLabel = typeLabel && typeLabel.toLowerCase() !== String(dev.name || "").trim().toLowerCase();
      return `
        <div class="card" style="box-shadow:none;background:var(--surface-alt);display:flex;flex-direction:column;justify-content:space-between;gap:0.55rem">
          <div>
            <div class="card-header" style="margin-bottom:0.4rem">
              <div class="row-wrap" style="gap:0.45rem;min-width:0">
                <span style="display:inline-flex;align-items:center;color:var(--primary)">${renderDeviceIcon(dev.deviceType, 18)}</span>
                <a class="subtle-device-link" href="/devices/${encodeURIComponent(dev.id)}" data-link style="font-size:0.95rem">
                  ${escapeHtml(dev.name)}
                </a>
              </div>
              ${
                ui
                  ? `<span class="badge ${ui.badgeClass}">${ui.badgeText}</span>`
                  : `<span class="badge badge-off">${dev.kind === "SENSOR" ? "Cảm biến" : "Hiển thị"}</span>`
              }
            </div>
            ${
              showSubLabel
                ? `<div style="font-size:0.86rem;color:var(--text-muted);margin-bottom:0.4rem">${escapeHtml(typeLabel)}</div>`
                : ""
            }
            ${
              !ui
                ? `<div class="mono" style="font-size:0.9rem;font-weight:700;color:var(--text);margin-bottom:0.55rem">${formatDeviceSummary(dev)}</div>`
                : ""
            }
            <div style="margin-bottom:0.3rem">${formatPortBadges(dev.attributeMapping)}</div>
          </div>
          <div class="row-wrap" style="justify-content:space-between;padding-top:0.35rem;border-top:1px solid var(--border)">
            ${
              ui
                ? `<button type="button" class="btn btn-sm ${ui.btnClass || ""}" data-action="toggle-device" data-dev-id="${escapeHtml(dev.id)}" ${ui.disabled ? "disabled" : ""} style="min-height:40px">${ui.btnText}</button>`
                : `<span></span>`
            }
            <a class="btn btn-sm" href="/devices/${encodeURIComponent(dev.id)}" data-link style="min-height:40px">Chi tiết cổng</a>
          </div>
        </div>`;
    };

    el.innerHTML = `
      <div class="card-header">
        <h2 class="card-title" style="display:inline-flex;align-items:center;gap:0.45rem">
          ${icon("plug", { size: 18 })}
          <span>Thiết bị trong trạm (${allDevices.length})</span>
        </h2>
        <a class="btn btn-sm" href="/devices" data-link style="min-height:40px">Tất cả thiết bị</a>
      </div>
      ${
        allDevices.length === 0
          ? `<p style="font-size:0.94rem;color:var(--text-muted);margin:0">Chưa có thiết bị nào trên trạm.</p>`
          : `${
              sensors.length > 0
                ? `<h3 class="device-section-label" style="font-size:0.94rem;color:var(--text);text-transform:none;letter-spacing:0;margin:0.35rem 0 0.6rem;display:flex;align-items:center;gap:0.4rem">
                     ${icon("activity", { size: 16 })}
                     <span>Cảm biến (${sensors.length})</span>
                   </h3>
                   <div class="grid-cards" style="margin-bottom:1.15rem">${sensors.map(renderDeviceCard).join("")}</div>`
                : ""
            }
            ${
              controls.length > 0
                ? `<h3 class="device-section-label" style="font-size:0.94rem;color:var(--text);text-transform:none;letter-spacing:0;margin:0.35rem 0 0.6rem;display:flex;align-items:center;gap:0.4rem">
                     ${icon("settings", { size: 16 })}
                     <span>Thiết bị Điều khiển &amp; Hiển thị (${controls.length})</span>
                   </h3>
                   <div class="grid-cards">${controls.map(renderDeviceCard).join("")}</div>`
                : ""
            }`
      }
    `;
  }

  async function load() {
    try {
      const [d, gwRes] = await Promise.all([dioramasApi.get(dioramaId), gatewaysApi.list()]);
      if (disposed) return;
      diorama = d;
      unassignedGateways = (gwRes.data || []).filter((g) => !g.dioramaId);
    } catch (err) {
      if (!disposed) showToast(err.message || "Không tải được chi tiết sa bàn.", "error");
    } finally {
      if (disposed) return;
      loading = false;
      if (!shellMounted) {
        renderInitialShell();
      } else if (diorama) {
        const nameEl = document.getElementById("dio-detail-name");
        const descEl = document.getElementById("dio-detail-desc");
        const greetInput = document.getElementById("dio-lcd-greeting-input");
        if (nameEl) nameEl.textContent = diorama.name;
        if (descEl) descEl.textContent = formatStudentStationDesc(diorama.description);
        if (greetInput && document.activeElement !== greetInput) {
          greetInput.value = diorama.lcdGreeting || "Tram Quan Trac";
        }
        renderModeSection();
        renderGatewaysSection();
        renderDevicesSection();
      }
    }
  }

  const onClick = async (e) => {
    const btn = e.target.closest("[data-action]");
    if (!btn) return;
    const action = btn.dataset.action;

    if (action === "toggle-device") {
      const dev = findDeviceById(btn.dataset.devId);
      if (dev) await toggleCtrl.toggle(dev);
    } else if (action === "detach-gw") {
      try {
        await dioramasApi.detachGateway(dioramaId, btn.dataset.gwId);
        showToast("Đã gỡ gateway khỏi sa bàn.", "success");
        await load();
      } catch (err) {
        showToast(err.message || "Không thể gỡ gateway.", "error");
      }
    } else if (action === "set-mode") {
      if (!diorama?.scenarioId) return;
      const mode = btn.dataset.mode;
      try {
        await dioramasApi.activateScenario(dioramaId, diorama.scenarioId, mode);
        scenarioMode = mode;
        showToast(
          mode === "autonomous" ? "Đã bật chế độ tự động AQI." : "Đã chuyển sang chế độ điều khiển thủ công.",
          "success"
        );
        renderModeSection();
      } catch (err) {
        showToast(err.message || "Không đổi được chế độ kịch bản.", "error");
      }
    }
  };

  const onSubmit = async (e) => {
    e.preventDefault();
    const form = e.target;
    const fd = new FormData(form);

    try {
      if (form.dataset.form === "lcd-greeting") {
        const lcdGreeting = String(fd.get("lcdGreeting") || "").trim();
        await dioramasApi.patch(dioramaId, { lcdGreeting });
        showToast(`Đã cập nhật lời chào LCD: "${lcdGreeting}"`, "success");
        await load();
      } else if (form.dataset.form === "attach-gateway") {
        const gwId = fd.get("gatewayId");
        await dioramasApi.attachGateway(dioramaId, gwId);
        showToast("Đã gắn gateway vào sa bàn.", "success");
        await load();
      }
    } catch (err) {
      showToast(err.message || "Cập nhật thất bại.", "error");
    }
  };

  renderInitialShell();
  container.addEventListener("click", onClick);
  container.addEventListener("submit", onSubmit);

  const unsubDev = sseClient.on("device.updated", (payload) => {
    const dev = findDeviceById(payload?.id);
    if (!dev) return;
    if (payload.attributes) dev.attributes = payload.attributes;
    if (payload.attributeMapping) dev.attributeMapping = payload.attributeMapping;
    if (payload.lastActive) dev.lastActive = payload.lastActive;
    toggleCtrl.handleDeviceUpdated(payload);
    scheduleDevicesRender();
  });

  const unsubCmd = sseClient.on("command.updated", (payload) => {
    toggleCtrl.handleCommandUpdated(payload);
  });

  const unsubGw = sseClient.on("gateway.updated", (payload) => {
    const gw = diorama?.gateways?.find((g) => g.id === payload?.id);
    if (gw && payload.online !== undefined) {
      gw.online = payload.online;
      gw.lastSeenAt = payload.lastSeenAt ?? gw.lastSeenAt;
      renderGatewaysSection();
    }
  });

  const unsubDio = sseClient.on("diorama.updated", (payload) => {
    if (payload?.id === dioramaId && !payload.deleted) load();
  });

  load();

  return () => {
    disposed = true;
    if (devicesRafId != null) {
      cancelAnimationFrame(devicesRafId);
      devicesRafId = null;
    }
    toggleCtrl.dispose();
    container.removeEventListener("click", onClick);
    container.removeEventListener("submit", onSubmit);
    unsubDev();
    unsubCmd();
    unsubGw();
    unsubDio();
  };
}
