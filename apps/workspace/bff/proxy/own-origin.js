'use strict'

/** Next fetches a server action's redirect target here; left to guess, it dials https and the browser reloads instead. */
function ownOrigin(hostname, port) {
  return `http://${hostname === '0.0.0.0' ? '127.0.0.1' : hostname}:${port}`
}

module.exports = { ownOrigin }
