const BANNED_NAME = /^(Lucide)?(Sparkles?|WandSparkles|Wand2?|Stars)(Icon)?$/
const BANNED_MODULE = /^lucide-react\/.*\/(sparkles?|wand-sparkles|wand|wand-2|stars)(\.js)?$/

export default {
  meta: {
    type: 'problem',
    messages: {
      banned:
        'No sparkle or wand icon. Where the agent itself is meant, use BrandMarkIcon from @/components/ui/brand-mark-icon; otherwise an icon that says what the thing is, or none.',
    },
    schema: [],
  },
  create(context) {
    const namespaces = new Set()
    const member = (node, object, property) => {
      if (namespaces.has(object?.name) && BANNED_NAME.test(property?.name ?? property?.value)) {
        context.report({ node, messageId: 'banned' })
      }
    }
    const check = (declaration) => {
      const source = declaration.source?.value
      if (typeof source !== 'string') return
      if (BANNED_MODULE.test(source)) return context.report({ node: declaration, messageId: 'banned' })
      if (source !== 'lucide-react') return
      for (const specifier of declaration.specifiers ?? []) {
        if (specifier.type === 'ImportNamespaceSpecifier') {
          namespaces.add(specifier.local.name)
          continue
        }
        const name = specifier.imported?.name ?? specifier.local?.name
        if (BANNED_NAME.test(name)) context.report({ node: specifier, messageId: 'banned' })
      }
    }
    return {
      ImportDeclaration: check,
      ExportNamedDeclaration: check,
      MemberExpression: (node) => member(node, node.object, node.property),
      JSXMemberExpression: (node) => member(node, node.object, node.property),
    }
  },
}
