/**
 * Shared REST API client, SSE EventSource singleton, and UI toast / formatting helpers.
 */

export class ApiError extends Error {
  constructor(status, code, message, details = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export async function apiRequest(path, { method = "GET", body, headers = {}, isFormData = false } = {}) {
  const fetchOpts = {
    method,
    headers: isFormData
      ? { ...headers }
      : {
          ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
          ...headers
        }
  };

  if (body !== undefined) {
    fetchOpts.body = isFormData ? body : JSON.stringify(body);
  }

  const res = await fetch(path, fetchOpts);
  if (res.status === 204) {
    return null;
  }

  const contentType = res.headers.get("content-type") || "";
  const isJson = contentType.includes("application/json");
  const data = isJson ? await res.json().catch(() => null) : await res.text().catch(() => "");

  if (!res.ok) {
    const errObj = data && typeof data === "object" && data.error ? data.error : null;
    throw new ApiError(
      res.status,
      errObj?.code || `HTTP_${res.status}`,
      errObj?.message || (typeof data === "string" && data) || `Lỗi HTTP ${res.status}`,
      errObj?.details || {}
    );
  }

  return data;
}

export const dioramasApi = {
  list: () => apiRequest("/api/dioramas"),
  get: (id) => apiRequest(`/api/dioramas/${encodeURIComponent(id)}`),
  create: (payload) => apiRequest("/api/dioramas", { method: "POST", body: payload }),
  fromTemplate: (payload) => apiRequest("/api/dioramas/from-template", { method: "POST", body: payload }),
  patch: (id, payload) => apiRequest(`/api/dioramas/${encodeURIComponent(id)}`, { method: "PATCH", body: payload }),
  delete: (id) => apiRequest(`/api/dioramas/${encodeURIComponent(id)}`, { method: "DELETE" }),
  getView: (id) => apiRequest(`/api/dioramas/${encodeURIComponent(id)}/view`),
  uploadModel: (id, file) => {
    const form = new FormData();
    form.append("file", file);
    return apiRequest(`/api/dioramas/${encodeURIComponent(id)}/model`, {
      method: "POST",
      body: form,
      isFormData: true
    });
  },
  setModelUrl: (id, modelUrl) =>
    apiRequest(`/api/dioramas/${encodeURIComponent(id)}/model`, { method: "POST", body: { modelUrl } }),
  deleteModel: (id) => apiRequest(`/api/dioramas/${encodeURIComponent(id)}/model`, { method: "DELETE" }),
  attachGateway: (id, gatewayId) =>
    apiRequest(`/api/dioramas/${encodeURIComponent(id)}/gateways/${encodeURIComponent(gatewayId)}`, {
      method: "PUT"
    }),
  detachGateway: (id, gatewayId) =>
    apiRequest(`/api/dioramas/${encodeURIComponent(id)}/gateways/${encodeURIComponent(gatewayId)}`, {
      method: "DELETE"
    }),
  bindObject: (id, objectName, deviceId) =>
    apiRequest(`/api/dioramas/${encodeURIComponent(id)}/bindings/${encodeURIComponent(objectName)}`, {
      method: "PUT",
      body: { deviceId }
    }),
  unbindObject: (id, objectName) =>
    apiRequest(`/api/dioramas/${encodeURIComponent(id)}/bindings/${encodeURIComponent(objectName)}`, {
      method: "DELETE"
    }),
  bindAnimation: (id, clipName, deviceId, trigger = "WHILE_ON") =>
    apiRequest(`/api/dioramas/${encodeURIComponent(id)}/animations/${encodeURIComponent(clipName)}`, {
      method: "PUT",
      body: { deviceId, trigger }
    }),
  unbindAnimation: (id, clipName) =>
    apiRequest(`/api/dioramas/${encodeURIComponent(id)}/animations/${encodeURIComponent(clipName)}`, {
      method: "DELETE"
    }),
  bindTopic: (id, objectName, topicId) =>
    apiRequest(`/api/dioramas/${encodeURIComponent(id)}/topics/${encodeURIComponent(objectName)}`, {
      method: "PUT",
      body: { topicId }
    }),
  activateScenario: (id, scenarioId, mode = "autonomous") =>
    apiRequest(`/api/dioramas/${encodeURIComponent(id)}/scenario/activate`, {
      method: "POST",
      body: { scenarioId, mode }
    }),
  deactivateScenario: (id) =>
    apiRequest(`/api/dioramas/${encodeURIComponent(id)}/scenario/deactivate`, { method: "POST", body: {} }),
  sendStimuli: (id, payload) =>
    apiRequest(`/api/dioramas/${encodeURIComponent(id)}/stimuli`, { method: "POST", body: payload })
};

export const gatewaysApi = {
  list: () => apiRequest("/api/gateways"),
  get: (id) => apiRequest(`/api/gateways/${encodeURIComponent(id)}`),
  create: (payload) => apiRequest("/api/gateways", { method: "POST", body: payload }),
  patch: (id, payload) => apiRequest(`/api/gateways/${encodeURIComponent(id)}`, { method: "PATCH", body: payload }),
  delete: (id) => apiRequest(`/api/gateways/${encodeURIComponent(id)}`, { method: "DELETE" }),
  probe: (macAddress) => apiRequest("/api/gateways/probe", { method: "POST", body: { macAddress } }),
  rescan: (id) => apiRequest(`/api/gateways/${encodeURIComponent(id)}/rescan`, { method: "POST", body: {} })
};

export const middlewareApi = {
  getConfig: () => apiRequest("/api/middleware/config"),
  updateBroker: (payload) =>
    apiRequest("/api/middleware/config/broker", {
      method: "PATCH",
      body: payload
    }),
  updatePort: (port, payload) =>
    apiRequest(`/api/middleware/config/ports/${encodeURIComponent(port)}`, {
      method: "PUT",
      body: payload
    }),
  updateAllPorts: (ports) =>
    apiRequest("/api/middleware/config/ports", {
      method: "PUT",
      body: { ports }
    }),
  updateRuntime: (payload) =>
    apiRequest("/api/middleware/config/runtime", {
      method: "PATCH",
      body: payload
    }),
  reset: () => apiRequest("/api/middleware/config/reset", { method: "POST", body: {} }),
  test: (action, params = {}) =>
    apiRequest("/api/middleware/test", {
      method: "POST",
      body: { action, ...params }
    })
};

export const devicesApi = {
  list: (query = {}) => {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== null && v !== "") params.set(k, String(v));
    }
    const qs = params.toString();
    return apiRequest(`/api/devices${qs ? `?${qs}` : ""}`);
  },
  get: (id) => apiRequest(`/api/devices/${encodeURIComponent(id)}`),
  create: (payload) => apiRequest("/api/devices", { method: "POST", body: payload }),
  patch: (id, payload) => apiRequest(`/api/devices/${encodeURIComponent(id)}`, { method: "PATCH", body: payload }),
  delete: (id) => apiRequest(`/api/devices/${encodeURIComponent(id)}`, { method: "DELETE" }),
  toggle: (id) => apiRequest(`/api/devices/${encodeURIComponent(id)}/toggle`, { method: "POST", body: {} }),
  set: (id, attr, value) =>
    apiRequest(`/api/devices/${encodeURIComponent(id)}/set`, { method: "POST", body: { attr, value } }),
  lcd: (id, lines) =>
    apiRequest(`/api/devices/${encodeURIComponent(id)}/lcd`, { method: "POST", body: { lines } }),
  assignPort: (id, attrKey, payload) =>
    apiRequest(`/api/devices/${encodeURIComponent(id)}/ports/${encodeURIComponent(attrKey)}`, {
      method: "PUT",
      body: payload
    }),
  clearPort: (id, attrKey) =>
    apiRequest(`/api/devices/${encodeURIComponent(id)}/ports/${encodeURIComponent(attrKey)}`, {
      method: "DELETE"
    }),
  simulate: (id, attrs) =>
    apiRequest(`/api/devices/${encodeURIComponent(id)}/simulate`, { method: "POST", body: { attrs } }),
  telemetry: (id, query = {}) => {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== null && v !== "") params.set(k, String(v));
    }
    const qs = params.toString();
    return apiRequest(`/api/devices/${encodeURIComponent(id)}/telemetry${qs ? `?${qs}` : ""}`);
  }
};

