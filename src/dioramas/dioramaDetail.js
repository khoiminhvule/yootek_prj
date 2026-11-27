import {
  dioramasApi,
  escapeHtml,
  formatTimeAgo,
  gatewaysApi,
  showToast,
  sseClient
} from "../api/client.js";
import { formatBoardModel } from "../data/scenario11.js";
import {
  createToggleController,
  deviceTypeIcon,
  deviceTypeLabel,
  formatDeviceSummary,
  formatPortBadges,
  isToggleableActuator
} from "./deviceUiHelper.js";

export function renderDioramaDetail(container, { params }) {
  const dioramaId = params.id;
  let diorama = null;
  let unassignedGateways = [];
  let scenarioMode = "autonomous";
  let loading = true;
  let shellMounted = false;
  let disposed = false;

  const toggleCtrl = createToggleController({ onUpdate: renderDevicesSection });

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
        ? `<div class="page-container"><div class="card">Đang tải chi tiết sa bàn...</div></div>`
        : `<div class="page-container"><div class="alert alert-error">Không tìm thấy sa bàn.</div></div>`;
      return;
    }

    shellMounted = true;
    container.innerHTML = `
      <div class="page-container">
        <div class="page-header">
          <div>
            <div class="row-wrap" style="margin-bottom:0.25rem">
              <a href="/dioramas" data-link style="font-size:0.85rem">← Danh sách Sa bàn</a>
            </div>
            <h1 class="page-title" id="dio-detail-name">${escapeHtml(diorama.name)}</h1>
            <p class="page-subtitle" id="dio-detail-desc">${escapeHtml(diorama.description || "Quản lý Gateway, thiết bị và chế độ kịch bản tự động.")}</p>
          </div>
          <div class="row-wrap">
            <a class="btn btn-primary" href="/dioramas/${encodeURIComponent(diorama.id)}/view" data-link>👁 Xem 3D trực tiếp</a>
            <a class="btn" href="/dioramas/${encodeURIComponent(diorama.id)}/model" data-link>🧩 Cấu hình mô hình 3D</a>
            <a class="btn btn-success" href="/simulation?dioramaId=${encodeURIComponent(diorama.id)}" data-link>🧪 Mở Xưởng Lập trình</a>
          </div>
        </div>

        <div class="grid-2" style="margin-bottom:1rem">
          <div class="card">
            <div class="card-header">
              <h2 class="card-title">📟 Cấu hình lời chào LCD 1602 (CONFIG)</h2>
            </div>
            <form class="row-wrap" data-form="lcd-greeting">
              <input class="input mono" id="dio-lcd-greeting-input" style="flex:1;min-width:180px" name="lcdGreeting" maxlength="32" value="${escapeHtml(diorama.lcdGreeting || "Tram Quan Trac")}" />
              <button type="submit" class="btn btn-primary">Lưu lên LCD & DB</button>
            </form>
            <p style="font-size:0.78rem;color:var(--text-light);margin:0.5rem 0 0">
              Cập nhật ngay dòng 1 của LCD 1602 (0x27) trên cả PostgreSQL và ESP32 qua MQTT.
            </p>
          </div>

          <div class="card" id="dio-mode-card"></div>
        </div>

        <div class="card" style="margin-bottom:1rem" id="dio-gateways-card"></div>
        <div class="card" id="dio-devices-card"></div>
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
        <h2 class="card-title">⚙ Chế độ Kịch bản #11</h2>
        <span class="badge ${scenarioMode === "autonomous" ? "badge-on" : "badge-off"}">
          ${scenarioMode === "autonomous" ? "Tự động AQI" : "Thủ công"}
        </span>
      </div>
      <div class="row-wrap">
        <button class="btn ${scenarioMode === "autonomous" ? "btn-primary" : ""}" data-action="set-mode" data-mode="autonomous" ${!diorama.scenarioId ? "disabled" : ""}>
          🤖 Tự động theo ngưỡng AQI
        </button>
        <button class="btn ${scenarioMode === "manual" ? "btn-primary" : ""}" data-action="set-mode" data-mode="manual" ${!diorama.scenarioId ? "disabled" : ""}>
          🖐 Điều khiển thủ công
        </button>
      </div>
      <p style="font-size:0.78rem;color:var(--text-light);margin:0.5rem 0 0">
        ${diorama.scenario ? `Kịch bản đang liên kết: <strong>${escapeHtml(diorama.scenario.title)}</strong>` : "Chưa gắn kịch bản tự động."}
      </p>
    `;
  }

  function renderGatewaysSection() {
    const el = document.getElementById("dio-gateways-card");
    if (!el || !diorama) return;
    el.innerHTML = `
      <div class="card-header">
        <h2 class="card-title">📡 Gateway gắn trên sa bàn (${diorama.gateways.length})</h2>
        ${
          unassignedGateways.length > 0
            ? `<form class="row-wrap" data-form="attach-gateway">
                <select class="select" name="gatewayId" style="width:auto">
                  ${unassignedGateways
                    .map((g) => `<option value="${escapeHtml(g.id)}">${escapeHtml(g.name)} (${escapeHtml(g.macAddress)})</option>`)
                    .join("")}
                </select>
                <button type="submit" class="btn btn-sm btn-primary">+ Gắn Gateway</button>
              </form>`
            : `<a class="btn btn-sm" href="/gateways" data-link>Quản lý Gateway →</a>`
        }
      </div>
      ${
        diorama.gateways.length === 0
          ? `<p style="color:var(--text-muted);margin:0">Chưa có gateway nào gắn vào sa bàn này.</p>`
          : `<div class="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Tên Gateway</th>
                    <th>MAC Address</th>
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
                        <button class="btn btn-sm btn-danger" data-action="detach-gw" data-gw-id="${escapeHtml(g.id)}">Gỡ khỏi sa bàn</button>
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

    el.innerHTML = `
      <div class="card-header">
        <h2 class="card-title">🔌 Danh sách thiết bị (${allDevices.length})</h2>
        <a class="btn btn-sm" href="/devices" data-link>Xem tất cả thiết bị →</a>
      </div>
      ${
        allDevices.length === 0
          ? `<p style="color:var(--text-muted);margin:0">Chưa có thiết bị nào trên sa bàn.</p>`
          : `<div class="grid-cards">
              ${allDevices
                .map((dev) => {
                  const canToggle = isToggleableActuator(dev);
                  const ui = canToggle ? toggleCtrl.getUiState(dev) : null;
                  return `
                  <div class="card" style="box-shadow:none;background:var(--surface-alt)">
                    <div class="card-header" style="margin-bottom:0.45rem">
                      <div class="row-wrap">
                        <span>${deviceTypeIcon(dev.deviceType)}</span>
                        <a href="/devices/${encodeURIComponent(dev.id)}" data-link><strong>${escapeHtml(dev.name)}</strong></a>
                      </div>
                      ${
                        ui
                          ? `<span class="badge ${ui.badgeClass}">${ui.badgeText}</span>`
                          : `<span class="badge badge-off">${dev.kind}</span>`
                      }
                    </div>
                    <div style="font-size:0.82rem;color:var(--text-muted);margin-bottom:0.45rem">
                      ${escapeHtml(deviceTypeLabel(dev.deviceType))}
                    </div>
                    <div style="margin-bottom:0.5rem">${formatPortBadges(dev.attributeMapping)}</div>
                    <div class="mono" style="font-size:0.84rem;font-weight:600;margin-bottom:0.65rem">
                      ${formatDeviceSummary(dev)}
                    </div>
                    <div class="row-wrap" style="justify-content:space-between">
                      ${
                        ui
                          ? `<button class="btn btn-sm ${ui.btnClass || ""}" data-action="toggle-device" data-dev-id="${escapeHtml(dev.id)}" ${ui.disabled ? "disabled" : ""}>${ui.btnText}</button>`
                          : `<span></span>`
                      }
                      <a class="btn btn-sm" href="/devices/${encodeURIComponent(dev.id)}" data-link>Cấu hình port & chi tiết</a>
                    </div>
                  </div>`;
                })
                .join("")}
            </div>`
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
        if (descEl) descEl.textContent = diorama.description || "Quản lý Gateway, thiết bị và chế độ kịch bản tự động.";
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
    renderDevicesSection();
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
    toggleCtrl.dispose();
    container.removeEventListener("click", onClick);
    container.removeEventListener("submit", onSubmit);
    unsubDev();
    unsubCmd();
    unsubGw();
    unsubDio();
  };
}
