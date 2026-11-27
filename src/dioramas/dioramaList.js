import { dioramasApi, escapeHtml, showToast, sseClient } from "../api/client.js";
import { SCENARIO_11_SLUG } from "../data/scenario11.js";

export function renderDioramaList(container, { navigate }) {
  let dioramas = [];
  let loading = true;
  let modalMode = null; // "blank" | "template" | null
  let disposed = false;
  let reloadTimer = null;

  function renderShell() {
    container.innerHTML = `
      <div class="page-container">
        <div class="page-header">
          <div>
            <h1 class="page-title">Quản lý Sa bàn IoT</h1>
            <p class="page-subtitle">Danh sách sa bàn kết nối ESP32 + 8DI/8DO/4AI và mô hình 3D trực tiếp qua MQTT & SSE.</p>
          </div>
          <div class="row-wrap">
            <button class="btn btn-primary" data-action="open-template-modal">🚀 Dựng từ Sa bàn mẫu #11</button>
            <button class="btn" data-action="open-blank-modal">+ Tạo sa bàn trống</button>
          </div>
        </div>
        <div id="dioramas-list-body"></div>
      </div>
      <div id="dioramas-modal-root"></div>
    `;
  }

  function renderListBody() {
    const body = document.getElementById("dioramas-list-body");
    if (!body) return;
    body.innerHTML = loading
      ? `<div class="card">Đang tải dữ liệu sa bàn...</div>`
      : dioramas.length === 0
        ? `<div class="card">Chưa có sa bàn nào. Hãy nhấn <strong>Dựng từ Sa bàn mẫu #11</strong> để khởi tạo Trạm quan trắc môi trường.</div>`
        : `<div class="grid-cards">
            ${dioramas
              .map(
                (d) => `
              <div class="card" data-diorama-id="${escapeHtml(d.id)}">
                <div class="card-header">
                  <div>
                    <h2 class="card-title">${escapeHtml(d.name)}</h2>
                    <div class="row-wrap" style="margin-top:0.35rem">
                      <span class="badge ${d.sceneType === "glb" ? "badge-waiting" : "badge-on"}">
                        ${d.sceneType === "glb" ? "Mô hình .GLB" : "3D Trạm quan trắc"}
                      </span>
                      <span class="badge badge-off">LCD: ${escapeHtml(d.lcdGreeting || "Tram Quan Trac")}</span>
                    </div>
                  </div>
                </div>
                <p style="font-size:0.86rem;color:var(--text-muted);margin:0 0 0.85rem">
                  ${escapeHtml(d.description || "Sa bàn STEM IoT tương tác trực tiếp.")}
                </p>
                <div class="row-wrap" style="margin-bottom:0.9rem">
                  <span class="badge">📡 ${d.gatewayCount} Gateway</span>
                  <span class="badge">🔌 ${d.deviceCount} Thiết bị</span>
                  <span class="badge ${d.onCount > 0 ? "badge-on" : "badge-off"}">⚡ ${d.onCount} Đang bật</span>
                </div>
                <div class="row-wrap">
                  <a class="btn btn-primary btn-sm" href="/dioramas/${encodeURIComponent(d.id)}/view" data-link>👁 Xem 3D trực tiếp</a>
                  <a class="btn btn-sm" href="/dioramas/${encodeURIComponent(d.id)}" data-link>⚙ Chi tiết & Điều khiển</a>
                  <a class="btn btn-sm" href="/dioramas/${encodeURIComponent(d.id)}/model" data-link>🧩 Cấu hình .GLB</a>
                  <button class="btn btn-danger btn-sm" data-action="delete" data-id="${escapeHtml(d.id)}" data-name="${escapeHtml(d.name)}">Xoá</button>
                </div>
              </div>`
              )
              .join("")}
          </div>`;
  }

  function renderModal() {
    const root = document.getElementById("dioramas-modal-root");
    if (!root) return;
    if (!modalMode) {
      root.innerHTML = "";
      return;
    }

    if (modalMode === "blank") {
      root.innerHTML = `
        <div class="modal-backdrop">
          <div class="modal-card">
            <div class="card-header">
              <h3 class="card-title">Tạo sa bàn trống mới</h3>
              <button class="btn btn-sm" data-action="close-modal">✕</button>
            </div>
            <form class="form-grid" data-form="create-blank">
              <div class="field">
                <label>Tên sa bàn *</label>
                <input class="input" name="name" required placeholder="VD: Trạm quan trắc Lớp 8A" />
              </div>
              <div class="field">
                <label>Mô tả</label>
                <input class="input" name="description" placeholder="Mô tả ngắn gọn..." />
              </div>
              <div class="field">
                <label>Lời chào LCD 1602 (tối đa 16 ký tự)</label>
                <input class="input mono" name="lcdGreeting" maxlength="32" value="Tram Quan Trac" />
              </div>
              <div class="row-wrap" style="justify-content:flex-end;margin-top:0.4rem">
                <button type="button" class="btn" data-action="close-modal">Huỷ</button>
                <button type="submit" class="btn btn-primary">Tạo sa bàn</button>
              </div>
            </form>
          </div>
        </div>
      `;
      return;
    }

    root.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal-card">
          <div class="card-header">
            <h3 class="card-title">Dựng từ Mẫu #11 — Trạm quan trắc môi trường</h3>
            <button class="btn btn-sm" data-action="close-modal">✕</button>
          </div>
          <form class="form-grid" data-form="create-template">
            <div class="field">
              <label>Tên sa bàn mới</label>
              <input class="input" name="name" value="Trạm quan trắc môi trường (Mới)" required />
            </div>
            <div class="field">
              <label>Chế độ đấu dây port</label>
              <select class="select" name="mode">
                <option value="prewired">Đấu nối sẵn (AI1..AI3, DI1, DO1..DO3, I2C 0x27)</option>
                <option value="blank">Chưa đấu port (Học sinh tự gán chân)</option>
              </select>
            </div>
            <div class="field">
              <label>Gateway ảo (Virtual ESP32)</label>
              <select class="select" name="virtual">
                <option value="true">Bật Virtual ESP32 qua MQTT Broker</option>
                <option value="false">Chờ kết nối ESP32 thật</option>
              </select>
            </div>
            <div class="row-wrap" style="justify-content:flex-end;margin-top:0.4rem">
              <button type="button" class="btn" data-action="close-modal">Huỷ</button>
              <button type="submit" class="btn btn-primary">Khởi tạo Sa bàn</button>
            </div>
          </form>
        </div>
      </div>
    `;
  }

  async function load() {
    try {
      const res = await dioramasApi.list();
      if (disposed) return;
      dioramas = res.data || [];
    } catch (err) {
      if (!disposed) showToast(err.message || "Không tải được danh sách sa bàn.", "error");
    } finally {
      if (!disposed) {
        loading = false;
        renderListBody();
      }
    }
  }

  function scheduleReload() {
    if (reloadTimer) return;
    reloadTimer = setTimeout(() => {
      reloadTimer = null;
      if (!disposed) load();
    }, 500);
  }

  const onClick = async (e) => {
    const btn = e.target.closest("[data-action]");
    if (!btn) return;
    const action = btn.dataset.action;

    if (action === "open-blank-modal") {
      modalMode = "blank";
      renderModal();
    } else if (action === "open-template-modal") {
      modalMode = "template";
      renderModal();
    } else if (action === "close-modal") {
      modalMode = null;
      renderModal();
    } else if (action === "delete") {
      const id = btn.dataset.id;
      const name = btn.dataset.name;
      if (!window.confirm(`Bạn có chắc muốn xoá sa bàn "${name}"?`)) return;
      try {
        await dioramasApi.delete(id);
        showToast(`Đã xoá sa bàn "${name}".`, "success");
        await load();
      } catch (err) {
        showToast(err.message || "Không thể xoá sa bàn.", "error");
      }
    }
  };

  const onSubmit = async (e) => {
    e.preventDefault();
    const form = e.target;
    const fd = new FormData(form);

    try {
      if (form.dataset.form === "create-blank") {
        const created = await dioramasApi.create({
          name: fd.get("name"),
          description: fd.get("description") || null,
          lcdGreeting: fd.get("lcdGreeting") || "Tram Quan Trac"
        });
        modalMode = null;
        renderModal();
        showToast("Đã tạo sa bàn mới.", "success");
        navigate(`/dioramas/${created.id}`);
      } else if (form.dataset.form === "create-template") {
        const created = await dioramasApi.fromTemplate({
          templateSlug: SCENARIO_11_SLUG,
          name: fd.get("name"),
          mode: fd.get("mode"),
          virtual: fd.get("virtual") === "true"
        });
        modalMode = null;
        renderModal();
        showToast("Đã dựng sa bàn từ Kịch bản #11.", "success");
        navigate(`/dioramas/${created.diorama.id}/view`);
      }
    } catch (err) {
      showToast(err.message || "Thao tác thất bại.", "error");
    }
  };

  renderShell();
  renderListBody();
  container.addEventListener("click", onClick);
  container.addEventListener("submit", onSubmit);

  const unsub1 = sseClient.on("diorama.updated", scheduleReload);
  const unsub2 = sseClient.on("device.updated", scheduleReload);

  load();

  return () => {
    disposed = true;
    if (reloadTimer) clearTimeout(reloadTimer);
    container.removeEventListener("click", onClick);
    container.removeEventListener("submit", onSubmit);
    unsub1();
    unsub2();
  };
}
