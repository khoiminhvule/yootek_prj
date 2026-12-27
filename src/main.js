import "./style.css";
import { icon } from "./icons.js";
import { getTheme, initTheme, onThemeChange, toggleTheme } from "./theme.js";
import { sseClient } from "./api/client.js";
import { renderDioramaList } from "./dioramas/dioramaList.js";
import { renderDioramaDetail } from "./dioramas/dioramaDetail.js";
import { renderDioramaModelView } from "./dioramas/dioramaModelView.js";
import { renderGatewayDetail } from "./dioramas/gatewaysView.js";
import { renderDeviceDetail } from "./dioramas/devicesView.js";
import { renderMiddlewareConsole } from "./dioramas/middlewareConsoleView.js";
import { renderLearningTopicsView, renderTemplatesView } from "./dioramas/templatesAndTopics.js";
import { renderSimulationStudio } from "./simulation/studioView.js";

const ROUTES = [
  { pattern: /^\/dioramas\/?$/, handler: renderDioramaList, web: "dioramas" },
  { pattern: /^\/dioramas\/([^/]+)\/view\/?$/, handler: (el, ctx) => renderDioramaModelView(el, { ...ctx, mode: "view" }), web: "dioramas", keys: ["id"] },
  { pattern: /^\/dioramas\/([^/]+)\/model\/?$/, handler: (el, ctx) => renderDioramaModelView(el, { ...ctx, mode: "model" }), web: "dioramas", keys: ["id"] },
  { pattern: /^\/dioramas\/([^/]+)\/?$/, handler: renderDioramaDetail, web: "dioramas", keys: ["id"] },
  { pattern: /^\/middleware\/?$/, handler: (el, ctx) => renderMiddlewareConsole(el, { ...ctx, initialSection: "config" }), web: "dioramas" },
  { pattern: /^\/middleware\/devices\/?$/, handler: (el, ctx) => renderMiddlewareConsole(el, { ...ctx, initialSection: "devices" }), web: "dioramas" },
  { pattern: /^\/middleware\/gateways\/?$/, handler: (el, ctx) => renderMiddlewareConsole(el, { ...ctx, initialSection: "gateways" }), web: "dioramas" },
  { pattern: /^\/gateways\/?$/, handler: (el, ctx) => renderMiddlewareConsole(el, { ...ctx, initialSection: "gateways" }), web: "dioramas" },
  { pattern: /^\/gateways\/([^/]+)\/?$/, handler: renderGatewayDetail, web: "dioramas", keys: ["id"] },
  { pattern: /^\/devices\/?$/, handler: (el, ctx) => renderMiddlewareConsole(el, { ...ctx, initialSection: "devices" }), web: "dioramas" },
  { pattern: /^\/devices\/([^/]+)\/?$/, handler: renderDeviceDetail, web: "dioramas", keys: ["id"] },
  { pattern: /^\/diorama-templates\/?$/, handler: renderTemplatesView, web: "dioramas" },
  { pattern: /^\/learning-topics\/?$/, handler: renderLearningTopicsView, web: "dioramas" },
  { pattern: /^\/simulation\/?$/, handler: renderSimulationStudio, web: "simulation" }
];

const appRoot = document.getElementById("app");
let activeCleanup = null;
let shellMounted = false;
let shellRefs = null;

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

