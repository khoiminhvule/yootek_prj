import {
  catalogApi,
  dioramasApi,
  escapeHtml,
  showToast
} from "../api/client.js";
import { SCENARIO_11_SLUG } from "../data/scenario11.js";
import {
  KHTN_SCIENCE_TOPICS,
  STEM_QUIZ_QUESTIONS
} from "../data/stemScienceContent.js";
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

function renderScienceVisual(topic) {
  if (topic.visualKind === "aqi-scale") {
    return `
      <div class="science-aqi-list">
        ${topic.visualItems
          .map(
            (item) => `
          <div class="science-aqi-row tone-${escapeHtml(item.tone)}">
            <span class="science-aqi-pill mono">${escapeHtml(item.range)}</span>
            <strong>${escapeHtml(item.label)}</strong>
            <span class="science-aqi-note">${escapeHtml(item.note)}</span>
          </div>`
          )
          .join("")}
      </div>
    `;
  }

  if (topic.visualKind === "hysteresis-band") {
    return `
      <div class="science-step-list">
        ${topic.visualItems
          .map(
            (item) => `
          <div class="science-step-row tone-${escapeHtml(item.tone)}">
            <span class="science-step-dot" aria-hidden="true"></span>
            <div style="min-width:0;flex:1">
              <div style="font-weight:700;font-size:0.86rem">${escapeHtml(item.label)}</div>
              <div class="mono" style="font-size:0.8rem;color:var(--text-muted)">${escapeHtml(item.value)}</div>
            </div>
          </div>`
          )
          .join("")}
      </div>
    `;
  }

  return `
    <div class="science-bar-list">
      ${topic.visualItems
        .map(
          (item) => `
        <div class="science-bar-item">
          <div class="science-bar-head">
            <span>${escapeHtml(item.label)}</span>
            <strong class="mono">${escapeHtml(item.value)}</strong>
          </div>
          <div class="science-bar-track">
            <div class="science-bar-fill tone-${escapeHtml(item.tone)}" style="width:${Number(item.pct) || 10}%"></div>
          </div>
        </div>`
        )
        .join("")}
    </div>
  `;
}

