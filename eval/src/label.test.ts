import { describe, it, expect } from 'vitest';
import type { LabelFile } from './label';
import {
  criteriaSchema,
  parseLabel,
  labelToInput,
  matchCriterionSchema,
  CATEGORY_LIST,
} from './label';

describe('Schema validation', () => {
  it('parses a complete label file', () => {
    const label = parseLabel({
      store: 'amazon.de',
      productId: 'B0TEST0002',
      category: 'cookware',
      page: {
        title: 'Tefal Jamie Oliver Sagano Edelstahl Schnellkochtopf',
        bullets: ['7,5L Fassungsvermögen', 'Edelstahl'],
        rows: [
          { key: 'Marke', value: 'Tefal' },
          { key: 'Fassungsvermögen', value: '7,5 Liter' },
        ],
      },
      criteria: [
        {
          label: 'Fassungsvermögen',
          attribute: 'capacity',
          type: 'number',
          operator: '>=',
          value: 7.5,
          unit: 'L',
          importance: 'must',
          expected: 'yes',
        },
      ],
      expectedMismatch: false,
    });

    expect(label.store).toBe('amazon.de');
    expect(label.productId).toBe('B0TEST0002');
    expect(label.category).toBe('cookware');
    expect(label.criteria).toHaveLength(1);
  });

  it('parses a complete label file', () => {
    const label = parseLabel({
      store: 'amazon.co.uk',
      productId: 'B0TEST0001',
      category: 'cookware',
      page: {
        title: 'Tefal Jamie Oliver Sagano Stainless Steel Pressure Cooker',
        bullets: ['7.5L capacity', 'Stainless steel'],
        rows: [
          { key: 'Brand', value: 'Tefal' },
          { key: 'Capacity', value: '7.5 Litres' },
        ],
      },
      criteria: [
        {
          label: 'Capacity',
          attribute: 'capacity',
          type: 'number',
          operator: '>=',
          value: 7.5,
          unit: 'L',
          importance: 'must',
          expected: 'yes',
        },
      ],
      expectedMismatch: false,
    });

    expect(label.store).toBe('amazon.co.uk');
    expect(label.productId).toBe('B0TEST0001');
    expect(label.category).toBe('cookware');
    expect(label.criteria).toHaveLength(1);
  });

  it('rejects invalid criteria types', () => {
    expect(() =>
      criteriaSchema.parse({
        label: 'Color',
        attribute: 'color',
        type: 'invalid', // not in ['boolean', 'number', 'enum', 'text']
        value: true,
        importance: 'must',
        expected: 'yes',
      }),
    ).toThrow();
  });
});

describe('parseLabel', () => {
  it('returns a plain LabelFile object', () => {
    const raw = {
      store: 'amazon.com',
      productId: 'B0ABC123',
      category: 'tv',
      page: { title: 'LG OLED', bullets: [], rows: [] },
      criteria: [
        {
          label: 'Screen',
          attribute: 'screen',
          type: 'text',
          operator: '=',
          value: 'OLED',
          importance: 'must',
          expected: 'yes',
        },
      ],
      expectedMismatch: true,
      notes: 'Reference unit',
    };
    const parsed = parseLabel(raw);
    expect(parsed.store).toBe('amazon.com');
    expect(parsed.notes).toBe('Reference unit');
    expect(parsed.criteria[0].operator).toBe('=');
  });

  it('throws on missing required fields', () => {
    expect(() => parseLabel({})).toThrow();
    expect(() => parseLabel({ store: 'amazon.co.uk' })).toThrow();
  });
});

describe('CATEGORY_LIST', () => {
  it('contains all expected categories', () => {
    expect(CATEGORY_LIST).toEqual([
      'cookware',
      'small kitchen appliances',
      'headphones',
      'tv',
      'clothing',
      'running shoes',
      'home office chair',
      'pram',
    ]);
  });
});

describe('matchCriterionSchema', () => {
  it('accepts a valid boolean criterion', () => {
    const result = matchCriterionSchema.parse({
      attribute: 'waterproof',
      operator: '=',
      value: true,
    });
    expect(result.attribute).toBe('waterproof');
    expect(result.value).toBe(true);
  });

  it('accepts a number criterion with unit', () => {
    const result = matchCriterionSchema.parse({
      attribute: 'capacity',
      operator: '>=',
      value: 7.5,
      unit: 'L',
    });
    expect(result.unit).toBe('L');
  });

  it('defaults operator to =', () => {
    const result = matchCriterionSchema.parse({
      attribute: 'size',
      value: 'M',
    });
    expect(result.operator).toBe('=');
  });
});

// ── labelToInput ──────────────────────────────────────────────────────────────

describe('labelToInput', () => {
  it('converts a LabelFile to MatchProductInput', () => {
    const label: LabelFile = {
      store: 'amazon.co.uk',
      productId: 'B0TEST0001',
      category: 'cookware',
      page: {
        title: 'Tefal Pressure Cooker 7.5L',
        bullets: ['7.5L capacity', 'Stainless steel'],
        rows: [
          { key: 'Brand', value: 'Tefal' },
          { key: 'Capacity', value: '7.5', unit: 'L' },
        ],
      },
      criteria: [
        {
          label: 'Capacity',
          attribute: 'capacity',
          type: 'number',
          operator: '>=',
          value: 7.5,
          unit: 'L',
          importance: 'must',
          expected: 'yes',
        },
      ],
      expectedMismatch: false,
    };

    const input = labelToInput(label);

    expect(input.productId).toBe('B0TEST0001');
    expect(input.title).toBe('Tefal Pressure Cooker 7.5L');
    expect(input.bullets).toEqual(['7.5L capacity', 'Stainless steel']);
    expect(input.specs).toHaveLength(2);
    expect(input.specs[0]).toEqual({
      key: 'Brand',
      value: 'Tefal',
      sourceQuote: 'Tefal',
    });
    expect(input.specs[1]).toEqual({
      key: 'Capacity',
      value: '7.5',
      sourceQuote: '7.5',
    });
    expect(input.criteria).toHaveLength(1);
    expect(input.criteria[0].attribute).toBe('capacity');
    expect(input.criteria[0].operator).toBe('>=');
    expect(input.criteria[0].value).toBe(7.5);
  });

  it('omits unit when not specified', () => {
    const label: LabelFile = {
      store: 'amazon.com',
      productId: 'B0TEST0002',
      category: 'tv',
      page: { title: 'LG TV', bullets: [], rows: [] },
      criteria: [
        {
          label: 'OLED Panel',
          attribute: 'panel',
          type: 'boolean',
          operator: '=',
          value: false,
          importance: 'nice',
          expected: 'no',
        },
      ],
      expectedMismatch: false,
    };

    const input = labelToInput(label);
    expect(input.criteria[0].unit).toBeUndefined();
  });
});
