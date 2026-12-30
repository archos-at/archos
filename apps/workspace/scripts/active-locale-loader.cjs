const NAMESPACE =
  /^import \{ (\w+) as en \} from '(\.\.\/dictionaries\/en\/[\w-]+)'\nimport \{ \1 as de \} from '(\.\.\/dictionaries\/de\/[\w-]+)'\nimport \{ defineNamespace \} from '\.\.\/namespace'\n([\s\S]*)defineNamespace\(('\w+'), \{ en, de \}\)\n$/

/** Turbopack loader for `i18n/namespaces/*.ts` in the browser: both languages become imports of their own, and only the active one is loaded. */
module.exports = function activeLocaleLoader(source) {
  const match = NAMESPACE.exec(source)
  if (!match) throw new Error(`${this.resourcePath} is not written like the other namespaces, so both languages would ship to the browser.`)
  const [, dictionary, en, de, declaration, name] = match
  return `import { defineLoadedNamespace } from '../loaded-namespace'
${declaration}await defineLoadedNamespace(${name}, {
  en: () => import('${en}').then((module) => module.${dictionary}),
  de: () => import('${de}').then((module) => module.${dictionary}),
})
`
}
