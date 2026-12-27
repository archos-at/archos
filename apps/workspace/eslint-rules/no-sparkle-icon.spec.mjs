import { RuleTester } from './rule-tester.mjs'
import rule from './no-sparkle-icon.mjs'

const ruleTester = new RuleTester({
  eslintCompat: true,
  languageOptions: { sourceType: 'module', parserOptions: { lang: 'jsx' } },
})

ruleTester.run('no-sparkle-icon', rule, {
  valid: [
    `import { Toolbox, Megaphone } from 'lucide-react'`,
    `import { BrandMarkIcon } from '@/components/ui/brand-mark-icon'`,
    `import { Sparkles } from './own-shapes'`,
  ],
  invalid: [
    { code: `import { Sparkles } from 'lucide-react'`, errors: [{ messageId: 'banned' }] },
    { code: `import { Wand2 as Magic, Stars } from 'lucide-react'`, errors: [{ messageId: 'banned' }, { messageId: 'banned' }] },
    { code: `export { SparkleIcon } from 'lucide-react'`, errors: [{ messageId: 'banned' }] },
    { code: `import Sparkles from 'lucide-react/dist/esm/icons/sparkles'`, errors: [{ messageId: 'banned' }] },
  ],
})
