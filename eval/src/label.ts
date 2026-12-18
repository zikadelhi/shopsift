import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

// ── Zod Schemas ────────────────────────────────────────────────────────────────

const criteriaSchema = z.object({
  label: z.string().min(1),
  attribute: z.string().min(1),
  type: z.enum(['boolean', 'number', 'enum', 'text']),
  operator: z.enum(['=', '!=', '>=', '<=', 'in', 'contains', 'not_contains']),
  value: z.union([z.string(), z.number(), z.boolean(), z.array(z.string())]),
  unit: z.string().optional(),
  importance: z.enum(['must', 'nice']),
  expected: z.enum(['yes', 'no', 'unknown']),
});

const labelSchema = z.object({
  store: z
    .enum(['amazon.co.uk', 'amazon.com', 'amazon.de'])
    .default('amazon.co.uk'),
  productId: z.string(),
  category: z.string(),
  page: z.object({
    title: z.string(),
    bullets: z.array(z.string()),
    rows: z.array(
      z.object({
        key: z.string(),
        value: z.string(),
        unit: z.string().optional(),
      }),
    ),
  }),
  criteria: z.array(criteriaSchema),
  expectedMismatch: z.boolean().default(false),
  notes: z.string().optional(),
});

// ── Types ──────────────────────────────────────────────────────────────────────

export interface Criterion {
  label: string;
  attribute: string;
  type: 'boolean' | 'number' | 'enum' | 'text';
  operator: '=' | '!=' | '>=' | '<=' | 'in' | 'contains' | 'not_contains';
  value: string | number | boolean | string[];
  unit?: string;
  importance: 'must' | 'nice';
  expected: 'yes' | 'no' | 'unknown';
}

export interface LabelFile {
  store: 'amazon.co.uk' | 'amazon.com' | 'amazon.de';
  productId: string;
  category: string;
  page: {
    title: string;
    bullets: string[];
    rows: Array<{ key: string; value: string; unit?: string }>;
  };
  criteria: Criterion[];
  expectedMismatch: boolean;
  notes?: string;
}

// ── Parsing ───────────────────────────────────────────────────────────────────

export function parseLabel(raw: unknown): LabelFile {
  return labelSchema.parse(raw);
}

// ── File I/O ──────────────────────────────────────────────────────────────────

export function loadLabel(filePath: string): LabelFile {
  const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
  return parseLabel(raw);
}

// ── Category list ──────────────────────────────────────────────────────────────

export const CATEGORY_LIST = [
  'cookware',
  'small kitchen appliances',
  'headphones',
  'tv',
  'clothing',
  'running shoes',
  'home office chair',
  'pram',
] as const;

export const matchCriterionSchema = z.object({
  attribute: z.string(),
  operator: z
    .enum(['=', '!=', '>=', '<=', 'in', 'contains', 'not_contains'])
    .default('='),
  unit: z.string().optional(),
  value: z.union([z.string(), z.number(), z.boolean(), z.array(z.string())]),
});

// ── Label bundle loading ──────────────────────────────────────────────────────

export interface CategoryBundle {
  category: string;
  labels: LabelFile[];
}

export function loadCategoryLabels(labelsDir: string): CategoryBundle[] {
  if (!fs.existsSync(labelsDir)) return [];

  const byCategory = new Map<string, LabelFile[]>();
  const errors: string[] = [];

  function walk(dir: string): void {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile() && entry.name.endsWith('.json')) {
        try {
          const label = loadLabel(fullPath);
          const list = byCategory.get(label.category) ?? [];
          list.push(label);
          byCategory.set(label.category, list);
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          errors.push(`⚠ ${entry.name}: ${msg}`);
        }
      }
    }
  }

  walk(labelsDir);

  errors.forEach((e) => console.warn(e));

  return Array.from(byCategory.entries()).map(([category, labels]) => ({
    category,
    labels,
  }));
}

export function countByCategory(
  bundles: CategoryBundle[],
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const b of bundles) {
    counts[b.category] = b.labels.length;
  }
  return counts;
}

export function totalLabels(bundles: CategoryBundle[]): number {
  return bundles.reduce((total, b) => total + b.labels.length, 0);
}

// ── Conversion: LabelFile → MatchProductInput ────────────────────────────────

export interface MatchCriterion {
  attribute: string;
  operator: string;
  unit?: string;
  value: string | number | boolean | string[];
}

export interface MatchProductInput {
  productId: string;
  title: string;
  bullets: string[];
  specs: Array<{ key: string; value: string; sourceQuote: string }>;
  criteria: MatchCriterion[];
}

export function labelToInput(label: LabelFile): MatchProductInput {
  const specs = label.page.rows.map((row) => ({
    key: row.key,
    value: row.value,
    sourceQuote: row.value,
  }));

  const criteria = label.criteria.map((c) => ({
    attribute: c.attribute,
    operator: c.operator,
    ...(c.unit && { unit: c.unit }),
    value: c.value,
  }));

  return {
    productId: label.productId,
    title: label.page.title,
    bullets: label.page.bullets,
    specs,
    criteria,
  };
}
