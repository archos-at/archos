import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it, test } from 'vitest';
import { contentHash, pairPosts, readPosts } from '../scripts/lib/blog-posts.mjs';
import { FORMAT, blockNode, withoutIds } from '../scripts/lib/lexical.mjs';
import { FIGURE_BLOCKS, literalValue, parseMdxPost } from '../scripts/lib/mdx-post.mjs';
import { FIGURE_BLOCKS as CMS_FIGURES, POST_BLOCKS } from '../src/blocks/post-blocks';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CONTENT = path.resolve(HERE, '../../website/src/content/blog');

let realFiles: ReturnType<typeof readPosts>;
let realPosts: ReturnType<typeof pairPosts>;

beforeAll(() => {
  realFiles = readPosts(CONTENT);
  realPosts = pairPosts(realFiles);
});

type Frontmatter = {
  title: string;
  description: string;
  pubDate: Date | string;
  category: string;
  cover: string;
  draft?: boolean;
  translationSlug?: string;
};

type PostFile = {
  locale: string;
  slug: string;
  file: string;
  body: { root: { type: string } };
  frontmatter: Frontmatter;
};

const postFile = (locale: string, slug: string, frontmatter: Partial<Frontmatter> = {}): PostFile => ({
  locale,
  slug,
  file: `${locale}/${slug}.mdx`,
  body: { root: { type: 'root' } },
  frontmatter: { title: slug, description: 'd', pubDate: '2026-01-01', category: 'product', cover: 'welcome', ...frontmatter },
});

