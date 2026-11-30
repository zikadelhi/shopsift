import fs from 'node:fs';
import path from 'node:path';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
import { criterionHash } from './hash';
import {
  loadCategoryLabels,
  type CategoryBundle,
  type LabelFile,
} from './label';

// Import real backend matching implementation and types
import {
  matchProducts,
  type MatchingConfig as BackendMatchingConfig,
  type MatchProductInput,
} from '../../backend/supabase/functions/_shared/matching';

// ── Types ─────────────────────────────────────────────────────────────────────

export interface EvalConfig {
  /** LLM API base URL (e.g. https://api.openai.com or local) */
  baseUrl: string;
  /** 'openai' or 'anthropic' */
  apiStyle: 'openai' | 'anthropic';
  model: string;
  /** API key (falls back to OPENAI_API_KEY or ANTHROPIC_API_KEY env vars) */
  apiKey?: string;
  /** Per-batch timeout in ms (default: 120000) */
  timeoutMs?: number;
  /** Whether to disable thinking in the LLM (default: true) */
  disableThinking?: boolean;
  /** Number of independent matching passes (default: 1) */
  passes?: number;
}

export interface CriterionResult {
  criterionHash: string;
  status: 'correct' | 'incorrect' | 'skipped';
  expected: 'yes' | 'no' | 'unknown';
  actual: 'yes' | 'no' | 'unknown' | null;
  confidence: number;
  evidence: string;
  passes: Array<{
    status: 'yes' | 'no' | 'unknown';
    confidence: number;
    evidence: string | null;
  }>;
}

