import * as Blockly from "blockly";
import { escapeHtml } from "../api/client.js";
import { DEFAULT_STARTER_BLOCKS } from "../data/scenario11.js";
import { icon } from "../icons.js";

export const DEFAULT_THRESHOLDS = {
  pm25Warn: 100,
  pm25Danger: 150,
  co2Warn: 1000,
  co2Danger: 1500,
  tempFan: 32,
  lcdLine1: "Tram Quan Trac"
};

const SIM_DISCLAIMER_TEXT =
  "Lưu ý: Các ngưỡng số (100/1.000 và 150/1.500) là ngưỡng thiết lập phục vụ thực hành mô phỏng, không phải tiêu chuẩn an toàn chung.";

let blocksRegistered = false;
let scratchThemeInstance = null;
let activeSendGreetingCb = null;

class FieldActionButton extends Blockly.Field {
  SERIALIZABLE = false;
  EDITABLE = false;
  CURSOR = "pointer";

  constructor(label = "▶", onClick = null) {
    super(label);
    this.onClickHandler_ = onClick;
    this.maxDisplayLength = 24;
  }

  isClickable() {
    return Boolean(this.sourceBlock_ && !this.sourceBlock_.isInFlyout && this.enabled_);
  }

  isClickableInFlyout() {
    return false;
  }

  initView() {
    this.createBorderRect_();
    this.createTextElement_();
    if (this.fieldGroup_) {
      this.fieldGroup_.classList.add("stem-field-action-btn");
    }
    if (this.borderRect_) {
      this.borderRect_.setAttribute("rx", "8");
      this.borderRect_.setAttribute("ry", "8");
    }
  }

  applyColour() {
    if (this.borderRect_) {
      this.borderRect_.style.fill = "rgba(255, 255, 255, 0.22)";
      this.borderRect_.style.stroke = "rgba(255, 255, 255, 0.78)";
      this.borderRect_.style.strokeWidth = "1.2px";
    }
    if (this.textElement_) {
      this.textElement_.style.fill = "#ffffff";
      this.textElement_.style.fontWeight = "700";
    }
  }

  showEditor_() {
    const block = this.getSourceBlock();
    const line1 = block?.getFieldValue("LINE1") || "Tram Quan Trac";
    if (typeof this.onClickHandler_ === "function") {
      this.onClickHandler_(line1, block);
    } else if (typeof activeSendGreetingCb === "function") {
      activeSendGreetingCb(line1, block);
    }
  }
}

function getScratchTheme() {
  if (scratchThemeInstance) return scratchThemeInstance;
  scratchThemeInstance = Blockly.Theme.defineTheme("scratch_stem", {
    base: Blockly.Themes.Zelos,
    startHats: true,
    fontStyle: {
      family: '"Be Vietnam Pro", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
      weight: "700",
      size: 15
    },
    blockStyles: {
      events_blocks: {
        colourPrimary: "#FFBF00",
        colourSecondary: "#E6AC00",
        colourTertiary: "#CC9900",
        hat: "cap"
      },
      control_blocks: {
        colourPrimary: "#FFAB19",
        colourSecondary: "#EC9C13",
        colourTertiary: "#CF8B17"
      },
      sensor_blocks: {
        colourPrimary: "#5CB1D6",
        colourSecondary: "#47A8D1",
        colourTertiary: "#2E8EB8"
      },
      display_blocks: {
        colourPrimary: "#9966FF",
        colourSecondary: "#855CD6",
        colourTertiary: "#774DCB"
      },
      operator_blocks: {
        colourPrimary: "#59C059",
        colourSecondary: "#46B946",
        colourTertiary: "#389438"
      },
      sound_blocks: {
        colourPrimary: "#CF63CF",
        colourSecondary: "#C94FC9",
        colourTertiary: "#BD42BD"
      }
    },
    categoryStyles: {
      events_category: { colour: "#FFBF00" },
      control_category: { colour: "#FFAB19" },
      sensor_category: { colour: "#5CB1D6" },
      display_category: { colour: "#9966FF" },
      operator_category: { colour: "#59C059" },
      sound_category: { colour: "#CF63CF" }
    },
    componentStyles: {
      workspaceBackgroundColour: "#F8FAFC",
      toolboxBackgroundColour: "#FFFFFF",
      toolboxForegroundColour: "#1E293B",
      flyoutBackgroundColour: "#F1F5F9",
      flyoutForegroundColour: "#0F172A",
      flyoutOpacity: 0.96,
      scrollbarColour: "#CBD5E1",
      scrollbarOpacity: 0.75,
      insertionMarkerColour: "#0F172A",
      insertionMarkerOpacity: 0.25
    }
  });
  return scratchThemeInstance;
}

