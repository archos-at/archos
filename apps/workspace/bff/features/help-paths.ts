import type { FeatureId } from './map'
import type { UseCaseId } from './use-cases'

export const HELP_PATH = '/app/help'

export const helpOfFeature = (id: FeatureId): string => `${HELP_PATH}/features/${id.replace('.', '/')}`
export const helpOfUseCase = (id: UseCaseId): string => `${HELP_PATH}/${id}`
