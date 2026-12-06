/// <reference types="bun-types/test" />
/// <reference types="bun-types/vitest" />
export {}

type MockFactory<T = unknown> = (importOriginal: <M = T>() => Promise<M>) => unknown

// bun-types gives the module mocks `void | Promise<void>`; bun test hoists and applies them, so a spec never awaits one.
declare module 'vitest' {
  interface VitestUtils {
    mock(id: string, factory?: MockFactory): void
    mock<T>(module: Promise<T>, factory?: MockFactory<T>): void
    doMock(id: string, factory?: MockFactory): void
  }
}