function ensureScratchBlocksRegistered() {
  if (blocksRegistered) return;
  blocksRegistered = true;

  Blockly.Blocks["stem_when_run"] = {
    init() {
      this.appendDummyInput().appendField("khi bấm ▶ chạy");
      this.setNextStatement(true, null);
      this.setStyle("events_blocks");
      this.setTooltip("Bắt đầu chạy chương trình khi bấm nút Chạy thử chương trình.");
    }
  };

  Blockly.Blocks["stem_repeat_loop"] = {
    init() {
      this.appendDummyInput()
        .appendField("lặp trong")
        .appendField(new Blockly.FieldNumber(60, 1, 300, 1), "DURATION")
        .appendField("giây, mỗi bước")
        .appendField(new Blockly.FieldNumber(0.5, 0.1, 5, 0.1), "STEP")
        .appendField("giây");
      this.appendStatementInput("DO").setCheck(null);
      this.setPreviousStatement(true, null);
      this.setNextStatement(true, null);
      this.setStyle("control_blocks");
      this.setTooltip("Lặp lại các khối lệnh bên trong theo chu kỳ bước thời gian mô phỏng.");
    }
  };

  Blockly.Blocks["stem_read_sensors"] = {
    init() {
      this.appendDummyInput().appendField("đọc cảm biến: PM2.5, CO₂, nhiệt độ, độ ẩm");
      this.setPreviousStatement(true, null);
      this.setNextStatement(true, null);
      this.setStyle("sensor_blocks");
      this.setTooltip("Đọc giá trị mới nhất từ 4 cảm biến và nút nhấn LCD.");
    }
  };

  Blockly.Blocks["stem_cmp_pm25"] = {
    init() {
      this.appendDummyInput()
        .appendField("PM2.5 >")
        .appendField(new Blockly.FieldNumber(100, 0, 500, 1), "THRESHOLD");
      this.setOutput(true, "Boolean");
      this.setInputsInline(true);
      this.setStyle("operator_blocks");
      this.setTooltip("Kiểm tra bụi mịn PM2.5 (µg/m³) vượt ngưỡng.");
    }
  };

  Blockly.Blocks["stem_cmp_co2"] = {
    init() {
      this.appendDummyInput()
        .appendField("CO₂ >")
        .appendField(new Blockly.FieldNumber(1000, 400, 5000, 10), "THRESHOLD");
      this.setOutput(true, "Boolean");
      this.setInputsInline(true);
      this.setStyle("operator_blocks");
      this.setTooltip("Kiểm tra khí CO₂ (ppm) vượt ngưỡng.");
    }
  };

  Blockly.Blocks["stem_cmp_temp"] = {
    init() {
      this.appendDummyInput()
        .appendField("Nhiệt độ >")
        .appendField(new Blockly.FieldNumber(32, 0, 50, 0.5), "THRESHOLD")
        .appendField("°C");
      this.setOutput(true, "Boolean");
      this.setInputsInline(true);
      this.setStyle("operator_blocks");
      this.setTooltip("Kiểm tra nhiệt độ (°C) vượt ngưỡng bật quạt.");
    }
  };

  Blockly.Blocks["stem_if_warn"] = {
    init() {
      this.appendValueInput("COND_PM").setCheck("Boolean").appendField("nếu (Cảnh báo)");
      this.appendValueInput("COND_CO2").setCheck("Boolean").appendField("hoặc");
      this.appendValueInput("COND_TEMP").setCheck("Boolean").appendField("hoặc");
      this.appendStatementInput("DO").setCheck(null);
      this.setInputsInline(false);
      this.setPreviousStatement(true, null);
      this.setNextStatement(true, null);
      this.setStyle("control_blocks");
      this.setTooltip(SIM_DISCLAIMER_TEXT);
    }
  };

  Blockly.Blocks["stem_if_danger"] = {
    init() {
      this.appendValueInput("COND_PM").setCheck("Boolean").appendField("nếu (Nguy hại)");
      this.appendValueInput("COND_CO2").setCheck("Boolean").appendField("hoặc");
      this.appendStatementInput("DO").setCheck(null);
      this.setInputsInline(false);
      this.setPreviousStatement(true, null);
      this.setNextStatement(true, null);
      this.setStyle("control_blocks");
      this.setTooltip("Ngưỡng Nguy hại phải lớn hơn ngưỡng Cảnh báo. Tự tắt còi khi không khí an toàn.");
    }
  };

  Blockly.Blocks["stem_if_simple"] = {
    init() {
      this.appendValueInput("COND").setCheck("Boolean").appendField("nếu");
      this.appendDummyInput().appendField("thì");
      this.appendStatementInput("DO").setCheck(null);
      this.setInputsInline(true);
      this.setPreviousStatement(true, null);
      this.setNextStatement(true, null);
      this.setStyle("control_blocks");
      this.setTooltip("Khối điều kiện: chỉ chạy các lệnh bên trong khi điều kiện đúng.");
    }
  };

  Blockly.Blocks["stem_set_fan"] = {
    init() {
      this.appendDummyInput()
        .appendField(
          new Blockly.FieldDropdown([
            ["bật", "ON"],
            ["tắt", "OFF"]
          ]),
          "STATE"
        )
        .appendField("quạt thông gió");
      this.setPreviousStatement(true, null);
      this.setNextStatement(true, null);
      this.setStyle("display_blocks");
      this.setTooltip("Điều khiển quạt thông gió ở cổng DO1.");
    }
  };

  Blockly.Blocks["stem_set_led"] = {
    init() {
      this.appendDummyInput()
        .appendField(
          new Blockly.FieldDropdown([
            ["bật", "ON"],
            ["tắt", "OFF"]
          ]),
          "STATE"
        )
        .appendField("đèn cảnh báo AQI");
      this.setPreviousStatement(true, null);
      this.setNextStatement(true, null);
      this.setStyle("display_blocks");
      this.setTooltip("Điều khiển đèn cảnh báo AQI ở cổng DO2.");
    }
  };

  Blockly.Blocks["stem_set_buzzer"] = {
    init() {
      this.appendDummyInput()
        .appendField(
          new Blockly.FieldDropdown([
            ["bật", "ON"],
            ["tắt", "OFF"]
          ]),
          "STATE"
        )
        .appendField("còi báo động");
      this.setPreviousStatement(true, null);
      this.setNextStatement(true, null);
      this.setStyle("sound_blocks");
      this.setTooltip("Điều khiển còi báo động ở cổng DO3.");
    }
  };

  Blockly.Blocks["stem_lcd_display"] = {
    init() {
      const textField = new Blockly.FieldTextInput("Tram Quan Trac", (val) =>
        String(val ?? "").slice(0, 32)
      );
      const sendBtn = new FieldActionButton("▶", (line1) => {
        activeSendGreetingCb?.(line1);
      });
      sendBtn.setTooltip("Gửi lời chào ra Trạm 3D");
      this.appendDummyInput()
        .appendField("hiển thị LCD:")
        .appendField(textField, "LINE1")
        .appendField("+ PM2.5 & CO₂")
        .appendField(sendBtn, "SEND_BTN");
      this.setInputsInline(true);
      this.setPreviousStatement(true, null);
      this.setNextStatement(true, null);
      this.setStyle("display_blocks");
      this.setTooltip("Sửa lời chào LCD trực tiếp trên khối và bấm ▶ để gửi ra Trạm 3D.");
    }
  };

  Blockly.Blocks["stem_lcd_greeting_toggle"] = {
    init() {
      this.appendDummyInput()
        .appendField("hiện lời chào dòng 1:")
        .appendField(
          new Blockly.FieldDropdown([
            ["bật", "ON"],
            ["tắt", "OFF"]
          ]),
          "SHOW"
        );
      this.setPreviousStatement(true, null);
      this.setNextStatement(true, null);
      this.setStyle("display_blocks");
      this.setTooltip("Chọn bật để hiển thị câu lời chào trên dòng 1 màn hình LCD.");
    }
  };
}

