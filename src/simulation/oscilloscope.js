import { F, FRAME_STRIDE } from "../sim/frameLayout.js";

/**
 * 4-channel oscilloscope chart renderer for Scenario #11 telemetry & DO outputs.
 */
export class OscilloscopePanel {
  constructor(canvases = {}) {
    this.canvases = canvases; // { ch1, ch2, ch3, ch4 }
    this.points = [];
    this.maxPoints = 720;
    this.lastT = -1;
  }

  setCanvases(canvases) {
    this.canvases = canvases || {};
    this.draw();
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
    if (this.canvases.ch1 && this.canvases.ch1.isConnected) {
      this.draw();
    }
  }

  draw() {
    this.#drawChannel(this.canvases.ch1, {
      title: "Kênh 1: Bụi mịn PM2.5 (µg/m³)",
      minY: 0,
      maxY: 250,
      guides: [
        { y: 100, color: "#facc15", label: "100" },
        { y: 150, color: "#ef4444", label: "150" }
      ],
      series: [{ key: "pm25", color: "#38bdf8", width: 2 }]
    });

    this.#drawChannel(this.canvases.ch2, {
      title: "Kênh 2: Khí CO₂ (ppm)",
      minY: 400,
      maxY: 2200,
      guides: [
        { y: 1000, color: "#facc15", label: "1000" },
        { y: 1500, color: "#ef4444", label: "1500" }
      ],
      series: [{ key: "co2", color: "#fbbf24", width: 2 }]
    });

    this.#drawChannel(this.canvases.ch3, {
      title: "Kênh 3: Nhiệt độ (°C) & Độ ẩm (%RH)",
      minY: 0,
      maxY: 100,
      guides: [{ y: 32, color: "#f97316", label: "32°C" }],
      series: [
        { key: "temp", color: "#fb7185", width: 2 },
        { key: "hum", color: "#34d399", width: 1.8 }
      ]
    });

    this.#drawChannel(this.canvases.ch4, {
      title: "Kênh 4: DO1 Quạt · DO2 Đèn · DO3 Còi · Công suất (W)",
      minY: 0,
      maxY: 6,
      guides: [],
      series: [
        { key: "fan", color: "#38bdf8", width: 2, scale: 1.5, offset: 0.2 },
        { key: "led", color: "#facc15", width: 1.8, scale: 1.2, offset: 2.0 },
        { key: "buzzer", color: "#ef4444", width: 1.8, scale: 1.1, offset: 3.5 },
        { key: "power", color: "#a78bfa", width: 1.5 }
      ]
    });
  }

  #drawChannel(canvas, cfg) {
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(200, Math.round(rect.width || canvas.width || 240));
    const h = Math.max(96, Math.round(rect.height || canvas.height || 112));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.fillStyle = "#090d16";
    ctx.fillRect(0, 0, w, h);

    // Subtle grid
    ctx.strokeStyle = "rgba(148, 163, 184, 0.12)";
    ctx.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
      const y = (h / 4) * i;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    const mapY = (val) => {
      const norm = (val - cfg.minY) / Math.max(1e-6, cfg.maxY - cfg.minY);
      return h - 10 - Math.max(0, Math.min(1, norm)) * (h - 28);
    };

    // Threshold guides
    for (const g of cfg.guides) {
      const gy = mapY(g.y);
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = g.color;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(w, gy);
      ctx.stroke();
      ctx.fillStyle = g.color;
      ctx.font = '10px "JetBrains Mono", monospace';
      ctx.fillText(g.label, w - 34, Math.max(12, gy - 3));
      ctx.restore();
    }

    // Series traces
    const pts = this.points;
    if (pts.length > 1) {
      const tMin = pts[0].t;
      const tSpan = Math.max(1, pts[pts.length - 1].t - tMin);

      for (const s of cfg.series) {
        ctx.strokeStyle = s.color;
        ctx.lineWidth = s.width;
        ctx.beginPath();
        for (let i = 0; i < pts.length; i++) {
          const x = ((pts[i].t - tMin) / tSpan) * (w - 8) + 4;
          const rawVal = Number(pts[i][s.key] ?? 0) * (s.scale ?? 1) + (s.offset ?? 0);
          const y = mapY(rawVal);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    }

    // Header label + latest value
    ctx.fillStyle = "#e2e8f0";
    ctx.font = '600 10.5px "Be Vietnam Pro", sans-serif';
    ctx.fillText(cfg.title, 6, 13);

    if (pts.length > 0) {
      const latest = pts[pts.length - 1];
      const firstKey = cfg.series[0].key;
      const valText = Number(latest[firstKey] ?? 0).toFixed(firstKey === "co2" ? 0 : 1);
      ctx.fillStyle = cfg.series[0].color;
      ctx.font = '700 11px "JetBrains Mono", monospace';
      ctx.fillText(valText, w - 42, 13);
    }
  }
}
