import {
  catalogApi,
  dioramasApi,
  escapeHtml,
  showToast
} from "../api/client.js";
import { SCENARIO_11_SLUG } from "../data/scenario11.js";
import { icon } from "../icons.js";

const TOPIC_ICON_MAP = {
  DUST_PM25: "wind",
  CO2_SENSOR: "cloud",
  TEMP_HUMIDITY: "thermometer",
  LCD_1602: "monitor",
  BUTTON: "circle-dot",
  FAN: "wind",
  LED: "alert-triangle",
  BUZZER: "volume-2",
  LIGHT: "zap",
  SCREEN: "monitor",
  PUMP: "droplets",
  MIST: "droplets"
};

const TOPIC_ROLE_SUBTITLE_MAP = {
  DUST_PM25: "Đo lượng bụi mịn trong không khí",
  CO2_SENSOR: "Theo dõi khí CO₂ trong phòng học",
  TEMP_HUMIDITY: "Đo nhiệt độ và độ ẩm môi trường",
  LCD_1602: "Hiển thị kết quả đo tại trạm",
  "topic-esp32-8di8do": "Mạch điều khiển trung tâm của trạm"
};

function renderTopicIcon(deviceType) {
  const name = deviceType ? TOPIC_ICON_MAP[deviceType] || "plug" : "cpu";
  return icon(name, { size: 22 });
}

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
            ? `<div class="card" style="font-size:0.95rem;color:var(--text-muted)">Đang tải sa bàn mẫu...</div>`
            : !selectedTemplate
              ? `<div class="alert alert-warn">Chưa có sa bàn mẫu trong cơ sở dữ liệu.</div>`
              : `<div class="card">
                  <div class="card-header">
                    <div>
                      <div class="row-wrap" style="margin-bottom:0.4rem">
                        <span class="badge badge-on">THCS (${escapeHtml(selectedTemplate.level)})</span>
                        <span class="badge">${escapeHtml(selectedTemplate.subject)}</span>
                        <span class="badge mono">${escapeHtml(selectedTemplate.boardMode)}</span>
                      </div>
                      <h2 class="page-title" style="font-size:1.25rem">${escapeHtml(selectedTemplate.name)}</h2>
                    </div>
                    <div class="row-wrap">
                      <button
                        type="button"
                        class="btn btn-primary"
                        data-action="instantiate"
                        data-mode="blank"
                        data-testid="build-blank-kit-btn"
                        ${creating ? "disabled" : ""}
                        style="min-height:40px"
                      >
                        ${icon("wrench", { size: 16 })}
                        <span>${creating ? "Đang dựng..." : "Dựng sa bàn trống tự động"}</span>
                      </button>
                    </div>
                  </div>

                  <p style="font-size:0.94rem;color:var(--text-muted);margin:0 0 1rem;line-height:1.55">
                    ${escapeHtml(selectedTemplate.notes || "Danh sách thiết bị của sa bàn mẫu — dựng tự động bộ sa bàn trống để học sinh tự gán cổng kết nối.")}
                  </p>

                  <h3 class="card-title" style="margin-bottom:0.6rem">Danh sách thiết bị của sa bàn mẫu</h3>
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
  const expandedIds = new Set();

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

  function render({ focusTopicId = null } = {}) {
    container.innerHTML = `
      <div class="page-container">
        <div class="page-header">
          <div>
            <h1 class="page-title">Kiến thức STEM về Trạm Quan Trắc</h1>
            <p class="page-subtitle">Tìm hiểu công dụng của từng cảm biến và thiết bị — viết ngắn gọn, gần gũi cho học sinh THCS.</p>
          </div>
        </div>

        ${
          loading
            ? `<div class="card" style="font-size:0.95rem;color:var(--text-muted)">Đang tải bài học STEM...</div>`
            : `<div class="grid-cards">
                ${topics
                  .map((t) => {
                    const topicId = String(t.id || t.slug || "");
                    const isExpanded = expandedIds.has(topicId);
                    const subtitle =
                      (t.deviceType && TOPIC_ROLE_SUBTITLE_MAP[t.deviceType]) ||
                      TOPIC_ROLE_SUBTITLE_MAP[t.slug] ||
                      "Thiết bị trong trạm quan trắc";

                    return `
                  <article class="card topic-card ${isExpanded ? "is-expanded" : ""}" data-topic-card="${escapeHtml(topicId)}">
                    <div class="topic-card-head">
                      <div class="topic-icon-box" aria-hidden="true">${renderTopicIcon(t.deviceType)}</div>
                      <div style="min-width:0;flex:1">
                        <h2 class="card-title" style="font-size:1.1rem;margin:0;line-height:1.35">${escapeHtml(t.title)}</h2>
                        <div style="font-size:0.88rem;color:var(--text-light);margin-top:0.2rem">${escapeHtml(subtitle)}</div>
                      </div>
                    </div>

                    <p style="font-size:0.96rem;color:var(--text);margin:0;line-height:1.6">
                      ${escapeHtml(t.summary || "")}
                    </p>

                    <div class="row-wrap" style="justify-content:flex-start;margin-top:auto">
                      <button
                        type="button"
                        class="btn btn-sm"
                        data-action="toggle-topic"
                        data-topic-id="${escapeHtml(topicId)}"
                        aria-expanded="${isExpanded ? "true" : "false"}"
                        style="min-height:40px"
                      >
                        ${icon(isExpanded ? "chevron-down" : "chevron-right", { size: 16 })}
                        <span>${isExpanded ? "Thu gọn" : "Xem chi tiết"}</span>
                      </button>
                    </div>

                    ${
                      isExpanded
                        ? `<div class="topic-details">
                             <div class="topic-subgrid">
                               <div class="topic-subcard">
                                 <h3 class="topic-subcard-title" style="display:flex;align-items:center;gap:0.4rem;margin:0 0 0.5rem;font-size:0.95rem;color:var(--text)">
                                   ${icon("layers", { size: 16 })}
                                   <span>Cấu tạo và kết nối</span>
                                 </h3>
                                 ${
                                   t.structure
                                     ? `<div style="white-space:pre-line;font-size:0.9rem;color:var(--text-muted);line-height:1.55;margin-bottom:${(t.components || []).length > 0 ? "0.65rem" : "0"}">${escapeHtml(t.structure.replace(/##\s*/g, ""))}</div>`
                                     : ""
                                 }
                                 ${
                                   (t.components || []).length > 0
                                     ? `<div style="border-top:1px solid var(--border);padding-top:0.55rem">
                                          <h4 style="margin:0 0 0.35rem;font-size:0.875rem;font-weight:700;color:var(--text);display:flex;align-items:center;gap:0.35rem">
                                            ${icon("eye", { size: 15 })}
                                            <span>Các bộ phận cần nhận biết</span>
                                          </h4>
                                          <ul style="margin:0;padding-left:1.15rem;font-size:0.9rem;color:var(--text);line-height:1.55">
                                            ${t.components
                                              .map((c) => `<li><strong>${escapeHtml(c.name)}:</strong> ${escapeHtml(c.description || "")}</li>`)
                                              .join("")}
                                          </ul>
                                        </div>`
                                     : ""
                                 }
                               </div>

                               <div class="topic-subcard-quick">
                                 <h3 class="topic-subcard-title" style="display:flex;align-items:center;gap:0.4rem;margin:0 0 0.5rem;font-size:0.95rem">
                                   ${icon("info", { size: 16 })}
                                   <span>Hãy tưởng tượng!</span>
                                 </h3>
                                 <p style="margin:0;font-size:0.9rem;line-height:1.58">
                                   ${escapeHtml(t.principle || t.summary || "")}
                                 </p>
                               </div>
                             </div>
                           </div>`
                        : ""
                    }
                  </article>`;
                  })
                  .join("")}
              </div>

              <aside class="alert alert-info sim-disclaimer" aria-label="Lưu ý khoa học và mô phỏng" style="margin-top:var(--sp-4)">
                <div style="display:flex;align-items:flex-start;gap:0.6rem">
                  <span style="flex-shrink:0;margin-top:0.15rem" aria-hidden="true">${icon("info", { size: 18 })}</span>
                  <div>
                    <strong style="display:block;margin-bottom:0.25rem">Lưu ý thực hành &amp; kiến thức khoa học</strong>
                    <ul style="margin:0;padding-left:1.15rem;line-height:1.55;font-size:0.9rem">
                      <li><strong>Khí CO₂ nguyên chất không màu, không mùi:</strong> chúng ta không thể nhìn thấy hay ngửi thấy khí CO₂; khi phòng kín đông người và thiếu thông gió, lượng CO₂ tăng lên có thể gây cảm giác mệt mỏi, buồn ngủ.</li>
                      <li><strong>Vai trò của quạt trên sa bàn:</strong> nếu không lắp lõi lọc bụi chuyên dụng, quạt chỉ hỗ trợ thông gió và luân chuyển không khí, không tự lọc sạch được bụi mịn PM2.5.</li>
                      <li><strong>Ngưỡng mô phỏng thực hành:</strong> các mức cài đặt PM2.5 (ví dụ 100 µg/m³), CO₂ (ví dụ 1.000 ppm) và nhiệt độ (ví dụ 32°C) trong bài là ngưỡng mô phỏng phục vụ thực hành lập trình.</li>
                    </ul>
                  </div>
                </div>
              </aside>`
        }
      </div>
    `;

    if (focusTopicId) {
      const targetBtn = Array.from(container.querySelectorAll('[data-action="toggle-topic"]')).find(
        (el) => el.dataset.topicId === focusTopicId
      );
      targetBtn?.focus();
    }
  }

  const onClick = (e) => {
    const btn = e.target.closest('[data-action="toggle-topic"]');
    if (!btn) return;
    const topicId = btn.dataset.topicId;
    if (!topicId) return;
    if (expandedIds.has(topicId)) {
      expandedIds.delete(topicId);
    } else {
      expandedIds.add(topicId);
    }
    render({ focusTopicId: topicId });
  };

  container.addEventListener("click", onClick);
  load();

  return () => {
    container.removeEventListener("click", onClick);
  };
}