const SCRATCH_TOOLBOX = {
  kind: "categoryToolbox",
  contents: [
    {
      kind: "category",
      name: "Sự kiện",
      categorystyle: "events_category",
      contents: [{ kind: "block", type: "stem_when_run" }]
    },
    {
      kind: "category",
      name: "Điều khiển",
      categorystyle: "control_category",
      contents: [
        { kind: "block", type: "stem_repeat_loop" },
        { kind: "block", type: "stem_if_simple" },
        { kind: "block", type: "stem_if_warn" },
        { kind: "block", type: "stem_if_danger" }
      ]
    },
    {
      kind: "category",
      name: "Cảm biến",
      categorystyle: "sensor_category",
      contents: [{ kind: "block", type: "stem_read_sensors" }]
    },
    {
      kind: "category",
      name: "Toán tử",
      categorystyle: "operator_category",
      contents: [
        { kind: "block", type: "stem_cmp_pm25" },
        { kind: "block", type: "stem_cmp_co2" },
        { kind: "block", type: "stem_cmp_temp" }
      ]
    },
    {
      kind: "category",
      name: "Hiển thị",
      categorystyle: "display_category",
      contents: [
        { kind: "block", type: "stem_set_fan" },
        { kind: "block", type: "stem_set_led" },
        { kind: "block", type: "stem_lcd_display" },
        { kind: "block", type: "stem_lcd_greeting_toggle" }
      ]
    },
    {
      kind: "category",
      name: "Âm thanh",
      categorystyle: "sound_category",
      contents: [{ kind: "block", type: "stem_set_buzzer" }]
    }
  ]
};

