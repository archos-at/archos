interface CodeLanguage {
  readonly id: string
  readonly name: string
  readonly also: readonly string[]
}

const language = (id: string, name: string, ...also: string[]): CodeLanguage => ({ id, name, also })

export const CODE_LANGUAGES: readonly CodeLanguage[] = [
  language('bash', 'Bash', 'sh', 'shell', 'zsh', 'console'),
  language('c', 'C'),
  language('cpp', 'C++', 'c++'),
  language('csharp', 'C#', 'cs', 'c#'),
  language('css', 'CSS', 'scss'),
  language('diff', 'Diff', 'patch'),
  language('go', 'Go', 'golang'),
  language('java', 'Java'),
  language('javascript', 'JavaScript', 'js', 'jsx', 'mjs', 'node'),
  language('json', 'JSON', 'jsonc', 'json5'),
  language('kotlin', 'Kotlin', 'kt'),
  language('latex', 'LaTeX', 'tex'),
  language('lisp', 'Lisp', 'autolisp', 'lsp'),
  language('markdown', 'Markdown', 'md'),
  language('php', 'PHP'),
  language('powershell', 'PowerShell', 'ps1', 'pwsh'),
  language('python', 'Python', 'py'),
  language('r', 'R'),
  language('ruby', 'Ruby', 'rb'),
  language('rust', 'Rust', 'rs'),
  language('sql', 'SQL', 'postgresql', 'mysql'),
  language('swift', 'Swift'),
  language('toml', 'TOML', 'ini'),
  language('typescript', 'TypeScript', 'ts', 'tsx'),
  language('vba', 'VBA', 'vb', 'vbnet'),
  language('xml', 'XML', 'svg'),
  language('yaml', 'YAML', 'yml'),
]

/** The language a fence names, by its own name or a short one; one nobody lists here stays as it was written. */
export function codeLanguage(written: string | null | undefined): CodeLanguage | null {
  if (!written) return null
  const name = written.toLowerCase()
  return CODE_LANGUAGES.find(({ id, also }) => id === name || also.includes(name)) ?? { id: written, name: written, also: [] }
}
