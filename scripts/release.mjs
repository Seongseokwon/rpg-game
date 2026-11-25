#!/usr/bin/env node
// Next app version for a deploy (#55). The release workflow runs this after every main merge, then commits
// "release: v<version>"; Vercel builds production only from that commit (scripts/vercel-ignore.mjs).
//
//   node scripts/release.mjs [--bump patch|minor|major] [--dry-run]
//
// Bump: patch by default. minor/major only when asked: --bump, a PR label release:minor / release:major
// (RELEASE_LABELS, comma-separated), or [minor] / [major] in the merge message (RELEASE_MESSAGE).
// FORCE_UPDATE (src/rules.js) is switched back to false when the previous release already shipped it, so a forced
// update applies to exactly one deploy. Writes package.json, package-lock.json and src/rules.js; prints a JSON summary
// and, in GitHub Actions, the same fields to $GITHUB_OUTPUT.
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const RELEASE_PREFIX = 'release: v';
const FORCE_RE = /^const FORCE_UPDATE = (true|false);$/m;

export function pickBump({ flag = '', labels = '', message = '' } = {}) {
  if (flag) {
    if (!['patch', 'minor', 'major'].includes(flag)) throw new Error(`--bump must be patch, minor or major: ${flag}`);
    return flag;
  }
  const names = labels.split(',').map(s => s.trim().toLowerCase());
  if (names.includes('release:major') || /\[major\]/i.test(message)) return 'major';
  if (names.includes('release:minor') || /\[minor\]/i.test(message)) return 'minor';
  return 'patch';
}

export function bumpVersion(version, bump) {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  if (!m) throw new Error(`package.json version must be major.minor.patch: ${version}`);
  const [major, minor, patch] = m.slice(1).map(Number);
  if (bump === 'major') return `${major + 1}.0.0`;
  if (bump === 'minor') return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
}

export function forceFlag(rulesSource) {
  const m = FORCE_RE.exec(rulesSource);
  if (!m) throw new Error('src/rules.js must define `const FORCE_UPDATE = true|false;` on one line');
  return m[1] === 'true';
}

function git(...args) {
  try { return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); }
  catch { return ''; }
}

// FORCE_UPDATE as shipped by the previous release commit; false when there is none yet.
function previousForce() {
  const sha = git('log', '-1', '--format=%H', `--grep=^${RELEASE_PREFIX}`);
  const source = sha && git('show', `${sha}:src/rules.js`);
  return source ? forceFlag(source) : false;
}

function main() {
  const args = process.argv.slice(2);
  const at = args.indexOf('--bump');
  const dryRun = args.includes('--dry-run');
  const bump = pickBump({ flag: at >= 0 ? args[at + 1] : '', labels: process.env.RELEASE_LABELS || '', message: process.env.RELEASE_MESSAGE || '' });

  const pkgPath = join(root, 'package.json'), lockPath = join(root, 'package-lock.json'), rulesPath = join(root, 'src/rules.js');
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
  const previous = pkg.version;
  const version = bumpVersion(previous, bump);
  let rules = readFileSync(rulesPath, 'utf8');
  const forceNow = forceFlag(rules);
  const forceOff = forceNow && previousForce();
  if (forceOff) rules = rules.replace(FORCE_RE, 'const FORCE_UPDATE = false;');

  if (!dryRun) {
    pkg.version = version;
    writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n');
    const lock = JSON.parse(readFileSync(lockPath, 'utf8'));
    lock.version = version;
    if (lock.packages?.['']) lock.packages[''].version = version;
    writeFileSync(lockPath, JSON.stringify(lock, null, 2) + '\n');
    if (forceOff) writeFileSync(rulesPath, rules);
  }
  const summary = { previous, version, bump, forceUpdate: forceNow && !forceOff, forceOff };
  console.log(JSON.stringify(summary));
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, Object.entries(summary).map(([k, v]) => `${k}=${v}`).join('\n') + '\n');
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try { main(); } catch (error) { console.error(`release failed: ${error.message}`); process.exit(1); }
}
