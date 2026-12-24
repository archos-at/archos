const origin = process.env.LOCAL_STACK_UI_ORIGIN
const cookie = process.env.LOCAL_STACK_COOKIE_ANNA
if (!origin || !cookie) {
  console.error('smoke-ask: run through `local-stack.sh smoke-ask`: LOCAL_STACK_UI_ORIGIN and the cookie are missing')
  process.exit(2)
}

const budgetSeconds = Number.parseInt(process.env.SMOKE_ASK_SECONDS ?? '60', 10)
const QUEUED = 'submitted'
const TERMINAL = new Set(['completed', 'canceled', 'failed', 'rejected'])

const started = Date.now()
const elapsed = () => `${((Date.now() - started) / 1000).toFixed(1)} s`
const leftSeconds = () => Math.max(0, Math.floor(budgetSeconds - (Date.now() - started) / 1000))

function fail(message, view) {
  console.error(`smoke-ask: FAILED after ${elapsed()}: ${message}`)
  if (view) console.error(JSON.stringify(view, null, 2))
  console.error('The reason is in the stack logs: logs/chat.log (agent host), logs/next.log (BFF).')
  process.exit(1)
}

async function call(method, path, body) {
  const response = await fetch(`${origin}${path}`, {
    method,
    headers: { cookie: `wos-session=${cookie}`, 'content-type': 'application/json', origin },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(Math.max(1, leftSeconds() + 15) * 1000),
  })
  const text = await response.text()
  let parsed = null
  try {
    parsed = JSON.parse(text)
  } catch {
    parsed = text.slice(0, 500)
  }
  return { status: response.status, body: parsed }
}

const name = `Chat path smoke ${new Date().toISOString()}`
const project = await call('POST', '/api/projects', { name, setup: 'self' })
if (project.status !== 201 || typeof project.body?.id !== 'string') {
  fail(`creating the project answered HTTP ${project.status}`, project.body)
}
console.log(`smoke-ask: project ${project.body.id} (${elapsed()})`)

// `next dev` compiles a route on its first call, which took longer than the 5 s the agent host waits for this one.
const compiled = await call('POST', '/api/internal/turn-context')
if (compiled.status !== 403) fail(`the internal turn context answered a caller without a token HTTP ${compiled.status}`, compiled.body)
console.log(`smoke-ask: the turn context is ready (${elapsed()})`)

const created = await call('POST', '/api/agent-asks', {
  question: 'Reply with one short sentence: does the chat path work?',
  projectId: project.body.id,
  waitSeconds: 0,
})
if (created.status === 403 && JSON.stringify(created.body).includes('agent-requests')) {
  fail('the office lacks the agent-requests flag: start the stack with LOCAL_STACK_FLAGS=agent-requests', created.body)
}
if (created.status !== 200 && created.status !== 202) fail(`agent-ask-create answered HTTP ${created.status}`, created.body)

let view = created.body
const seen = [view.state]
console.log(`smoke-ask: ask ${view.id} is ${view.state} (${elapsed()})`)
while (!TERMINAL.has(view.state) && leftSeconds() > 0) {
  const read = await call('GET', `/api/agent-asks/${view.id}?waitSeconds=${Math.min(10, leftSeconds())}`)
  if (read.status !== 200) fail(`agent-ask-get answered HTTP ${read.status}`, read.body)
  view = read.body
  if (seen.at(-1) !== view.state) {
    seen.push(view.state)
    console.log(`smoke-ask: ask ${view.id} is ${view.state} (${elapsed()})`)
  }
}

if (view.state === QUEUED) fail(`the ask never left ${QUEUED} within ${budgetSeconds} s: the turn did not start`, view)
if (!TERMINAL.has(view.state)) {
  fail(`the ask is still ${view.state} after ${budgetSeconds} s: the agent host never reported the end of the turn`, view)
}
if (view.state !== 'completed') fail(`the ask ended ${view.state}: ${view.reason ?? 'no reason given'}`, view)
if (view.reason) fail(`the ask completed with a reason: ${view.reason}`, view)
const answer = typeof view.answer?.text === 'string' ? view.answer.text.trim() : ''
if (!answer) fail('the ask completed without an answer', view)
const removed = await call('DELETE', `/api/projects/${project.body.id}`, { confirmName: name })
if (removed.status !== 202) fail(`removing the project answered HTTP ${removed.status}`, removed.body)

console.log(`smoke-ask: passed in ${elapsed()} (${seen.join(' -> ')}): ${answer.slice(0, 160)}`)
