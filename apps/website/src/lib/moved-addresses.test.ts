import { describe, expect, test } from 'bun:test';
import { movedPaths } from './moved-addresses';

const paths = movedPaths(['/blog/willkommen/']);

describe('the addresses a former domain sends on', () => {
  test('holds the pages that kept their address, and the ones that got a new one', () => {
    for (const path of ['/', '/glossar/gebaeudeklasse/', '/en/building-law/wien/', '/blog/willkommen/']) expect(paths).toContain(path);
    for (const path of ['/fuer/architekturbueros/', '/anwendungen/aufenthaltsraum/', '/en/glossar/']) expect(paths).toContain(path);
  });

  test('leaves out what is gone, files and unlisted pages, and names each address once', () => {
    for (const path of ['/rechenweg/', '/fuer/baumeister-bautraeger/', '/blog-bausteine/']) expect(paths).not.toContain(path);
    expect(paths.filter((path) => !path.endsWith('/'))).toEqual([]);
    expect(new Set(paths).size).toBe(paths.length);
  });
});
