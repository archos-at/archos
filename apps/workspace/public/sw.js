'use strict'

var INBOX_PATH = '/app/inbox'
var GENERIC_TITLE = 'ARCHOS'
var ICON = '/icons/icon-192.png'
var CONFIG_PATH = '/api/notifications/push/config'
var DEVICES_PATH = '/api/notifications/push/devices'
/** The inbox's read endpoint (`INBOX_READ_PATH` in `bff/inbox/client.ts`, which this file cannot import). */
var READ_PATH = '/api/inbox/read'
/** How long a tap waits for the read before it opens the item anyway. */
var READ_WAIT_MS = 400

var REACHABLE_PATH = '/api/healthz'
var REACHABLE_CHECK_MS = 5000

/** The page-to-worker and worker-to-page message types. */
var MESSAGE_CLOSE = 'close-notifications'
var MESSAGE_NAVIGATE = 'navigate'
var INBOX_TAG = 'inbox'

function isString(value) {
  return typeof value === 'string' && value.length > 0
}

/**
 * Where a tap lands: a path on this origin, or the inbox. Anything else (an
 * absolute URL, a protocol-relative one) is not a destination we sent.
 */
function safeTarget(url, origin) {
  if (!isString(url) || url.charAt(0) !== '/' || url.charAt(1) === '/' || url.indexOf('\\') !== -1) {
    return origin + INBOX_PATH
  }
  return origin + url
}

/**
 * Read the push event's payload text.
 *
 * Never throws and never returns nothing: a browser that requires every push to
 * show a notification (iOS and Chrome both do) would otherwise show its own
 * "this site has been updated in the background" line, or revoke the
 * subscription for silent pushes.
 */
function parseMessage(text) {
  var data = null
  try {
    data = text ? JSON.parse(text) : null
  } catch (error) {
    data = null
  }
  if (!data || typeof data !== 'object') data = {}
  return {
    title: isString(data.title) ? data.title : GENERIC_TITLE,
    body: isString(data.body) ? data.body : '',
    url: isString(data.url) ? data.url : INBOX_PATH,
    tag: isString(data.tag) ? data.tag : INBOX_TAG,
    itemId: isString(data.itemId) ? data.itemId : '',
  }
}

/** The options for `showNotification`. `renotify` so a newer message in a group alerts again. */
function notificationOptions(message) {
  return {
    body: message.body,
    tag: message.tag,
    renotify: true,
    icon: ICON,
    data: { url: message.url, itemId: message.itemId },
  }
}

/**
 * Which open window to take to the item: one of ours (same origin), a focused
 * one before a visible one before any.
 */
function pickWindow(windows, origin) {
  var ours = windows.filter(function (client) {
    return isString(client.url) && client.url.indexOf(origin + '/') === 0
  })
  var focused = ours.filter(function (client) {
    return client.focused
  })
  if (focused.length > 0) return focused[0]
  var visible = ours.filter(function (client) {
    return client.visibilityState === 'visible'
  })
  return visible.length > 0 ? visible[0] : ours[0] || null
}

/**
 * Which of these notifications a close request names: all of them, the items it
 * lists (a notification remembers its inbox item in `data.itemId`), or the tags.
 */
function notificationsToClose(notifications, request) {
  if (request && request.all === true) return notifications
  var itemIds = request && Array.isArray(request.itemIds) ? request.itemIds : []
  var tags = request && Array.isArray(request.tags) ? request.tags : []
  return notifications.filter(function (notification) {
    var itemId = notification.data && notification.data.itemId
    return tags.indexOf(notification.tag) !== -1 || (isString(itemId) && itemIds.indexOf(itemId) !== -1)
  })
}

