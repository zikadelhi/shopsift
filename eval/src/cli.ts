#!/usr/bin/env node
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
import { loadCategoryLabels, countByCategory, totalLabels } from './label';
import { calculateEvalMetrics, evaluateLabels, passesM5Gate } from './runner';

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
  const mismatchThreshold = Number(process.env.MISMATCH_CONFIDENCE_MIN ?? 0.85);
  calculateEvalMetrics([], mismatchThreshold);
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
  const outputDir = resolve(join(__dirname, '..'));
  const reportPath = args.output
    ? resolve(args.output)
    : join(outputDir, 'report.md');
  const results = await evaluateLabels(bundles, {
    baseUrl,
    apiStyle,
    model,
    apiKey,
    passes,
    reportPath,
    mismatchConfidenceMin: mismatchThreshold,
  });

  console.log(`\n📄 Report saved to ${reportPath}`);

  // Calculate summary
  const metrics = calculateEvalMetrics(results, mismatchThreshold);

  console.log('\n🏁 Metrics:');
  console.log(
    `   Match accuracy: ${Math.round(metrics.accuracy * 100)}% (${metrics.correctCount}/${metrics.checkedCount})`,
  );
  console.log(`   "No" precision:   ${Math.round(metrics.noPrecision * 100)}%`);
  console.log(
    `   False-flag rate @ ${mismatchThreshold.toFixed(2)}: ${Math.round(metrics.falseFlagRate * 100)}%`,
  );
  console.log(
    `   Thresholds: ≥300 labels, accuracy ≥85%, no-precision ≥90%, false-flag <5%`,
  );

  if (passesM5Gate(total, results, mismatchThreshold)) {
    console.log('✅ M5 GATE PASSES');
  } else {
    console.log(`❌ M5 GATE FAILED (${total}/300 labels evaluated)`);
  }
}

main(process.argv).catch((err) => {
  console.error(`\n❌ Eval failed: ${err.message || err}`);
  process.exit(1);
});
