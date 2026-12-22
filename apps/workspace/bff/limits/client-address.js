/** The gateway appends the address it saw; whatever stands before it in X-Forwarded-For, the client wrote. */
function clientAddress(forwardedFor) {
  return forwardedFor?.split(',').at(-1)?.trim() || null
}

module.exports = { clientAddress }
