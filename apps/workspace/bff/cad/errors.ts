import 'server-only'
import { ApiError, ConflictError, NotFoundError, ServiceUnavailableError, UnprocessableError } from '@/lib/api/errors'
import { UNLICENSED_MESSAGE, type CadCallError } from './wire'

export const noModel = (): ApiError =>
  new ConflictError('No model of this project is open in the CAD program. Open it, and link it to this project if it is new.', { reason: 'no_model' })

export const severalModels = (models: { projectKey: string; projectName: string }[]): ApiError =>
  new ConflictError('Several models of this project are open. Name one by its projectKey.', { reason: 'several_models', models })

export const noAnswer = (): ApiError =>
  new ServiceUnavailableError('The CAD program did not answer in time. Nothing was changed.', { reason: 'timeout', changed: 'none' })

export const tooManyCalls = (): ApiError =>
  new ConflictError('The CAD program is still working on earlier questions. Try again shortly.', { reason: 'unavailable', changed: 'none' })

export function callFailure(error: CadCallError): ApiError {
  const details = { reason: error.code, changed: error.changed }
  switch (error.code) {
    case 'drift':
      return new ConflictError(error.message, details)
    case 'unavailable':
    case 'timeout':
    case 'internal':
      return new ServiceUnavailableError(error.message, details)
    case 'unlicensed':
      return new UnprocessableError(UNLICENSED_MESSAGE, details)
    case 'refused':
    case 'invalid':
    case 'archicad':
      return new UnprocessableError(error.message, details)
  }
}

export const callGone = (): ApiError => new NotFoundError('That work is finished and its result was taken, or it was given up.')
