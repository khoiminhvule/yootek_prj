import * as Blockly from "blockly";
import { escapeHtml } from "../api/client.js";
import { DEFAULT_STARTER_BLOCKS } from "../data/scenario11.js";
import { icon } from "../icons.js";
import { getTheme, onThemeChange } from "../theme.js";

export const DEFAULT_THRESHOLDS = {
  pm25Warn: 100,
  pm25Danger: 150,
  co2Warn: 1000,
  co2Danger: 1500,
  tempFan: 32,
  lcdLine1: "Tram Quan Trac"
};

let blocksRegistered = false;
let scratchThemeLight = null;
let scratchThemeDark = null;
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

const SHARED_BLOCK_STYLES = {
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
};

const SHARED_CATEGORY_STYLES = {
  events_category: { colour: "#FFBF00" },
  control_category: { colour: "#FFAB19" },
  sensor_category: { colour: "#5CB1D6" },
  display_category: { colour: "#9966FF" },
  operator_category: { colour: "#59C059" },
  sound_category: { colour: "#CF63CF" }
};

function getScratchTheme(mode = getTheme()) {
  if (mode === "dark") {
    if (scratchThemeDark) return scratchThemeDark;
    scratchThemeDark = Blockly.Theme.defineTheme("scratch_stem_dark", {
      base: Blockly.Themes.Zelos,
      startHats: true,
      fontStyle: {
        family: '"Nunito", "Be Vietnam Pro", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
        weight: "700",
        size: 14
      },
      blockStyles: SHARED_BLOCK_STYLES,
      categoryStyles: SHARED_CATEGORY_STYLES,
      componentStyles: {
        workspaceBackgroundColour: "#191e31",
        toolboxBackgroundColour: "#141829",
        toolboxForegroundColour: "#e5e7eb",
        flyoutBackgroundColour: "#212740",
        flyoutForegroundColour: "#e5e7eb",
        flyoutOpacity: 0.96,
        scrollbarColour: "#3b466b",
        scrollbarOpacity: 0.85,
        insertionMarkerColour: "#38bdf8",
        insertionMarkerOpacity: 0.3
      }
    });
    return scratchThemeDark;
  }
  if (scratchThemeLight) return scratchThemeLight;
  scratchThemeLight = Blockly.Theme.defineTheme("scratch_stem_light", {
    base: Blockly.Themes.Zelos,
    startHats: true,
    fontStyle: {
      family: '"Nunito", "Be Vietnam Pro", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
      weight: "700",
      size: 14
    },
    blockStyles: SHARED_BLOCK_STYLES,
    categoryStyles: SHARED_CATEGORY_STYLES,
    componentStyles: {
      workspaceBackgroundColour: "#FAF7F2",
      toolboxBackgroundColour: "#FFFDF9",
      toolboxForegroundColour: "#262320",
      flyoutBackgroundColour: "#F5F0E8",
      flyoutForegroundColour: "#262320",
      flyoutOpacity: 0.96,
      scrollbarColour: "#D5CCC0",
      scrollbarOpacity: 0.85,
      insertionMarkerColour: "#0284C7",
      insertionMarkerOpacity: 0.25
    }
  });
  return scratchThemeLight;
}

const OP_CHOICES = [
  [">", ">"],
  ["<", "<"],
  ["≥", ">="],
  ["≤", "<="],
  ["=", "=="]
];

