#!/usr/bin/env node
import fs from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
import { loadCategoryLabels, countByCategory, totalLabels } from './label';
import { evaluateLabels, writeReport } from './runner';

type CliArgs = Record<string, string> & {
  passes?: number;
  labels?: string;
  output?: string;
};

function parseArgs(argv: string[]): CliArgs {
  const args: CliArgs = {};
  for (let i = 2; i < argv.length; i++) {
    const flag = argv[i];
    if (flag.startsWith('--')) {
      const key = flag.slice(2);
      if (argv[i + 1] != null && !argv[i + 1].startsWith('--')) {
        args[key] = argv[++i];
      } else {
        args[key] = 'true';
      }
    }
  }
  return args;
}

async function main(processArgs: string[]): Promise<void> {
  const args = parseArgs(processArgs);
  const labelsDir = args.labels ?? resolve(join(__dirname, '..', 'labels'));

  console.log(`\n⚡ ShopSift Eval — loading labels from ${labelsDir}`);

  const bundles = loadCategoryLabels(labelsDir);
  const counts = countByCategory(bundles);
  const total = totalLabels(bundles);

  console.log(
    `\n📦 Labels: ${total} across ${Object.keys(counts).length} categories`,
  );
  for (const [category, count] of Object.entries(counts)) {
    console.log(`   ${category}: ${count}`);
  }

  if (total === 0) {
    console.error('❌ No labels found. Expected eval/labels/*.json files.');
    process.exit(1);
  }

  if (total < 300) {
    console.warn(
      `⚠️  Only ${total}/300 labels found. Expected 300 for full eval.`,
    );
  }

  const passes = Number(args.passes) || 1;
  const model = args.model ?? process.env.MODEL ?? 'gpt-4o-mini';
  const baseUrl =
    args.baseUrl ?? process.env.LLM_BASE_URL ?? 'https://api.openai.com';
  const apiStyle = (args.apiStyle ?? process.env.LLM_API_STYLE ?? 'openai') as
    'openai' | 'anthropic';
  const apiKey =
    args.apiKey ??
    process.env.GEMINI_API_KEY ??
    process.env.OPENAI_API_KEY ??
    process.env.ANTHROPIC_API_KEY;

  console.log(`\n🤖 Model: ${model}`);
  console.log(`🔗 API: ${apiStyle} (${baseUrl})`);
  console.log(`🔄 Passes: ${passes}`);

  // Run evaluation pipeline
  console.log('\n⏳ Running eval pipeline...');
  const results = await evaluateLabels(bundles, {
    baseUrl,
    apiStyle,
    model,
    apiKey,
    passes,
  });

  // Report: evaluateLabels already wrote eval/report.md — the canonical
  // single write. When the user passes --output, additionally write a
  // second copy to that path.
  const outputDir = resolve(join(__dirname, '..'));
  if (args.output) {
    fs.writeFileSync(args.output, writeReport(results), 'utf-8');
    console.log(`\n📄 Report also saved to ${args.output}`);
  } else {
    console.log(`\n📄 Report saved to ${join(outputDir, 'report.md')}`);
  }

  // Calculate summary
  const allCriteria = results.flatMap((r) => r.criteria);
  const correctCount = allCriteria.filter((c) => c.status === 'correct').length;
  const incorrectCount = allCriteria.filter(
    (c) => c.status === 'incorrect',
  ).length;
  const checkedCount = correctCount + incorrectCount;
  const accuracy = checkedCount > 0 ? correctCount / checkedCount : 0;

  const yesExpected = allCriteria.filter((c) => c.expected === 'yes');
  const falseNegRate =
    yesExpected.length > 0
      ? yesExpected.filter((c) => c.actual === 'no').length / yesExpected.length
      : 0;

  // "No" precision: of the criteria the model said "no" for, how many
  // truly are "no" (TP / predicted-no; NOT a recall over expected-no).
  const noPredicted = allCriteria.filter((c) => c.actual === 'no');
  const noPrecision =
    noPredicted.length > 0
      ? noPredicted.filter((c) => c.expected === 'no').length /
        noPredicted.length
      : 0;

  console.log('\n🏁 Metrics:');
  console.log(
    `   Match accuracy: ${Math.round(accuracy * 100)}% (${correctCount}/${checkedCount})`,
  );
  console.log(
    `   "No" precision:   ${Math.round(noPrecision * 100)}% (${noPredicted.length} predicted no)`,
  );
  console.log(`   False-flag rate:  ${Math.round(falseNegRate * 100)}%`);
  console.log(
    `   Thresholds: accuracy ≥85%, no-precision ≥90%, false-flag <5%`,
  );

  if (accuracy >= 0.85) {
    console.log('✅ M5 GATE PASSES');
  } else {
    console.log('❌ M5 GATE FAILED');
  }
}

main(process.argv).catch((err) => {
  console.error(`\n❌ Eval failed: ${err.message || err}`);
  process.exit(1);
});
