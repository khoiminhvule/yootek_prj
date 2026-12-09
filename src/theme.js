const THEME_STORAGE_KEY = "stem_theme";
const listeners = new Set();
let currentTheme = "light";

function readStoredTheme() {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === "dark" || saved === "light") return saved;
    }
  } catch {
    // ignore storage restrictions
  }
  return "light";
}

function applyThemeToDom(theme) {
  if (typeof document !== "undefined" && document.documentElement) {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
  }
}

export function initTheme() {
  currentTheme = readStoredTheme();
  applyThemeToDom(currentTheme);
  return currentTheme;
}

export function getTheme() {
  return currentTheme;
}

export function setTheme(next) {
  const normalized = next === "dark" ? "dark" : "light";
  currentTheme = normalized;
  applyThemeToDom(normalized);
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.setItem(THEME_STORAGE_KEY, normalized);
    }
  } catch {
    // ignore storage restrictions
  }
  for (const fn of listeners) {
    try {
      fn(normalized);
    } catch (err) {
      console.error("[theme] listener error:", err);
    }
  }
  return normalized;
}

export function toggleTheme() {
  return setTheme(currentTheme === "dark" ? "light" : "dark");
}

export function onThemeChange(fn) {
  if (typeof fn !== "function") return () => {};
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