function ensureScratchBlocksRegistered() {
  if (blocksRegistered) return;
  blocksRegistered = true;

  // 1. Sự kiện
  Blockly.Blocks["stem_when_run"] = {
    init() {
      this.appendDummyInput().appendField("khi bấm ▶ chạy");
      this.setNextStatement(true, null);
      this.setStyle("events_blocks");
      this.setTooltip("Điểm bắt đầu chương trình khi em nhấn nút Chạy thử.");
    }
  };

  // 2. Điều khiển
  Blockly.Blocks["stem_repeat_loop"] = {
    init() {
      this.appendDummyInput()
        .appendField("lặp trong")
        .appendField(new Blockly.FieldNumber(60, 1, 300, 1), "DURATION")
        .appendField("giây");
      this.appendStatementInput("DO").setCheck(null);
      this.setPreviousStatement(true, null);
      this.setNextStatement(true, null);
      this.setStyle("control_blocks");
      this.setTooltip("Lặp lại các lệnh bên trong cho đến hết thời gian chọn.");
    }
  };

  Blockly.Blocks["stem_repeat_times"] = {
    init() {
      this.appendDummyInput()
        .appendField("lặp lại")
        .appendField(new Blockly.FieldNumber(10, 1, 500, 1), "TIMES")
        .appendField("lần");
      this.appendStatementInput("DO").setCheck(null);
      this.setPreviousStatement(true, null);
      this.setNextStatement(true, null);
      this.setStyle("control_blocks");
      this.setTooltip("Lặp lại các lệnh bên trong theo số lần cố định.");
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
      this.setTooltip("Chỉ thực hiện các lệnh bên trong khi điều kiện đúng.");
    }
  };

  Blockly.Blocks["stem_if_else"] = {
    init() {
      this.appendValueInput("COND").setCheck("Boolean").appendField("nếu");
      this.appendDummyInput().appendField("thì");
      this.appendStatementInput("DO").setCheck(null);
      this.appendDummyInput().appendField("ngược lại");
      this.appendStatementInput("ELSE").setCheck(null);
      this.setInputsInline(true);
      this.setPreviousStatement(true, null);
      this.setNextStatement(true, null);
      this.setStyle("control_blocks");
      this.setTooltip("Nếu điều kiện đúng thì chạy nhánh trên, sai thì chạy nhánh ngược lại.");
    }
  };

  Blockly.Blocks["stem_wait"] = {
    init() {
      this.appendDummyInput()
        .appendField("chờ")
        .appendField(new Blockly.FieldNumber(0.5, 0.1, 30, 0.1), "SECONDS")
        .appendField("giây");
      this.setPreviousStatement(true, null);
      this.setNextStatement(true, null);
      this.setStyle("control_blocks");
      this.setTooltip("Tạm dừng một nhịp trước khi chạy lệnh tiếp theo.");
    }
  };

  // 3. Cảm biến
  Blockly.Blocks["stem_read_sensors"] = {
    init() {
      this.appendDummyInput().appendField("đọc cảm biến: PM2.5, CO₂, nhiệt độ, độ ẩm");
      this.setPreviousStatement(true, null);
      this.setNextStatement(true, null);
      this.setStyle("sensor_blocks");
      this.setTooltip("Cập nhật số đo mới nhất từ các cảm biến trên trạm.");
    }
  };

  Blockly.Blocks["stem_sensor_val"] = {
    init() {
      this.appendDummyInput().appendField(
        new Blockly.FieldDropdown([
          ["giá trị PM2.5", "PM25"],
          ["giá trị CO₂", "CO2"],
          ["nhiệt độ (°C)", "TEMP"],
          ["độ ẩm (%)", "HUM"],
          ["chỉ số AQI", "AQI"]
        ]),
        "SENSOR"
      );
      this.setOutput(true, "Number");
      this.setStyle("sensor_blocks");
      this.setTooltip("Lấy số đo trực tiếp của cảm biến để đưa vào phép so sánh.");
    }
  };

  Blockly.Blocks["stem_button_pressed"] = {
    init() {
      this.appendDummyInput().appendField("nút nhấn đang được bấm?");
      this.setOutput(true, "Boolean");
      this.setStyle("sensor_blocks");
      this.setTooltip("Đúng (True) khi nút chuyển trang trên trạm đang được nhấn.");
    }
  };

  // 4. Toán tử
  Blockly.Blocks["stem_number_lit"] = {
    init() {
      this.appendDummyInput().appendField(new Blockly.FieldNumber(100, -1000, 10000, 1), "NUM");
      this.setOutput(true, "Number");
      this.setStyle("operator_blocks");
    }
  };

  Blockly.Blocks["stem_cmp_pm25"] = {
    init() {
      this.appendDummyInput()
        .appendField("PM2.5")
        .appendField(new Blockly.FieldDropdown(OP_CHOICES), "OP")
        .appendField(new Blockly.FieldNumber(100, 0, 500, 1), "THRESHOLD");
      this.setOutput(true, "Boolean");
      this.setInputsInline(true);
      this.setStyle("operator_blocks");
      this.setTooltip("So sánh bụi mịn PM2.5 (µg/m³) với ngưỡng số.");
    }
  };

  Blockly.Blocks["stem_cmp_co2"] = {
    init() {
      this.appendDummyInput()
        .appendField("CO₂")
        .appendField(new Blockly.FieldDropdown(OP_CHOICES), "OP")
        .appendField(new Blockly.FieldNumber(1000, 400, 5000, 10), "THRESHOLD");
      this.setOutput(true, "Boolean");
      this.setInputsInline(true);
      this.setStyle("operator_blocks");
      this.setTooltip("So sánh khí CO₂ (ppm) với ngưỡng số.");
    }
  };

  Blockly.Blocks["stem_cmp_temp"] = {
    init() {
      this.appendDummyInput()
        .appendField("Nhiệt độ")
        .appendField(new Blockly.FieldDropdown(OP_CHOICES), "OP")
        .appendField(new Blockly.FieldNumber(32, 0, 50, 0.5), "THRESHOLD")
        .appendField("°C");
      this.setOutput(true, "Boolean");
      this.setInputsInline(true);
      this.setStyle("operator_blocks");
      this.setTooltip("So sánh nhiệt độ (°C) với ngưỡng số.");
    }
  };

  Blockly.Blocks["stem_cmp_number"] = {
    init() {
      this.appendValueInput("A").setCheck("Number");
      this.appendDummyInput().appendField(new Blockly.FieldDropdown(OP_CHOICES), "OP");
      this.appendValueInput("B").setCheck("Number");
      this.setOutput(true, "Boolean");
      this.setInputsInline(true);
      this.setStyle("operator_blocks");
      this.setTooltip("So sánh hai giá trị bất kỳ (ví dụ ghép khối cảm biến với một số).");
    }
  };

  Blockly.Blocks["stem_logic_or"] = {
    init() {
      this.appendValueInput("A").setCheck("Boolean");
      this.appendDummyInput().appendField("hoặc");
      this.appendValueInput("B").setCheck("Boolean");
      this.setOutput(true, "Boolean");
      this.setInputsInline(true);
      this.setStyle("operator_blocks");
      this.setTooltip("Đúng nếu một trong hai điều kiện đúng.");
    }
  };

  Blockly.Blocks["stem_logic_and"] = {
    init() {
      this.appendValueInput("A").setCheck("Boolean");
      this.appendDummyInput().appendField("và");
      this.appendValueInput("B").setCheck("Boolean");
      this.setOutput(true, "Boolean");
      this.setInputsInline(true);
      this.setStyle("operator_blocks");
      this.setTooltip("Đúng khi cả hai điều kiện cùng đúng.");
    }
  };

  Blockly.Blocks["stem_logic_not"] = {
    init() {
      this.appendValueInput("A").setCheck("Boolean").appendField("không phải");
      this.setOutput(true, "Boolean");
      this.setInputsInline(true);
      this.setStyle("operator_blocks");
      this.setTooltip("Đảo ngược kết quả đúng/sai của điều kiện.");
    }
  };

  // 5. Hiển thị & Thiết bị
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
      this.setTooltip("Bật hoặc tắt quạt thông gió (cổng DO1).");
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
        .appendField("đèn cảnh báo");
      this.setPreviousStatement(true, null);
      this.setNextStatement(true, null);
      this.setStyle("display_blocks");
      this.setTooltip("Bật hoặc tắt đèn cảnh báo không khí (cổng DO2).");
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
        .appendField("+")
        .appendField(
          new Blockly.FieldDropdown([
            ["tự đổi trang theo nút", "AUTO"],
            ["PM2.5 & CO₂", "ENV"],
            ["Nhiệt độ & Độ ẩm", "TH"]
          ]),
          "MODE"
        )
        .appendField(sendBtn, "SEND_BTN");
      this.setInputsInline(true);
      this.setPreviousStatement(true, null);
      this.setNextStatement(true, null);
      this.setStyle("display_blocks");
      this.setTooltip("Hiện dòng chào và số đo lên màn hình LCD 1602, bấm ▶ để gửi ra Trạm 3D.");
    }
  };

  Blockly.Blocks["stem_lcd_custom"] = {
    init() {
      this.appendDummyInput()
        .appendField("LCD dòng 1:")
        .appendField(new Blockly.FieldTextInput("Xin chao", (v) => String(v ?? "").slice(0, 16)), "LINE1")
        .appendField("dòng 2:")
        .appendField(new Blockly.FieldTextInput("AQI: An toan", (v) => String(v ?? "").slice(0, 16)), "LINE2");
      this.setInputsInline(true);
      this.setPreviousStatement(true, null);
      this.setNextStatement(true, null);
      this.setStyle("display_blocks");
      this.setTooltip("Tự viết nội dung cho cả 2 dòng màn hình LCD 1602.");
    }
  };

  // 6. Âm thanh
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
      this.setTooltip("Bật hoặc tắt còi báo động (cổng DO3).");
    }
  };

  // Non-toolbox compatibility blocks in case older saved states exist
  Blockly.Blocks["stem_if_warn"] = {
    init() {
      this.appendValueInput("COND_PM").setCheck("Boolean").appendField("nếu");
      this.appendValueInput("COND_CO2").setCheck("Boolean").appendField("hoặc");
      this.appendValueInput("COND_TEMP").setCheck("Boolean").appendField("hoặc");
      this.appendStatementInput("DO").setCheck(null);
      this.setInputsInline(false);
      this.setPreviousStatement(true, null);
      this.setNextStatement(true, null);
      this.setStyle("control_blocks");
    }
  };

  Blockly.Blocks["stem_if_danger"] = {
    init() {
      this.appendValueInput("COND_PM").setCheck("Boolean").appendField("nếu");
      this.appendValueInput("COND_CO2").setCheck("Boolean").appendField("hoặc");
      this.appendStatementInput("DO").setCheck(null);
      this.setInputsInline(false);
      this.setPreviousStatement(true, null);
      this.setNextStatement(true, null);
      this.setStyle("control_blocks");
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
        { kind: "block", type: "stem_repeat_times" },
        { kind: "block", type: "stem_if_simple" },
        { kind: "block", type: "stem_if_else" },
        { kind: "block", type: "stem_wait" }
      ]
    },
    {
      kind: "category",
      name: "Cảm biến",
      categorystyle: "sensor_category",
      contents: [
        { kind: "block", type: "stem_read_sensors" },
        { kind: "block", type: "stem_sensor_val" },
        { kind: "block", type: "stem_button_pressed" }
      ]
    },
    {
      kind: "category",
      name: "So sánh & Logic",
      categorystyle: "operator_category",
      contents: [
        { kind: "block", type: "stem_cmp_pm25" },
        { kind: "block", type: "stem_cmp_co2" },
        { kind: "block", type: "stem_cmp_temp" },
        {
          kind: "block",
          type: "stem_cmp_number",
          inputs: {
            A: { block: { type: "stem_sensor_val", fields: { SENSOR: "PM25" } } },
            B: { shadow: { type: "stem_number_lit", fields: { NUM: 100 } } }
          }
        },
        { kind: "block", type: "stem_logic_and" },
        { kind: "block", type: "stem_logic_or" },
        { kind: "block", type: "stem_logic_not" },
        { kind: "block", type: "stem_number_lit" }
      ]
    },
    {
      kind: "category",
      name: "Thiết bị & LCD",
      categorystyle: "display_category",
      contents: [
        { kind: "block", type: "stem_set_fan" },
        { kind: "block", type: "stem_set_led" },
        { kind: "block", type: "stem_lcd_display" },
        { kind: "block", type: "stem_lcd_custom" }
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
  const pmStop = Math.max(0, Number(th.pm25Warn) - 20);
  const co2Stop = Math.max(400, Number(th.co2Warn) - 150);
  const tempStop = Math.max(0, Number(th.tempFan) - 2);

  const fanWarnCond = {
    type: "stem_logic_or",
    inputs: {
      A: {
        block: { type: "stem_cmp_pm25", fields: { OP: ">", THRESHOLD: Number(th.pm25Warn) } }
      },
      B: {
        block: {
          type: "stem_logic_or",
          inputs: {
            A: {
              block: { type: "stem_cmp_co2", fields: { OP: ">", THRESHOLD: Number(th.co2Warn) } }
            },
            B: {
              block: { type: "stem_cmp_temp", fields: { OP: ">", THRESHOLD: Number(th.tempFan) } }
            }
          }
        }
      }
    }
  };

  const fanSafeCond = {
    type: "stem_logic_and",
    inputs: {
      A: {
        block: { type: "stem_cmp_pm25", fields: { OP: "<", THRESHOLD: pmStop } }
      },
      B: {
        block: {
          type: "stem_logic_and",
          inputs: {
            A: {
              block: { type: "stem_cmp_co2", fields: { OP: "<", THRESHOLD: co2Stop } }
            },
            B: {
              block: { type: "stem_cmp_temp", fields: { OP: "<", THRESHOLD: tempStop } }
            }
          }
        }
      }
    }
  };

  const dangerCond = {
    type: "stem_logic_or",
    inputs: {
      A: {
        block: { type: "stem_cmp_pm25", fields: { OP: ">", THRESHOLD: Number(th.pm25Danger) } }
      },
      B: {
        block: { type: "stem_cmp_co2", fields: { OP: ">", THRESHOLD: Number(th.co2Danger) } }
      }
    }
  };

  const fanIfBlock = {
    type: "stem_if_else",
    inputs: {
      COND: { block: fanWarnCond },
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
      },
      ELSE: {
        block: {
          type: "stem_if_simple",
          inputs: {
            COND: { block: fanSafeCond },
            DO: {
              block: {
                type: "stem_set_fan",
                fields: { STATE: "OFF" },
                next: {
                  block: {
                    type: "stem_set_led",
                    fields: { STATE: "OFF" }
                  }
                }
              }
            }
          }
        }
      }
    },
    next: {
      block: {
        type: "stem_if_else",
        inputs: {
          COND: { block: dangerCond },
          DO: {
            block: {
              type: "stem_set_buzzer",
              fields: { STATE: cfg.enableBuzzerOnDanger === false ? "OFF" : "ON" }
            }
          },
          ELSE: {
            block: {
              type: "stem_set_buzzer",
              fields: { STATE: "OFF" }
            }
          }
        },
        next: {
          block: {
            type: "stem_lcd_display",
            fields: {
              LINE1: String(th.lcdLine1 || "Tram Quan Trac"),
              MODE: cfg.lcdShowGreeting === false ? "TH" : "AUTO"
            },
            next: {
              block: {
                type: "stem_wait",
                fields: { SECONDS: Number(cfg.stepS ?? 0.5) }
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
                DURATION: Number(cfg.durationS ?? 60)
              },
              inputs: {
                DO: {
                  block: {
                    type: "stem_read_sensors",
                    next: {
                      block: fanIfBlock
                    }
                  }
                }
              }
            }
          }
        }
      ]
    }
  };
}

