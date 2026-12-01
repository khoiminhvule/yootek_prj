import { F, FRAME_STRIDE } from "../sim/frameLayout.js";

function drawRoundedRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function numOr(val, fallback) {
  if (val === undefined || val === null || val === "") return fallback;
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * 4-channel oscilloscope chart renderer for Scenario #11 telemetry & DO outputs.
 */
export class OscilloscopePanel {
  constructor(canvases = {}) {
    this.canvases = canvases; // { ch1, ch2, ch3, ch4 }
    this.points = [];
    this.maxPoints = 720;
    this.lastT = -1;
    this.thresholds = {
      pmWarn: 100,
      pmDanger: 150,
      co2Warn: 1000,
      co2Danger: 1500,
      tempWarn: 32
    };
  }

  setCanvases(canvases) {
    this.canvases = canvases || {};
    this.draw();
  }

  setThresholds(thresholds = {}) {
    this.thresholds = {
      pmWarn: numOr(thresholds.pm25Warn ?? thresholds.pmWarn, 100),
      pmDanger: numOr(thresholds.pm25Danger ?? thresholds.pmDanger, 150),
      co2Warn: numOr(thresholds.co2Warn, 1000),
      co2Danger: numOr(thresholds.co2Danger, 1500),
      tempWarn: numOr(thresholds.tempFan ?? thresholds.tempWarn, 32)
    };
    this.draw();
  }

  hasWaveformData() {
    return this.points.length > 1;
  }

  clear() {
    this.points = [];
    this.lastT = -1;
    this.draw();
  }

  pushFrames(flatArray, count = 1) {
    for (let i = 0; i < count; i++) {
      const off = i * FRAME_STRIDE;
      const t = flatArray[off + F.T];
      if (t - this.lastT < 0.08 && this.points.length > 0) continue;
      this.lastT = t;
      this.points.push({
        t,
        pm25: flatArray[off + F.PM25],
        co2: flatArray[off + F.CO2],
        temp: flatArray[off + F.TEMP_C],
        hum: flatArray[off + F.HUM_PCT],
        fan: flatArray[off + F.FAN_SPEED],
        led: flatArray[off + F.LED_ON],
        buzzer: flatArray[off + F.BUZZER_ON],
        power: flatArray[off + F.FAN_POWER_W]
      });
      if (this.points.length > this.maxPoints) {
        this.points.shift();
      }
    }
    if (Object.values(this.canvases).some((c) => c && c.isConnected)) {
      this.draw();
    }
  }

  draw() {
    const th = this.thresholds;
    const pmMax = Math.max(250, Math.ceil((Math.max(th.pmWarn, th.pmDanger) * 1.25) / 50) * 50);
    const co2Max = Math.max(2200, Math.ceil((Math.max(th.co2Warn, th.co2Danger) * 1.25) / 200) * 200);

    this.#drawChannel(this.canvases.ch1, {
      title: "Kênh 1: Bụi mịn PM2.5",
      unit: "µg/m³",
      minY: 0,
      maxY: pmMax,
      guides: [
        { y: th.pmWarn, color: "#facc15", bg: "rgba(66, 32, 6, 0.92)", textColor: "#fde047", label: `Cảnh báo ${th.pmWarn}` },
        { y: th.pmDanger, color: "#f87171", bg: "rgba(69, 10, 10, 0.92)", textColor: "#fecaca", label: `Nguy hại ${th.pmDanger}` }
      ],
      series: [{ key: "pm25", color: "#38bdf8", width: 2.2 }],
      formatReadout: (latest) => `${Number(latest.pm25 ?? 0).toFixed(1)} µg/m³`
    });

    this.#drawChannel(this.canvases.ch2, {
      title: "Kênh 2: Khí CO₂",
      unit: "ppm",
      minY: 400,
      maxY: co2Max,
      guides: [
        { y: th.co2Warn, color: "#facc15", bg: "rgba(66, 32, 6, 0.92)", textColor: "#fde047", label: `Cảnh báo ${th.co2Warn}` },
        { y: th.co2Danger, color: "#f87171", bg: "rgba(69, 10, 10, 0.92)", textColor: "#fecaca", label: `Nguy hại ${th.co2Danger}` }
      ],
      series: [{ key: "co2", color: "#fbbf24", width: 2.2 }],
      formatReadout: (latest) => `${Math.round(latest.co2 ?? 400)} ppm`
    });

    this.#drawChannel(this.canvases.ch3, {
      title: "Kênh 3: Nhiệt độ & Độ ẩm",
      unit: "°C / %",
      minY: 0,
      maxY: 100,
      guides: [
        { y: th.tempWarn, color: "#fb923c", bg: "rgba(67, 20, 7, 0.92)", textColor: "#fed7aa", label: `Cảnh báo ${th.tempWarn}°C` }
      ],
      series: [
        { key: "temp", color: "#fb7185", width: 2.2, label: "Nhiệt °C" },
        { key: "hum", color: "#34d399", width: 2, label: "Ẩm %" }
      ],
      formatReadout: (latest) => `${Number(latest.temp ?? 0).toFixed(1)}°C · ${Math.round(latest.hum ?? 0)}%`
    });

    this.#drawChannel4(this.canvases.ch4);
  }

  #prepCanvas(canvas) {
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return null;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(rect.width);
    const h = Math.round(rect.height);
    const targetW = Math.round(w * dpr);
    const targetH = Math.round(h * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w, h };
  }

  #drawGridAndHeader(ctx, w, padL, padR, padT, plotW, plotH, title, readoutText, readoutColor) {
    ctx.fillStyle = "#090d16";
    ctx.fillRect(0, 0, w, padT + plotH + 24);

    ctx.strokeStyle = "rgba(148, 163, 184, 0.14)";
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const y = padT + (plotH / 4) * i;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + plotW, y);
      ctx.stroke();
    }
    for (let i = 1; i < 4; i++) {
      const x = padL + (plotW / 4) * i;
      ctx.beginPath();
      ctx.moveTo(x, padT);
      ctx.lineTo(x, padT + plotH);
      ctx.stroke();
    }
    ctx.strokeStyle = "rgba(148, 163, 184, 0.24)";
    ctx.strokeRect(padL, padT, plotW, plotH);

    // X-axis time ticks along bottom
    const pts = this.points;
    const hasRun = pts.length > 1;
    const tMin = hasRun ? pts[0].t : 0;
    const tEnd = hasRun ? pts[pts.length - 1].t : 60;
    const tSpan = Math.max(1, tEnd - tMin);
    const tMid = tMin + tSpan / 2;

    ctx.fillStyle = hasRun ? "#cbd5e1" : "#64748b";
    ctx.font = '500 10px "JetBrains Mono", monospace';
    ctx.textBaseline = "top";
    ctx.textAlign = "left";
    ctx.fillText(`${tMin.toFixed(1)}s`, padL, padT + plotH + 6);
    ctx.textAlign = "center";
    ctx.fillText(`${tMid.toFixed(1)}s`, padL + plotW / 2, padT + plotH + 6);
    ctx.textAlign = "right";
    ctx.fillText(`${tEnd.toFixed(1)}s`, padL + plotW, padT + plotH + 6);

    // Title & top-right live readout
    ctx.fillStyle = "#f1f5f9";
    ctx.font = '600 12.5px "Be Vietnam Pro", sans-serif';
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(title, 10, 15);

    ctx.fillStyle = readoutText && readoutText !== "—" ? readoutColor : "#64748b";
    ctx.font = '700 13px "JetBrains Mono", monospace';
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.fillText(readoutText || "—", w - 10, 15);

    return { tMin, tSpan };
  }

  #drawChannel(canvas, cfg) {
    const prep = this.#prepCanvas(canvas);
    if (!prep) return;
    const { ctx, w, h } = prep;

    const padL = 44;
    const padR = 12;
    const padT = 28;
    const padB = 24;
    const plotW = Math.max(10, w - padL - padR);
    const plotH = Math.max(10, h - padT - padB);

    const pts = this.points;
    const readout = pts.length > 0 && cfg.formatReadout ? cfg.formatReadout(pts[pts.length - 1]) : "—";
    const { tMin, tSpan } = this.#drawGridAndHeader(
      ctx,
      w,
      padL,
      padR,
      padT,
      plotW,
      plotH,
      cfg.title,
      readout,
      cfg.series[0].color
    );

    const mapY = (val) => {
      const norm = (val - cfg.minY) / Math.max(1e-6, cfg.maxY - cfg.minY);
      const clamped = Math.max(0, Math.min(1, norm));
      return padT + (1 - clamped) * plotH;
    };

    const midY = (cfg.minY + cfg.maxY) / 2;
    const yTicks = [
      { val: cfg.maxY, y: padT + 4 },
      { val: midY, y: padT + plotH / 2 },
      { val: cfg.minY, y: padT + plotH - 2 }
    ];
    ctx.fillStyle = "#94a3b8";
    ctx.font = '500 10px "JetBrains Mono", monospace';
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (const tick of yTicks) {
      ctx.fillText(String(Math.round(tick.val)), padL - 5, tick.y);
    }

    if (cfg.unit) {
      ctx.save();
      ctx.translate(10, padT + plotH / 2);
      ctx.rotate(-Math.PI / 2);
      ctx.fillStyle = "#94a3b8";
      ctx.font = '600 9.5px "Be Vietnam Pro", sans-serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(cfg.unit, 0, 0);
      ctx.restore();
    }

    // Threshold guides with solid tinted pill labels
    const placedPills = [];
    for (const g of cfg.guides) {
      if (g.y < cfg.minY || g.y > cfg.maxY) continue;
      const gy = mapY(g.y);
      ctx.save();
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = g.color;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(padL, gy);
      ctx.lineTo(padL + plotW, gy);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.font = '600 10px "Be Vietnam Pro", sans-serif';
      const textW = ctx.measureText(g.label).width;
      const pillW = Math.min(plotW - 8, textW + 12);
      const pillH = 16;
      const pillX = padL + plotW - pillW - 5;
      let pillY = gy - pillH - 3;
      if (pillY < padT + 2) pillY = gy + 3;
      for (const prev of placedPills) {
        if (Math.abs(pillY - prev.y) < pillH + 2 && Math.abs(pillX - prev.x) < pillW) {
          pillY = gy + 3;
          if (pillY + pillH > padT + plotH - 2) {
            pillY = Math.max(padT + 2, prev.y - pillH - 3);
          }
        }
      }
      placedPills.push({ x: pillX, y: pillY });

      ctx.fillStyle = g.bg || "rgba(15, 23, 42, 0.92)";
      ctx.strokeStyle = g.color;
      ctx.lineWidth = 1;
      drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 4);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = g.textColor || g.color;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(g.label, pillX + pillW / 2, pillY + pillH / 2 + 0.5);
      ctx.restore();
    }

    // Series traces
    if (pts.length > 1) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(padL, padT, plotW, plotH);
      ctx.clip();

      for (const s of cfg.series) {
        ctx.strokeStyle = s.color;
        ctx.lineWidth = s.width;
        ctx.lineJoin = "round";
        ctx.beginPath();
        for (let i = 0; i < pts.length; i++) {
          const x = padL + ((pts[i].t - tMin) / tSpan) * plotW;
          const rawVal = Number(pts[i][s.key] ?? 0) * (s.scale ?? 1) + (s.offset ?? 0);
          const y = mapY(rawVal);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      ctx.restore();
    }

    // Legend chips (Ch3)
    const legendItems = cfg.series.filter((s) => s.label);
    if (legendItems.length > 1) {
      this.#drawLegend(ctx, legendItems, padL, padT, plotW);
    }
  }

  /**
   * Channel 4: Dual-axis chart separating crisp 0/1 step square waves (left axis: Quạt, Đèn, Còi)
   * from Power W on an independent right Y-axis.
   */
  #drawChannel4(canvas) {
    const prep = this.#prepCanvas(canvas);
    if (!prep) return;
    const { ctx, w, h } = prep;

    const padL = 48;
    const padR = 42;
    const padT = 28;
    const padB = 24;
    const plotW = Math.max(10, w - padL - padR);
    const plotH = Math.max(10, h - padT - padB);

    const pts = this.points;
    const latest = pts.length > 0 ? pts[pts.length - 1] : null;
    const readout = latest
      ? `${latest.fan > 0.5 ? "1" : "0"}/${latest.led > 0.5 ? "1" : "0"}/${latest.buzzer > 0.5 ? "1" : "0"} · ${Number(latest.power ?? 0).toFixed(1)}W`
      : "—";

    const { tMin, tSpan } = this.#drawGridAndHeader(
      ctx,
      w,
      padL,
      padR,
      padT,
      plotW,
      plotH,
      "Kênh 4: Trạng thái 0/1 (Trái) & Công suất W (Phải)",
      readout,
      "#a78bfa"
    );

    const digitalLanes = [
      { key: "fan", label: "Quạt", color: "#38bdf8", topFrac: 0.06, botFrac: 0.3 },
      { key: "led", label: "Đèn", color: "#facc15", topFrac: 0.37, botFrac: 0.61 },
      { key: "buzzer", label: "Còi", color: "#f87171", topFrac: 0.68, botFrac: 0.92 }
    ];

    // Left Y-axis lane guides & labels (0/1 step rails)
    ctx.font = '600 9.5px "Be Vietnam Pro", sans-serif';
    for (const lane of digitalLanes) {
      const y1 = padT + lane.topFrac * plotH;
      const y0 = padT + lane.botFrac * plotH;
      const yMid = (y1 + y0) / 2;

      ctx.strokeStyle = "rgba(148, 163, 184, 0.16)";
      ctx.setLineDash([2, 3]);
      ctx.beginPath();
      ctx.moveTo(padL, y0);
      ctx.lineTo(padL + plotW, y0);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = lane.color;
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      ctx.fillText(lane.label, padL - 12, yMid);

      ctx.fillStyle = "#64748b";
      ctx.font = '500 8px "JetBrains Mono", monospace';
      ctx.fillText("1", padL - 4, y1 + 2);
      ctx.fillText("0", padL - 4, y0);
      ctx.font = '600 9.5px "Be Vietnam Pro", sans-serif';
    }

    // Independent right Y-axis for Power (W)
    const peakPower = pts.reduce((acc, p) => Math.max(acc, Number(p.power || 0)), 0);
    const maxW = Math.max(6, Math.ceil(peakPower / 2) * 2);
    const midW = maxW / 2;
    const mapPowerY = (val) => {
      const norm = Math.max(0, Math.min(1, Number(val || 0) / maxW));
      return padT + (1 - norm) * plotH;
    };

    ctx.fillStyle = "#c4b5fd";
    ctx.font = '600 9.5px "JetBrains Mono", monospace';
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(`${maxW}W`, padL + plotW + 5, padT + 4);
    ctx.fillText(`${midW}W`, padL + plotW + 5, padT + plotH / 2);
    ctx.fillText("0W", padL + plotW + 5, padT + plotH - 2);

    ctx.save();
    ctx.translate(w - 8, padT + plotH / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillStyle = "#a78bfa";
    ctx.font = '600 9px "Be Vietnam Pro", sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("Công suất (W)", 0, 0);
    ctx.restore();

    if (pts.length > 1) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(padL, padT, plotW, plotH);
      ctx.clip();

      // Step square waves for Quạt, Đèn, Còi on left axis
      for (const lane of digitalLanes) {
        const yHigh = padT + lane.topFrac * plotH;
        const yLow = padT + lane.botFrac * plotH;
        ctx.strokeStyle = lane.color;
        ctx.lineWidth = 2;
        ctx.lineJoin = "miter";
        ctx.beginPath();
        let prevY = Number(pts[0][lane.key] ?? 0) > 0.5 ? yHigh : yLow;
        const x0 = padL + ((pts[0].t - tMin) / tSpan) * plotW;
        ctx.moveTo(x0, prevY);
        for (let i = 1; i < pts.length; i++) {
          const x = padL + ((pts[i].t - tMin) / tSpan) * plotW;
          const y = Number(pts[i][lane.key] ?? 0) > 0.5 ? yHigh : yLow;
          ctx.lineTo(x, prevY);
          if (y !== prevY) ctx.lineTo(x, y);
          prevY = y;
        }
        ctx.stroke();
      }

      // Smooth right-axis trace for Power (W)
      ctx.strokeStyle = "#a78bfa";
      ctx.lineWidth = 1.9;
      ctx.lineJoin = "round";
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        const x = padL + ((pts[i].t - tMin) / tSpan) * plotW;
        const y = mapPowerY(pts[i].power);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();
    }

    this.#drawLegend(
      ctx,
      [
        { label: "Quạt", color: "#38bdf8" },
        { label: "Đèn", color: "#facc15" },
        { label: "Còi", color: "#f87171" },
        { label: "W (phải)", color: "#a78bfa" }
      ],
      padL,
      padT,
      plotW
    );
  }

  #drawLegend(ctx, legendItems, padL, padT, plotW) {
    let lx = padL + 6;
    const ly = padT + 5;
    ctx.font = '600 9.5px "Be Vietnam Pro", sans-serif';
    for (const s of legendItems) {
      const tw = ctx.measureText(s.label).width;
      const bw = tw + 18;
      if (lx + bw > padL + plotW - 10) break;
      ctx.fillStyle = "rgba(15, 23, 42, 0.86)";
      ctx.strokeStyle = "rgba(148, 163, 184, 0.25)";
      ctx.lineWidth = 1;
      drawRoundedRect(ctx, lx, ly, bw, 15, 4);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = s.color;
      ctx.beginPath();
      ctx.arc(lx + 7, ly + 7.5, 3, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#e2e8f0";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(s.label, lx + 13, ly + 8);
      lx += bw + 4;
    }
  }
}
