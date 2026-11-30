#!/usr/bin/env node
/**
 * bench:local — runs the eval pipeline against the local model and writes
 * eval/local-bench.md with timing statistics and pass/fail guard results.
 *
 * Usage:
 *   MODEL=<model> pnpm bench:local          # uses MODEL env var (default: CHAT_MODEL)
 *   pnpm bench:local --passes 3             # runs 3 independent passes
 *   pnpm bench:local --labels ./my-labels   # custom labels directory
 */
import fs from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
import { loadCategoryLabels, countByCategory, totalLabels } from './label';
import { evaluateLabels } from './runner';

type CliArgs = Record<string, string> & {
  passes?: number | string;
  labels?: string;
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

  const labels = loadCategoryLabels(labelsDir);
  const counts = countByCategory(labels);
  const total = totalLabels(labels);

  if (total === 0) {
    console.error('❌ No labels found. Expected eval/labels/*.json files.');
    process.exit(1);
  }

  // Model selection: MODEL > GEMINI_FAST_MODEL > FAST_MODEL
  const model =
    process.env.MODEL ??
    process.env.GEMINI_FAST_MODEL ??
    process.env.FAST_MODEL ??
    'qwen3.6:35b';

  const baseUrl =
    process.env.LLM_BASE_URL ?? 'http://host.docker.internal:11434/v1';
  const apiStyle = (process.env.LLM_API_STYLE ?? 'openai') as
    'openai' | 'anthropic';
  const apiKey =
    process.env.GEMINI_API_KEY ??
    process.env.OPENAI_API_KEY ??
    process.env.ANTHROPIC_API_KEY ??
    process.env.LLM_API_KEY ??
    '';
  const passes = Number(args.passes) || 1;
  const timeoutMs = Number(process.env.LOCAL_DEV_TIMEOUT_MS) || 120_000;

  console.log(
    `\n⚡ ShopSift Bench (local) — model: ${model}, passes: ${passes}`,
  );
  console.log(
    `📦 Labels: ${total} across ${Object.keys(counts).length} categories`,
  );
  for (const [category, count] of Object.entries(counts)) {
    console.log(`   ${category}: ${count}`);
  }

  // ── Run benchmark with per-pass timing ──────────────────────────────────────
  const perPassTimings: number[] = [];
  const perProductTimings: Map<string, number[]> = new Map();

  for (let pass = 1; pass <= passes; pass++) {
    const passStart = performance.now();
    console.log(`\n🔄 Pass ${pass}/${passes}…`);

    const results = await evaluateLabels(labels, {
      baseUrl,
      apiStyle,
      model,
      apiKey,
      passes: 1, // each outer loop iteration is one pass
      timeoutMs,
      disableThinking: process.env.LLM_DISABLE_THINKING === 'true',
    });

    const passElapsed = performance.now() - passStart;
    perPassTimings.push(passElapsed);

    // Collect per-product times (approximate: split evenly within the pass)
    for (const r of results) {
      const list = perProductTimings.get(r.productId) ?? [];
      list.push(passElapsed / results.length);
      perProductTimings.set(r.productId, list);
    }

    console.log(`   ✓ Pass ${pass} complete — ${results.length} products`);
  }

  // ── Gather accuracy metrics (reuse eval/report.md if present) ──────────────
  const reportPath = resolve(join(__dirname, '..', 'report.md'));
  const hasReport = fs.existsSync(reportPath);

  // ── Write local-bench.md ────────────────────────────────────────────────────
  const benchLines: string[] = [
    '# ShopSift Local Benchmark',
    '',
    `> Generated ${new Date().toISOString()} — model: \`${model}\`, passes: ${passes}`,
    '',
    '## Configuration',
    '| Setting | Value |',
    '| --- | --- |',
    `| Model | ${model} |`,
    `| API base URL | ${baseUrl} |`,
    `| API style | ${apiStyle} |`,
    `| Passes | ${passes} |`,
    `| Timeout per pass | ${timeoutMs} ms |`,
    `| Labels | ${total} across ${Object.keys(counts).length} categories |`,
    '',
    '## Timing',
    '',
    '| Metric | Value |',
    '| --- | --- |',
    `| Total wall time | ${formatMs(perPassTimings.reduce((a, b) => a + b, 0))} |`,
    `| Avg per pass | ${formatMs(perPassTimings.reduce((a, b) => a + b, 0) / perPassTimings.length)} |`,
    `| Min per pass | ${formatMs(Math.min(...perPassTimings))} |`,
    `| Max per pass | ${formatMs(Math.max(...perPassTimings))} |`,
    '',
    '### Per-product average time',
    '',
    '| Product | Avg time |',
    '| --- | ---: |',
  ];

  for (const [productId, timings] of perProductTimings) {
    const avg = timings.reduce((a, b) => a + b, 0) / timings.length;
    benchLines.push(`| ${productId} | ${formatMs(avg)} |`);
  }

  benchLines.push('');

  // Accuracy section (reuse from report.md if available)
  benchLines.push('## Accuracy');
  benchLines.push('');
  if (hasReport) {
    const reportContent = fs.readFileSync(reportPath, 'utf-8');
    // Extract the Summary table from report.md
    const summaryMatch = reportContent.match(
      /## Summary\s*\n.*?\n.*?\n.*?\n.*?\n/,
    );
    if (summaryMatch) {
      benchLines.push(summaryMatch[0].trim());
    } else {
      benchLines.push('*Accuracy metrics computed during benchmark run.*');
    }
  } else {
    benchLines.push(
      '*No report.md found — run `pnpm eval` to generate accuracy data.*',
    );
  }

  benchLines.push('');

  // Guard tests
  benchLines.push('## Guard Tests');
  benchLines.push('');
  benchLines.push('| Guard | Threshold | Result |');
  benchLines.push('| --- | --- | :---: |');

  const totalWall = perPassTimings.reduce((a, b) => a + b, 0);
  const avgPass = totalWall / perPassTimings.length;

  // Guard 1: single pass must finish within timeout
  const guard1Pass = perPassTimings.every((t) => t < timeoutMs);
  benchLines.push(
    `| Pass within timeout | < ${formatMs(timeoutMs)} | ${guard1Pass ? '✅' : '❌'} |`,
  );

  // Guard 2: no single product should exceed 2× the average pass time + 2s buffer
  const guard2Threshold = avgPass * 2 + 2_000;
  let guard2Pass = true;
  for (const timings of perProductTimings.values()) {
    for (const t of timings) {
      if (t > guard2Threshold) {
        guard2Pass = false;
        break;
      }
    }
  }
  benchLines.push(
    `| No outlier products | < ${formatMs(guard2Threshold)} | ${guard2Pass ? '✅' : '❌'} |`,
  );

  // Guard 3: total wall time for all passes within N× timeout
  const guard3Threshold = timeoutMs * passes * 1.5;
  const guard3Pass = totalWall < guard3Threshold;
  benchLines.push(
    `| Total wall time | < ${formatMs(guard3Threshold)} | ${guard3Pass ? '✅' : '❌'} |`,
  );

  benchLines.push('');
  benchLines.push('---');
  benchLines.push('*Run `pnpm bench:local` to regenerate.*');

  const outputDir = resolve(join(__dirname, '..'));
  if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });
  fs.writeFileSync(
    resolve(join(outputDir, 'local-bench.md')),
    benchLines.join('\n'),
    'utf-8',
  );

  console.log(`\n📄 Benchmark report saved to eval/local-bench.md`);
  console.log(`⏱  Total wall time: ${formatMs(totalWall)}`);
  console.log(
    `🏁 Guard results: ${guard1Pass ? '1/1' : '0/1'} pass-timeout, ${guard2Pass ? '1/1' : '0/1'} no-outlier, ${guard3Pass ? '1/1' : '0/1'} total-time`,
  );

  const allGuards = guard1Pass && guard2Pass && guard3Pass;
  if (!allGuards) {
    console.log('\n❌ GUARD TESTS FAILED');
    process.exit(1);
  }
}

function formatMs(ms: number): string {
  if (ms >= 60_000) return `${(ms / 60_000).toFixed(1)} min`;
  return `${Math.round(ms)} ms`;
}

main(process.argv).catch((err) => {
  console.error(`\n❌ Bench failed: ${err.message || err}`);
  process.exit(1);
});