/** The standard `applicationServerKey` form of a URL-safe base64 key. */
function urlBase64ToBytes(value) {
  var padded = (value + '='.repeat((4 - (value.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/')
  var raw = atob(padded)
  var bytes = new Uint8Array(raw.length)
  for (var i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i)
  return bytes
}

function showPush(scope, event) {
  var text = event.data ? event.data.text() : ''
  var message = parseMessage(text)
  return scope.registration.showNotification(message.title, notificationOptions(message))
}

/**
 * A tap is the person opening the item, as a click on its row is: mark it read
 * on the server, with the signed-in session's cookie, before the page loads, so
 * the inbox does not still call it new. Best effort and never in the way: a
 * failure (signed out, offline, an item another tab archived) still opens it.
 */
async function markRead(itemId) {
  if (!isString(itemId)) return
  try {
    await fetch(READ_PATH, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ itemIds: [itemId] }),
    })
  } catch (error) {
    // Opening the item matters more than its read state.
  }
}

async function openItem(scope, rawUrl) {
  var target = safeTarget(rawUrl, scope.location.origin)
  var windows = await scope.clients.matchAll({ type: 'window', includeUncontrolled: true })
  var client = pickWindow(windows, scope.location.origin)
  if (!client) {
    if (scope.clients.openWindow) await scope.clients.openWindow(target)
    return
  }
  try {
    await client.focus()
  } catch (error) {
    // A window the browser will not focus is still told where to go.
  }
  try {
    var navigated = client.navigate ? await client.navigate(target) : null
    if (navigated) return
  } catch (error) {
    // Fall through to the message.
  }
  var path = target.slice(scope.location.origin.length)
  client.postMessage({ type: MESSAGE_NAVIGATE, url: path })
}

/**
 * The push service rotated or expired the subscription. Subscribe again and
 * tell the server which address replaces which.
 *
 * Only a rotation of a device the signed-in person owns is carried over. The
 * worker posts with whoever is signed in NOW, which on a shared computer may
 * not be the person who turned notifications on, so the server refuses (409) a
 * `replaces` that is not one of the caller's own devices, and a change without
 * an old address is not carried over at all: there is nothing to prove it is
 * theirs. Either way the new subscription is dropped again, and the person turns
 * notifications back on in the settings. Signed out, the server answers 401
 * and the same happens.
 */
async function resubscribe(scope, event) {
  var oldEndpoint = event.oldSubscription && event.oldSubscription.endpoint
  if (!isString(oldEndpoint)) {
    if (event.newSubscription) await event.newSubscription.unsubscribe()
    return
  }
  var configResponse = await fetch(CONFIG_PATH, { credentials: 'same-origin', cache: 'no-store' })
  if (!configResponse.ok) return
  var config = await configResponse.json()
  if (!config || !config.enabled || !isString(config.publicKey)) return
  var subscription =
    event.newSubscription ||
    (await scope.registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToBytes(config.publicKey),
    }))
  var json = subscription.toJSON()
  var response = await fetch(DEVICES_PATH, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      endpoint: json.endpoint,
      keys: json.keys,
      replaces: oldEndpoint,
    }),
  })
  if (!response.ok) await subscription.unsubscribe()
}

var UNREACHABLE_PAGE = [
  '<!doctype html><html lang="de"><head><meta charset="utf-8">',
  '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">',
  '<title>' + GENERIC_TITLE + '</title><style>',
  ':root{--paper:#fafaf9;--ink:#0e0e0d;color-scheme:light}',
  ':root.dark{--paper:#0e0e0d;--ink:#fafaf9;color-scheme:dark}',
  'body{margin:0;min-height:100dvh;display:grid;place-items:center;background:var(--paper);color:var(--ink);font:16px/1.5 system-ui,sans-serif}',
  'main{max-width:22rem;padding:2rem;text-align:center}h1{font-size:1.25rem;font-weight:600;margin:0 0 .5rem;text-wrap:balance}p{margin:0 0 1.5rem;text-wrap:pretty}',
  'button{font:inherit;font-weight:500;min-height:44px;padding:0 1.25rem;border:0;border-radius:999px;background:var(--ink);color:var(--paper);cursor:pointer}',
  'button:focus-visible{outline:2px solid var(--ink);outline-offset:3px}',
  '</style></head><body><main><h1></h1><p></p><button type="button"></button></main><script>(',
  function (reachablePath, checkMs) {
    var copy = {
      de: ['ARCHOS ist gerade nicht erreichbar', 'Bitte prüfen Sie Ihre Verbindung. Sobald sie wieder da ist, lädt die Seite von selbst.', 'Erneut versuchen'],
      en: ['ARCHOS cannot be reached right now', 'Please check your connection. The page loads by itself once it is back.', 'Try again'],
    }
    var chosen = /(?:^|; )locale=(de|en)/.exec(document.cookie)
    var language = chosen ? chosen[1] : /^de/i.test(navigator.language) ? 'de' : 'en'
    var theme
    try {
      theme = JSON.parse(localStorage.getItem('layout')).state.theme
    } catch (error) {
      theme = 'system'
    }
    var dark = theme === 'dark' || (theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches)
    document.documentElement.classList.toggle('dark', dark)
    document.documentElement.lang = language
    var button = document.querySelector('button')
    document.querySelector('h1').textContent = copy[language][0]
    document.querySelector('p').textContent = copy[language][1]
    button.textContent = copy[language][2]
    button.addEventListener('click', function () {
      location.reload()
    })
    function reloadOnceReachable() {
      if (document.visibilityState !== 'visible') return
      fetch(reachablePath, { cache: 'no-store' }).then(
        function (answer) {
          if (answer.ok) location.reload()
        },
        function () {}
      )
    }
    addEventListener('online', reloadOnceReachable)
    document.addEventListener('visibilitychange', reloadOnceReachable)
    setInterval(reloadOnceReachable, checkMs)
  }.toString(),
  ')(' + JSON.stringify(REACHABLE_PATH) + ',' + REACHABLE_CHECK_MS + ')</script></body></html>',
].join('')