export function validateThresholds(thresholds = {}) {
  const th = { ...DEFAULT_THRESHOLDS, ...thresholds };
  const errors = [];
  if (
    Number.isFinite(Number(th.pm25Warn)) &&
    Number.isFinite(Number(th.pm25Danger)) &&
    Number(th.pm25Danger) <= Number(th.pm25Warn)
  ) {
    errors.push({
      field: "pm25Danger",
      msg: `Ngưỡng PM2.5 Nguy hại (${th.pm25Danger}) phải lớn hơn ngưỡng Cảnh báo (${th.pm25Warn}).`
    });
  }
  if (
    Number.isFinite(Number(th.co2Warn)) &&
    Number.isFinite(Number(th.co2Danger)) &&
    Number(th.co2Danger) <= Number(th.co2Warn)
  ) {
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
    const child = input.connection?.targetBlock?.();
    if (child) collectBlocksInSubtree(child, out);
  }
  const next = root.getNextBlock?.();
  if (next) collectBlocksInSubtree(next, out);
  return out;
}

function getPreferredProgramRoot(workspace) {
  const tops = workspace.getTopBlocks(true);
  return tops.find((b) => b.type === "stem_when_run") || null;
}

function findTaggedComparisons(activeBlocks) {
  const pmGt = activeBlocks.filter(
    (b) => b.type === "stem_cmp_pm25" && (b.getFieldValue("OP") || ">") === ">"
  );
  const co2Gt = activeBlocks.filter(
    (b) => b.type === "stem_cmp_co2" && (b.getFieldValue("OP") || ">") === ">"
  );
  const tempGt = activeBlocks.filter(
    (b) => b.type === "stem_cmp_temp" && (b.getFieldValue("OP") || ">") === ">"
  );
  return {
    pmWarnBlock: pmGt[0] || null,
    pmDangerBlock: pmGt[1] || null,
    co2WarnBlock: co2Gt[0] || null,
    co2DangerBlock: co2Gt[1] || null,
    tempFanBlock: tempGt[0] || null
  };
}

