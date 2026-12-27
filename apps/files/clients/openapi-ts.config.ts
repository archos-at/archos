import { defineConfig } from '@hey-api/openapi-ts'

export default defineConfig({
  input: '../openapi.json',
  output: {
    path: '../../workspace/bff/files-contract',
    entryFile: false,
    fileName: { suffix: '.generated' },
  },
  plugins: [
    { name: '@hey-api/typescript', definitions: 'Files{{name}}', requests: 'Files{{name}}Data' },
    {
      name: 'zod',
      definitions: 'files{{name}}Schema',
      requests: false,
      responses: false,
      dates: { offset: true },
      '~resolvers': {
        string: ({ $, schema, symbols }) => (schema.format === 'uuid' ? $(symbols.z).attr('guid').call() : undefined),
        number: ({ $, schema, symbols }) => {
          if (schema.format !== 'int64') return undefined
          const int = $(symbols.z).attr('int').call()
          return schema.minimum === undefined ? int : int.attr('gte').call($.literal(schema.minimum))
        },
      },
    },
  ],
})
