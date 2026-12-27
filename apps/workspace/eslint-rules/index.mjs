/**
 * The repo's own lint rules, as one plugin under the `grid` namespace.
 *
 * The rules are written against ESLint's rule API, which is also the API
 * oxlint's JS plugins implement, so `.oxlintrc.json` loads this file through
 * `jsPlugins` and runs the rule modules unchanged. Severities and file scopes
 * live in `.oxlintrc.json`; this file only names the rules.
 */

import arrivalPlace from './arrival-place.mjs'
import cardTypeScale from './card-type-scale.mjs'
import clickLabel from './click-label.mjs'
import deadClass from './dead-class.mjs'
import fieldFocusInside from './field-focus-inside.mjs'
import layoutBeforePaint from './layout-before-paint.mjs'
import motionVocabulary from './motion-vocabulary.mjs'
import noRestrictedSyntax from './no-restricted-syntax.mjs'
import noSparkleIcon from './no-sparkle-icon.mjs'
import requireTenantCacheKey from './require-tenant-cache-key.mjs'
import requireTenantScope from './require-tenant-scope.mjs'
import sqlParameters from './sql-parameters.mjs'
import touchTarget from './touch-target.mjs'

export default {
  meta: { name: 'grid' },
  rules: {
    'require-tenant-scope': requireTenantScope,
    'require-tenant-cache-key': requireTenantCacheKey,
    'motion-vocabulary': motionVocabulary,
    'arrival-place': arrivalPlace,
    'card-type-scale': cardTypeScale,
    'dead-class': deadClass,
    'field-focus-inside': fieldFocusInside,
    'layout-before-paint': layoutBeforePaint,
    'no-restricted-syntax': noRestrictedSyntax,
    'sql-parameters': sqlParameters,
    'no-restricted-browser-syntax': noRestrictedSyntax,
    'touch-target': touchTarget,
    'click-label': clickLabel,
    'no-sparkle-icon': noSparkleIcon,
  },
}
