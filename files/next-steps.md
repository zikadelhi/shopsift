Project: ShopSift
Last discussed: M5 Accuracy Evaluation phase

M5 Requirements from SPEC.md:
- eval/labels/ (300 labelled listings across 6-8 categories)
- pnpm eval writing eval/report.md against local qwen3.6:35b
- Per-category: match accuracy >= 85%,
  'no' precision >= 90%,
  mismatch false-flag rate < 5%
- eval/ exists with package.json + tsconfig.json + src/index.ts
- eval/src/index.ts: placeholder that needs full implementation