export function renderLearningTopicsView(container) {
  let explorerHref = "/dioramas";
  const expandedIds = new Set();
  const quizAnswers = new Map(); // questionId -> selectedIndex

  dioramasApi
    .list()
    .then((dioRes) => {
      const list = dioRes?.data || [];
      const firstDio = list.find((d) => d.slug === "tram-quan-trac-thcs-demo") || list[0];
      if (firstDio?.id) {
        explorerHref = `/dioramas/${encodeURIComponent(firstDio.id)}/view`;
        const btn = container.querySelector('[data-testid="goto-explorer-btn"]');
        if (btn) btn.setAttribute("href", explorerHref);
      }
    })
    .catch(() => {});

  function render({ focusSelector = null } = {}) {
    const answeredCount = quizAnswers.size;
    let correctCount = 0;
    for (const q of STEM_QUIZ_QUESTIONS) {
      if (quizAnswers.get(q.id) === q.correctIndex) correctCount++;
    }

    container.innerHTML = `
      <div class="page-container">
        <div class="page-header">
          <div>
            <h1 class="page-title">Kiến thức Khoa học Tự nhiên</h1>
            <p class="page-subtitle">Vì sao không khí trong lớp học lúc dễ chịu, lúc ngột ngạt? Cùng tìm hiểu bụi mịn, khí CO₂ và chỉ số AQI, rồi tự kiểm tra nhanh nhé!</p>
          </div>
          <a
            class="btn btn-primary btn-sm"
            href="${explorerHref}"
            data-link
            data-testid="goto-explorer-btn"
            style="min-height:40px"
          >
            ${icon("compass", { size: 16 })}
            <span>Khám phá Trạm 3D</span>
            ${icon("arrow-right", { size: 15 })}
          </a>
        </div>

        <!-- SECTION 1: KHTN Science Concepts -->
        <section class="science-section" aria-labelledby="science-concepts-heading">
          <div class="science-section-head">
            <h2 id="science-concepts-heading" class="science-section-title">
              ${icon("book", { size: 18 })}
              <span>Chủ đề Khoa học Tự nhiên</span>
            </h2>
          </div>
          <div class="grid-cards topic-cards-grid">
            ${KHTN_SCIENCE_TOPICS.map((t) => {
              const isExpanded = expandedIds.has(t.id);
              return `
                <article class="card topic-card ${isExpanded ? "is-expanded" : ""}" data-topic-card="${escapeHtml(t.id)}">
                  <div class="topic-card-main">
                    <div class="topic-card-head">
                      <div class="topic-icon-box accent-${escapeHtml(t.accent)}" aria-hidden="true">${icon(t.icon, { size: 22 })}</div>
                      <div style="min-width:0;flex:1">
                        <h3 class="card-title" style="font-size:1.06rem;margin:0;line-height:1.35">${escapeHtml(t.title)}</h3>
                        <div style="font-size:0.85rem;color:var(--text-light);margin-top:0.2rem">${escapeHtml(t.subtitle)}</div>
                      </div>
                    </div>
                    <p style="font-size:0.94rem;color:var(--text);margin:0;line-height:1.6">
                      ${escapeHtml(t.summary)}
                    </p>
                  </div>

                  <div class="row-wrap" style="justify-content:flex-start;margin-top:0.2rem">
                    <button
                      type="button"
                      class="btn btn-sm"
                      data-action="toggle-topic"
                      data-topic-id="${escapeHtml(t.id)}"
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
                             ${
                               t.extraNote
                                 ? `<p class="science-extra-note">${escapeHtml(t.extraNote)}</p>`
                                 : ""
                             }
                             <div class="topic-subcard">
                               ${
                                 t.visualTitle
                                   ? `<div class="science-visual-title">${escapeHtml(t.visualTitle)}</div>`
                                   : ""
                               }
                               ${renderScienceVisual(t)}
                             </div>
                             <div class="topic-subcard topic-keypoints-card">
                               <ul style="margin:0;padding-left:1.1rem;font-size:0.88rem;color:var(--text);line-height:1.55;display:flex;flex-direction:column;gap:0.4rem">
                                 ${t.keyPoints
                                   .map((kp) => `<li><strong>${escapeHtml(kp.label)}</strong> ${escapeHtml(kp.text)}</li>`)
                                   .join("")}
                               </ul>
                             </div>
                           </div>
                         </div>`
                      : ""
                  }
                </article>`;
            }).join("")}
          </div>
        </section>

        <!-- SECTION 2: Interactive Prediction & Quick Quiz -->
        <section class="science-section" data-testid="stem-quiz-section" aria-labelledby="stem-quiz-heading">
          <div class="science-section-head">
            <div>
              <h2 id="stem-quiz-heading" class="science-section-title">
                ${icon("award", { size: 18 })}
                <span>Câu hỏi dự đoán và trắc nghiệm nhanh</span>
              </h2>
              <p class="science-section-sub">Chọn đáp án em dự đoán để xem giải thích khoa học ngay lập tức.</p>
            </div>
            <div class="row-wrap" style="gap:0.5rem">
              <span class="badge ${answeredCount === STEM_QUIZ_QUESTIONS.length && correctCount === STEM_QUIZ_QUESTIONS.length ? "badge-on" : "badge-off"}" data-testid="quiz-score-badge">
                ${correctCount}/${STEM_QUIZ_QUESTIONS.length} câu đúng
              </span>
              ${
                answeredCount > 0
                  ? `<button type="button" class="btn btn-sm" data-action="reset-quiz" data-testid="reset-quiz-btn">
                       ${icon("refresh", { size: 14 })} <span>Làm lại</span>
                     </button>`
                  : ""
              }
            </div>
          </div>

          <div class="quiz-cards-grid">
            ${STEM_QUIZ_QUESTIONS.map((q) => {
              const picked = quizAnswers.has(q.id) ? quizAnswers.get(q.id) : null;
              const isAnswered = picked !== null;
              const isCorrect = picked === q.correctIndex;

              return `
                <article class="card quiz-card" data-quiz-card="${escapeHtml(q.id)}">
                  <h3 class="quiz-question">${escapeHtml(q.question)}</h3>
                  <div class="quiz-options" role="group" aria-label="${escapeHtml(q.question)}">
                    ${q.options
                      .map((opt, idx) => {
                        const letter = String.fromCharCode(65 + idx);
                        let stateCls = "";
                        if (isAnswered) {
                          if (idx === q.correctIndex) stateCls = "is-correct";
                          else if (idx === picked) stateCls = "is-wrong";
                        }
                        return `
                          <button
                            type="button"
                            class="quiz-option-btn ${stateCls}"
                            data-action="answer-quiz"
                            data-quiz-id="${escapeHtml(q.id)}"
                            data-option-index="${idx}"
                            aria-pressed="${picked === idx ? "true" : "false"}"
                          >
                            <span class="quiz-opt-letter">${letter}</span>
                            <span class="quiz-opt-text">${escapeHtml(opt)}</span>
                          </button>`;
                      })
                      .join("")}
                  </div>
                  ${
                    isAnswered
                      ? `<div class="quiz-feedback ${isCorrect ? "is-correct" : "is-wrong"}" data-testid="quiz-feedback-${escapeHtml(q.id)}">
                           <strong>${isCorrect ? "✓ Chính xác!" : "✗ Chưa đúng — hãy xem gợi ý:"}</strong>
                           <span>${escapeHtml(q.explanation)}</span>
                         </div>`
                      : ""
                  }
                </article>`;
            }).join("")}
          </div>
        </section>

        <aside class="alert alert-info sim-disclaimer" aria-label="Lưu ý khoa học và mô phỏng" style="margin-top:var(--sp-4)">
          <div style="display:flex;align-items:flex-start;gap:0.6rem">
            <span style="flex-shrink:0;margin-top:0.15rem" aria-hidden="true">${icon("info", { size: 18 })}</span>
            <div>
              <strong style="display:block;margin-bottom:0.2rem">Lưu ý</strong>
              <span style="font-size:0.9rem;line-height:1.55">
                Các mốc 100 / 150 µg/m³ (PM2.5), 1.000 / 1.500 ppm (CO₂) và 32°C trong bài là mốc do chúng ta tự chọn để thực hành và quan sát trên mô phỏng. Đây không phải quy định chính thức về môi trường.
              </span>
            </div>
          </div>
        </aside>
      </div>
    `;

    if (focusSelector) {
      container.querySelector(focusSelector)?.focus();
    }
  }

  const onClick = (e) => {
    const toggleBtn = e.target.closest('[data-action="toggle-topic"]');
    if (toggleBtn) {
      const topicId = toggleBtn.dataset.topicId;
      if (!topicId) return;
      if (expandedIds.has(topicId)) {
        expandedIds.delete(topicId);
      } else {
        expandedIds.add(topicId);
      }
      render({ focusSelector: `[data-action="toggle-topic"][data-topic-id="${topicId}"]` });
      return;
    }

    const answerBtn = e.target.closest('[data-action="answer-quiz"]');
    if (answerBtn) {
      const qId = answerBtn.dataset.quizId;
      const optIdx = Number(answerBtn.dataset.optionIndex);
      if (!qId || !Number.isInteger(optIdx)) return;
      quizAnswers.set(qId, optIdx);
      render({ focusSelector: `[data-action="answer-quiz"][data-quiz-id="${qId}"][data-option-index="${optIdx}"]` });
      return;
    }

    const resetBtn = e.target.closest('[data-action="reset-quiz"]');
    if (resetBtn) {
      quizAnswers.clear();
      render();
    }
  };

  container.addEventListener("click", onClick);
  render();

  return () => {
    container.removeEventListener("click", onClick);
  };
}