const messageOf = (run: () => unknown) => {
  try {
    run();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return '';
};

type Node = { type: string; children?: Node[]; text?: string; format?: number; tag?: string; fields?: Record<string, unknown> };
const walk = (node: Node, visit: (n: Node) => void) => {
  visit(node);
  for (const child of node.children ?? []) walk(child, visit);
};

describe('the real posts', () => {
  it('all of them convert and pair', () => {
    expect(realPosts).toHaveLength(7);
    expect(realPosts.map((twins) => twins.map((file) => `${file.locale}/${file.slug}`))).toEqual([
      ['de/chatgpt-baurecht', 'en/chatgpt-building-law'],
      ['de/ein-system-das-aus-ihrem-frust-lernt', 'en/a-system-that-learns-from-your-frustration'],
      ['de/gemeinsam-am-dokument', 'en/working-on-a-document-together'],
      ['de/ki-im-architekturbuero', 'en/ai-in-architecture-firms'],
      ['de/so-arbeitet-der-workspace', 'en/how-the-workspace-works'],
      ['de/willkommen', 'en/welcome'],
      ['de/wissen-aus-alten-projekten', 'en/knowledge-from-past-projects'],
    ]);
  });
});

test("Markdown becomes the editor's own nodes, formats and nesting kept", () => {
  const source = ['---', 'title: T', '---', '', '## Head *it*', '', 'A **b** `c` [d](https://e.example/) ~~f~~', '', '- one', '  - nested', '', '> q', '', '| x |', '|---|', '| y |', ''].join('\n');
  const { body } = parseMdxPost(source, 'p.mdx');
  const [heading, para, list, quote, table] = (body.root as Node).children!;
  assert.equal(heading.tag, 'h2');
  assert.deepEqual(para.children!.map((n) => [n.type, n.format ?? null]), [
    ['text', 0], ['text', FORMAT.bold], ['text', 0], ['text', FORMAT.code], ['text', 0], ['link', ''], ['text', 0], ['text', FORMAT.strikethrough],
  ]);
  assert.deepEqual(list.children!.map((item) => item.children![0].type), ['text', 'list']);
  assert.equal(quote.type, 'quote');
  assert.deepEqual(table.children!.map((row) => row.type), ['tablerow', 'tablerow']);
});

test('a figure becomes the typed block of its component, with its props as fields', () => {
  const source = [
    '---', 'title: T', '---', '',
    "import ScopeFigure from '../../../components/figures/ScopeFigure.astro'", '',
    'Before.', '',
    '<ScopeFigure alt="A" levels={[{ label: \'X\', holds: \'H\', visible: \'V\' }]} search={`S`} />', '',
    'After.', '',
  ].join('\n');
  const { body } = parseMdxPost(source, 'post.mdx');
  const [, figure] = (body.root as Node).children!;
  assert.equal(figure.type, 'block');
  const { id, ...fields } = figure.fields!;
  assert.match(String(id), /^[0-9a-f]{24}$/);
  assert.deepEqual(fields, { blockName: '', blockType: 'scopeFigure', alt: 'A', levels: [{ label: 'X', holds: 'H', visible: 'V' }], search: 'S' });
});

test("every figure the posts may import is a block of the CMS, with a field for each prop", () => {
  const slugs = POST_BLOCKS.map((b) => b.slug);
  for (const blockType of Object.values(FIGURE_BLOCKS)) assert.ok(slugs.includes(blockType), blockType);
  assert.deepEqual(CMS_FIGURES.map((b) => b.slug).sort(), Object.values(FIGURE_BLOCKS).sort());
  for (const file of realFiles) {
    walk(file.body.root as Node, (n) => {
      if (n.type !== 'block') return;
      const block = POST_BLOCKS.find((b) => b.slug === n.fields!.blockType)!;
      const names = block.fields.map((f) => ('name' in f ? f.name : ''));
      for (const prop of Object.keys(n.fields!).filter((k) => !['id', 'blockName', 'blockType'].includes(k))) {
        assert.ok(names.includes(prop), `${file.file}: ${block.slug} has no field ${prop}`);
      }
    });
  }
});

test('MDX the CMS cannot hold fails with its line', () => {
  const header = '---\ntitle: T\n---\n\n';
  assert.throws(() => parseMdxPost(`${header}import x from 'y'\n`, 'p.mdx'), /only figure imports/);
  assert.throws(() => parseMdxPost(`${header}Text {1 + 1}\n`, 'p.mdx'), /mdxTextExpression/);
  assert.throws(() => parseMdxPost(`${header}<Other />\n`, 'p.mdx'), /not an imported figure/);
  assert.throws(() => parseMdxPost(`${header}<div>raw</div>\n`, 'p.mdx'), /not an imported figure|has no form/);
  assert.throws(() => parseMdxPost(`${header}# Second title\n`, 'p.mdx'), /only h1/);
  assert.throws(() => literalValue({ type: 'Identifier', name: 'x' }, 'here'), /not a literal/);
});

describe('pairPosts', () => {
  it('a file without a translationSlug', () => {
    const de = postFile('de', 'a');
    expect(pairPosts([de])).toEqual([[de]]);
  });

  it('a twin that names it back', () => {
    const de = postFile('de', 'a', { translationSlug: 'b' });
    const en = postFile('en', 'b', { translationSlug: 'a' });
    expect(pairPosts([en, de])).toEqual([[de, en]]);
  });

  it('a twin slug that names no post', () => {
    const de = postFile('de', 'a', { translationSlug: 'b' });
    expect(messageOf(() => pairPosts([de]))).toEqual('de/a.mdx: translationSlug "b" names no en post');
  });

  it('a twin that does not name the file back', () => {
    const de = postFile('de', 'a', { translationSlug: 'b' });
    const en = postFile('en', 'b', { translationSlug: 'c' });
    expect(messageOf(() => pairPosts([de, en]))).toEqual('en/b.mdx: translationSlug should be "a", its twin\'s slug');
  });

  it('a category the twins disagree on', () => {
    const de = postFile('de', 'a', { translationSlug: 'b', category: 'product' });
    const en = postFile('en', 'b', { translationSlug: 'a', category: 'practice' });
    expect(messageOf(() => pairPosts([de, en]))).toEqual(
      'de/a.mdx and en/b.mdx disagree on category (product / practice); the CMS holds it once per post',
    );
  });

  it('a cover the twins disagree on', () => {
    const de = postFile('de', 'a', { translationSlug: 'b', cover: 'x' });
    const en = postFile('en', 'b', { translationSlug: 'a', cover: 'y' });
    expect(messageOf(() => pairPosts([de, en]))).toEqual(
      'de/a.mdx and en/b.mdx disagree on cover (x / y); the CMS holds it once per post',
    );
  });

  it('a draft flag the twins disagree on', () => {
    const de = postFile('de', 'a', { translationSlug: 'b', draft: true });
    const en = postFile('en', 'b', { translationSlug: 'a', draft: false });
    expect(messageOf(() => pairPosts([de, en]))).toEqual(
      'de/a.mdx and en/b.mdx disagree on draft (true / false); the CMS holds it once per post',
    );
  });

  it('a pubDate the twins disagree on', () => {
    const de = postFile('de', 'a', { translationSlug: 'b', pubDate: '2026-01-01' });
    const en = postFile('en', 'b', { translationSlug: 'a', pubDate: '2026-01-02' });
    expect(messageOf(() => pairPosts([de, en]))).toEqual(
      'de/a.mdx and en/b.mdx disagree on pubDate (2026-01-01T00:00:00.000Z / 2026-01-02T00:00:00.000Z); the CMS holds it once per post',
    );
  });

  it('an empty list', () => {
    expect(pairPosts([])).toEqual([]);
  });

  it('a paired twin that appears once', () => {
    const de = postFile('de', 'a', { translationSlug: 'b' });
    const en = postFile('en', 'b', { translationSlug: 'a' });
    const other = postFile('de', 'c');
    expect(pairPosts([en, de, other])).toEqual([[de, en], [other]]);
  });

  it('one twin omitting draft and the other setting false (today: throws)', () => {
    const de = postFile('de', 'a', { translationSlug: 'b' });
    const en = postFile('en', 'b', { translationSlug: 'a', draft: false });
    expect(messageOf(() => pairPosts([de, en]))).toEqual(
      'de/a.mdx and en/b.mdx disagree on draft (undefined / false); the CMS holds it once per post',
    );
  });

  it.skip('one twin omitting draft and the other setting false (bug: they agree)', () => {
    const de = postFile('de', 'a', { translationSlug: 'b' });
    const en = postFile('en', 'b', { translationSlug: 'a', draft: false });
    expect(pairPosts([de, en])).toEqual([[de, en]]);
  });

  it('a post in a third locale (today: two locales assumed, so it pairs with de)', () => {
    const fr = postFile('fr', 'a', { translationSlug: 'b' });
    const de = postFile('de', 'b', { translationSlug: 'a' });
    expect(pairPosts([fr, de])).toEqual([[fr, de]]);
  });
});

const MDX_HEADER = '---\ntitle: T\n---\n\n';

describe('parseMdxPost', () => {
  describe('failures', () => {
    it('a non-figure import', () => {
      expect(messageOf(() => parseMdxPost(`${MDX_HEADER}import x from 'y'\n`, 'p.mdx'))).toEqual(
        `p.mdx:5: only figure imports may stand in a post, not "import x from 'y'"`,
      );
    });

    it('an export', () => {
      expect(messageOf(() => parseMdxPost(`${MDX_HEADER}export const x = 1\n`, 'p.mdx'))).toEqual(
        'p.mdx:5: only figure imports may stand in a post, not "export const x = 1"',
      );
    });

    it('an import of a component that is not a figure', () => {
      expect(messageOf(() => parseMdxPost(`${MDX_HEADER}import Foo from '../components/figures/Foo.astro'\n`, 'p.mdx'))).toEqual(
        `p.mdx:5: only figure imports may stand in a post, not "import Foo from '../components/figures/Foo.astro'"`,
      );
    });

    it('an import whose name does not match its component', () => {
      expect(
        messageOf(() => parseMdxPost(`${MDX_HEADER}import A from '../components/figures/ScopeFigure.astro'\n`, 'p.mdx')),
      ).toEqual(`p.mdx:5: only figure imports may stand in a post, not "import A from '../components/figures/ScopeFigure.astro'"`);
    });

    it('an element that was not imported', () => {
      expect(messageOf(() => parseMdxPost(`${MDX_HEADER}<Other />\n`, 'p.mdx'))).toEqual(
        'p.mdx:5: <Other> is not an imported figure component',
      );
    });

    it('raw HTML', () => {
      expect(messageOf(() => parseMdxPost(`${MDX_HEADER}<div>raw</div>\n`, 'p.mdx'))).toEqual(
        "p.mdx:5: mdxJsxTextElement has no form in a post's body",
      );
    });

    it('a second h1', () => {
      expect(messageOf(() => parseMdxPost(`${MDX_HEADER}# Second title\n`, 'p.mdx'))).toEqual(
        "p.mdx:5: a post's only h1 is its title",
      );
    });

    it('an MDX expression in the body', () => {
      expect(messageOf(() => parseMdxPost(`${MDX_HEADER}Text {1 + 1}\n`, 'p.mdx'))).toEqual(
        "p.mdx:5: mdxTextExpression has no form in a post's body",
      );
    });

    it('no frontmatter', () => {
      expect(messageOf(() => parseMdxPost('Text\n', 'p.mdx'))).toEqual('p.mdx: no frontmatter');
    });

    it('a figure with children', () => {
      const source = `${MDX_HEADER}import ScopeFigure from '../components/figures/ScopeFigure.astro'\n\n<ScopeFigure alt="A">\n\nhi\n\n</ScopeFigure>\n`;
      expect(messageOf(() => parseMdxPost(source, 'p.mdx'))).toEqual(
        'p.mdx:7: <ScopeFigure> has children, and a figure takes props only',
      );
    });

    it('a spread attribute', () => {
      const source = `${MDX_HEADER}import ScopeFigure from '../components/figures/ScopeFigure.astro'\n\n<ScopeFigure {...p} />\n`;
      expect(messageOf(() => parseMdxPost(source, 'p.mdx'))).toEqual('p.mdx:7: spread attributes have no JSON form');
    });
  });
});

describe('contentHash', () => {
  const record = {
    status: 'published',
    shared: { title: 'Willkommen', category: 'product' },
    locales: {
      de: {
        title: 'Willkommen',
        body: { root: { children: [{ type: 'block', fields: { id: '111111111111111111111111', blockType: 'scopeFigure' } }] } },
      },
    },
    $: { updatedAt: '2026-08-03' },
  };

  it('an id at any depth', () => {
    const renumbered = {
      ...record,
      locales: {
        de: {
          ...record.locales.de,
          body: { root: { children: [{ type: 'block', fields: { id: '222222222222222222222222', blockType: 'scopeFigure' } }] } },
        },
      },
    };
    expect(contentHash(renumbered)).toEqual(contentHash(record));
  });

  it('a $ key at any depth', () => {
    expect(contentHash({ ...record, $: { updatedAt: '2026-09-01' } })).toEqual(contentHash(record));
  });

  it('a changed title', () => {
    expect(contentHash({ ...record, shared: { ...record.shared, title: 'Willkommen!' } })).not.toEqual(contentHash(record));
  });

  it('a changed status', () => {
    expect(contentHash({ ...record, status: 'draft' })).not.toEqual(contentHash(record));
  });

  it('a different key order', () => {
    const reordered = {
      $: record.$,
      locales: { de: { body: record.locales.de.body, title: record.locales.de.title } },
      shared: { category: record.shared.category, title: record.shared.title },
      status: record.status,
    };
    expect(contentHash(reordered)).toEqual(contentHash(record));
  });

  it('64 lower-case hex characters', () => {
    expect(contentHash(record)).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('withoutIds', () => {
  it('an id at every depth', () => {
    const record = {
      id: 'root',
      title: 'Willkommen',
      shared: { id: 'shared', category: 'product' },
      locales: {
        de: { id: 'de', body: { root: { children: [{ type: 'block', fields: { id: 'block', blockType: 'scopeFigure' } }] } } },
      },
    };
    expect(withoutIds(record)).toEqual({
      title: 'Willkommen',
      shared: { category: 'product' },
      locales: {
        de: { body: { root: { children: [{ type: 'block', fields: { blockType: 'scopeFigure' } }] } } },
      },
    });
  });

  it('a $ key at every depth', () => {
    const record = {
      $: { updatedAt: '2026-08-03' },
      title: 'Willkommen',
      locales: { de: { $: { id: 1 }, title: 'Willkommen' } },
    };
    expect(withoutIds(record)).toEqual({
      title: 'Willkommen',
      locales: { de: { title: 'Willkommen' } },
    });
  });

  it('an array of records with ids', () => {
    expect(withoutIds([{ id: 'a', value: 1 }, { value: 2, id: 'b' }])).toEqual([{ value: 1 }, { value: 2 }]);
  });

  it('a key that only starts with id', () => {
    expect(withoutIds({ identity: 'a', idle: 'b', ids: 'c' })).toEqual({ identity: 'a', idle: 'b', ids: 'c' });
  });

  it('a primitive', () => {
    expect(withoutIds('a')).toEqual('a');
  });
});

describe('blockNode', () => {
  it('a field named id (today: it overrides the generated one)', () => {
    expect(blockNode('code', { id: 'mine', code: 'x' }, 'seed')).toEqual({
      type: 'block',
      version: 2,
      format: '',
      fields: { id: 'mine', blockName: '', blockType: 'code', code: 'x' },
    });
  });

  it('a field named blockType (today: it overrides the argument)', () => {
    expect(blockNode('code', { blockType: 'custom', code: 'x' }, 'seed')).toEqual({
      type: 'block',
      version: 2,
      format: '',
      fields: { id: '19b25856e1c150ca834cffc8', blockName: '', blockType: 'custom', code: 'x' },
    });
  });

  it('an id from the seed', () => {
    expect(blockNode('code', { code: 'x' }, 'seed')).toEqual({
      type: 'block',
      version: 2,
      format: '',
      fields: { id: '19b25856e1c150ca834cffc8', blockName: '', blockType: 'code', code: 'x' },
    });
  });

  it('an id from the type and fields', () => {
    expect(blockNode('code', { code: 'x' })).toEqual({
      type: 'block',
      version: 2,
      format: '',
      fields: { id: 'd187b1b10870666735f652b1', blockName: '', blockType: 'code', code: 'x' },
    });
  });
});