export function buildStarterWorkspaceState(thresholds = {}, blockCfg = {}) {
  const th = { ...DEFAULT_THRESHOLDS, ...thresholds };
  const cfg = { ...DEFAULT_STARTER_BLOCKS, ...blockCfg };

  const loopDoStatements = {
    block: {
      type: "stem_read_sensors",
      next: {
        block: {
          type: "stem_if_warn",
          inputs: {
            COND_PM: {
              block: { type: "stem_cmp_pm25", fields: { THRESHOLD: Number(th.pm25Warn) } }
            },
            COND_CO2: {
              block: { type: "stem_cmp_co2", fields: { THRESHOLD: Number(th.co2Warn) } }
            },
            COND_TEMP: {
              block: { type: "stem_cmp_temp", fields: { THRESHOLD: Number(th.tempFan) } }
            },
            DO: {
              block: {
                type: "stem_set_fan",
                fields: { STATE: cfg.enableFanOnWarn === false ? "OFF" : "ON" },
                next: {
                  block: {
                    type: "stem_set_led",
                    fields: { STATE: cfg.enableLedOnWarn === false ? "OFF" : "ON" }
                  }
                }
              }
            }
          },
          next: {
            block: {
              type: "stem_if_danger",
              inputs: {
                COND_PM: {
                  block: { type: "stem_cmp_pm25", fields: { THRESHOLD: Number(th.pm25Danger) } }
                },
                COND_CO2: {
                  block: { type: "stem_cmp_co2", fields: { THRESHOLD: Number(th.co2Danger) } }
                },
                DO: {
                  block: {
                    type: "stem_set_buzzer",
                    fields: { STATE: cfg.enableBuzzerOnDanger === false ? "OFF" : "ON" }
                  }
                }
              },
              next: {
                block: {
                  type: "stem_lcd_display",
                  fields: { LINE1: String(th.lcdLine1 || "Tram Quan Trac") },
                  next: {
                    block: {
                      type: "stem_lcd_greeting_toggle",
                      fields: { SHOW: cfg.lcdShowGreeting === false ? "OFF" : "ON" }
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
  };

  return {
    blocks: {
      languageVersion: 0,
      blocks: [
        {
          type: "stem_when_run",
          x: 10,
          y: 10,
          next: {
            block: {
              type: "stem_repeat_loop",
              fields: {
                DURATION: Number(cfg.durationS ?? 60),
                STEP: Number(cfg.stepS ?? 0.5)
              },
              inputs: {
                DO: loopDoStatements
              }
            }
          }
        }
      ]
    }
  };
}

function cmpExpr(block) {
  if (!block) return null;
  const val = Number(block.getFieldValue("THRESHOLD"));
  if (!Number.isFinite(val)) return null;
  if (block.type === "stem_cmp_pm25") return `pm25 > ${val}`;
  if (block.type === "stem_cmp_co2") return `co2 > ${val}`;
  if (block.type === "stem_cmp_temp") return `t > ${val}`;
  return null;
}

export function validateThresholds(thresholds = {}) {
  const th = { ...DEFAULT_THRESHOLDS, ...thresholds };
  const errors = [];
  if (Number(th.pm25Danger) <= Number(th.pm25Warn)) {
    errors.push({
      field: "pm25Danger",
      msg: `Ngưỡng PM2.5 Nguy hại (${th.pm25Danger}) phải lớn hơn ngưỡng Cảnh báo (${th.pm25Warn}).`
    });
  }
  if (Number(th.co2Danger) <= Number(th.co2Warn)) {
    errors.push({
      field: "co2Danger",
      msg: `Ngưỡng CO₂ Nguy hại (${th.co2Danger}) phải lớn hơn ngưỡng Cảnh báo (${th.co2Warn}).`
    });
  }
  return errors;
}

function collectBlocksInSubtree(root, out = []) {
  if (!root) return out;
  out.push(root);
  for (const input of root.inputList || []) {
    const conn = input.connection;
    const child = conn?.targetBlock?.();
    if (child) collectBlocksInSubtree(child, out);
  }
  const next = root.getNextBlock?.();
  if (next) collectBlocksInSubtree(next, out);
  return out;
}

function getPreferredProgramRoot(workspace) {
  const tops = workspace.getTopBlocks(true);
  const whenRun = tops.find((b) => b.type === "stem_when_run");
  if (whenRun) return whenRun;
  const loop = tops.find((b) => b.type === "stem_repeat_loop");
  if (loop) return loop;
  return tops[0] || null;
}

export function extractFromWorkspace(workspace, prevThresholds = {}, prevBlocks = {}) {
  const thresholds = { ...DEFAULT_THRESHOLDS, ...prevThresholds };
  const blocksCfg = { ...DEFAULT_STARTER_BLOCKS, ...prevBlocks };
  const root = getPreferredProgramRoot(workspace);
  const activeBlocks = root ? collectBlocksInSubtree(root) : workspace.getAllBlocks(false);

  const loopBlock = activeBlocks.find((b) => b.type === "stem_repeat_loop");
  if (loopBlock) {
    const dur = Number(loopBlock.getFieldValue("DURATION"));
    const step = Number(loopBlock.getFieldValue("STEP"));
    if (Number.isFinite(dur) && dur >= 1) blocksCfg.durationS = dur;
    if (Number.isFinite(step) && step >= 0.1) blocksCfg.stepS = step;
  }

  const warnBlock = activeBlocks.find((b) => b.type === "stem_if_warn");
  if (warnBlock) {
    const pmB = warnBlock.getInputTargetBlock("COND_PM");
    const co2B = warnBlock.getInputTargetBlock("COND_CO2");
    const tempB = warnBlock.getInputTargetBlock("COND_TEMP");
    if (pmB && pmB.type === "stem_cmp_pm25") {
      const v = Number(pmB.getFieldValue("THRESHOLD"));
      if (Number.isFinite(v)) thresholds.pm25Warn = v;
    }
    if (co2B && co2B.type === "stem_cmp_co2") {
      const v = Number(co2B.getFieldValue("THRESHOLD"));
      if (Number.isFinite(v)) thresholds.co2Warn = v;
    }
    if (tempB && tempB.type === "stem_cmp_temp") {
      const v = Number(tempB.getFieldValue("THRESHOLD"));
      if (Number.isFinite(v)) thresholds.tempFan = v;
    }
    const warnBody = collectStatementChain(warnBlock.getInputTargetBlock("DO"));
    const fanBlock = warnBody.find((b) => b.type === "stem_set_fan");
    const ledBlock = warnBody.find((b) => b.type === "stem_set_led");
    blocksCfg.enableFanOnWarn = fanBlock ? fanBlock.getFieldValue("STATE") !== "OFF" : false;
    blocksCfg.enableLedOnWarn = ledBlock ? ledBlock.getFieldValue("STATE") !== "OFF" : false;
  } else {
    const cmpPm = activeBlocks.find((b) => b.type === "stem_cmp_pm25");
    if (cmpPm) {
      const v = Number(cmpPm.getFieldValue("THRESHOLD"));
      if (Number.isFinite(v)) thresholds.pm25Warn = v;
    }
    const cmpCo2 = activeBlocks.find((b) => b.type === "stem_cmp_co2");
    if (cmpCo2) {
      const v = Number(cmpCo2.getFieldValue("THRESHOLD"));
      if (Number.isFinite(v)) thresholds.co2Warn = v;
    }
    const cmpTemp = activeBlocks.find((b) => b.type === "stem_cmp_temp");
    if (cmpTemp) {
      const v = Number(cmpTemp.getFieldValue("THRESHOLD"));
      if (Number.isFinite(v)) thresholds.tempFan = v;
    }
  }

  const dangerBlock = activeBlocks.find((b) => b.type === "stem_if_danger");
  if (dangerBlock) {
    const pmB = dangerBlock.getInputTargetBlock("COND_PM");
    const co2B = dangerBlock.getInputTargetBlock("COND_CO2");
    if (pmB && pmB.type === "stem_cmp_pm25") {
      const v = Number(pmB.getFieldValue("THRESHOLD"));
      if (Number.isFinite(v)) thresholds.pm25Danger = v;
    }
    if (co2B && co2B.type === "stem_cmp_co2") {
      const v = Number(co2B.getFieldValue("THRESHOLD"));
      if (Number.isFinite(v)) thresholds.co2Danger = v;
    }
    const dangerBody = collectStatementChain(dangerBlock.getInputTargetBlock("DO"));
    const buzzerBlock = dangerBody.find((b) => b.type === "stem_set_buzzer");
    blocksCfg.enableBuzzerOnDanger = buzzerBlock
      ? buzzerBlock.getFieldValue("STATE") !== "OFF"
      : false;
  }

  const lcdBlock = activeBlocks.find((b) => b.type === "stem_lcd_display");
  if (lcdBlock) {
    const rawLine1 = String(lcdBlock.getFieldValue("LINE1") ?? "").slice(0, 32);
    thresholds.lcdLine1 = rawLine1.trim() ? rawLine1 : "Tram Quan Trac";
  }

  const greetingToggle = activeBlocks.find((b) => b.type === "stem_lcd_greeting_toggle");
  blocksCfg.lcdShowGreeting = greetingToggle
    ? greetingToggle.getFieldValue("SHOW") !== "OFF"
    : Boolean(lcdBlock);

  blocksCfg.pmWarn = thresholds.pm25Warn;
  blocksCfg.pmDanger = thresholds.pm25Danger;
  blocksCfg.co2Warn = thresholds.co2Warn;
  blocksCfg.co2Danger = thresholds.co2Danger;
  blocksCfg.tempWarn = thresholds.tempFan;

  return {
    thresholds,
    blocks: blocksCfg,
    errors: validateThresholds(thresholds)
  };
}

function collectStatementChain(firstBlock) {
  const list = [];
  let cur = firstBlock;
  while (cur) {
    list.push(cur);
    cur = cur.getNextBlock?.() || null;
  }
  return list;
}

function emitActuatorLine(block, indent, elseLines) {
  if (block.type === "stem_set_fan") {
    const on = block.getFieldValue("STATE") !== "OFF";
    if (elseLines && on) elseLines.push(`${indent}quat(False)`);
    return `${indent}quat(${on ? "True" : "False"})`;
  }
  if (block.type === "stem_set_led") {
    const on = block.getFieldValue("STATE") !== "OFF";
    if (elseLines && on) elseLines.push(`${indent}den_canh_bao(False)`);
    return `${indent}den_canh_bao(${on ? "True" : "False"})`;
  }
  if (block.type === "stem_set_buzzer") {
    const on = block.getFieldValue("STATE") !== "OFF";
    if (elseLines && on) elseLines.push(`${indent}coi(False)`);
    return `${indent}coi(${on ? "True" : "False"})`;
  }
  return null;
}

export function workspaceToPython(workspace, thresholds = {}, blocksCfg = {}) {
  const safeGreeting = String(thresholds.lcdLine1 || "Tram Quan Trac").replace(/"/g, '\\"');
  const root = getPreferredProgramRoot(workspace);
  if (!root) {
    return `# Hãy kéo khối "khi bấm ▶ chạy" từ bảng bên trái\ngreeting = get_config("lcdGreeting", "${safeGreeting}")\n`;
  }

  const rootChain = collectStatementChain(root);
  const loopBlock = rootChain.find((b) => b.type === "stem_repeat_loop");
  const loopDuration = Number(loopBlock?.getFieldValue("DURATION") ?? blocksCfg.durationS ?? 60);
  const loopStep = Number(loopBlock?.getFieldValue("STEP") ?? blocksCfg.stepS ?? 0.5);

  const statements = loopBlock
    ? collectStatementChain(loopBlock.getInputTargetBlock("DO"))
    : rootChain.filter((b) => b.type !== "stem_when_run");

  const showGreetingBlock = statements.find((b) => b.type === "stem_lcd_greeting_toggle");
  const lcdShowGreeting = showGreetingBlock
    ? showGreetingBlock.getFieldValue("SHOW") !== "OFF"
    : blocksCfg.lcdShowGreeting !== false;

  const hasReadBlock = statements.some((b) => b.type === "stem_read_sensors");
  const bodyLines = [];
  let hasLcdDisplay = false;

  for (const stmt of statements) {
    if (stmt.type === "stem_read_sensors") {
      bodyLines.push("    pm25 = doc_pm25()");
      bodyLines.push("    co2 = doc_co2()");
      bodyLines.push("    t = nhiet_do()");
      bodyLines.push("    h = do_am()");
      bodyLines.push("    if doc_di(1) == 1:");
      bodyLines.push("        page = 1 - page");
      bodyLines.push("    aqi = tinh_aqi(pm25, co2)");
    } else if (stmt.type === "stem_if_warn") {
      const conds = [
        cmpExpr(stmt.getInputTargetBlock("COND_PM")),
        cmpExpr(stmt.getInputTargetBlock("COND_CO2")),
        cmpExpr(stmt.getInputTargetBlock("COND_TEMP"))
      ].filter(Boolean);
      const condExpr = conds.length > 0 ? conds.join(" or ") : "False";
      const children = collectStatementChain(stmt.getInputTargetBlock("DO"));
      const thenLines = [];
      const elseLines = [];
      for (const ch of children) {
        const line = emitActuatorLine(ch, "        ", elseLines);
        if (line) thenLines.push(line);
      }
      if (thenLines.length === 0) thenLines.push("        pass");
      if (elseLines.length === 0) elseLines.push("        pass");
      bodyLines.push(`    if ${condExpr}:`);
      bodyLines.push(...thenLines);
      bodyLines.push("    else:");
      bodyLines.push(...elseLines);
    } else if (stmt.type === "stem_if_danger") {
      const conds = [
        cmpExpr(stmt.getInputTargetBlock("COND_PM")),
        cmpExpr(stmt.getInputTargetBlock("COND_CO2"))
      ].filter(Boolean);
      const condExpr = conds.length > 0 ? conds.join(" or ") : "False";
      const children = collectStatementChain(stmt.getInputTargetBlock("DO"));
      const thenLines = [];
      const elseLines = [];
      for (const ch of children) {
        const line = emitActuatorLine(ch, "        ", elseLines);
        if (line) thenLines.push(line);
      }
      if (thenLines.length === 0) thenLines.push("        coi(False)");
      if (elseLines.length === 0) elseLines.push("        coi(False)");
      bodyLines.push(`    if ${condExpr}:`);
      bodyLines.push(...thenLines);
      bodyLines.push("    else:");
      bodyLines.push(...elseLines);
    } else if (stmt.type === "stem_if_simple") {
      const condExpr = cmpExpr(stmt.getInputTargetBlock("COND")) || "False";
      const children = collectStatementChain(stmt.getInputTargetBlock("DO"));
      const thenLines = [];
      const elseLines = [];
      for (const ch of children) {
        const line = emitActuatorLine(ch, "        ", elseLines);
        if (line) thenLines.push(line);
      }
      if (thenLines.length === 0) thenLines.push("        pass");
      bodyLines.push(`    if ${condExpr}:`);
      bodyLines.push(...thenLines);
      if (elseLines.length > 0) {
        bodyLines.push("    else:");
        bodyLines.push(...elseLines);
      }
    } else if (
      stmt.type === "stem_set_fan" ||
      stmt.type === "stem_set_led" ||
      stmt.type === "stem_set_buzzer"
    ) {
      const line = emitActuatorLine(stmt, "    ", null);
      if (line) bodyLines.push(line);
    } else if (stmt.type === "stem_lcd_display") {
      hasLcdDisplay = true;
      const line1Expr = lcdShowGreeting ? "greeting[:16]" : `f"T:{t:.1f}C H:{int(h)}%"`;
      bodyLines.push("    if page == 0:");
      bodyLines.push(`        man_hinh(${line1Expr}, f"PM:{int(pm25)} CO2:{int(co2)}")`);
      bodyLines.push("    else:");
      bodyLines.push(`        man_hinh(f"T:{t:.1f}C H:{int(h)}%", f"AQI:{aqi['label']}")`);
    }
  }

  if (bodyLines.length === 0) {
    bodyLines.push("    pass");
  }

  const preamble = [
    "# Sinh tự động từ khối Scratch — Kịch bản #11",
    `greeting = get_config("lcdGreeting", "${safeGreeting}")`,
    "page = 0"
  ];
  if (!hasReadBlock) {
    preamble.push("pm25 = 0", "co2 = 400", "t = 25", "h = 60", "aqi = {'score': 0, 'label': 'Tot'}");
  }

  if (!loopBlock) {
    return [...preamble, ...bodyLines.map((l) => l.replace(/^ {4}/, ""))].join("\n") + "\n";
  }

  const footer = hasReadBlock
    ? [
        `    print(f"t={get_time():.1f}s PM2.5={pm25:.1f} CO2={co2:.0f} T={t:.1f}C H={h:.0f}% AQI={aqi['score']}")`,
        `    cho(${loopStep})`
      ]
    : [hasLcdDisplay ? `    cho(${loopStep})` : `    cho(${loopStep})`];

  return [...preamble, "", `while get_time() < ${loopDuration}:`, ...bodyLines, ...footer, ""].join("\n");
}

function tagSvgMetadata(workspace) {
  for (const block of workspace.getAllBlocks(false)) {
    const svg = block.getSvgRoot?.();
    if (svg) svg.dataset.blockType = block.type;
  }
  const warnBlock = workspace.getBlocksByType("stem_if_warn", false)[0];
  if (warnBlock) {
    warnBlock.getInputTargetBlock("COND_PM")?.getField("THRESHOLD")?.getSvgRoot?.()?.setAttribute("data-stem-field", "pm25-warn");
    warnBlock.getInputTargetBlock("COND_CO2")?.getField("THRESHOLD")?.getSvgRoot?.()?.setAttribute("data-stem-field", "co2-warn");
    warnBlock.getInputTargetBlock("COND_TEMP")?.getField("THRESHOLD")?.getSvgRoot?.()?.setAttribute("data-stem-field", "temp-fan");
  }
  const dangerBlock = workspace.getBlocksByType("stem_if_danger", false)[0];
  if (dangerBlock) {
    dangerBlock.getInputTargetBlock("COND_PM")?.getField("THRESHOLD")?.getSvgRoot?.()?.setAttribute("data-stem-field", "pm25-danger");
    dangerBlock.getInputTargetBlock("COND_CO2")?.getField("THRESHOLD")?.getSvgRoot?.()?.setAttribute("data-stem-field", "co2-danger");
  }
  const lcdBlock = workspace.getBlocksByType("stem_lcd_display", false)[0];
  if (lcdBlock) {
    lcdBlock.getField("LINE1")?.getSvgRoot?.()?.setAttribute("data-stem-field", "lcd-line1");
    lcdBlock.getField("SEND_BTN")?.getSvgRoot?.()?.setAttribute("data-stem-field", "send-lcd-btn");
  }
}

function applyBlockValidationVisuals(workspace, errors) {
  const pmErr = errors.find((e) => e.field === "pm25Danger");
  const co2Err = errors.find((e) => e.field === "co2Danger");

  for (const b of workspace.getAllBlocks(false)) {
    const root = b.getSvgRoot?.();
    root?.classList.remove("stem-block-error");
    if (b.type === "stem_if_danger" || b.type === "stem_cmp_pm25" || b.type === "stem_cmp_co2") {
      b.setWarningText(null);
    }
  }

  const dangerBlock = workspace.getBlocksByType("stem_if_danger", false)[0];
  if (!dangerBlock) return;

  if (pmErr || co2Err) {
    const msgs = [pmErr?.msg, co2Err?.msg].filter(Boolean);
    dangerBlock.setWarningText(msgs.join("\n"));
    dangerBlock.getSvgRoot?.()?.classList.add("stem-block-error");
  }
  if (pmErr) {
    const pmB = dangerBlock.getInputTargetBlock("COND_PM");
    if (pmB) {
      pmB.setWarningText(pmErr.msg);
      pmB.getSvgRoot?.()?.classList.add("stem-block-error");
    }
  }
  if (co2Err) {
    const co2B = dangerBlock.getInputTargetBlock("COND_CO2");
    if (co2B) {
      co2B.setWarningText(co2Err.msg);
      co2B.getSvgRoot?.()?.classList.add("stem-block-error");
    }
  }
}

/**
 * Interactive Scratch-style Blockly workspace (Zelos renderer) synchronized with
 * the single threshold store, oscilloscope guides, 3D station, and Python generator.
 */
export function mountBlocklyEditor(container, { state, onChange, onSendGreeting }) {
  ensureScratchBlocksRegistered();
  activeSendGreetingCb = (line1) => onSendGreeting?.(line1);

  container.innerHTML = `
    <div class="scratch-blockly-shell">
      <div
        class="alert alert-error block-validation-banner"
        id="block-validation-error"
        data-testid="block-validation-error"
        role="alert"
        style="display:none"
      ></div>
      <div
        class="scratch-blockly-host"
        id="scratch-blockly-host"
        data-testid="scratch-blockly-workspace"
        aria-label="Không gian lập trình khối lệnh Scratch"
      ></div>
      <div class="scratch-blockly-footer">
        <span class="scratch-sim-note" title="${escapeHtml(SIM_DISCLAIMER_TEXT)}">
          ${icon("info", { size: 15 })}
          <span>${escapeHtml(SIM_DISCLAIMER_TEXT)}</span>
        </span>
        <button type="button" class="btn btn-sm" data-action="save-greeting-db" data-testid="send-lcd-footer-btn">
          ${icon("send", { size: 14 })}
          <span>Gửi lời chào ra Trạm 3D</span>
        </button>
      </div>
    </div>
  `;

  const host = document.getElementById("scratch-blockly-host");
  const errorEl = document.getElementById("block-validation-error");

  const workspace = Blockly.inject(host, {
    renderer: "zelos",
    theme: getScratchTheme(),
    toolbox: SCRATCH_TOOLBOX,
    trashcan: true,
    sounds: false,
    move: {
      scrollbars: { horizontal: true, vertical: true },
      drag: true,
      wheel: true
    },
    zoom: {
      controls: true,
      wheel: false,
      startScale: 0.82,
      maxScale: 1.4,
      minScale: 0.55,
      scaleSpeed: 1.1
    }
  });

  function renderValidationBanner(errors) {
    if (!errorEl) return;
    if (!errors || errors.length === 0) {
      errorEl.style.display = "none";
      errorEl.innerHTML = "";
      return;
    }
    errorEl.style.display = "flex";
    errorEl.innerHTML = errors
      .map(
        (e) =>
          `<div style="display:flex;align-items:center;gap:0.4rem">${icon("alert-triangle", { size: 16 })} <span>${escapeHtml(e.msg)}</span></div>`
      )
      .join("");
  }

  function loadInitialState() {
    const initialJson =
      state.blocklyState && Array.isArray(state.blocklyState?.blocks?.blocks)
        ? state.blocklyState
        : buildStarterWorkspaceState(state.thresholds || {}, state.blocks || {});
    Blockly.Events.disable();
    try {
      Blockly.serialization.workspaces.load(initialJson, workspace);
    } finally {
      Blockly.Events.enable();
    }
    tagSvgMetadata(workspace);
    const extracted = extractFromWorkspace(workspace, state.thresholds, state.blocks);
    applyBlockValidationVisuals(workspace, extracted.errors);
    renderValidationBanner(extracted.errors);
    state.blocklyState = Blockly.serialization.workspaces.save(workspace);
    onChange?.({
      thresholds: extracted.thresholds,
      blocks: extracted.blocks,
      pythonCode: workspaceToPython(workspace, extracted.thresholds, extracted.blocks),
      errors: extracted.errors,
      blocklyState: state.blocklyState
    });
  }

  let disposed = false;
  function fitWorkspace() {
    if (disposed) return;
    Blockly.svgResize(workspace);
    try {
      const rect = host.getBoundingClientRect();
      if (rect.width < 40 || rect.height < 40) return;
      workspace.zoomToFit();
      const targetScale = Math.min(workspace.scale * 0.94, 0.82);
      if (targetScale < workspace.scale || workspace.scale > 0.82) {
        workspace.setScale(Math.max(0.55, targetScale));
        workspace.scrollCenter();
      }
    } catch {
      // ignore when host is temporarily hidden
    }
  }

  function syncWorkspaceState() {
    if (disposed) return;
    tagSvgMetadata(workspace);
    const extracted = extractFromWorkspace(workspace, state.thresholds, state.blocks);
    applyBlockValidationVisuals(workspace, extracted.errors);
    renderValidationBanner(extracted.errors);
    const serialized = Blockly.serialization.workspaces.save(workspace);
    const py = workspaceToPython(workspace, extracted.thresholds, extracted.blocks);
    onChange?.({
      thresholds: extracted.thresholds,
      blocks: extracted.blocks,
      pythonCode: py,
      errors: extracted.errors,
      blocklyState: serialized
    });
  }

  const relevantEventTypes = new Set([
    Blockly.Events.BLOCK_CHANGE,
    Blockly.Events.BLOCK_CREATE,
    Blockly.Events.BLOCK_DELETE,
    Blockly.Events.BLOCK_MOVE
  ]);

  const onWorkspaceChange = (evt) => {
    if (evt.isUiEvent || !relevantEventTypes.has(evt.type)) return;
    syncWorkspaceState();
  };
  workspace.addChangeListener(onWorkspaceChange);

  loadInitialState();

  const onDocKeyDown = (e) => {
    if ((e.key === "Delete" || e.key === "Backspace") && e.target === document.body) {
      const selected = Blockly.common?.getSelected?.();
      if (selected && typeof selected.dispose === "function" && selected.isDeletable?.()) {
        selected.dispose(true, true);
      }
    }
  };
  document.addEventListener("keydown", onDocKeyDown);

  let resizeObs = null;
  if (typeof ResizeObserver !== "undefined") {
    resizeObs = new ResizeObserver(() => {
      if (!disposed) Blockly.svgResize(workspace);
    });
    resizeObs.observe(host);
  }
  requestAnimationFrame(() => {
    fitWorkspace();
  });

  function clearHighlights() {
    if (disposed) return;
    for (const b of workspace.getAllBlocks(false)) {
      b.getSvgRoot?.()?.classList.remove("stem-block-active");
    }
  }

  function highlightFrame(frame) {
    if (disposed || !frame) return;
    clearHighlights();
    const th = state.thresholds || DEFAULT_THRESHOLDS;
    const warnActive =
      frame.fanOn ||
      frame.ledOn ||
      frame.pm25 > th.pm25Warn ||
      frame.co2 > th.co2Warn ||
      frame.temp > th.tempFan;
    const dangerActive =
      frame.buzzerOn || frame.pm25 > th.pm25Danger || frame.co2 > th.co2Danger;

    const activeTypes = new Set(["stem_repeat_loop", "stem_read_sensors", "stem_lcd_display"]);
    if (warnActive) {
      activeTypes.add("stem_if_warn");
      if (frame.fanOn) activeTypes.add("stem_set_fan");
      if (frame.ledOn) activeTypes.add("stem_set_led");
    }
    if (dangerActive) {
      activeTypes.add("stem_if_danger");
      if (frame.buzzerOn) activeTypes.add("stem_set_buzzer");
    }

    for (const b of workspace.getAllBlocks(false)) {
      if (activeTypes.has(b.type)) {
        b.getSvgRoot?.()?.classList.add("stem-block-active");
      }
    }
  }

  return {
    resize() {
      if (!disposed) Blockly.svgResize(workspace);
    },
    resetToStarter(nextThresholds = DEFAULT_THRESHOLDS, nextBlocks = DEFAULT_STARTER_BLOCKS) {
      if (disposed) return;
      Blockly.Events.disable();
      try {
        workspace.clear();
        Blockly.serialization.workspaces.load(
          buildStarterWorkspaceState(nextThresholds, nextBlocks),
          workspace
        );
      } finally {
        Blockly.Events.enable();
      }
      syncWorkspaceState();
      requestAnimationFrame(() => fitWorkspace());
    },
    highlightFrame,
    clearHighlights,
    dispose() {
      if (disposed) return;
      disposed = true;
      activeSendGreetingCb = null;
      document.removeEventListener("keydown", onDocKeyDown);
      resizeObs?.disconnect();
      resizeObs = null;
      workspace.removeChangeListener(onWorkspaceChange);
      try {
        state.blocklyState = Blockly.serialization.workspaces.save(workspace);
      } catch {
        // ignore serialization error on teardown
      }
      workspace.dispose();
    }
  };
}
