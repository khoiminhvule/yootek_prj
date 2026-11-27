import { escapeHtml } from "../api/client.js";
import { DEFAULT_STARTER_BLOCKS, blocksToPython } from "../data/scenario11.js";

/**
 * Interactive visual Blockly-style block editor synchronized with Scenario #11 Python code.
 */
export function mountBlocklyEditor(container, { state, onChange }) {
  function getCfg() {
    return state.blocks || { ...DEFAULT_STARTER_BLOCKS };
  }

  function render() {
    const b = getCfg();
    container.innerHTML = `
      <div style="display:flex;flex-direction:column;gap:0.55rem">
        <div class="row-wrap" style="justify-content:space-between">
          <span style="font-size:0.78rem;color:var(--text-muted)">
            Chỉnh thông số trực tiếp trên khối lệnh — mã Python được đồng bộ tức thì.
          </span>
          <button type="button" class="btn btn-sm" data-block-action="reset">↺ Khôi phục khối mẫu #11</button>
        </div>

        <div class="block-card block-loop">
          <strong>🔁 Lặp trong</strong>
          <input class="block-inline-input" type="number" min="10" max="180" step="5" data-block-field="durationS" value="${b.durationS}" />
          <strong>giây · chu kỳ đọc</strong>
          <input class="block-inline-input" type="number" min="0.1" max="2" step="0.1" data-block-field="stepS" value="${b.stepS}" />
          <strong>s</strong>
        </div>

        <div class="block-card block-sensor" style="margin-left:0.9rem">
          <strong>📡 Đọc cảm biến:</strong>
          <code>PM2.5 (AI1)</code> · <code>CO₂ (AI2)</code> · <code>Nhiệt độ &amp; Độ ẩm (AI3/OneWire)</code> · <code>Nút nhấn (DI1)</code>
        </div>

        <div class="block-card block-logic" style="margin-left:0.9rem">
          <div style="margin-bottom:0.35rem">
            <strong>⚠ Nếu ô nhiễm Cảnh báo:</strong>
            PM2.5 &gt; <input class="block-inline-input" type="number" data-block-field="pmWarn" value="${b.pmWarn}" />
            hoặc CO₂ &gt; <input class="block-inline-input" type="number" data-block-field="co2Warn" value="${b.co2Warn}" />
            hoặc T &gt; <input class="block-inline-input" type="number" data-block-field="tempWarn" value="${b.tempWarn}" />
          </div>
          <div class="row-wrap" style="padding-left:0.8rem">
            <label style="display:inline-flex;align-items:center;gap:0.3rem;cursor:pointer">
              <input type="checkbox" data-block-bool="enableFanOnWarn" ${b.enableFanOnWarn ? "checked" : ""} />
              Bật Quạt lọc khí (DO1)
            </label>
            <label style="display:inline-flex;align-items:center;gap:0.3rem;cursor:pointer">
              <input type="checkbox" data-block-bool="enableLedOnWarn" ${b.enableLedOnWarn ? "checked" : ""} />
              Bật Đèn cảnh báo AQI (DO2)
            </label>
          </div>
        </div>

        <div class="block-card block-actuator" style="margin-left:0.9rem;background:#dc2626">
          <div style="margin-bottom:0.35rem">
            <strong>🚨 Nếu ô nhiễm Nguy hại:</strong>
            PM2.5 &gt; <input class="block-inline-input" type="number" data-block-field="pmDanger" value="${b.pmDanger}" />
            hoặc CO₂ &gt; <input class="block-inline-input" type="number" data-block-field="co2Danger" value="${b.co2Danger}" />
          </div>
          <div class="row-wrap" style="padding-left:0.8rem">
            <label style="display:inline-flex;align-items:center;gap:0.3rem;cursor:pointer">
              <input type="checkbox" data-block-bool="enableBuzzerOnDanger" ${b.enableBuzzerOnDanger ? "checked" : ""} />
              Kích hoạt Còi báo động (DO3)
            </label>
          </div>
        </div>

        <div class="block-card block-lcd" style="margin-left:0.9rem">
          <div class="row-wrap" style="justify-content:space-between">
            <span><strong>📟 Hiển thị LCD 1602 (I2C 0x27):</strong> "${escapeHtml(state.lcdGreeting)}" + PM2.5 &amp; CO₂</span>
            <label style="display:inline-flex;align-items:center;gap:0.3rem;cursor:pointer">
              <input type="checkbox" data-block-bool="lcdShowGreeting" ${b.lcdShowGreeting ? "checked" : ""} />
              Hiện lời chào CONFIG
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
      state.blocks = { ...getCfg(), [field]: Number(e.target.value) };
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
    const btn = e.target.closest("[data-block-action='reset']");
    if (!btn) return;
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
