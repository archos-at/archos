'use strict'

/**
 * Where this server reaches itself. After a server action redirects, Next fetches the target page
 * here; left to guess, it takes https from the forwarded header and the browser reloads instead.
 */
function ownOrigin(hostname, port) {
  return `http://${hostname === '0.0.0.0' ? '127.0.0.1' : hostname}:${port}`
}

module.exports = { ownOrigin }