export function extractFromWorkspace(workspace, prevThresholds = {}, prevBlocks = {}) {
  const thresholds = { ...DEFAULT_THRESHOLDS, ...prevThresholds };
  const blocksCfg = { ...DEFAULT_STARTER_BLOCKS, ...prevBlocks };
  const root = getPreferredProgramRoot(workspace);
  const activeBlocks = root ? collectBlocksInSubtree(root) : [];
  const hints = [];

  if (!root) {
    const allBlocks = workspace.getAllBlocks(false);
    if (allBlocks.length === 0) {
      hints.push({
        blockIds: [],
        msg: 'Khung lập trình đang trống — em hãy kéo khối "khi bấm ▶ chạy" từ mục Sự kiện để tự sáng tạo, hoặc bấm nút "Code mẫu" ở trên.'
      });
      return {
        thresholds,
        blocks: blocksCfg,
        errors: [],
        hints
      };
    }
    return {
      thresholds,
      blocks: blocksCfg,
      errors: [
        {
          field: "root",
          msg: 'Chưa có khối "khi bấm ▶ chạy". Em hãy kéo khối màu vàng này ra khung lập trình nhé!'
        }
      ],
      hints
    };
  }

  const loopBlock = activeBlocks.find((b) => b.type === "stem_repeat_loop");
  if (loopBlock) {
    const dur = Number(loopBlock.getFieldValue("DURATION"));
    if (Number.isFinite(dur) && dur >= 1) blocksCfg.durationS = dur;
  }
  const waitBlock = activeBlocks.find((b) => b.type === "stem_wait");
  if (waitBlock) {
    const sec = Number(waitBlock.getFieldValue("SECONDS"));
    if (Number.isFinite(sec) && sec >= 0.1) blocksCfg.stepS = sec;
  }

  const cmpTags = findTaggedComparisons(activeBlocks);
  const hasPmWarn = Boolean(cmpTags.pmWarnBlock);
  const hasPmDanger = Boolean(cmpTags.pmDangerBlock);
  const hasCo2Warn = Boolean(cmpTags.co2WarnBlock);
  const hasCo2Danger = Boolean(cmpTags.co2DangerBlock);

  if (cmpTags.pmWarnBlock) {
    const v = Number(cmpTags.pmWarnBlock.getFieldValue("THRESHOLD"));
    if (Number.isFinite(v)) thresholds.pm25Warn = v;
  }
  if (cmpTags.pmDangerBlock) {
    const v = Number(cmpTags.pmDangerBlock.getFieldValue("THRESHOLD"));
    if (Number.isFinite(v)) thresholds.pm25Danger = v;
  }
  if (cmpTags.co2WarnBlock) {
    const v = Number(cmpTags.co2WarnBlock.getFieldValue("THRESHOLD"));
    if (Number.isFinite(v)) thresholds.co2Warn = v;
  }
  if (cmpTags.co2DangerBlock) {
    const v = Number(cmpTags.co2DangerBlock.getFieldValue("THRESHOLD"));
    if (Number.isFinite(v)) thresholds.co2Danger = v;
  }
  if (cmpTags.tempFanBlock) {
    const v = Number(cmpTags.tempFanBlock.getFieldValue("THRESHOLD"));
    if (Number.isFinite(v)) thresholds.tempFan = v;
  }

  const lcdBlock = activeBlocks.find(
    (b) => b.type === "stem_lcd_display" || b.type === "stem_lcd_custom"
  );
  if (lcdBlock) {
    const rawLine1 = String(lcdBlock.getFieldValue("LINE1") ?? "").slice(0, 32);
    thresholds.lcdLine1 = rawLine1.trim() ? rawLine1 : "Tram Quan Trac";
    const lcdMode = lcdBlock.getFieldValue("MODE");
    blocksCfg.lcdShowGreeting = lcdMode ? lcdMode !== "TH" : true;
  }

  // Only enforce danger > warn validation when both thresholds exist in the program
  const thresholdValidation = validateThresholds({
    pm25Warn: hasPmWarn && hasPmDanger ? thresholds.pm25Warn : 100,
    pm25Danger: hasPmWarn && hasPmDanger ? thresholds.pm25Danger : 150,
    co2Warn: hasCo2Warn && hasCo2Danger ? thresholds.co2Warn : 1000,
    co2Danger: hasCo2Warn && hasCo2Danger ? thresholds.co2Danger : 1500
  });

  // Check for disconnected blocks & incomplete condition slots
  const topBlocks = workspace.getTopBlocks(true);
  const orphanTops = topBlocks.filter((b) => b.id !== root.id && !b.isShadow?.());
  if (orphanTops.length > 0) {
    hints.push({
      blockIds: orphanTops.map((b) => b.id),
      msg: 'Có khối lệnh đang nằm rời bên ngoài, chưa nối vào "khi bấm ▶ chạy" nên sẽ chưa chạy.'
    });
  }

  const emptyCondBlocks = activeBlocks.filter(
    (b) =>
      (b.type === "stem_if_simple" || b.type === "stem_if_else") &&
      !b.getInputTargetBlock("COND")
  );
  if (emptyCondBlocks.length > 0) {
    hints.push({
      blockIds: emptyCondBlocks.map((b) => b.id),
      msg: 'Khối "nếu ... thì" chưa có khối điều kiện màu xanh lá ở bên trong.'
    });
  }

  blocksCfg.pmWarn = thresholds.pm25Warn;
  blocksCfg.pmDanger = thresholds.pm25Danger;
  blocksCfg.co2Warn = thresholds.co2Warn;
  blocksCfg.co2Danger = thresholds.co2Danger;
  blocksCfg.tempWarn = thresholds.tempFan;

  return {
    thresholds,
    blocks: blocksCfg,
    errors: thresholdValidation,
    hints
  };
}

