import "./style.css";
import { sseClient } from "./api/client.js";
import { renderDioramaList } from "./dioramas/dioramaList.js";
import { renderDioramaDetail } from "./dioramas/dioramaDetail.js";
import { renderDioramaModelView } from "./dioramas/dioramaModelView.js";
import { renderGatewaysList, renderGatewayDetail } from "./dioramas/gatewaysView.js";
import { renderDevicesList, renderDeviceDetail } from "./dioramas/devicesView.js";
import { renderLearningTopicsView, renderTemplatesView } from "./dioramas/templatesAndTopics.js";
import { renderSimulationStudio } from "./simulation/studioView.js";

const ROUTES = [
  { pattern: /^\/dioramas\/?$/, handler: renderDioramaList, web: "dioramas" },
  { pattern: /^\/dioramas\/([^/]+)\/view\/?$/, handler: (el, ctx) => renderDioramaModelView(el, { ...ctx, mode: "view" }), web: "dioramas", keys: ["id"] },
  { pattern: /^\/dioramas\/([^/]+)\/model\/?$/, handler: (el, ctx) => renderDioramaModelView(el, { ...ctx, mode: "model" }), web: "dioramas", keys: ["id"] },
  { pattern: /^\/dioramas\/([^/]+)\/?$/, handler: renderDioramaDetail, web: "dioramas", keys: ["id"] },
  { pattern: /^\/gateways\/?$/, handler: renderGatewaysList, web: "dioramas" },
  { pattern: /^\/gateways\/([^/]+)\/?$/, handler: renderGatewayDetail, web: "dioramas", keys: ["id"] },
  { pattern: /^\/devices\/?$/, handler: renderDevicesList, web: "dioramas" },
  { pattern: /^\/devices\/([^/]+)\/?$/, handler: renderDeviceDetail, web: "dioramas", keys: ["id"] },
  { pattern: /^\/diorama-templates\/?$/, handler: renderTemplatesView, web: "dioramas" },
  { pattern: /^\/learning-topics\/?$/, handler: renderLearningTopicsView, web: "dioramas" },
  { pattern: /^\/simulation\/?$/, handler: renderSimulationStudio, web: "simulation" }
];

const appRoot = document.getElementById("app");
let activeCleanup = null;

function resolvePath() {
  if (window.location.hash && window.location.hash.startsWith("#/")) {
    const clean = window.location.hash.slice(1);
    window.history.replaceState(null, "", clean);
  }
  const path = window.location.pathname || "/";
  if (path === "/" || path === "") {
    window.history.replaceState(null, "", "/dioramas");
    return "/dioramas";
  }
  return path;
}

function matchRoute(pathname) {
  for (const r of ROUTES) {
    const m = r.pattern.exec(pathname);
    if (m) {
      const params = {};
      (r.keys || []).forEach((key, idx) => {
        params[key] = decodeURIComponent(m[idx + 1]);
      });
      return { route: r, params };
    }
  }
  return { route: ROUTES[0], params: {} };
}

function renderShell(web, pathname) {
  const isSim = web === "simulation";
  appRoot.innerHTML = `
    <div class="app-shell">
      <header class="topbar">
        <div class="row-wrap">
          <a class="brand" href="/dioramas" data-link style="text-decoration:none">
            <span>🌿 Trạm Quan Trắc STEM</span>
            <span class="brand-badge">Kịch bản #11 · THCS</span>
          </a>
          <nav class="web-switcher" aria-label="Chuyển đổi phân hệ">
            <a class="switcher-tab ${!isSim ? "active" : ""}" href="/dioramas" data-link>🏛 Quản lý Sa bàn &amp; Thiết bị</a>
            <a class="switcher-tab ${isSim ? "active" : ""}" href="/simulation" data-link>🧪 Xưởng Lập trình &amp; Mô phỏng 3D</a>
          </nav>
        </div>
        <div class="topbar-right">
          <span id="global-sse-pill" class="sse-pill" data-testid="sse-status-pill">
            <span class="sse-dot"></span>
            <span id="global-sse-text">Đang kết nối...</span>
          </span>
        </div>
      </header>
      ${
        !isSim
          ? `<nav class="subnav" aria-label="Điều hướng Sa bàn">
              <a class="subnav-link ${pathname.startsWith("/dioramas") && !pathname.startsWith("/diorama-templates") ? "active" : ""}" href="/dioramas" data-link>Sa bàn</a>
              <a class="subnav-link ${pathname.startsWith("/gateways") ? "active" : ""}" href="/gateways" data-link>Gateway</a>
              <a class="subnav-link ${pathname.startsWith("/devices") ? "active" : ""}" href="/devices" data-link>Thiết bị</a>
              <a class="subnav-link ${pathname.startsWith("/diorama-templates") ? "active" : ""}" href="/diorama-templates" data-link>Sa bàn mẫu</a>
              <a class="subnav-link ${pathname.startsWith("/learning-topics") ? "active" : ""}" href="/learning-topics" data-link>Thư viện kiến thức</a>
            </nav>`
          : ""
      }
      <div id="route-outlet" style="display:flex;flex-direction:column;flex:1"></div>
    </div>
  `;
  updateSseStatusUi(sseClient.getStatus());
}

function updateSseStatusUi(status) {
  const pill = document.getElementById("global-sse-pill");
  const txt = document.getElementById("global-sse-text");
  if (!pill || !txt) return;
  pill.className = `sse-pill ${status === "connected" ? "" : status}`;
  txt.textContent =
    status === "connected"
      ? "Cập nhật trực tiếp"
      : status === "connecting"
        ? "Đang kết nối..."
        : "Mất kết nối SSE";
}

function navigate(targetUrl) {
  const next = targetUrl.startsWith("#/") ? targetUrl.slice(1) : targetUrl;
  const currentFull = window.location.pathname + window.location.search;
  if (next !== currentFull) {
    window.history.pushState(null, "", next);
  }
  mountCurrentRoute();
}

function mountCurrentRoute() {
  if (activeCleanup) {
    try {
      activeCleanup();
    } catch (err) {
      console.error("[router] cleanup error:", err);
    }
    activeCleanup = null;
  }

  const pathname = resolvePath();
  const { route, params } = matchRoute(pathname);
  renderShell(route.web, pathname);

  const outlet = document.getElementById("route-outlet");
  activeCleanup = route.handler(outlet, { params, navigate }) || null;
}

document.addEventListener("click", (e) => {
  const link = e.target.closest("a[data-link]");
  if (!link) return;
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const href = link.getAttribute("href");
  if (!href || href.startsWith("http")) return;
  e.preventDefault();
  navigate(href);
});

window.addEventListener("popstate", mountCurrentRoute);
window.addEventListener("hashchange", mountCurrentRoute);

sseClient.start();
sseClient.onStatus(updateSseStatusUi);
mountCurrentRoute();
