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
import { formatPortBadges } from "./deviceUiHelper.js";

export function renderGatewaysList(container, { navigate }) {
  let gateways = [];
  let dioramas = [];
  let loading = true;
  let showAddModal = false;
  let probedConfig = null;
  let probing = false;
  let disposed = false;

  function renderShell() {
    container.innerHTML = `
      <div class="page-container">
        <div class="page-header">
          <div>
            <h1 class="page-title">Quản lý Gateway ESP32</h1>
            <p class="page-subtitle">Kết nối MQTT, quét cấu hình phần cứng và ánh xạ bo mạch mở rộng 8DI/8DO/4AI.</p>
          </div>
          <button class="btn btn-primary" data-action="open-add">+ Thêm Gateway</button>
        </div>
        <div class="card" id="gw-table-card"></div>
      </div>
      <div id="gw-modal-root"></div>
    `;
  }

  function renderTable() {
    const card = document.getElementById("gw-table-card");
    if (!card) return;
    card.innerHTML = loading
      ? `Đang tải danh sách gateway...`
      : `<div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Tên Gateway</th>
                <th>MAC Address</th>
                <th>Bo mạch</th>
                <th>Loại</th>
                <th>Trạng thái</th>
                <th>Quét cấu hình</th>
                <th>Thiết bị</th>
                <th>Hành động</th>
              </tr>
            </thead>
            <tbody>
              ${gateways
                .map(
                  (g) => `
                <tr>
                  <td><a href="/gateways/${encodeURIComponent(g.id)}" data-link><strong>${escapeHtml(g.name)}</strong></a></td>
                  <td class="mono">${escapeHtml(g.macAddress)}</td>
                  <td>${escapeHtml(formatBoardModel(g.boardModel))}</td>
                  <td><span class="badge">${g.isVirtual ? "Virtual ESP32" : "Hardware"}</span></td>
                  <td><span class="badge ${g.online ? "badge-online" : "badge-offline"}">${g.online ? "Trực tuyến" : "Ngoại tuyến"}</span></td>
                  <td><span class="badge ${g.scanned ? "badge-on" : "badge-off"}">${g.scanned ? "Đã quét" : "Chưa quét"}</span></td>
                  <td>${g.deviceCount}</td>
                  <td class="row-wrap">
                    <a class="btn btn-sm" href="/gateways/${encodeURIComponent(g.id)}" data-link>Chi tiết & Port</a>
                    <button class="btn btn-sm" data-action="rescan" data-id="${escapeHtml(g.id)}">${icon("refresh", { size: 15 })} <span>Quét lại</span></button>
                    <button class="btn btn-sm btn-danger" data-action="delete" data-id="${escapeHtml(g.id)}" data-name="${escapeHtml(g.name)}">Xoá</button>
                  </td>
                </tr>`
                )
                .join("")}
            </tbody>
          </table>
        </div>`;
  }

  function renderModal() {
    const root = document.getElementById("gw-modal-root");
    if (!root) return;
    if (!showAddModal) {
      root.innerHTML = "";
      return;
    }

    const prevName = document.getElementById("gw-name-input")?.value || "";
    const prevMac = document.getElementById("gw-mac-input")?.value || "";

    root.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal-card">
          <div class="card-header">
            <h3 class="card-title">Thêm Gateway mới</h3>
            <button class="btn btn-sm" data-action="close-modal" aria-label="Đóng hộp thoại">${icon("x", { size: 16 })}</button>
          </div>
          <form class="form-grid" data-form="create-gateway">
            <div class="field">
              <label>Tên Gateway *</label>
              <input class="input" id="gw-name-input" name="name" required value="${escapeHtml(prevName)}" placeholder="VD: Gateway Phòng STEM 02" />
            </div>
            <div class="field">
              <label>Địa chỉ MAC / Topic Key *</label>
              <div class="row-wrap">
                <input class="input mono" style="flex:1" id="gw-mac-input" name="macAddress" required value="${escapeHtml(prevMac)}" placeholder="STEM-ENV-02" />
                <button type="button" class="btn" data-action="probe-mac" ${probing ? "disabled" : ""}>
                  ${probing ? "Đang quét..." : `${icon("radio", { size: 16 })} <span>Quét cấu hình</span>`}
                </button>
              </div>
            </div>
            <div class="grid-2">
              <div class="field">
                <label>Bo mạch</label>
                <select class="select" name="boardModel">
                  <option value="WAVESHARE_S3_8DI_8RO">ESP32 Board 8DI/8DO/4AI</option>
                  <option value="ESP32_DEVKIT_V1">ESP32 DevKit + Shield 8DI/8DO/4AI</option>
                </select>
              </div>
              <div class="field">
                <label>Loại Gateway</label>
                <select class="select" name="isVirtual">
                  <option value="true">Virtual ESP32 (MQTT Simulator)</option>
                  <option value="false">ESP32 Phần cứng thật</option>
                </select>
              </div>
            </div>
            <div class="field">
              <label>Gắn vào Sa bàn</label>
              <select class="select" name="dioramaId">
                <option value="">-- Chưa gắn sa bàn --</option>
                ${dioramas.map((d) => `<option value="${escapeHtml(d.id)}">${escapeHtml(d.name)}</option>`).join("")}
              </select>
            </div>
            ${
              probedConfig
                ? `<div class="alert alert-success">
                    <strong>Đã nhận phản hồi MQTT up/config:</strong>
                    <pre class="mono" style="margin:0.4rem 0 0;font-size:0.74rem;white-space:pre-wrap">${escapeHtml(JSON.stringify(probedConfig, null, 2))}</pre>
                  </div>`
                : ""
            }
            <div class="row-wrap" style="justify-content:flex-end">
              <button type="button" class="btn" data-action="close-modal">Huỷ</button>
              <button type="submit" class="btn btn-primary">Lưu Gateway</button>
            </div>
          </form>
        </div>
      </div>
    `;
  }

  async function load() {
    try {
      const [gwRes, dioRes] = await Promise.all([gatewaysApi.list(), dioramasApi.list()]);
      if (disposed) return;
      gateways = gwRes.data || [];
      dioramas = dioRes.data || [];
    } catch (err) {
      if (!disposed) showToast(err.message || "Không tải được danh sách gateway.", "error");
    } finally {
      if (!disposed) {
        loading = false;
        renderTable();
      }
    }
  }

  const onClick = async (e) => {
    const btn = e.target.closest("[data-action]");
    if (!btn) return;
    const action = btn.dataset.action;

    if (action === "open-add") {
      probedConfig = null;
      showAddModal = true;
      renderModal();
    } else if (action === "close-modal") {
      showAddModal = false;
      renderModal();
    } else if (action === "probe-mac") {
      const mac = document.getElementById("gw-mac-input")?.value?.trim();
      if (!mac) {
        showToast("Vui lòng nhập MAC Address trước khi quét.", "warn");
        return;
      }
      probing = true;
      renderModal();
      try {
        const res = await gatewaysApi.probe(mac);
        probedConfig = res.config;
        showToast(`Đã quét cấu hình thành công từ ${mac}.`, "success");
      } catch (err) {
        showToast(err.message || "Gateway không phản hồi quét cấu hình.", "error");
      } finally {
        probing = false;
        renderModal();
      }
    } else if (action === "rescan") {
      try {
        await gatewaysApi.rescan(btn.dataset.id);
        showToast("Đã quét lại cấu hình gateway qua MQTT.", "success");
        await load();
      } catch (err) {
        showToast(err.message || "Quét lại thất bại.", "error");
      }
    } else if (action === "delete") {
      if (!window.confirm(`Xoá gateway "${btn.dataset.name}"?`)) return;
      try {
        await gatewaysApi.delete(btn.dataset.id);
        showToast("Đã xoá gateway.", "success");
        await load();
      } catch (err) {
        showToast(err.message || "Không thể xoá gateway đang có thiết bị.", "error");
      }
    }
  };

  const onSubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      const created = await gatewaysApi.create({
        name: fd.get("name"),
        macAddress: fd.get("macAddress"),
        boardModel: fd.get("boardModel"),
        isVirtual: fd.get("isVirtual") === "true",
        dioramaId: fd.get("dioramaId") || null,
        ...(probedConfig ? { config: probedConfig } : {})
      });
      showAddModal = false;
      renderModal();
      showToast("Đã thêm gateway mới.", "success");
      navigate(`/gateways/${created.id}`);
    } catch (err) {
      showToast(err.message || "Không thể tạo gateway.", "error");
    }
  };

  renderShell();
  renderTable();
  container.addEventListener("click", onClick);
  container.addEventListener("submit", onSubmit);
  let reloadTimer = null;
  function scheduleReload() {
    if (disposed || reloadTimer) return;
    reloadTimer = setTimeout(() => {
      reloadTimer = null;
      if (!disposed) load();
    }, 400);
  }
  const unsub = sseClient.on("gateway.updated", (p) => {
    const existing = gateways.find((g) => g.id === p?.id);
    if (existing) {
      const onlineChanged = p.online !== undefined && existing.online !== p.online;
      const scannedChanged = Boolean(p.configScannedAt);
      if (!onlineChanged && !scannedChanged) return;
    }
    scheduleReload();
  });

  load();

  return () => {
    disposed = true;
    if (reloadTimer) {
      clearTimeout(reloadTimer);
      reloadTimer = null;
    }
    container.removeEventListener("click", onClick);
    container.removeEventListener("submit", onSubmit);
    unsub();
  };
}

export function renderGatewayDetail(container, { params }) {
  const gatewayId = params.id;
  let gateway = null;
  let loading = true;
  let scanning = false;
  let disposed = false;

  async function load() {
    try {
      const data = await gatewaysApi.get(gatewayId);
      if (disposed) return;
      gateway = data;
    } catch (err) {
      if (!disposed) showToast(err.message || "Không tải được chi tiết gateway.", "error");
    } finally {
      if (!disposed) {
        loading = false;
        render();
      }
    }
  }

  function render() {
    if (loading) {
      container.innerHTML = `<div class="page-container"><div class="card">Đang tải gateway...</div></div>`;
      return;
    }
    if (!gateway) {
      container.innerHTML = `<div class="page-container"><div class="alert alert-error">Không tìm thấy gateway.</div></div>`;
      return;
    }

    const usedPorts = gateway.usedPorts || {};
    const portSlots = [
      ...Array.from({ length: 4 }, (_, i) => `AI${i + 1}`),
      ...Array.from({ length: 8 }, (_, i) => `DI${i + 1}`),
      ...Array.from({ length: 8 }, (_, i) => `DO${i + 1}`),
      "PWM1",
      "PWM2",
      "I2C:0x27",
      "ONEWIRE:GPIO4"
    ];

    container.innerHTML = `
      <div class="page-container">
        <div class="page-header">
          <div>
            <a href="/gateways" data-link style="font-size:0.85rem">← Danh sách Gateway</a>
            <h1 class="page-title">${escapeHtml(gateway.name)}</h1>
            <p class="page-subtitle mono">
              MAC: ${escapeHtml(gateway.macAddress)} · ${escapeHtml(formatBoardModel(gateway.boardModel))} · Firmware: ${escapeHtml(gateway.firmware || "1.2.0")}
            </p>
          </div>
          <div class="row-wrap">
            <span class="badge ${gateway.online ? "badge-online" : "badge-offline"}">${gateway.online ? "● Trực tuyến" : "● Ngoại tuyến"}</span>
            <button class="btn btn-primary" data-action="rescan" ${scanning ? "disabled" : ""}>
              ${scanning ? "Đang quét..." : `${icon("refresh", { size: 16 })} <span>Quét lại cấu hình</span>`}
            </button>
          </div>
        </div>

        <div class="grid-2" style="margin-bottom:1rem">
          <div class="card">
            <div class="card-header">
              <h2 class="card-title">${icon("layers", { size: 18 })} Bảng chiếm dụng chân I/O (8DI / 8DO / 4AI / Bus)</h2>
            </div>
            <div class="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Cổng vật lý</th>
                    <th>Thiết bị đang gán</th>
                    <th>Thuộc tính</th>
                  </tr>
                </thead>
                <tbody>
                  ${portSlots
                    .map((slot) => {
                      const info = usedPorts[slot];
                      const devName = info?.deviceName ?? info?.label ?? info?.deviceId ?? "";
                      return `
                        <tr>
                          <td><span class="port-badge">${escapeHtml(slot)}</span></td>
                          <td>${info ? `<a href="/devices/${encodeURIComponent(info.deviceId)}" data-link><strong>${escapeHtml(devName)}</strong></a>` : `<span style="color:var(--text-light)">Trống</span>`}</td>
                          <td class="mono">${info ? escapeHtml(info.attrKey) : "—"}</td>
                        </tr>`;
                    })
                    .join("")}
                </tbody>
              </table>
            </div>
          </div>

          <div class="card">
            <div class="card-header">
              <h2 class="card-title">${icon("code", { size: 18 })} Raw Hardware Config (up/config)</h2>
              <span style="font-size:0.78rem;color:var(--text-light)">Lần quét: ${formatTimeAgo(gateway.configScannedAt)}</span>
            </div>
            <pre class="code-editor" style="min-height:240px;margin:0;overflow:auto">${escapeHtml(JSON.stringify(gateway.config || {}, null, 2))}</pre>

            <h3 class="card-title" style="margin:1rem 0 0.5rem">${icon("plug", { size: 17 })} Thiết bị thuộc Gateway (${gateway.devices.length})</h3>
            <div class="table-wrap">
              <table>
                <thead>
                  <tr><th>Thiết bị</th><th>Loại</th><th>Cổng</th></tr>
                </thead>
                <tbody>
                  ${gateway.devices
                    .map(
                      (d) => `
                    <tr>
                      <td><a href="/devices/${encodeURIComponent(d.id)}" data-link>${escapeHtml(d.name)}</a></td>
                      <td class="mono">${escapeHtml(d.deviceType)}</td>
                      <td>${formatPortBadges(d.attributeMapping)}</td>
                    </tr>`
                    )
                    .join("")}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  const onClick = async (e) => {
    const btn = e.target.closest("[data-action='rescan']");
    if (!btn) return;
    scanning = true;
    render();
    try {
      await gatewaysApi.rescan(gatewayId);
      await load();
      showToast("Đã nhận cấu hình mới từ gateway qua MQTT.", "success");
    } catch (err) {
      showToast(err.message || "Gateway timeout khi quét lại.", "error");
    } finally {
      scanning = false;
      render();
    }
  };

  container.addEventListener("click", onClick);
  let reloadTimer = null;
  function scheduleReload() {
    if (disposed || reloadTimer) return;
    reloadTimer = setTimeout(() => {
      reloadTimer = null;
      if (!disposed) load();
    }, 300);
  }
  const unsub = sseClient.on("gateway.updated", (p) => {
    if (p?.id !== gatewayId) return;
    if (gateway) {
      const onlineChanged = p.online !== undefined && gateway.online !== p.online;
      const scannedChanged = Boolean(p.configScannedAt);
      if (!onlineChanged && !scannedChanged) return;
    }
    scheduleReload();
  });

  load();

  return () => {
    disposed = true;
    if (reloadTimer) {
      clearTimeout(reloadTimer);
      reloadTimer = null;
    }
    container.removeEventListener("click", onClick);
    unsub();
  };
}