function opensAPage(request) {
  return (
    request.mode === 'navigate' &&
    request.method === 'GET' &&
    request.destination === 'document' &&
    new URL(request.url).pathname.indexOf('/api/') !== 0
  )
}

async function pageOrUnreachable(event) {
  try {
    return (await event.preloadResponse) || (await fetch(event.request))
  } catch (error) {
    return new Response(UNREACHABLE_PAGE, {
      status: 503,
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
    })
  }
}

var WRITING_METHODS = ['POST', 'PUT', 'PATCH', 'DELETE']

async function sendWritesPastTheWorker(event) {
  if (!event.addRoutes) return
  var routes = WRITING_METHODS.map(function (method) {
    return { condition: { requestMethod: method }, source: 'network' }
  })
  await event.addRoutes(routes).catch(function () {})
}

async function preloadPagesAndClaim(scope) {
  if (scope.registration.navigationPreload) await scope.registration.navigationPreload.enable()
  await scope.clients.claim()
}

function register(scope) {
  scope.addEventListener('install', function (event) {
    scope.skipWaiting()
    event.waitUntil(sendWritesPastTheWorker(event))
  })
  scope.addEventListener('activate', function (event) {
    event.waitUntil(preloadPagesAndClaim(scope))
  })
  scope.addEventListener('fetch', function (event) {
    if (opensAPage(event.request)) event.respondWith(pageOrUnreachable(event))
  })
  scope.addEventListener('push', function (event) {
    event.waitUntil(showPush(scope, event))
  })
  scope.addEventListener('notificationclick', function (event) {
    event.notification.close()
    var data = event.notification.data || {}
    var reading = markRead(data.itemId)
    var settled = new Promise(function (resolve) {
      setTimeout(resolve, READ_WAIT_MS)
    })
    event.waitUntil(
      Promise.all([
        reading,
        Promise.race([reading, settled]).then(function () {
          return openItem(scope, data.url)
        }),
      ])
    )
  })
  scope.addEventListener('pushsubscriptionchange', function (event) {
    event.waitUntil(resubscribe(scope, event))
  })
  scope.addEventListener('message', function (event) {
    var request = event.data
    if (!request || request.type !== MESSAGE_CLOSE) return
    event.waitUntil(
      scope.registration.getNotifications().then(function (notifications) {
        notificationsToClose(notifications, request).forEach(function (notification) {
          notification.close()
        })
      })
    )
  })
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    INBOX_TAG: INBOX_TAG,
    MESSAGE_CLOSE: MESSAGE_CLOSE,
    MESSAGE_NAVIGATE: MESSAGE_NAVIGATE,
    READ_PATH: READ_PATH,
    UNREACHABLE_PAGE: UNREACHABLE_PAGE,
    notificationOptions: notificationOptions,
    notificationsToClose: notificationsToClose,
    markRead: markRead,
    openItem: openItem,
    parseMessage: parseMessage,
    pickWindow: pickWindow,
    register: register,
    resubscribe: resubscribe,
    safeTarget: safeTarget,
    urlBase64ToBytes: urlBase64ToBytes,
  }
} else if (typeof self !== 'undefined') {
  register(self)
}
