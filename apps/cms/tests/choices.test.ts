import type { Field } from 'payload';
import { describe, expect, it } from 'vitest';
import { CONTENT_BLOCKS, SOURCE_KINDS } from '../src/blocks/content-blocks';
import {
  AbbreviationInlineBlock,
  CODE_LANGUAGES,
  CodeBlock,
  CtaBlock,
  FIGURE_BLOCKS,
  LessonLoopFigureBlock,
  POST_BLOCKS,
  POST_INLINE_BLOCKS,
} from '../src/blocks/post-blocks';
import { LOCALES, NETWORKS, options } from '../src/fields/choices';

const fieldNamed = (fields: Field[], name: string): Field => {
  const field = fields.find((candidate) => 'name' in candidate && candidate.name === name);
  if (!field) throw new Error(`no field ${name}`);
  return field;
};

const groupNamed = (fields: Field[], name: string): Field[] => {
  const field = fieldNamed(fields, name);
  if (field.type !== 'group') throw new Error(`${name} is not a group`);
  return field.fields;
};

describe('options', () => {
  it('a list of two values', () => {
    expect(options(['demo', 'contact'])).toEqual([
      { label: 'demo', value: 'demo' },
      { label: 'contact', value: 'contact' },
    ]);
  });

  it('a list of one value', () => {
    expect(options(['de'])).toEqual([{ label: 'de', value: 'de' }]);
  });

  it('an empty list', () => {
    expect(options([])).toEqual([]);
  });
});

describe('LOCALES', () => {
  it('German and English', () => {
    expect(LOCALES).toEqual(['de', 'en']);
  });
});

describe('NETWORKS', () => {
  it('LinkedIn', () => {
    expect(NETWORKS).toEqual(['linkedin']);
  });
});

describe('SOURCE_KINDS', () => {
  it('the five kinds of source a question and answer cites', () => {
    expect(SOURCE_KINDS).toEqual(['building_law', 'office', 'project', 'web', 'measurement']);
  });
});

describe('CODE_LANGUAGES', () => {
  it('the languages a code block may use', () => {
    expect(CODE_LANGUAGES).toEqual(['text', 'bash', 'json', 'yaml', 'typescript', 'python', 'sql']);
  });
});

describe('CtaBlock', () => {
  it('the primary select', () => {
    expect(fieldNamed(CtaBlock.fields, 'primary')).toEqual({
      name: 'primary',
      type: 'select',
      options: [
        { label: 'demo', value: 'demo' },
        { label: 'contact', value: 'contact' },
        { label: 'security', value: 'security' },
      ],
      admin: { description: 'A page of the site, by its route key.' },
    });
  });

  it('the secondary select', () => {
    expect(fieldNamed(CtaBlock.fields, 'secondary')).toEqual({
      name: 'secondary',
      type: 'select',
      options: [
        { label: 'demo', value: 'demo' },
        { label: 'contact', value: 'contact' },
        { label: 'security', value: 'security' },
      ],
    });
  });
});

describe('CodeBlock', () => {
  it('the language select', () => {
    expect(fieldNamed(CodeBlock.fields, 'language')).toEqual({
      name: 'language',
      type: 'select',
      required: true,
      defaultValue: 'text',
      options: [
        { label: 'text', value: 'text' },
        { label: 'bash', value: 'bash' },
        { label: 'json', value: 'json' },
        { label: 'yaml', value: 'yaml' },
        { label: 'typescript', value: 'typescript' },
        { label: 'python', value: 'python' },
        { label: 'sql', value: 'sql' },
      ],
    });
  });
});

describe('LessonLoopFigureBlock', () => {
  it('exactly six steps', () => {
    expect(fieldNamed(groupNamed(LessonLoopFigureBlock.fields, 'labels'), 'steps')).toEqual({
      name: 'steps',
      type: 'array',
      required: true,
      minRows: 6,
      maxRows: 6,
      admin: { description: 'Exactly six, clockwise from top left.' },
      fields: [
        { name: 'label', type: 'text', required: true },
        { name: 'sub', type: 'text', required: true },
      ],
    });
  });
});

describe('every figure block', () => {
  it.each(FIGURE_BLOCKS)('$slug asks for alt text', (block) => {
    expect(fieldNamed(block.fields, 'alt')).toEqual({
      name: 'alt',
      type: 'textarea',
      required: true,
      admin: {
        description: 'What the drawing shows, for screen readers. Required: the text in a drawing is not enough.',
      },
    });
  });
});

describe('POST_BLOCKS', () => {
  it('the figures first, then the post blocks, then the contracted content blocks', () => {
    expect(POST_BLOCKS.map((block) => block.slug)).toEqual([
      'isoStackFigure',
      'scopeFigure',
      'hybridFigure',
      'lessonLoopFigure',
      'image',
      'screenshot',
      'gallery',
      'callout',
      'quote',
      'cta',
      'code',
      'chart',
      'keyFigures',
      'compare',
      'annotatedImage',
      'legalSource',
      'qaExcerpt',
      'keyTakeaways',
    ]);
  });

  it('no two blocks share a slug', () => {
    const slugs = POST_BLOCKS.map((block) => block.slug);
    expect(new Set(slugs).size).toEqual(slugs.length);
  });
});

describe('POST_INLINE_BLOCKS', () => {
  it('the abbreviation', () => {
    expect(POST_INLINE_BLOCKS).toEqual([AbbreviationInlineBlock]);
  });
});

describe('CONTENT_BLOCKS', () => {
  it('the seven contracted blocks', () => {
    expect(CONTENT_BLOCKS.map((block) => block.slug)).toEqual([
      'chart',
      'keyFigures',
      'compare',
      'annotatedImage',
      'legalSource',
      'qaExcerpt',
      'keyTakeaways',
    ]);
  });
});