function valueToPython(block, { hasReadSensors = true } = {}) {
  if (!block) return "0";
  if (block.type === "stem_number_lit") {
    const n = Number(block.getFieldValue("NUM"));
    return Number.isFinite(n) ? String(n) : "0";
  }
  if (block.type === "stem_sensor_val") {
    const s = block.getFieldValue("SENSOR") || "PM25";
    if (s === "PM25") return hasReadSensors ? "pm25" : "doc_pm25()";
    if (s === "CO2") return hasReadSensors ? "co2" : "doc_co2()";
    if (s === "TEMP") return hasReadSensors ? "t" : "nhiet_do()";
    if (s === "HUM") return hasReadSensors ? "h" : "do_am()";
    if (s === "AQI") return hasReadSensors ? "aqi['score']" : "tinh_aqi(doc_pm25(), doc_co2())['score']";
  }
  return "0";
}

function cmpExpr(block, ctx = { hasReadSensors: true }) {
  if (!block) return "False";
  const opRaw = block.getFieldValue("OP") || ">";
  const op = ["<", "<=", ">", ">=", "==", "!="].includes(opRaw) ? opRaw : ">";

  if (block.type === "stem_cmp_pm25") {
    const val = Number(block.getFieldValue("THRESHOLD"));
    const lhs = ctx.hasReadSensors ? "pm25" : "doc_pm25()";
    return Number.isFinite(val) ? `${lhs} ${op} ${val}` : "False";
  }
  if (block.type === "stem_cmp_co2") {
    const val = Number(block.getFieldValue("THRESHOLD"));
    const lhs = ctx.hasReadSensors ? "co2" : "doc_co2()";
    return Number.isFinite(val) ? `${lhs} ${op} ${val}` : "False";
  }
  if (block.type === "stem_cmp_temp") {
    const val = Number(block.getFieldValue("THRESHOLD"));
    const lhs = ctx.hasReadSensors ? "t" : "nhiet_do()";
    return Number.isFinite(val) ? `${lhs} ${op} ${val}` : "False";
  }
  if (block.type === "stem_cmp_number") {
    const a = valueToPython(block.getInputTargetBlock("A"), ctx);
    const b = valueToPython(block.getInputTargetBlock("B"), ctx);
    return `(${a}) ${op} (${b})`;
  }
  if (block.type === "stem_button_pressed") {
    return "doc_di(1) == 1";
  }
  if (block.type === "stem_logic_or") {
    const a = cmpExpr(block.getInputTargetBlock("A"), ctx);
    const b = cmpExpr(block.getInputTargetBlock("B"), ctx);
    return `(${a} or ${b})`;
  }
  if (block.type === "stem_logic_and") {
    const a = cmpExpr(block.getInputTargetBlock("A"), ctx);
    const b = cmpExpr(block.getInputTargetBlock("B"), ctx);
    return `(${a} and ${b})`;
  }
  if (block.type === "stem_logic_not") {
    const a = cmpExpr(block.getInputTargetBlock("A"), ctx);
    return `not (${a})`;
  }
  return "False";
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

function emitActuatorPython(stmt, pad) {
  if (stmt.type === "stem_set_fan") {
    return `${pad}quat(${stmt.getFieldValue("STATE") !== "OFF" ? "True" : "False"})`;
  }
  if (stmt.type === "stem_set_led") {
    return `${pad}den_canh_bao(${stmt.getFieldValue("STATE") !== "OFF" ? "True" : "False"})`;
  }
  if (stmt.type === "stem_set_buzzer") {
    return `${pad}coi(${stmt.getFieldValue("STATE") !== "OFF" ? "True" : "False"})`;
  }
  return null;
}

function compileStatementChain(firstBlock, indentLevel, ctx, lines) {
  const pad = "    ".repeat(indentLevel);
  const chain = collectStatementChain(firstBlock);
  if (chain.length === 0) {
    lines.push(`${pad}pass`);
    return;
  }

  for (const stmt of chain) {
    if (ctx.instrumentBlocks) {
      lines.push(`${pad}__trace(${JSON.stringify(stmt.id)})`);
    }

    if (stmt.type === "stem_repeat_loop") {
      const dur = Math.max(1, Number(stmt.getFieldValue("DURATION") ?? 60));
      lines.push(`${pad}while get_time() < ${dur}:`);
      compileStatementChain(stmt.getInputTargetBlock("DO"), indentLevel + 1, ctx, lines);
    } else if (stmt.type === "stem_repeat_times") {
      const times = Math.max(1, Math.round(Number(stmt.getFieldValue("TIMES") ?? 10)));
      const loopVar = `_i_${indentLevel}`;
      lines.push(`${pad}for ${loopVar} in range(${times}):`);
      compileStatementChain(stmt.getInputTargetBlock("DO"), indentLevel + 1, ctx, lines);
    } else if (stmt.type === "stem_if_simple") {
      const cond = cmpExpr(stmt.getInputTargetBlock("COND"), ctx);
      lines.push(`${pad}if ${cond}:`);
      compileStatementChain(stmt.getInputTargetBlock("DO"), indentLevel + 1, ctx, lines);
    } else if (stmt.type === "stem_if_else") {
      const cond = cmpExpr(stmt.getInputTargetBlock("COND"), ctx);
      lines.push(`${pad}if ${cond}:`);
      compileStatementChain(stmt.getInputTargetBlock("DO"), indentLevel + 1, ctx, lines);
      lines.push(`${pad}else:`);
      compileStatementChain(stmt.getInputTargetBlock("ELSE"), indentLevel + 1, ctx, lines);
    } else if (stmt.type === "stem_wait") {
      const sec = Math.max(0.05, Number(stmt.getFieldValue("SECONDS") ?? 0.5));
      lines.push(`${pad}cho(${sec})`);
    } else if (stmt.type === "stem_read_sensors") {
      ctx.hasReadSensors = true;
      lines.push(`${pad}pm25 = doc_pm25()`);
      lines.push(`${pad}co2 = doc_co2()`);
      lines.push(`${pad}t = nhiet_do()`);
      lines.push(`${pad}h = do_am()`);
      lines.push(`${pad}if doc_di(1) == 1:`);
      lines.push(`${pad}    page = 1 - page`);
      lines.push(`${pad}aqi = tinh_aqi(pm25, co2)`);
      lines.push(
        `${pad}print(f"t={get_time():.1f}s PM2.5={pm25:.1f} CO2={co2:.0f} T={t:.1f}C H={h:.0f}% AQI={aqi['score']}")`
      );
    } else if (stmt.type === "stem_set_fan" || stmt.type === "stem_set_led" || stmt.type === "stem_set_buzzer") {
      lines.push(emitActuatorPython(stmt, pad));
    } else if (stmt.type === "stem_lcd_display") {
      const rawLine1 = String(stmt.getFieldValue("LINE1") ?? "Tram Quan Trac").slice(0, 16);
      const mode = stmt.getFieldValue("MODE") || "AUTO";
      const safeGreetingLit = JSON.stringify(rawLine1);
      const pmExpr = ctx.hasReadSensors ? "pm25" : "doc_pm25()";
      const co2Expr = ctx.hasReadSensors ? "co2" : "doc_co2()";
      const tExpr = ctx.hasReadSensors ? "t" : "nhiet_do()";
      const hExpr = ctx.hasReadSensors ? "h" : "do_am()";
      const aqiLabelExpr = ctx.hasReadSensors ? "aqi['label']" : `tinh_aqi(${pmExpr}, ${co2Expr})['label']`;

      if (mode === "ENV") {
        lines.push(`${pad}man_hinh(${safeGreetingLit}, f"PM:{int(${pmExpr})} CO2:{int(${co2Expr})}")`);
      } else if (mode === "TH") {
        lines.push(`${pad}man_hinh(f"T:{${tExpr}:.1f}C H:{int(${hExpr})}%", f"AQI:{${aqiLabelExpr}}")`);
      } else {
        lines.push(`${pad}if page == 0:`);
        lines.push(`${pad}    man_hinh(${safeGreetingLit}, f"PM:{int(${pmExpr})} CO2:{int(${co2Expr})}")`);
        lines.push(`${pad}else:`);
        lines.push(`${pad}    man_hinh(f"T:{${tExpr}:.1f}C H:{int(${hExpr})}%", f"AQI:{${aqiLabelExpr}}")`);
      }
    } else if (stmt.type === "stem_lcd_custom") {
      const l1 = JSON.stringify(String(stmt.getFieldValue("LINE1") ?? "").slice(0, 16));
      const l2 = JSON.stringify(String(stmt.getFieldValue("LINE2") ?? "").slice(0, 16));
      lines.push(`${pad}man_hinh(${l1}, ${l2})`);
    } else if (stmt.type === "stem_if_warn") {
      const conds = ["COND_PM", "COND_CO2", "COND_TEMP"]
        .map((inp) => stmt.getInputTargetBlock(inp))
        .filter(Boolean)
        .map((b) => cmpExpr(b, ctx));
      lines.push(`${pad}if ${conds.length > 0 ? conds.join(" or ") : "False"}:`);
      compileStatementChain(stmt.getInputTargetBlock("DO"), indentLevel + 1, ctx, lines);
    } else if (stmt.type === "stem_if_danger") {
      const conds = ["COND_PM", "COND_CO2"]
        .map((inp) => stmt.getInputTargetBlock(inp))
        .filter(Boolean)
        .map((b) => cmpExpr(b, ctx));
      lines.push(`${pad}if ${conds.length > 0 ? conds.join(" or ") : "False"}:`);
      compileStatementChain(stmt.getInputTargetBlock("DO"), indentLevel + 1, ctx, lines);
    }
  }
}

export function workspaceToPython(workspace, thresholds = {}, blocksCfg = {}, opts = {}) {
  void blocksCfg;
  const safeGreeting = String(thresholds.lcdLine1 || "Tram Quan Trac").replace(/"/g, '\\"');
  const root = getPreferredProgramRoot(workspace);
  if (!root) {
    return `# Hãy kéo khối "khi bấm ▶ chạy" ra khung bên dưới nhé\ngreeting = get_config("lcdGreeting", "${safeGreeting}")\npage = 0\npass\n`;
  }

  const bodyLines = [];
  const ctx = {
    instrumentBlocks: Boolean(opts.instrumentBlocks),
    hasReadSensors: false
  };
  const firstStmt = root.getNextBlock?.() || null;
  if (firstStmt) {
    compileStatementChain(firstStmt, 0, ctx, bodyLines);
  } else {
    bodyLines.push("pass");
  }

  const preamble = [
    "# Mã Python tự động sinh từ khối lệnh Scratch",
    `greeting = get_config("lcdGreeting", "${safeGreeting}")`,
    "page = 0",
    "pm25 = doc_pm25()",
    "co2 = doc_co2()",
    "t = nhiet_do()",
    "h = do_am()",
    "aqi = tinh_aqi(pm25, co2)"
  ];

  return [...preamble, "", ...bodyLines, ""].join("\n");
}

function tagSvgMetadata(workspace) {
  for (const block of workspace.getAllBlocks(false)) {
    const svg = block.getSvgRoot?.();
    if (svg) svg.dataset.blockType = block.type;
    if (block.type === "stem_cmp_pm25" || block.type === "stem_cmp_co2" || block.type === "stem_cmp_temp") {
      block.getField("THRESHOLD")?.getSvgRoot?.()?.removeAttribute("data-stem-field");
    }
  }

  const root = getPreferredProgramRoot(workspace);
  const activeBlocks = root ? collectBlocksInSubtree(root) : [];
  const cmpTags = findTaggedComparisons(activeBlocks);

  cmpTags.pmWarnBlock?.getField("THRESHOLD")?.getSvgRoot?.()?.setAttribute("data-stem-field", "pm25-warn");
  cmpTags.pmDangerBlock?.getField("THRESHOLD")?.getSvgRoot?.()?.setAttribute("data-stem-field", "pm25-danger");
  cmpTags.co2WarnBlock?.getField("THRESHOLD")?.getSvgRoot?.()?.setAttribute("data-stem-field", "co2-warn");
  cmpTags.co2DangerBlock?.getField("THRESHOLD")?.getSvgRoot?.()?.setAttribute("data-stem-field", "co2-danger");
  cmpTags.tempFanBlock?.getField("THRESHOLD")?.getSvgRoot?.()?.setAttribute("data-stem-field", "temp-fan");

  const lcdBlock = activeBlocks.find((b) => b.type === "stem_lcd_display");
  if (lcdBlock) {
    lcdBlock.getField("LINE1")?.getSvgRoot?.()?.setAttribute("data-stem-field", "lcd-line1");
    lcdBlock.getField("SEND_BTN")?.getSvgRoot?.()?.setAttribute("data-stem-field", "send-lcd-btn");
  }
}

function applyBlockValidationVisuals(workspace, errors = [], hints = []) {
  for (const b of workspace.getAllBlocks(false)) {
    b.getSvgRoot?.()?.classList.remove("stem-block-error");
    b.setWarningText?.(null);
  }

  const root = getPreferredProgramRoot(workspace);
  const activeBlocks = root ? collectBlocksInSubtree(root) : [];
  const cmpTags = findTaggedComparisons(activeBlocks);

  const pmErr = errors.find((e) => e.field === "pm25Danger");
  const co2Err = errors.find((e) => e.field === "co2Danger");
  if (pmErr && cmpTags.pmDangerBlock) {
    cmpTags.pmDangerBlock.setWarningText(pmErr.msg);
    cmpTags.pmDangerBlock.getSvgRoot?.()?.classList.add("stem-block-error");
  }
  if (co2Err && cmpTags.co2DangerBlock) {
    cmpTags.co2DangerBlock.setWarningText(co2Err.msg);
    cmpTags.co2DangerBlock.getSvgRoot?.()?.classList.add("stem-block-error");
  }

  for (const h of hints) {
    for (const id of h.blockIds || []) {
      const b = workspace.getBlockById(id);
      if (b && !b.getWarning()) {
        b.setWarningText(h.msg);
      }
    }
  }
}

/**
 * Interactive Scratch-style Blockly workspace (Zelos renderer) that compiles directly
 * into executable Python with live block execution tracing and friendly feedback.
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
        class="alert alert-warn block-validation-banner"
        id="block-hint-banner"
        data-testid="block-hint-banner"
        style="display:none"
      ></div>
      <div
        class="scratch-blockly-host"
        id="scratch-blockly-host"
        data-testid="scratch-blockly-workspace"
        aria-label="Không gian lập trình khối lệnh Scratch"
      ></div>
    </div>
  `;

  const host = document.getElementById("scratch-blockly-host");
  const errorEl = document.getElementById("block-validation-error");
  const hintEl = document.getElementById("block-hint-banner");

  const workspace = Blockly.inject(host, {
    renderer: "zelos",
    theme: getScratchTheme(getTheme()),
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
      startScale: 0.72,
      maxScale: 1.4,
      minScale: 0.36,
      scaleSpeed: 1.1
    }
  });

  function renderBanners(errors, hints) {
    if (errorEl) {
      if (!errors || errors.length === 0) {
        errorEl.style.display = "none";
        errorEl.innerHTML = "";
      } else {
        errorEl.style.display = "flex";
        errorEl.innerHTML = errors
          .map(
            (e) =>
              `<div style="display:flex;align-items:center;gap:0.4rem">${icon("alert-triangle", { size: 16 })} <span>${escapeHtml(e.msg)}</span></div>`
          )
          .join("");
      }
    }

    if (hintEl) {
      if (!hints || hints.length === 0) {
        hintEl.style.display = "none";
        hintEl.innerHTML = "";
      } else {
        hintEl.style.display = "flex";
        hintEl.innerHTML = hints
          .map(
            (h) =>
              `<div style="display:flex;align-items:center;gap:0.4rem">${icon("info", { size: 15 })} <span>${escapeHtml(h.msg)}</span></div>`
          )
          .join("");
      }
    }
  }

  function loadInitialState() {
    const initialJson =
      state.blocklyState && typeof state.blocklyState === "object"
        ? state.blocklyState
        : { blocks: { languageVersion: 0, blocks: [] } };
    Blockly.Events.disable();
    try {
      Blockly.serialization.workspaces.load(initialJson, workspace);
    } finally {
      Blockly.Events.enable();
    }
    tagSvgMetadata(workspace);
    const extracted = extractFromWorkspace(workspace, state.thresholds, state.blocks);
    applyBlockValidationVisuals(workspace, extracted.errors, extracted.hints);
    renderBanners(extracted.errors, extracted.hints);
    state.blocklyState = Blockly.serialization.workspaces.save(workspace);
    onChange?.({
      thresholds: extracted.thresholds,
      blocks: extracted.blocks,
      pythonCode: workspaceToPython(workspace, extracted.thresholds, extracted.blocks),
      executablePython: workspaceToPython(workspace, extracted.thresholds, extracted.blocks, {
        instrumentBlocks: true
      }),
      errors: extracted.errors,
      hints: extracted.hints,
      blocklyState: state.blocklyState
    });
  }

  let disposed = false;
  const unsubTheme = onThemeChange((mode) => {
    if (!disposed) {
      workspace.setTheme(getScratchTheme(mode));
    }
  });
  function fitWorkspace() {
    if (disposed) return;
    Blockly.svgResize(workspace);
    try {
      const rect = host.getBoundingClientRect();
      if (rect.width < 40 || rect.height < 40) return;
      workspace.zoomToFit();
      const targetScale = Math.min(workspace.scale * 0.94, 0.8);
      if (targetScale < workspace.scale || workspace.scale > 0.8) {
        workspace.setScale(Math.max(0.36, targetScale));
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
    applyBlockValidationVisuals(workspace, extracted.errors, extracted.hints);
    renderBanners(extracted.errors, extracted.hints);
    const serialized = Blockly.serialization.workspaces.save(workspace);
    const py = workspaceToPython(workspace, extracted.thresholds, extracted.blocks);
    const execPy = workspaceToPython(workspace, extracted.thresholds, extracted.blocks, {
      instrumentBlocks: true
    });
    onChange?.({
      thresholds: extracted.thresholds,
      blocks: extracted.blocks,
      pythonCode: py,
      executablePython: execPy,
      errors: extracted.errors,
      hints: extracted.hints,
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

  let lastHostHeight = host.clientHeight || 0;
  let resizeObs = null;
  if (typeof ResizeObserver !== "undefined") {
    resizeObs = new ResizeObserver(() => {
      if (disposed) return;
      Blockly.svgResize(workspace);
      const nextH = host.clientHeight || 0;
      if (nextH > 40 && Math.abs(nextH - lastHostHeight) > 40) {
        lastHostHeight = nextH;
        fitWorkspace();
      }
    });
    resizeObs.observe(host);
  }
  requestAnimationFrame(() => {
    lastHostHeight = host.clientHeight || 0;
    fitWorkspace();
  });

  let activeBlockId = null;

  function clearHighlights() {
    if (disposed) return;
    activeBlockId = null;
    for (const b of workspace.getAllBlocks(false)) {
      b.getSvgRoot?.()?.classList.remove("stem-block-active");
    }
  }

  function highlightBlock(blockId) {
    if (disposed || !blockId || blockId === activeBlockId) return;
    if (activeBlockId) {
      workspace.getBlockById(activeBlockId)?.getSvgRoot?.()?.classList.remove("stem-block-active");
    }
    activeBlockId = blockId;
    workspace.getBlockById(blockId)?.getSvgRoot?.()?.classList.add("stem-block-active");
  }

  function focusBlock(blockId) {
    if (disposed || !blockId) return false;
    const blk = workspace.getBlockById(blockId);
    if (!blk) return false;
    try {
      workspace.centerOnBlock?.(blockId);
    } catch {
      // ignore if centerOnBlock unavailable
    }
    try {
      blk.select?.();
    } catch {
      // ignore
    }
    highlightBlock(blockId);
    return true;
  }

  function getExecutablePython() {
    if (disposed) return "";
    const extracted = extractFromWorkspace(workspace, state.thresholds, state.blocks);
    return workspaceToPython(workspace, extracted.thresholds, extracted.blocks, {
      instrumentBlocks: true
    });
  }

  function getCleanPython() {
    if (disposed) return "";
    const extracted = extractFromWorkspace(workspace, state.thresholds, state.blocks);
    return workspaceToPython(workspace, extracted.thresholds, extracted.blocks, {
      instrumentBlocks: false
    });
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
    clearWorkspace() {
      if (disposed) return;
      Blockly.Events.disable();
      try {
        workspace.clear();
      } finally {
        Blockly.Events.enable();
      }
      syncWorkspaceState();
    },
    getExecutablePython,
    getCleanPython,
    highlightBlock,
    focusBlock,
    highlightFrame() {},
    clearHighlights,
    dispose() {
      if (disposed) return;
      disposed = true;
      unsubTheme();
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
