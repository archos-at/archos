// @ts-check
const JSON_TYPES = [114, 3802]
const TIME_TYPES = [1082, 1114, 1184]

/**
 * Both clients bind a JSON value as text that is already JSON or as the value
 * itself, and a time as a `Date` or its text. Without this, postgres-js alone
 * stores JSON text as a JSON string, and drizzle's client refuses a `Date`
 * compared with an `sql` expression. Call it after `drizzle(client)`, which
 * sets the same serializers.
 *
 * @template {{ options: { serializers: unknown } }} Client
 * @param {Client} client
 * @returns {Client}
 */
function bindingJavaScriptValues(client) {
  const serializers = /** @type {Record<number, (value: unknown) => unknown>} */ (client.options.serializers)
  for (const type of JSON_TYPES) serializers[type] = (value) => (typeof value === 'string' ? value : JSON.stringify(value))
  for (const type of TIME_TYPES) serializers[type] = (value) => (value instanceof Date ? value.toISOString() : value)
  return client
}

module.exports = { bindingJavaScriptValues }
