import http from 'node:http'

if (process.env.NODE_ENV === 'production') {
  console.error('fake-llm: refusing to run with NODE_ENV=production. This is a test double.')
  process.exit(1)
}

const port = Number.parseInt(process.env.LOCAL_STACK_LLM_PORT ?? '', 10)
if (!Number.isInteger(port) || port <= 0) {
  console.error('fake-llm: LOCAL_STACK_LLM_PORT is not set (run it through scripts/local-stack/local-stack.sh)')
  process.exit(1)
}

const FAKE_ANSWER = 'The local stand-in model answers: the path through the chat works.'

const completionId = () => `chatcmpl-fake-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`

const usage = { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 }

function completion(model) {
  return {
    id: completionId(),
    object: 'chat.completion',
    created: Math.floor(Date.now() / 1000),
    model,
    choices: [{ index: 0, message: { role: 'assistant', content: FAKE_ANSWER }, finish_reason: 'stop' }],
    usage,
  }
}

function stream(response, model) {
  const id = completionId()
  const created = Math.floor(Date.now() / 1000)
  const chunk = (delta, finish = null, extra = {}) =>
    `data: ${JSON.stringify({ id, object: 'chat.completion.chunk', created, model, choices: [{ index: 0, delta, finish_reason: finish }], ...extra })}\n\n`
  response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
  response.write(chunk({ role: 'assistant', content: '' }))
  for (const word of FAKE_ANSWER.split(/(?<= )/)) response.write(chunk({ content: word }))
  response.write(chunk({}, 'stop', { usage }))
  response.end('data: [DONE]\n\n')
}

function readBody(request) {
  return new Promise((resolve, reject) => {
    const parts = []
    request.on('data', (part) => parts.push(part))
    request.on('end', () => resolve(Buffer.concat(parts).toString('utf8')))
    request.on('error', reject)
  })
}

const json = (response, status, body) => {
  response.writeHead(status, { 'content-type': 'application/json' })
  response.end(JSON.stringify(body))
}

const server = http.createServer(async (request, response) => {
  const path = new URL(request.url ?? '/', 'http://fake-llm').pathname
  if (request.method === 'GET' && path === '/health') return json(response, 200, { ok: true })
  if (request.method === 'GET' && path.endsWith('/models')) {
    return json(response, 200, { object: 'list', data: [{ id: 'fake/local-stack', object: 'model', owned_by: 'local-stack' }] })
  }
  if (request.method === 'POST' && path.endsWith('/chat/completions')) {
    let body = {}
    try {
      body = JSON.parse(await readBody(request))
    } catch {
      return json(response, 400, { error: { message: 'fake-llm: the body is not JSON' } })
    }
    const model = typeof body.model === 'string' ? body.model : 'fake/local-stack'
    console.log(`fake-llm: ${body.stream ? 'stream' : 'completion'} for ${model}, ${body.messages?.length ?? 0} messages`)
    return body.stream ? stream(response, model) : json(response, 200, completion(model))
  }
  if (request.method === 'POST' && path.endsWith('/embeddings')) {
    return json(response, 404, { error: { message: 'fake-llm serves no embeddings' } })
  }
  console.log(`fake-llm: ${request.method} ${path} answered 404`)
  return json(response, 404, { error: { message: `fake-llm: no route ${request.method} ${path}` } })
})

server.listen(port, '127.0.0.1', () => console.log(`fake-llm: listening on 127.0.0.1:${port}`))
