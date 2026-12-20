import {
  FORWARDED_KEYS,
  type HtmlViewTrust,
  HOST_CONTEXT_CHANGED_METHOD,
  KEY_DOWN_METHOD,
  LOG_MESSAGE_METHOD,
  MAX_VIEW_MESSAGE_CHARS,
  MESSAGE_METHOD,
  OPEN_LINK_METHOD,
  REQUEST_DISPLAY_MODE_METHOD,
  SIZE_CHANGED_METHOD,
  THEME_FRAGMENT_NAME,
} from './protocol'

export const THEME_STYLE_ID = 'view-theme'

const MAX_REPORTED_ERRORS = 5

const j = (value: unknown): string => JSON.stringify(value)

const APPLY_THEME = `
var themeStyle = document.getElementById(${j(THEME_STYLE_ID)});
function applyTheme(theme) {
  if (!themeStyle || !theme || typeof theme !== "object" || !theme.variables || typeof theme.variables !== "object") return;
  var css = ":root{color-scheme:" + (theme.appearance === "dark" ? "dark" : "light") + ";";
  for (var name in theme.variables) {
    if (/^--[a-z0-9-]+$/.test(name)) css += name + ":" + String(theme.variables[name]).replace(/[;{}<>]/g, "") + ";";
  }
  themeStyle.textContent = css + "}";
}
try {
  var fragment = /[#&]${THEME_FRAGMENT_NAME}=([^&]*)/.exec(location.hash);
  if (fragment) {
    applyTheme(JSON.parse(decodeURIComponent(fragment[1])));
    history.replaceState(history.state, "", location.pathname + location.search);
  }
} catch (ignored) {}
window.addEventListener("message", function (event) {
  var data = event.data, params = data && data.params;
  if (event.source !== window.parent || !data || data.jsonrpc !== "2.0") return;
  if (data.method === ${j(HOST_CONTEXT_CHANGED_METHOD)} && params && params.styles) {
    applyTheme({ appearance: params.theme, variables: params.styles.variables });
  }
});`

const CONTAIN_SCROLL = `
Element.prototype.scrollIntoView = function (arg) {
  var options = arg !== null && typeof arg === "object" ? arg : { block: arg === false ? "end" : "start" };
  var rect = this.getBoundingClientRect(), view = window.innerHeight, block = options.block || "start";
  var top = block === "end" ? rect.bottom - view
    : block === "center" ? rect.top - (view - rect.height) / 2
    : block === "nearest" ? (rect.top < 0 ? rect.top : rect.bottom > view ? rect.bottom - view : 0)
    : rect.top;
  window.scrollBy({ top: top, left: 0, behavior: options.behavior || "auto" });
};`

const LINKS = `
var linkCount = 0;
document.addEventListener("click", function (event) {
  var path = event.composedPath ? event.composedPath() : [], link = null, url;
  for (var i = 0; i < path.length; i++) {
    if (path[i] && path[i].matches && path[i].matches("a[href],area[href]")) { link = path[i]; break; }
  }
  if (!link) return;
  var href = link.getAttribute("href") || "";
  if (href.charAt(0) === "#") {
    event.preventDefault();
    var target = href.length > 1 ? document.getElementById(decodeURIComponent(href.slice(1))) : document.documentElement;
    if (target) target.scrollIntoView();
    return;
  }
  try { url = new URL(href, document.baseURI); } catch (ignored) { event.preventDefault(); return; }
  if (!/^(https?|mailto):$/.test(url.protocol)) { event.preventDefault(); return; }
  if (!framed) return;
  event.preventDefault();
  if (!event.isTrusted) return;
  window.parent.postMessage({ jsonrpc: "2.0", id: "link-" + (++linkCount), method: ${j(OPEN_LINK_METHOD)}, params: { url: url.href } }, "*");
}, true);`

const NO_PEER_CONNECTIONS = `
['RTCPeerConnection', 'webkitRTCPeerConnection', 'RTCDataChannel'].forEach(function (name) {
  try { Object.defineProperty(window, name, { value: undefined, writable: false, configurable: false }); } catch (ignored) {}
});`

