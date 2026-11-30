import { escapeHtml } from "../api/client.js";
import { DEFAULT_STARTER_BLOCKS, blocksToPython } from "../data/scenario11.js";
import { icon } from "../icons.js";

/**
 * Interactive visual Blockly-style block editor synchronized with Scenario #11 Python code.
 */
export function mountBlocklyEditor(container, { state, onChange, onGotoConfig }) {
  function getCfg() {
    return state.blocks || { ...DEFAULT_STARTER_BLOCKS };
  }

  function render() {
    const b = getCfg();
    container.innerHTML = `
      <div style="display:flex;flex-direction:column;gap:0.55rem">
        <div class="row-wrap" style="justify-content:space-between;gap:0.45rem">
          <span style="font-size:0.8rem;color:var(--text-muted)">
            Chỉnh vòng lặp và thiết bị trực tiếp trên khối — mã Python tự động cập nhật.
          </span>
          <button type="button" class="btn btn-sm" data-block-action="goto-config">
            ${icon("sliders", { size: 15 })}
            <span>Chỉnh ngưỡng ở tab Ngưỡng →</span>
          </button>
        </div>

        <div class="logic-flow-bar" style="font-size:0.78rem;color:var(--text);background:var(--surface-alt);border:1px solid var(--border);border-radius:var(--radius-sm);padding:0.42rem 0.65rem;font-weight:600">
          Luồng hoạt động: Đọc cảm biến → Hiển thị LCD → Kiểm tra điều kiện → Điều khiển quạt, đèn, còi → Cập nhật liên tục
        </div>

        <div class="block-card block-loop">
          <div class="row-wrap" style="gap:0.4rem">
            <span style="display:inline-flex;align-items:center;gap:0.35rem;font-weight:700">
              ${icon("refresh", { size: 16 })}
              <span>Lặp trong</span>
            </span>
            <input
              class="block-inline-input"
              type="number"
              min="10"
              max="180"
              step="5"
              data-block-field="durationS"
              aria-label="Thời gian lặp (giây)"
              value="${b.durationS}"
            />
            <strong>giây · mỗi bước</strong>
            <input
              class="block-inline-input"
              type="number"
              min="0.1"
              max="2"
              step="0.1"
              data-block-field="stepS"
              aria-label="Bước lặp (giây)"
              value="${b.stepS}"
            />
            <strong>s</strong>
          </div>
        </div>

        <div class="block-card block-sensor" style="margin-left:0.9rem">
          <div style="display:flex;align-items:center;gap:0.4rem;flex-wrap:wrap">
            ${icon("radio", { size: 16 })}
            <strong>Đọc cảm biến:</strong>
            <span>Bụi mịn PM2.5 · Khí CO₂ · Nhiệt độ &amp; Độ ẩm · Nút bấm LCD</span>
          </div>
        </div>

        <div class="block-card block-logic" style="margin-left:0.9rem">
          <div class="row-wrap" style="margin-bottom:0.45rem;gap:0.35rem">
            <span style="display:inline-flex;align-items:center;gap:0.35rem;font-weight:700">
              ${icon("alert-triangle", { size: 16 })}
              <span>Nếu không khí Cảnh báo:</span>
            </span>
            <span>PM2.5 &gt; <span class="block-var-pill" data-threshold-pill="pmWarn">${escapeHtml(b.pmWarn)} µg/m³</span></span>
            <span>hoặc CO₂ &gt; <span class="block-var-pill" data-threshold-pill="co2Warn">${escapeHtml(b.co2Warn)} ppm</span></span>
            <span>hoặc Nhiệt độ &gt; <span class="block-var-pill" data-threshold-pill="tempWarn">${escapeHtml(b.tempWarn)} °C</span></span>
          </div>
          <div class="row-wrap" style="padding-left:0.65rem;gap:0.85rem">
            <label style="display:inline-flex;align-items:center;gap:0.4rem;min-height:40px;cursor:pointer;font-weight:600">
              <input type="checkbox" data-block-bool="enableFanOnWarn" ${b.enableFanOnWarn ? "checked" : ""} />
              <span>Bật Quạt thông gió</span>
            </label>
            <label style="display:inline-flex;align-items:center;gap:0.4rem;min-height:40px;cursor:pointer;font-weight:600">
              <input type="checkbox" data-block-bool="enableLedOnWarn" ${b.enableLedOnWarn ? "checked" : ""} />
              <span>Bật Đèn cảnh báo AQI</span>
            </label>
          </div>
        </div>

        <div class="block-card block-actuator-danger" style="margin-left:0.9rem">
          <div class="row-wrap" style="margin-bottom:0.45rem;gap:0.35rem">
            <span style="display:inline-flex;align-items:center;gap:0.35rem;font-weight:700">
              ${icon("alert-octagon", { size: 16 })}
              <span>Nếu ô nhiễm Nguy hại:</span>
            </span>
            <span>PM2.5 &gt; <span class="block-var-pill" data-threshold-pill="pmDanger">${escapeHtml(b.pmDanger)} µg/m³</span></span>
            <span>hoặc CO₂ &gt; <span class="block-var-pill" data-threshold-pill="co2Danger">${escapeHtml(b.co2Danger)} ppm</span></span>
          </div>
          <div class="row-wrap" style="padding-left:0.65rem;gap:0.85rem">
            <label style="display:inline-flex;align-items:center;gap:0.4rem;min-height:40px;cursor:pointer;font-weight:600">
              <input type="checkbox" data-block-bool="enableBuzzerOnDanger" ${b.enableBuzzerOnDanger ? "checked" : ""} />
              <span>Bật Còi báo động</span>
            </label>
          </div>
        </div>

        <div class="block-card block-lcd" style="margin-left:0.9rem">
          <div class="row-wrap" style="justify-content:space-between;gap:0.5rem">
            <span style="display:inline-flex;align-items:center;gap:0.35rem;flex-wrap:wrap">
              ${icon("monitor", { size: 16 })}
              <strong>Hiển thị màn hình LCD:</strong>
              <span>"${escapeHtml(state.lcdGreeting)}" + PM2.5 &amp; CO₂</span>
            </span>
            <label style="display:inline-flex;align-items:center;gap:0.4rem;min-height:40px;cursor:pointer;font-weight:600">
              <input type="checkbox" data-block-bool="lcdShowGreeting" ${b.lcdShowGreeting ? "checked" : ""} />
              <span>Hiện lời chào dòng 1</span>
            </label>
          </div>
        </div>
      </div>
    `;
  }

  function syncPython() {
    const py = blocksToPython(state.blocks, {
      lcdGreeting: state.lcdGreeting,
      thresholds: {
        pmWarn: state.blocks.pmWarn,
        co2Warn: state.blocks.co2Warn,
        tempWarn: state.blocks.tempWarn,
        pmDanger: state.blocks.pmDanger,
        co2Danger: state.blocks.co2Danger
      }
    });
    onChange(state.blocks, py);
  }

  const onInput = (e) => {
    const field = e.target?.dataset?.blockField;
    if (field) {
      const val = Number(e.target.value);
      if (!Number.isFinite(val)) return;
      state.blocks = { ...getCfg(), [field]: val };
      syncPython();
    }
  };

  const onChangeEvt = (e) => {
    const boolKey = e.target?.dataset?.blockBool;
    if (boolKey) {
      state.blocks = { ...getCfg(), [boolKey]: Boolean(e.target.checked) };
      syncPython();
    }
  };

  const onClick = (e) => {
    const gotoBtn = e.target.closest("[data-block-action='goto-config']");
    if (gotoBtn) {
      onGotoConfig?.();
      return;
    }

    const resetBtn = e.target.closest("[data-block-action='reset']");
    if (!resetBtn) return;
    state.blocks = { ...DEFAULT_STARTER_BLOCKS };
    render();
    syncPython();
  };

  container.addEventListener("input", onInput);
  container.addEventListener("change", onChangeEvt);
  container.addEventListener("click", onClick);
  render();

  return () => {
    container.removeEventListener("input", onInput);
    container.removeEventListener("change", onChangeEvt);
    container.removeEventListener("click", onClick);
  };
}
