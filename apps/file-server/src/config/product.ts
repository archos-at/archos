import manifest from '../../package.json' with { type: 'json' }
import identity from './identity.json' with { type: 'json' }

export const PRODUCT_NAME: string = identity.name
export const DEFAULT_WORKSPACE = `https://app.${identity.domain}`
export const PROGRAM_VERSION: string = manifest.version