export const catalogApi = {
  listTemplates: (level) =>
    apiRequest(`/api/templates${level ? `?level=${encodeURIComponent(level)}` : ""}`),
  getTemplate: (slugOrId) => apiRequest(`/api/templates/${encodeURIComponent(slugOrId)}`),
  listScenarios: (templateId) =>
    apiRequest(`/api/scenarios${templateId ? `?templateId=${encodeURIComponent(templateId)}` : ""}`),
  getScenario: (slugOrId) => apiRequest(`/api/scenarios/${encodeURIComponent(slugOrId)}`),
  updateScenario: (id, payload) =>
    apiRequest(`/api/scenarios/${encodeURIComponent(id)}`, { method: "PUT", body: payload }),
  createRun: (scenarioId, payload) =>
    apiRequest(`/api/scenarios/${encodeURIComponent(scenarioId)}/runs`, { method: "POST", body: payload }),
  listRuns: (scenarioId) => apiRequest(`/api/scenarios/${encodeURIComponent(scenarioId)}/runs`),
  listTopics: () => apiRequest("/api/learning-topics"),
  getTopic: (id) => apiRequest(`/api/learning-topics/${encodeURIComponent(id)}`),
  getMeta: () => apiRequest("/api/meta"),
  getHealth: () => apiRequest("/api/health")
};