const SIZE = `
var lastHeight, observer;
function reportSize() {
  if (!window.innerWidth) return;
  var root = document.documentElement;
  var height = Math.ceil(root.scrollHeight > root.clientHeight ? root.scrollHeight : root.getBoundingClientRect().height);
  if (height === lastHeight) return;
  lastHeight = height;
  window.parent.postMessage({ jsonrpc: "2.0", method: ${j(SIZE_CHANGED_METHOD)}, params: { height: height } }, "*");
}
if (window.ResizeObserver) { observer = new ResizeObserver(reportSize); observer.observe(document.documentElement); }
document.addEventListener("DOMContentLoaded", function () { if (observer && document.body) observer.observe(document.body); reportSize(); });
window.addEventListener("load", reportSize);`

const ERRORS = `
var errorCount = 0;
function reportError(text) {
  if (++errorCount > ${MAX_REPORTED_ERRORS}) return;
  window.parent.postMessage({ jsonrpc: "2.0", method: ${j(LOG_MESSAGE_METHOD)}, params: { level: "error", data: String(text).slice(0, 500) } }, "*");
}
window.addEventListener("error", function (event) {
  var target = event.target;
  if (target && target !== window && target.tagName) reportError("Could not load " + target.tagName.toLowerCase() + " " + (target.src || target.href || ""));
  else reportError(event.message || "Script error");
}, true);
window.addEventListener("unhandledrejection", function (event) { reportError(event.reason && event.reason.message || event.reason || "Unhandled rejection"); });
document.addEventListener("securitypolicyviolation", function (event) {
  if (event.blockedURI && event.blockedURI !== "inline" && event.blockedURI !== "eval") reportError("Blocked by the view sandbox: " + event.blockedURI);
});`

const KEYS = `
var forwardedKeys = ${j(FORWARDED_KEYS)};
window.addEventListener("keydown", function (event) {
  if (!event.isTrusted || event.defaultPrevented || event.isComposing || forwardedKeys.indexOf(event.key) < 0) return;
  window.parent.postMessage({ jsonrpc: "2.0", method: ${j(KEY_DOWN_METHOD)}, params: { key: event.key } }, "*");
});`

const VIEW_API = `
var requestCount = 0, displayMode = "inline";
function request(method, params) {
  if (!framed) return false;
  window.parent.postMessage({ jsonrpc: "2.0", id: "view-" + (++requestCount), method: method, params: params }, "*");
  return true;
}
window.addEventListener("message", function (event) {
  var data = event.data, params = data && data.params;
  if (event.source !== window.parent || !data || data.jsonrpc !== "2.0" || data.method !== ${j(HOST_CONTEXT_CHANGED_METHOD)} || !params) return;
  if (params.displayMode === "inline" || params.displayMode === "fullscreen") {
    displayMode = params.displayMode;
    document.documentElement.setAttribute("data-display-mode", displayMode);
  }
});
window.view = Object.freeze({
  ask: function (text) {
    text = String(text == null ? "" : text).trim();
    if (!text || text.length > ${MAX_VIEW_MESSAGE_CHARS}) return false;
    return request(${j(MESSAGE_METHOD)}, { role: "user", content: [{ type: "text", text: text }] });
  },
  fullscreen: function () { return request(${j(REQUEST_DISPLAY_MODE_METHOD)}, { mode: "fullscreen" }); },
  get displayMode() { return displayMode; }
});`

const bootstrap = (trust: HtmlViewTrust): string =>
  `(function(){var framed = window.parent !== window;${NO_PEER_CONNECTIONS}${APPLY_THEME}${LINKS}${trust === 'agent' ? VIEW_API : ''}if (framed) {${CONTAIN_SCROLL}${SIZE}${ERRORS}${KEYS}}})();`
    .replace(/\n\s*/g, ' ')
    .replace(/<\//g, '<\\/')

export const HTML_VIEW_BOOTSTRAP_SCRIPTS: Readonly<Record<HtmlViewTrust, string>> = {
  agent: bootstrap('agent'),
  foreign: bootstrap('foreign'),
}
