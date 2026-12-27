import { vi } from 'vitest'

type Answer = (this: unknown, ...args: unknown[]) => unknown
type QueueingMock = ((...args: unknown[]) => unknown) & { getMockImplementation(): Answer | undefined; mockImplementationOnce(answer: Answer): unknown }

const unspent = new Map<QueueingMock, Set<Answer>>()
let caseRunning = false
let envAtStart: Record<string, string | undefined> = {}
let clockWasFaked = false

function queue(mock: QueueingMock, native: Answer, answer: Answer): unknown {
  if (!caseRunning) return native.call(mock, answer)
  const answers = unspent.get(mock) ?? new Set<Answer>()
  unspent.set(mock, answers)
  const spend: Answer = function (...args) {
    if (!answers.delete(spend)) return undefined
    return new.target ? Reflect.construct(answer, args, new.target) : answer.apply(this, args)
  }
  answers.add(spend)
  return native.call(mock, spend)
}

const ANSWERS: Record<string, (value: unknown) => Answer> = {
  mockImplementationOnce: (answer) => answer as Answer,
  mockReturnValueOnce: (value) => () => value,
  mockResolvedValueOnce: (value) => () => Promise.resolve(value),
  mockRejectedValueOnce: (reason) => () => Promise.reject(reason as Error),
}

function tracked<Mock>(made: Mock): Mock {
  const mock = made as unknown as QueueingMock
  if (Object.hasOwn(mock, 'mockReturnValueOnce')) return made
  const native = mock.mockImplementationOnce as Answer
  for (const [name, answerOf] of Object.entries(ANSWERS)) {
    Object.defineProperty(mock, name, { configurable: true, writable: true, value: (value: unknown) => queue(mock, native, answerOf(value)) })
  }
  return made
}

function trackQueuedAnswers(): void {
  const { fn, spyOn } = vi
  vi.fn = ((...args: Parameters<typeof fn>) => tracked(fn(...args))) as typeof fn
  vi.spyOn = ((...args: Parameters<typeof spyOn>) => tracked(spyOn(...args))) as typeof spyOn
}

function dropUnspentAnswers(): void {
  for (const [mock, answers] of unspent) {
    const next = () => mock.getMockImplementation()
    for (let head = next(); head && answers.has(head); head = next()) {
      answers.delete(head)
      mock()
    }
  }
  unspent.clear()
}

function restoreEnv(): void {
  for (const name of Object.keys(process.env)) if (!(name in envAtStart)) delete process.env[name]
  for (const [name, value] of Object.entries(envAtStart)) if (process.env[name] !== value) process.env[name] = value
}

const clockIsFaked = () => vi.isFakeTimers() || vi.getMockedSystemTime() !== null

export function startCase(): void {
  caseRunning = true
  envAtStart = { ...process.env }
  clockWasFaked = clockIsFaked()
}

export function endCase(): void {
  caseRunning = false
  dropUnspentAnswers()
  restoreEnv()
  if (!clockWasFaked && clockIsFaked()) vi.useRealTimers()
}

trackQueuedAnswers()