const SSE_EVENTS = [
  "device.updated",
  "gateway.updated",
  "telemetry",
  "diorama.updated",
  "scenario.event",
  "command.updated",
  "middleware_event"
];

class SseClient {
  #source = null;
  #status = "connecting";
  #listeners = new Map();
  #statusListeners = new Set();
  #reconnectTimer = null;
  #reconnectDelayMs = 1000;
  #closed = false;
  #pagehideBound = false;

  getStatus() {
    return this.#status;
  }

  #setStatus(next) {
    if (this.#status === next) return;
    this.#status = next;
    for (const fn of this.#statusListeners) {
      try {
        fn(next);
      } catch {
        // ignore listener errors
      }
    }
  }

  #scheduleReconnect() {
    if (this.#closed || this.#reconnectTimer) return;
    const delay = this.#reconnectDelayMs;
    this.#reconnectDelayMs = delay < 2000 ? 2000 : 5000;
    this.#reconnectTimer = setTimeout(() => {
      this.#reconnectTimer = null;
      if (!this.#closed) {
        this.start();
      }
    }, delay);
  }

  start() {
    if (this.#source || typeof EventSource === "undefined") return;
    this.#closed = false;
    if (this.#reconnectTimer) {
      clearTimeout(this.#reconnectTimer);
      this.#reconnectTimer = null;
    }
    if (!this.#pagehideBound && typeof window !== "undefined") {
      this.#pagehideBound = true;
      window.addEventListener("pagehide", () => this.close());
    }

    this.#setStatus("connecting");
    const es = new EventSource("/api/devices/events");
    this.#source = es;

    es.onopen = () => {
      this.#reconnectDelayMs = 1000;
      this.#setStatus("connected");
    };

    es.onerror = () => {
      if (this.#closed) return;
      if (es.readyState === EventSource.CLOSED) {
        this.#setStatus("disconnected");
        try {
          es.close();
        } catch {
          // ignore
        }
        if (this.#source === es) {
          this.#source = null;
        }
        this.#scheduleReconnect();
      } else {
        this.#setStatus("connecting");
      }
    };

    for (const evtName of SSE_EVENTS) {
      es.addEventListener(evtName, (evt) => {
        const handlers = this.#listeners.get(evtName);
        if (!handlers || handlers.size === 0) return;
        let parsed = null;
        try {
          parsed = JSON.parse(evt.data);
        } catch {
          parsed = evt.data;
        }
        for (const fn of [...handlers]) {
          try {
            fn(parsed);
          } catch (err) {
            console.error(`[sse] handler error for ${evtName}:`, err);
          }
        }
      });
    }
  }

  close() {
    this.#closed = true;
    if (this.#reconnectTimer) {
      clearTimeout(this.#reconnectTimer);
      this.#reconnectTimer = null;
    }
    if (this.#source) {
      try {
        this.#source.close();
      } catch {
        // ignore
      }
      this.#source = null;
    }
    this.#setStatus("disconnected");
  }

  on(eventName, fn) {
    this.start();
    if (!this.#listeners.has(eventName)) {
      this.#listeners.set(eventName, new Set());
    }
    this.#listeners.get(eventName).add(fn);
    return () => {
      this.#listeners.get(eventName)?.delete(fn);
    };
  }

  onStatus(fn) {
    this.#statusListeners.add(fn);
    fn(this.#status);
    return () => {
      this.#statusListeners.delete(fn);
    };
  }
}

export const sseClient = new SseClient();

export function showToast(message, type = "info", durationMs = 3600) {
  const root = document.getElementById("toast-root");
  if (!root) return;

  const toast = document.createElement("div");
  toast.className = `toast toast-${type}`;
  toast.textContent = message;
  root.appendChild(toast);

  const remove = () => {
    toast.classList.add("toast-hide");
    setTimeout(() => toast.remove(), 220);
  };

  setTimeout(remove, durationMs);
}

export function escapeHtml(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function formatTimeAgo(isoOrDate) {
  if (!isoOrDate) return "Chưa có dữ liệu";
  const d = new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString("vi-VN", { hour12: false });
}