export interface EvalResult {
  productId: string;
  category: string;
  title: string;
  store: string;
  criteria: CriterionResult[];
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function toBackendConfig(cfg: EvalConfig): BackendMatchingConfig {
  return {
    baseUrl: cfg.baseUrl,
    apiKey: cfg.apiKey ?? apiKeyFromEnv(cfg.apiStyle),
    apiStyle: cfg.apiStyle,
    model: cfg.model,
    timeoutMs: cfg.timeoutMs ?? 120_000,
    disableThinking: cfg.disableThinking ?? true,
  };
}

function apiKeyFromEnv(style: string): string | undefined {
  if (style === 'anthropic') return process.env.ANTHROPIC_API_KEY || undefined;
  return (
    process.env.GEMINI_API_KEY ??
    process.env.OPENAI_API_KEY ??
    process.env.OPENROUTER_API_KEY ??
    process.env.OLLAMA_API_KEY ??
    undefined
  );
}

function buildProductMatchInput(
  label: LabelFile,
  fields: { hash: string; expected: 'yes' | 'no' | 'unknown' }[],
): MatchProductInput {
  const specs = label.page.rows.map((row) => ({
    key: row.key,
    value: row.value,
    sourceQuote: row.value,
  }));

  const criteria = label.criteria.map((c, i) => ({
    hash: fields[i].hash,
    criterion: {
      id: fields[i].hash.slice(0, 8),
      label: c.label,
      attribute: c.attribute,
      type: c.type,
      operator: c.operator,
      value: c.value,
      ...(c.unit && { unit: c.unit }),
      importance: c.importance,
      ticked: true,
    },
  }));

  return {
    productId: label.productId,
    title: label.page.title,
    bullets: label.page.bullets,
    specs,
    criteria,
  };
}

// ── Eval pipeline ─────────────────────────────────────────────────────────────

export async function evaluateLabels(
  bundles: CategoryBundle[],
  config: EvalConfig,
): Promise<EvalResult[]> {
  console.log(`   → Loading ${bundles.length} label bundles…`);

  // 1. Convert labels → MatchProductInput (with full Criterion, no `expected`)
  //    and separate ground-truth expected values.
  type ProductBundle = {
    label: LabelFile;
    input: MatchProductInput;
    hashToExpected: Map<string, 'yes' | 'no' | 'unknown'>;
  };

  const productBundles: ProductBundle[] = [];

  for (const bundle of bundles) {
    for (const label of bundle.labels) {
      // Build all hashes first
      const hashes = await Promise.all(
        label.criteria.map(async (c) => {
          const hash = await criterionHash({
            attribute: c.attribute,
            operator: c.operator,
            ...(c.unit && { unit: c.unit }),
            value: c.value,
          });
          return { hash, expected: c.expected };
        }),
      );

      // Store ground-truth separately (never sent to matchProducts)
      const hashToExpected = new Map<string, 'yes' | 'no' | 'unknown'>();
      for (const { hash, expected } of hashes) {
        hashToExpected.set(hash, expected);
      }

      // Build MatchProductInput — Criterion has NO `expected` field
      const input = buildProductMatchInput(label, hashes);

      productBundles.push({ label, input, hashToExpected });
    }
  }

  // 2. Prepare backend matching config and run majority vote
  const backendConfig = toBackendConfig(config);
  const passes = config.passes ?? 1;

  const votes = new Map<
    string,
    Map<ProductBundle, { yes: number; no: number; unknown: number }>
  >();
  const evidence = new Map<string, Map<ProductBundle, string>>();
  const passDetails = new Map<
    string,
    Map<
      ProductBundle,
      Array<{
        status: 'yes' | 'no' | 'unknown';
        confidence: number;
        evidence: string | null;
      }>
    >
  >();

  for (let pass = 1; pass <= passes; pass++) {
    for (const bundle of productBundles) {
      const label = bundle.label;
      console.log(`   → [pass ${pass}/${passes}] ${label.productId}`);

      // Call real backend matchProducts — passes full MatchProductInput
      let productMatches: Awaited<ReturnType<typeof matchProducts>>;
      try {
        productMatches = await matchProducts([bundle.input], backendConfig);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        throw new Error(
          `matchProducts failed for ${label.productId} [pass ${pass}]: ${msg}`,
        );
      }

      const matchEntry = productMatches.find(
        (m) => m.productId === label.productId,
      );
      if (!matchEntry) {
        throw new Error(
          `No matches returned for ${label.productId} [pass ${pass}]`,
        );
      }

      // Aggregate votes and evidence — per criterion per bundle (isolated by bundle identity)
      for (const field of bundle.label.criteria) {
        const hash = await criterionHash({
          attribute: field.attribute,
          operator: field.operator,
          ...(field.unit && { unit: field.unit }),
          value: field.value,
        });
        const result = matchEntry.matches[hash];
        if (!result) {
          throw new Error(
            `Criterion hash ${hash} missing from match result for ${label.productId}`,
          );
        }

        const prodVotes = votes.get(hash) ?? new Map();
        const counts = prodVotes.get(bundle) ?? { yes: 0, no: 0, unknown: 0 };
        (counts as Record<string, number>)[result.status]++;
        prodVotes.set(bundle, counts);
        votes.set(hash, prodVotes);

        const evMap = evidence.get(hash) ?? new Map();
        evMap.set(bundle, result.evidence ?? '');
        evidence.set(hash, evMap);

        const detMap = passDetails.get(hash) ?? new Map();
        const myDetails = detMap.get(bundle) ?? [];
        myDetails.push({
          status: result.status,
          confidence: result.confidence,
          evidence: result.evidence ?? null,
        });
        detMap.set(bundle, myDetails);
        passDetails.set(hash, detMap);
      }
    }
  }

  // 3. Evaluate each product's criteria against ground truth
  console.log('   → Evaluating matches…');
  const results: EvalResult[] = [];

  for (const bundle of productBundles) {
    const label = bundle.label;
    const criteriaList: CriterionResult[] = [];

    for (const field of label.criteria) {
      const hash = await criterionHash({
        attribute: field.attribute,
        operator: field.operator,
        ...(field.unit && { unit: field.unit }),
        value: field.value,
      });

      // Per-bundle vote for this criterion
      const productCounts = votes.get(hash);
      let voteStatus: 'yes' | 'no' | 'unknown' | null = null;

      if (productCounts) {
        const myCounts = productCounts.get(bundle);
        if (myCounts) {
          const total = myCounts.yes + myCounts.no + myCounts.unknown;
          if (total > 0) {
            voteStatus = (['yes', 'no', 'unknown'] as const).reduce(
              (best, s) => (myCounts[s] > myCounts[best] ? s : best),
              'yes' as const as 'yes',
            );
          }
        }
      }

      // Determine correctness against ground truth
      const expected = bundle.hashToExpected.get(hash) ?? 'unknown';
      let status: 'correct' | 'incorrect' | 'skipped' = 'skipped';
      if (expected === 'yes' || expected === 'no') {
        if (voteStatus === expected) status = 'correct';
        else if (voteStatus) status = 'incorrect';
      }

      const myPasses = passDetails.get(hash)?.get(bundle) ?? [];
      // Confidence of the final (majority) verdict: mean confidence of the
      // passes that voted for the winning status.
      let confidence = 0;
      if (voteStatus) {
        const agreeing = myPasses.filter((p) => p.status === voteStatus);
        if (agreeing.length > 0) {
          confidence =
            agreeing.reduce((sum, p) => sum + p.confidence, 0) /
            agreeing.length;
        }
      }

      criteriaList.push({
        criterionHash: hash,
        status,
        expected,
        actual: voteStatus,
        confidence,
        evidence: evidence.get(hash)?.get(bundle) ?? '',
        passes: myPasses,
      });
    }

    results.push({
      productId: label.productId,
      category: label.category,
      title: label.page.title,
      store: label.store,
      criteria: criteriaList,
    });
  }

  // 4. Verify completeness before writing report
  const expectedProductIds = new Set(
    productBundles.map((b) => b.label.productId),
  );
  const completedProductIds = new Set(results.map((r) => r.productId));
  const missing = Array.from(expectedProductIds).filter(
    (id) => !completedProductIds.has(id),
  );
  if (missing.length > 0) {
    throw new Error(
      `Eval run incomplete: ${missing.length} product(s) missing from results: ${missing.join(', ')}`,
    );
  }

  // 5. Write report
  console.log(`   → Writing report…`);
  const reportPath = resolve(join(__dirname, '..', 'report.md'));
  const reportDir = path.dirname(reportPath);
  if (!fs.existsSync(reportDir)) fs.mkdirSync(reportDir, { recursive: true });
  fs.writeFileSync(reportPath, writeReport(results), 'utf-8');
  const checked = results.flatMap((r) =>
    r.criteria.filter(
      (c) => c.status === 'correct' || c.status === 'incorrect',
    ),
  ).length;
  console.log(
    `   ✓ Report at eval/report.md — ${results.length} products, ${checked} checked\n`,
  );
  return results;
}

// ── Report ───────────────────────────────────────────────────────────────────

export function writeReport(results: EvalResult[]): string {
  const allCriteria = results.flatMap((r) => r.criteria);
  const totalCriteria = allCriteria.length;
  const correctCount = allCriteria.filter((c) => c.status === 'correct').length;
  const incorrectCount = allCriteria.filter(
    (c) => c.status === 'incorrect',
  ).length;
  const skippedCount = allCriteria.filter((c) => c.status === 'skipped').length;

  const checkedCount = correctCount + incorrectCount;
  const accuracy = checkedCount > 0 ? correctCount / checkedCount : 0;

  // "No" precision: of the criteria the model said "no" for, how many
  // truly are "no" (true positives for the negative class).
  const noPredicted = allCriteria.filter((c) => c.actual === 'no');
  const noPrecision =
    noPredicted.length > 0
      ? noPredicted.filter((c) => c.expected === 'no').length /
        noPredicted.length
      : 0;

  const yesExpected = allCriteria.filter((c) => c.expected === 'yes');
  const falseNeg = yesExpected.filter((c) => c.actual === 'no').length;
  const falseNegRate =
    yesExpected.length > 0 ? falseNeg / yesExpected.length : 0;

  const lines: string[] = [
    '# ShopSift Eval Report',
    '',
    '## Summary',
    '| Metric | Value | Threshold | Pass |',
    '| --- | --- | --- | :---: |',
    `| Matches evaluated | ${results.length} | ≥100 | ${
      results.length >= 100 ? '✅' : '❌'
    } |`,
    `| Match accuracy | ${Math.round(accuracy * 100)}% | ≥85% | ${
      accuracy >= 0.85 ? '✅' : '❌'
    } |`,
    `| "No" precision | ${Math.round(noPrecision * 100)}% | ≥90% | ${
      noPrecision >= 0.9 ? '✅' : '❌'
    } |`,
    `| False-flag rate | ${Math.round(falseNegRate * 100)}% | <5% | ${
      falseNegRate < 0.05 ? '✅' : '❌'
    } |`,
    '',
    '## Criteria Breakdown',
    '| Status | Count |',
    '| --- | ---: |',
    `| Correct | ${correctCount} |`,
    `| Incorrect | ${incorrectCount} |`,
    `| Skipped | ${skippedCount} |`,
    `| **Total** | **${totalCriteria}** |`,
    '',
  ];

  // Per-category stats
  const categories = new Map<
    string,
    { total: number; correct: number; skipped: number }
  >();
  for (const r of results) {
    const cat = categories.get(r.category) ?? {
      total: 0,
      correct: 0,
      skipped: 0,
    };
    for (const c of r.criteria) {
      cat.total++;
      if (c.status === 'correct') cat.correct++;
      if (c.status === 'skipped') cat.skipped++;
    }
    categories.set(r.category, cat);
  }

  const catLines = Array.from(categories.entries())
    .map(([category, stats]) => {
      const rate =
        stats.total > 0
          ? Math.round((stats.correct / stats.total) * 10000) / 100
          : 0;
      return `| ${category} | ${
        stats.total - stats.skipped
      } checked | ${stats.correct}/${stats.total} | ${rate}% |`;
    })
    .join('\n');

  lines.push(
    '## Category Breakdown',
    '| Category | Checked | Correct | Rate |',
    '| --- | --- | --- | --- |',
    catLines,
    '',
  );

  // Per-criterion detail: confidence + per-pass votes (status counts)
  lines.push('## Criterion Detail (confidence & votes)');
  lines.push(
    '| Product | Criterion | Expected | Actual | Confidence | Votes (Y/N/U) |',
    '| --- | --- | :---: | :---: | ---: | :---: |',
  );
  for (const r of results) {
    for (const c of r.criteria) {
      const passes = c.passes ?? [];
      const y = passes.filter((p) => p.status === 'yes').length;
      const n = passes.filter((p) => p.status === 'no').length;
      const u = passes.filter((p) => p.status === 'unknown').length;
      lines.push(
        `| ${r.productId} | ${c.criterionHash} | ${c.expected} | ${
          c.actual ?? '-'
        } | ${(c.confidence * 100).toFixed(1)}% | ${y}/${n}/${u} |`,
      );
    }
  }
  lines.push('');

  lines.push('## Recommendations');
  const lowAccuracyCats = Array.from(categories.entries()).filter(
    ([, stats]) => stats.total > 0 && stats.correct / stats.total < 0.85,
  );
  for (const [cat] of lowAccuracyCats) {
    lines.push(
      `- Review criteria matching for **${cat}** (below 85% accuracy)`,
    );
  }
  lines.push(
    `- Review ${incorrectCount} incorrect criterion matches for patterns to add to prompt`,
    '',
  );

  return lines.join('\n');
}

// ── Utilities ─────────────────────────────────────────────────────────────────

export { loadCategoryLabels };
