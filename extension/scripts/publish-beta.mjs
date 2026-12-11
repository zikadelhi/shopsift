#!/usr/bin/env node
/**
 * publish-beta.mjs — Build, zip, and publish a ShopSift beta release.
 *
 * Usage:
 *   node scripts/publish-beta.mjs              # publish
 *   node scripts/publish-beta.mjs --dry-run    # preview only
 *   node scripts/publish-beta.mjs --force      # force publish (replace existing)
 *
 * Reads: .env.release (RELEASE_TARGET, RELEASE_COMMIT, POST_PUBLISH_COMMAND)
 * Writes: website/beta/downloads/shopsift-VERSION.zip
 *         website/beta/releases.json
 */

import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const REPO_ROOT = join(ROOT, '..');
const WEBSITE_DIR = join(REPO_ROOT, 'Shopsift.worktrees', 'website');

// ── Load env ────────────────────────────────────────────────────────────────

function loadEnvFile(path) {
  try {
    const content = readFileSync(path, 'utf-8');
    const env = {};
    for (const line of content.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const [key, ...valueParts] = trimmed.split('=');
      env[key.trim()] = valueParts.join('=').trim();
    }
    return env;
  } catch {
    return {};
  }
}

const env = loadEnvFile(join(ROOT, '.env.release'));
// RELEASE_TARGET is relative to repo root (e.g., "website/beta")
const RELEASE_TARGET = env.RELEASE_TARGET || 'website/beta';
const RELEASE_COMMIT = env.RELEASE_COMMIT === 'true';
const POST_PUBLISH_COMMAND = env.POST_PUBLISH_COMMAND || '';

// Resolve the target directory relative to repo root
const TARGET_DIR = join(REPO_ROOT, RELEASE_TARGET);

// ── Read version ────────────────────────────────────────────────────────────

function getVersion() {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf-8'));
  return pkg.version;
}

// ── Build ───────────────────────────────────────────────────────────────────

function build() {
  console.log('🔨 Building extension...');
  execSync('npm run build', { cwd: ROOT, stdio: 'inherit' });
}

// ── Create zip ──────────────────────────────────────────────────────────────

async function createZip(version, outputPath) {
  console.log(`📦 Creating zip: shopsift-${version}.zip`);

  mkdirSync(dirname(outputPath), { recursive: true });

  const outputDir = join(ROOT, '.output', 'chrome-mv3');
  
  // Use zip command to create the archive
  execSync(`cd "${outputDir}" && zip -r "${outputPath}" .`, { 
    stdio: 'inherit' 
  });
}

// ── Update releases.json ────────────────────────────────────────────────────

function updateReleasesJson(version, zipPath) {
  const releasesPath = join(TARGET_DIR, 'releases.json');
  mkdirSync(dirname(releasesPath), { recursive: true });

  // Read release notes from CHANGELOG.md
  const changelogPath = join(ROOT, 'CHANGELOG.md');
  let notes = [];
  if (existsSync(changelogPath)) {
    const content = readFileSync(changelogPath, 'utf-8');
    const sectionMatch = content.match(new RegExp(`## ${version}\\n((?:- .+\\n?)+)`));
    if (sectionMatch) {
      notes = sectionMatch[1].trim().split('\n').map(l => l.replace(/^- /, ''));
    }
  }

  // Get zip file size
  const stats = execSync(`stat -f%z "${zipPath}"`, { encoding: 'utf-8' }).trim();

  const today = new Date().toISOString().split('T')[0];

  const releases = {
    latest: version,
    releases: [
      {
        version,
        date: today,
        notes,
        file: `/beta/downloads/shopsift-${version}.zip`,
        size: parseInt(stats, 10)
      }
    ]
  };

  writeFileSync(releasesPath, JSON.stringify(releases, null, 2) + '\n');
  console.log('📝 Updated releases.json');
}

// ── Deploy ──────────────────────────────────────────────────────────────────

function deploy(force) {
  if (!POST_PUBLISH_COMMAND) {
    console.log('⚠️  No POST_PUBLISH_COMMAND set. Skipping deploy.');
    return;
  }

  console.log('🚀 Deploying to Cloudflare Pages...');
  const cmd = force && POST_PUBLISH_COMMAND.includes('--branch')
    ? POST_PUBLISH_COMMAND.replace('--branch main', '--branch main --commit-dirty=true')
    : POST_PUBLISH_COMMAND;
  execSync(cmd, { cwd: join(ROOT, '..'), stdio: 'inherit' });
}

// ── Commit ──────────────────────────────────────────────────────────────────

function commit(version) {
  if (!RELEASE_COMMIT) {
    console.log('⚠️  RELEASE_COMMIT is false. Skipping commit.');
    return;
  }

  console.log('💾 Committing changes...');
  execSync(`git add website/beta/`, { cwd: join(ROOT, '..') });
  execSync(`git commit -m "Release shopsift ${version}"`, { cwd: join(ROOT, '..') });
}

// ── Main ────────────────────────────────────────────────────────────────────

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const force = process.argv.includes('--force');
  const version = getVersion();

  console.log(`\n📦 ShopSift v${version} — ${dryRun ? 'DRY RUN' : force ? 'FORCE PUBLISH' : 'PUBLISH'}\n`);

  if (dryRun) {
    console.log('📋 Preview:');
    console.log(`   Version:    ${version}`);
    console.log(`   Target:     ${RELEASE_TARGET}`);
    console.log(`   Zip path:   ${RELEASE_TARGET}/downloads/shopsift-${version}.zip`);
    console.log(`   Commit:     ${RELEASE_COMMIT ? 'yes' : 'no'}`);
    console.log(`   Deploy:     ${POST_PUBLISH_COMMAND || 'none'}`);
    console.log('\n📦 releases.json preview:');
    
    // Generate the same format that the actual publish would write
    const changelogPath = join(ROOT, 'CHANGELOG.md');
    let notes = [];
    if (existsSync(changelogPath)) {
      const content = readFileSync(changelogPath, 'utf-8');
      const sectionMatch = content.match(new RegExp(`## ${version}\\n((?:- .+\\n?)+)`));
      if (sectionMatch) {
        notes = sectionMatch[1].trim().split('\n').map(l => l.replace(/^- /, ''));
      }
    }
    
    const today = new Date().toISOString().split('T')[0];
    console.log(JSON.stringify({
      latest: version,
      releases: [
        {
          version,
          date: today,
          notes,
          file: `/beta/downloads/shopsift-${version}.zip`,
          size: 148433 // approximate
        }
      ]
    }, null, 2));
    console.log('\n✓ Dry run complete.');
    return;
  }

  // 1. Build
  build();

  // 2. Create zip
  const zipPath = join(TARGET_DIR, 'downloads', `shopsift-${version}.zip`);
  await createZip(version, zipPath);

  // 3. Update releases.json
  updateReleasesJson(version, zipPath);

  // 4. Commit
  commit(version);

  // 5. Deploy
  deploy(force);

  console.log(`\n✓ ShopSift v${version} is live!`);
}

main().catch((err) => {
  console.error(`✗ Publish stopped: ${err.message}`);
  process.exit(1);
});
