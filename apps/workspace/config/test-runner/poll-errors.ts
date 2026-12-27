import type { Config } from '@testing-library/dom'

type ElementErrorOf = Config['getElementError']

const isPolling = (config: Config): boolean =>
  (config as Config & { _disableExpensiveErrorDiagnostics?: boolean })._disableExpensiveErrorDiagnostics === true

export function printThePageOnceReadWhilePolling(elementErrorOf: ElementErrorOf, currentConfig: () => Config): ElementErrorOf {
  return (message, container) => {
    if (!isPolling(currentConfig())) return elementErrorOf(message, container)
    const error = new Error()
    error.name = 'TestingLibraryElementError'
    return Object.defineProperty(error, 'message', {
      configurable: true,
      get: () => elementErrorOf(message, container).message,
    })
  }
}
