import {
  catalogApi,
  dioramasApi,
  escapeHtml,
  showToast
} from "../api/client.js";
import { SCENARIO_11_SLUG } from "../data/scenario11.js";

export function renderTemplatesView(container, { navigate }) {
  let templates = [];
  let selectedTemplate = null;
  let loading = true;
  let creating = false;

  async function load() {
    try {
      const listRes = await catalogApi.listTemplates();
      templates = listRes.data || [];
      const firstSlug = templates[0]?.slug || SCENARIO_11_SLUG;
      selectedTemplate = await catalogApi.getTemplate(firstSlug);
    } catch (err) {
      showToast(err.message || "Không tải được danh sách sa bàn mẫu.", "error");
    } finally {
      loading = false;
      render();
    }
  }

  function render() {
    container.innerHTML = `
      <div class="page-container">
        <div class="page-header">
          <div>
            <h1 class="page-title">Sa bàn mẫu STEM — Danh sách thiết bị</h1>
            <p class="page-subtitle">Chuẩn hoá theo Chương trình GDPT 2018 — Kịch bản #11 (THCS: KHTN 6–9; Giáo dục địa phương).</p>
          </div>
        </div>

        ${
          loading
            ? `<div class="card">Đang tải sa bàn mẫu...</div>`
            : !selectedTemplate
              ? `<div class="alert alert-warn">Chưa có sa bàn mẫu trong cơ sở dữ liệu.</div>`
              : `<div class="card">
                  <div class="card-header">
                    <div>
                      <div class="row-wrap" style="margin-bottom:0.3rem">
                        <span class="badge badge-on">THCS (${escapeHtml(selectedTemplate.level)})</span>
                        <span class="badge">${escapeHtml(selectedTemplate.subject)}</span>
                        <span class="badge mono">${escapeHtml(selectedTemplate.boardMode)}</span>
                      </div>
                      <h2 class="page-title" style="font-size:1.25rem">${escapeHtml(selectedTemplate.name)}</h2>
                    </div>
                    <div class="row-wrap">
                      <button class="btn btn-primary" data-action="instantiate" data-mode="blank" data-testid="build-blank-kit-btn" ${creating ? "disabled" : ""}>
                        ${creating ? "Đang dựng..." : "🔧 Dựng sa bàn trống tự động"}
                      </button>
                    </div>
                  </div>

                  <p style="font-size:0.88rem;color:var(--text-muted);margin:0 0 1rem">
                    ${escapeHtml(selectedTemplate.notes || "Danh sách thiết bị của sa bàn mẫu — dựng tự động bộ sa bàn trống để học sinh tự gán cổng kết nối.")}
                  </p>

                  <h3 class="card-title" style="margin-bottom:0.5rem">Danh sách thiết bị của sa bàn mẫu</h3>
                  <div class="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>STT</th>
                          <th>Thiết bị / Cảm biến</th>
                          <th>Số lượng</th>
                          <th>Cổng kết nối</th>
                        </tr>
                      </thead>
                      <tbody>
                        ${(selectedTemplate.bom || [])
                          .map(
                            (item, i) => `
                          <tr>
                            <td>${i + 1}</td>
                            <td><strong>${escapeHtml(item.label)}</strong></td>
                            <td>${item.qty ?? 1}</td>
                            <td><span class="port-badge">${escapeHtml(item.signal || "")}</span></td>
                          </tr>`
                          )
                          .join("")}
                      </tbody>
                    </table>
                  </div>
                </div>`
        }
      </div>
    `;
  }

  const onClick = async (e) => {
    const btn = e.target.closest("[data-action='instantiate']");
    if (!btn || !selectedTemplate || creating) return;
    creating = true;
    render();
    try {
      const created = await dioramasApi.fromTemplate({
        templateSlug: selectedTemplate.slug,
        name: `${selectedTemplate.name} (Bộ trống tự động)`,
        mode: "blank",
        virtual: true
      });
      showToast("Đã khởi tạo bộ sa bàn trống tự động từ mẫu #11.", "success");
      navigate(`/dioramas/${created.diorama.id}/view`);
    } catch (err) {
      showToast(err.message || "Không dựng được sa bàn trống từ mẫu.", "error");
    } finally {
      creating = false;
      render();
    }
  };

  container.addEventListener("click", onClick);
  load();

  return () => {
    container.removeEventListener("click", onClick);
  };
}

export function renderLearningTopicsView(container) {
  let topics = [];
  let loading = true;

  async function load() {
    try {
      const res = await catalogApi.listTopics();
      topics = res.data || [];
    } catch (err) {
      showToast(err.message || "Không tải được thư viện kiến thức.", "error");
    } finally {
      loading = false;
      render();
    }
  }

  function render() {
    container.innerHTML = `
      <div class="page-container">
        <div class="page-header">
          <div>
            <h1 class="page-title">Thư viện Kiến thức STEM (Kịch bản #11)</h1>
            <p class="page-subtitle">Tìm hiểu công dụng và cách nhận biết các thiết bị trong Trạm quan trắc môi trường — viết ngắn gọn, dễ hiểu cho học sinh THCS.</p>
          </div>
        </div>

        ${
          loading
            ? `<div class="card">Đang tải bài học STEM...</div>`
            : `<div class="grid-cards">
                ${topics
                  .map(
                    (t) => `
                  <div class="card">
                    <div class="card-header">
                      <h2 class="card-title">${escapeHtml(t.title)}</h2>
                      ${t.deviceType ? `<span class="port-badge">${escapeHtml(t.deviceType)}</span>` : `<span class="badge badge-on">Bộ điều khiển</span>`}
                    </div>
                    <p style="font-size:0.88rem;color:var(--text);margin:0 0 0.75rem">${escapeHtml(t.summary || "")}</p>
                    ${
                      t.structure
                        ? `<div style="font-size:0.84rem;margin-bottom:0.65rem">
                            <strong>Cấu tạo &amp; Vị trí trên sa bàn:</strong>
                            <div style="white-space:pre-line;color:var(--text-muted);margin-top:0.2rem">${escapeHtml(t.structure.replace(/##\s*/g, ""))}</div>
                          </div>`
                        : ""
                    }
                    ${
                      t.principle
                        ? `<div class="alert alert-info" style="font-size:0.83rem;margin-bottom:0.65rem">
                            <strong>💡 Hiểu nhanh &amp; Vai trò trong trạm:</strong><br />
                            ${escapeHtml(t.principle)}
                          </div>`
                        : ""
                    }
                    ${
                      (t.components || []).length > 0
                        ? `<div style="font-size:0.82rem">
                            <strong>Các bộ phận dễ nhận biết:</strong>
                            <ul style="margin:0.3rem 0 0;padding-left:1.15rem">
                              ${t.components
                                .map((c) => `<li><strong>${escapeHtml(c.name)}:</strong> ${escapeHtml(c.description || "")}</li>`)
                                .join("")}
                            </ul>
                          </div>`
                        : ""
                    }
                  </div>`
                  )
                  .join("")}
              </div>`
        }
      </div>
    `;
  }

  load();
  return () => {};
}
