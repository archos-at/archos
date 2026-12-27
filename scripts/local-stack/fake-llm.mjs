import crypto from 'node:crypto'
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

/** The smallest value a JSON schema accepts, for a caller that asked for structured output. */
function smallest(schema, root = schema) {
  if (schema.$ref) return smallest(schema.$ref.split('/').slice(1).reduce((at, step) => at[step], root), root)
  if ('const' in schema) return schema.const
  if (schema.enum) return schema.enum[0]
  const branches = schema.anyOf ?? schema.oneOf
  if (branches) return branches.some(({ type }) => type === 'null') ? null : smallest(branches[0], root)
  const type = [schema.type].flat()
  if (type.includes('null')) return null
  if (type.includes('array')) return Array.from({ length: schema.minItems ?? 0 }, () => smallest(schema.items ?? {}, root))
  if (type.includes('integer') || type.includes('number')) return schema.minimum ?? 0
  if (type.includes('boolean')) return false
  if (type.includes('string')) return '-'.repeat(schema.minLength ?? 0)
  const properties = schema.properties ?? {}
  return Object.fromEntries((schema.required ?? []).map((name) => [name, smallest(properties[name] ?? {}, root)]))
}

const answerTo = (body) => {
  const schema = body.response_format?.json_schema?.schema
  return schema ? JSON.stringify(smallest(schema)) : FAKE_ANSWER
}

const DIMENSIONS = 3072

/** Texts that share words lie near each other, so a search finds the passage that holds its words. */
function embedding(text, size) {
  const vector = new Float32Array(size)
  for (const word of String(text).toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? ['']) {
    vector[crypto.createHash('sha256').update(word).digest().readUInt32LE(0) % size] += 1
  }
  const length = Math.hypot(...vector)
  return vector.map((value) => value / length)
}

function embeddings(body) {
  const data = [body.input].flat().map((text, index) => {
    const vector = embedding(text, body.dimensions ?? DIMENSIONS)
    return { object: 'embedding', index, embedding: body.encoding_format === 'base64' ? Buffer.from(vector.buffer).toString('base64') : [...vector] }
  })
  return { object: 'list', model: body.model, data, usage }
}

function reranked(body) {
  const near = embedding(body.query, DIMENSIONS)
  const results = body.documents.map((document, index) => {
    const vector = embedding(document?.text ?? document, DIMENSIONS)
    return { index, relevance_score: near.reduce((sum, value, at) => sum + value * vector[at], 0) }
  })
  results.sort((one, other) => other.relevance_score - one.relevance_score)
  return { id: completionId(), model: body.model, results: results.slice(0, body.top_n ?? results.length), usage }
}

/** Questions with set answers: the first choice, the lowest score, the whole page, and no to every yes-or-no. */
function decisions(body) {
  const answers = Object.entries(body.questions ?? {}).map(([name, { type, criteria }]) => {
    if (type === 'noul') return [name, { noul: 0 }]
    if (type === 'score') return [name, { score: 0 }]
    if (type === 'box') return [name, { box: { left: 0, top: 0, right: 1, bottom: 1 }, confidence: 0 }]
    const [choice] = Object.keys(criteria)
    return [name, { choice, probabilities: { [choice]: 1 } }]
  })
  return { id: completionId(), model: body.model, answers: Object.fromEntries(answers) }
}

function completion(model, content) {
  return {
    id: completionId(),
    object: 'chat.completion',
    created: Math.floor(Date.now() / 1000),
    model,
    choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
    usage,
  }
}

function stream(response, model, content) {
  const id = completionId()
  const created = Math.floor(Date.now() / 1000)
  const chunk = (delta, finish = null, extra = {}) =>
    `data: ${JSON.stringify({ id, object: 'chat.completion.chunk', created, model, choices: [{ index: 0, delta, finish_reason: finish }], ...extra })}\n\n`
  response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
  response.write(chunk({ role: 'assistant', content: '' }))
  for (const word of content.split(/(?<= )/)) response.write(chunk({ content: word }))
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

const MODELS_ON_OFFER = ['openai/gpt-6-luna', 'fake/local-stack']
const PARAMETERS = ['max_tokens', 'reasoning', 'response_format', 'structured_outputs', 'temperature', 'tool_choice', 'tools']
const OPENROUTER_CATALOG = {
  '/models': MODELS_ON_OFFER.map((id) => ({
    id, name: `${id} (local stand-in)`, object: 'model', owned_by: 'local-stack', context_length: 1_000_000, supported_parameters: PARAMETERS,
    architecture: { input_modalities: ['text', 'image', 'file'], output_modalities: ['text'] }, pricing: { prompt: '0', completion: '0' },
  })),
  '/endpoints/zdr': MODELS_ON_OFFER.map((id) => ({ model_id: id, provider_name: 'local-stack', context_length: 1_000_000, supported_parameters: PARAMETERS })),
}

async function answer(request, response) {
  const path = new URL(request.url ?? '/', 'http://fake-llm').pathname
  if (request.method === 'GET' && path === '/health') return json(response, 200, { ok: true })
  const listed = Object.keys(OPENROUTER_CATALOG).find((end) => path.endsWith(end))
  if (request.method === 'GET' && listed) return json(response, 200, { object: 'list', data: OPENROUTER_CATALOG[listed] })
  const answers = {
    '/chat/completions': (body, model) => (body.stream ? stream(response, model, answerTo(body)) : json(response, 200, completion(model, answerTo(body)))),
    '/embeddings': (body) => json(response, 200, embeddings(body)),
    '/rerank': (body) => json(response, 200, reranked(body)),
    '/decisions': (body) => json(response, 200, decisions(body)),
  }
  const route = Object.keys(answers).find((end) => path.endsWith(end))
  if (request.method === 'POST' && route) {
    let body = {}
    try {
      body = JSON.parse(await readBody(request))
    } catch {
      return json(response, 400, { error: { message: 'fake-llm: the body is not JSON' } })
    }
    const model = typeof body.model === 'string' ? body.model : 'fake/local-stack'
    console.log(`fake-llm: ${route} for ${model}${body.stream ? ', streamed' : ''}`)
    return answers[route](body, model)
  }
  console.log(`fake-llm: ${request.method} ${path} answered 404`)
  return json(response, 404, { error: { message: `fake-llm: no route ${request.method} ${path}` } })
}

const server = http.createServer((request, response) =>
  answer(request, response).catch((error) => {
    console.error('fake-llm: no answer to a request:', error)
    if (!response.headersSent) json(response, 500, { error: { message: `fake-llm: ${error.message}` } })
  })
)

server.listen(port, '127.0.0.1', () => console.log(`fake-llm: listening on 127.0.0.1:${port}`))