function ensureShellMounted() {
  if (shellMounted && shellRefs) return shellRefs;
  shellMounted = true;

  appRoot.innerHTML = `
    <div class="app-shell" id="app-shell">
      <header class="topbar">
        <div class="topbar-left">
          <a class="brand" href="/dioramas" data-link aria-label="Trang chủ YooLab — Trạm Quan Trắc STEM">
            <img class="brand-logo" src="/yoolab-logo.svg" alt="YooLab" width="111" height="24" />
            <span class="brand-sep" aria-hidden="true"></span>
            <span class="brand-title"><span>Trạm Quan Trắc STEM</span></span>
            <span class="brand-badge">THCS · KHTN 6–9</span>
          </a>
          <div id="sim-topbar-transport" class="sim-topbar-transport" hidden style="display:none"></div>
          <nav class="web-switcher" aria-label="Điều hướng chính">
            <a class="switcher-tab" data-nav-tab="dioramas" href="/dioramas" data-link aria-label="Trạm 3D">${icon("home", { size: 17 })} <span>Trạm 3D</span></a>
            <a class="switcher-tab" data-nav-tab="simulation" href="/simulation" data-link aria-label="Thực hành &amp; Lập trình">${icon("flask", { size: 17 })} <span>Thực hành &amp; Lập trình</span></a>
            <a class="switcher-tab" data-nav-tab="topics" href="/learning-topics" data-link aria-label="Kiến thức STEM">${icon("book", { size: 17 })} <span>Kiến thức STEM</span></a>
          </nav>
        </div>
        <div class="topbar-right">
          <div id="sim-topbar-clock" class="sim-topbar-clock" hidden style="display:none"></div>
          <details class="action-menu">
            <summary class="topbar-admin-btn" data-nav-admin aria-label="Quản lý phần cứng và cấu hình">${icon("settings", { size: 16 })} <span>Phần cứng</span> ${icon("chevron-down", { size: 15 })}</summary>
            <div class="action-menu-panel" aria-label="Danh mục quản lý phần cứng">
              <a class="action-menu-item" href="/middleware" data-link>${icon("server", { size: 16 })} <span>Đồng bộ hệ thống</span></a>
              <a class="action-menu-item" href="/diorama-templates" data-link>${icon("layers", { size: 16 })} <span>Dựng trạm mẫu</span></a>
            </div>
          </details>
          <button
            type="button"
            class="topbar-theme-btn"
            id="global-theme-toggle"
            data-testid="global-theme-toggle"
            aria-label="Đổi giao diện Sáng / Tối"
            aria-pressed="${getTheme() === "dark" ? "true" : "false"}"
          ></button>
          <span id="global-sse-pill" class="sse-pill" data-testid="sse-status-pill" title="Trạng thái đồng bộ dữ liệu trực tiếp">
            <span class="sse-dot"></span>
            <span id="global-sse-text">Đang kết nối...</span>
          </span>
        </div>
      </header>
      <div id="route-outlet" style="display:flex;flex-direction:column;flex:1"></div>
    </div>
  `;

  shellRefs = {
    appShell: document.getElementById("app-shell"),
    simTransport: document.getElementById("sim-topbar-transport"),
    simClock: document.getElementById("sim-topbar-clock"),
    tabDioramas: appRoot.querySelector('[data-nav-tab="dioramas"]'),
    tabSimulation: appRoot.querySelector('[data-nav-tab="simulation"]'),
    tabTopics: appRoot.querySelector('[data-nav-tab="topics"]'),
    adminBtn: appRoot.querySelector("[data-nav-admin]"),
    outlet: document.getElementById("route-outlet")
  };

  updateThemeButtonUi(getTheme());
  updateSseStatusUi(sseClient.getStatus());
  return shellRefs;
}

function updateShell(web, pathname) {
  const refs = ensureShellMounted();
  const isSim = web === "simulation";
  const isTopics = pathname.startsWith("/learning-topics");
  const isAdminRoute =
    pathname.startsWith("/middleware") ||
    pathname.startsWith("/gateways") ||
    pathname.startsWith("/devices") ||
    pathname.startsWith("/diorama-templates");
  const isDioramaTab = !isSim && !isTopics && !isAdminRoute;

  refs.appShell.classList.toggle("is-sim-route", isSim);

  refs.simTransport.hidden = !isSim;
  refs.simTransport.style.display = isSim ? "" : "none";
  if (!isSim && refs.simTransport.childNodes.length > 0) {
    refs.simTransport.innerHTML = "";
  }

  refs.simClock.hidden = !isSim;
  refs.simClock.style.display = isSim ? "" : "none";
  if (!isSim && refs.simClock.childNodes.length > 0) {
    refs.simClock.innerHTML = "";
  }

  const syncTab = (el, active) => {
    if (!el) return;
    el.classList.toggle("active", active);
    if (active) el.setAttribute("aria-current", "page");
    else el.removeAttribute("aria-current");
  };
  syncTab(refs.tabDioramas, isDioramaTab);
  syncTab(refs.tabSimulation, isSim);
  syncTab(refs.tabTopics, isTopics);
  refs.adminBtn?.classList.toggle("active", isAdminRoute);

  return refs.outlet;
}

function updateThemeButtonUi(mode = getTheme()) {
  const btn = document.getElementById("global-theme-toggle");
  if (!btn) return;
  const isDark = mode === "dark";
  btn.innerHTML = `${icon(isDark ? "sun" : "moon", { size: 15 })} <span>${isDark ? "Sáng" : "Tối"}</span>`;
  btn.setAttribute("aria-pressed", isDark ? "true" : "false");
  btn.setAttribute("title", isDark ? "Chuyển toàn trang sang nền Sáng" : "Chuyển toàn trang sang nền Tối");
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
  const outlet = updateShell(route.web, pathname);
  outlet.innerHTML = "";

  activeCleanup = route.handler(outlet, { params, navigate }) || null;
}

document.addEventListener("click", (e) => {
  if (e.target.closest("#global-theme-toggle")) {
    toggleTheme();
    return;
  }

  const clickedMenuItem = e.target.closest(".action-menu-item, a[data-link]");
  for (const menu of document.querySelectorAll("details.action-menu[open]")) {
    if (clickedMenuItem || !menu.contains(e.target)) {
      menu.removeAttribute("open");
    }
  }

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

initTheme();
onThemeChange(updateThemeButtonUi);
sseClient.start();
sseClient.onStatus(updateSseStatusUi);
mountCurrentRoute();
