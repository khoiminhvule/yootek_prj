import { dioramasApi, escapeHtml, showToast, sseClient } from "../api/client.js";
import { SCENARIO_11_SLUG } from "../data/scenario11.js";
import { icon } from "../icons.js";
import { formatStudentStationDesc } from "./deviceUiHelper.js";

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
            <h1 class="page-title">Trạm Quan Trắc Môi Trường</h1>
            <p class="page-subtitle">Khám phá mô hình 3D trực tiếp, thực hành lập trình cảm biến và tìm hiểu kiến thức STEM cho học sinh THCS.</p>
          </div>
          <details class="action-menu">
            <summary class="btn" style="min-height:40px">
              ${icon("settings", { size: 16 })}
              <span>Quản lý trạm</span>
              ${icon("chevron-down", { size: 14 })}
            </summary>
            <div class="action-menu-panel">
              <button type="button" class="action-menu-item" data-action="open-template-modal" style="min-height:40px">
                ${icon("rocket", { size: 16 })}
                <span>Dựng trạm từ mẫu</span>
              </button>
              <button type="button" class="action-menu-item" data-action="open-blank-modal" style="min-height:40px">
                ${icon("plus", { size: 16 })}
                <span>Tạo trạm trống</span>
              </button>
            </div>
          </details>
        </div>

        <nav class="journey-strip" aria-label="Lộ trình thực hành STEM 5 bước">
          <span class="journey-step">${icon("eye", { size: 15 })}<span>1. Khám phá</span></span>
          <span class="journey-sep" aria-hidden="true">${icon("chevron-right", { size: 14 })}</span>
          <span class="journey-step">${icon("plug", { size: 15 })}<span>2. Lắp ráp</span></span>
          <span class="journey-sep" aria-hidden="true">${icon("chevron-right", { size: 14 })}</span>
          <span class="journey-step">${icon("code", { size: 15 })}<span>3. Lập trình</span></span>
          <span class="journey-sep" aria-hidden="true">${icon("chevron-right", { size: 14 })}</span>
          <span class="journey-step">${icon("activity", { size: 15 })}<span>4. Thử nghiệm</span></span>
          <span class="journey-sep" aria-hidden="true">${icon("chevron-right", { size: 14 })}</span>
          <span class="journey-step">${icon("award", { size: 15 })}<span>5. Đánh giá</span></span>
        </nav>

        <section aria-label="Bắt đầu nhanh" id="dioramas-hero-hub" style="margin-bottom:1.5rem"></section>

        <section aria-label="Trạm quan trắc đang hoạt động">
          <h2 class="card-title" style="font-size:1.08rem;margin:0 0 0.75rem;color:var(--text)">Trạm quan trắc đang hoạt động</h2>
          <div id="dioramas-list-body"></div>
        </section>
      </div>
      <div id="dioramas-modal-root"></div>
    `;
  }

  function renderHeroHub() {
    const hub = document.getElementById("dioramas-hero-hub");
    if (!hub) return;
    const primaryDio = dioramas[0];
    const viewHref = primaryDio ? `/dioramas/${encodeURIComponent(primaryDio.id)}/view` : "#dioramas-list-body";
    const simHref = `/simulation${primaryDio ? `?dioramaId=${encodeURIComponent(primaryDio.id)}` : ""}`;

    hub.innerHTML = `
      <div class="hero-actions-grid">
        <div class="card hero-action-card" style="display:flex;flex-direction:column;justify-content:space-between;gap:1rem">
          <div style="display:flex;flex-direction:column;gap:0.65rem">
            <div class="hero-icon-box" aria-hidden="true">${icon("eye", { size: 24 })}</div>
            <h2 class="card-title" style="font-size:1.12rem;margin:0">Quan sát Trạm 3D</h2>
            <p style="font-size:0.94rem;color:var(--text-muted);margin:0;line-height:1.55">
              Xem mô hình 3D trực tiếp, theo dõi AQI, bụi mịn PM2.5 và thử thay đổi môi trường.
            </p>
          </div>
          <div>
            <a class="btn btn-primary" href="${viewHref}" ${primaryDio ? "data-link" : ""} style="min-height:42px">
              ${icon("eye", { size: 18 })}
              <span>Mở Trạm 3D</span>
            </a>
          </div>
        </div>

        <div class="card hero-action-card" style="display:flex;flex-direction:column;justify-content:space-between;gap:1rem">
          <div style="display:flex;flex-direction:column;gap:0.65rem">
            <div class="hero-icon-box success" aria-hidden="true">${icon("flask", { size: 24 })}</div>
            <h2 class="card-title" style="font-size:1.12rem;margin:0">Thực hành &amp; Lập trình</h2>
            <p style="font-size:0.94rem;color:var(--text-muted);margin:0;line-height:1.55">
              Lắp ghép khối lệnh, cài đặt ngưỡng cảnh báo và chấm điểm 4 nhiệm vụ thực hành.
            </p>
          </div>
          <div>
            <a class="btn btn-success" href="${simHref}" data-link style="min-height:42px">
              ${icon("flask", { size: 18 })}
              <span>Thực hành ngay</span>
            </a>
          </div>
        </div>

        <div class="card hero-action-card" style="display:flex;flex-direction:column;justify-content:space-between;gap:1rem">
          <div style="display:flex;flex-direction:column;gap:0.65rem">
            <div class="hero-icon-box warning" aria-hidden="true">${icon("book", { size: 24 })}</div>
            <h2 class="card-title" style="font-size:1.12rem;margin:0">Kiến thức STEM</h2>
            <p style="font-size:0.94rem;color:var(--text-muted);margin:0;line-height:1.55">
              Tìm hiểu công dụng của từng cảm biến và thiết bị hỗ trợ thông gió, cảnh báo trong trạm quan trắc.
            </p>
          </div>
          <div>
            <a class="btn" href="/learning-topics" data-link style="min-height:42px">
              ${icon("book", { size: 18 })}
              <span>Khám phá kiến thức</span>
            </a>
          </div>
        </div>
      </div>
    `;
  }

  function renderListBody() {
    const body = document.getElementById("dioramas-list-body");
    if (!body) return;
    body.innerHTML = loading
      ? `<div class="card" style="font-size:0.95rem;color:var(--text-muted)">Đang tải dữ liệu trạm quan trắc...</div>`
      : dioramas.length === 0
        ? `<div class="card" style="font-size:0.95rem;color:var(--text-muted)">
             Chưa có trạm quan trắc nào. Hãy mở <strong>Quản lý trạm</strong> ở góc phải để khởi tạo trạm mẫu.
           </div>`
        : `<div class="grid-cards">
            ${dioramas
              .map(
                (d) => `
              <div class="card" data-diorama-id="${escapeHtml(d.id)}" style="display:flex;flex-direction:column;justify-content:space-between;gap:0.9rem">
                <div>
                  <div class="card-header" style="margin-bottom:0.5rem">
                    <div>
                      <h3 class="card-title" style="font-size:1.05rem">${escapeHtml(d.name)}</h3>
                      <div class="row-wrap" style="margin-top:0.45rem">
                        <span class="badge ${d.sceneType === "glb" ? "badge-waiting" : "badge-on"}">
                          ${
                            d.sceneType === "glb"
                              ? `${icon("layers", { size: 14 })}<span>Mô hình .GLB</span>`
                              : `${icon("circle-dot", { size: 14 })}<span>Mô hình 3D trực tiếp</span>`
                          }
                        </span>
                        <span class="badge">
                          ${icon("plug", { size: 14 })}
                          <span>${d.deviceCount} Thiết bị</span>
                        </span>
                        <span class="badge ${d.onCount > 0 ? "badge-on" : "badge-off"}">
                          ${icon("zap", { size: 14 })}
                          <span>${d.onCount} Đang bật</span>
                        </span>
                      </div>
                    </div>
                  </div>
                  <p style="font-size:0.9rem;color:var(--text-muted);margin:0;line-height:1.5">
                    ${escapeHtml(formatStudentStationDesc(d.description))}
                  </p>
                </div>
                <div class="row-wrap" style="justify-content:space-between;border-top:1px solid var(--border);padding-top:0.8rem">
                  <div class="row-wrap">
                    <a class="btn btn-primary btn-sm" href="/dioramas/${encodeURIComponent(d.id)}/view" data-link style="min-height:40px">
                      ${icon("eye", { size: 15 })}
                      <span>Mở Trạm 3D</span>
                    </a>
                    <a class="btn btn-success btn-sm" href="/simulation?dioramaId=${encodeURIComponent(d.id)}" data-link style="min-height:40px">
                      ${icon("flask", { size: 15 })}
                      <span>Lập trình</span>
                    </a>
                  </div>
                  <details class="action-menu">
                    <summary class="btn btn-sm" style="min-height:40px">
                      ${icon("settings", { size: 15 })}
                      <span>Cài đặt</span>
                      ${icon("chevron-down", { size: 14 })}
                    </summary>
                    <div class="action-menu-panel">
                      <a class="action-menu-item" href="/dioramas/${encodeURIComponent(d.id)}" data-link style="min-height:40px">
                        ${icon("monitor", { size: 15 })}
                        <span>Cài đặt trạm &amp; LCD</span>
                      </a>
                      <a class="action-menu-item" href="/dioramas/${encodeURIComponent(d.id)}/model" data-link style="min-height:40px">
                        ${icon("layers", { size: 15 })}
                        <span>Đổi mô hình 3D (.GLB)</span>
                      </a>
                      <div class="action-menu-divider"></div>
                      <button type="button" class="action-menu-item danger" data-action="delete" data-id="${escapeHtml(d.id)}" data-name="${escapeHtml(d.name)}" style="min-height:40px">
                        ${icon("trash", { size: 15 })}
                        <span>Xoá trạm</span>
                      </button>
                    </div>
                  </details>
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
              <button type="button" class="btn btn-sm" data-action="close-modal" aria-label="Đóng hộp thoại" style="min-height:40px;min-width:40px">
                ${icon("x", { size: 16 })}
              </button>
            </div>
            <form class="form-grid" data-form="create-blank">
              <div class="field">
                <label style="font-size:0.94rem">Tên sa bàn *</label>
                <input class="input" name="name" required placeholder="VD: Trạm quan trắc Lớp 8A" style="min-height:40px" />
              </div>
              <div class="field">
                <label style="font-size:0.94rem">Mô tả</label>
                <input class="input" name="description" placeholder="Mô tả ngắn gọn..." style="min-height:40px" />
              </div>
              <div class="field">
                <label style="font-size:0.94rem">Lời chào LCD 1602 (tối đa 16 ký tự)</label>
                <input class="input mono" name="lcdGreeting" maxlength="32" value="Tram Quan Trac" style="min-height:40px" />
              </div>
              <div class="row-wrap" style="justify-content:flex-end;margin-top:0.4rem">
                <button type="button" class="btn" data-action="close-modal" style="min-height:40px">Huỷ</button>
                <button type="submit" class="btn btn-primary" style="min-height:40px">Tạo sa bàn</button>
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
            <button type="button" class="btn btn-sm" data-action="close-modal" aria-label="Đóng hộp thoại" style="min-height:40px;min-width:40px">
              ${icon("x", { size: 16 })}
            </button>
          </div>
          <form class="form-grid" data-form="create-template">
            <div class="field">
              <label style="font-size:0.94rem">Tên sa bàn mới</label>
              <input class="input" name="name" value="Trạm quan trắc môi trường (Mới)" required style="min-height:40px" />
            </div>
            <div class="field">
              <label style="font-size:0.94rem">Chế độ đấu dây port</label>
              <select class="select" name="mode" style="min-height:40px">
                <option value="prewired">Đấu nối sẵn (AI1..AI3, DI1, DO1..DO3, I2C 0x27)</option>
                <option value="blank">Chưa đấu port (Học sinh tự gán chân)</option>
              </select>
            </div>
            <div class="field">
              <label style="font-size:0.94rem">Gateway ảo (Virtual ESP32)</label>
              <select class="select" name="virtual" style="min-height:40px">
                <option value="true">Bật Virtual ESP32 qua MQTT Broker</option>
                <option value="false">Chờ kết nối ESP32 thật</option>
              </select>
            </div>
            <div class="row-wrap" style="justify-content:flex-end;margin-top:0.4rem">
              <button type="button" class="btn" data-action="close-modal" style="min-height:40px">Huỷ</button>
              <button type="submit" class="btn btn-primary" style="min-height:40px">Khởi tạo Sa bàn</button>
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
        renderHeroHub();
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
  renderHeroHub();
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
