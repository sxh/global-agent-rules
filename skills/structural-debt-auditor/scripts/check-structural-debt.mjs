#!/usr/bin/env node
// Source: rpg_prep_tool scripts/check-structural-debt.mjs (2026-12-24). Expects
// the vendored scanner at scripts/structural-debt-scan.mjs in the project.
// Push-tier structural-debt ratchet (B060).
//
// Runs the vendored scanner over [dir] (default `packages`) and fails on any
// duplicate-declaration group not recorded in the baseline. The candidate
// signature — not the ratio — is the key: a ratio's denominator grows with the
// file count while a signature names the same group as the repository grows.
//
//   node scripts/check-structural-debt.mjs [dir] [--baseline <path>]
//
// The baseline lists accepted pattern signatures (keep it empty when possible
// and remove an entry as soon as the duplication is extracted).
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const scanner = join(repoRoot, 'scripts', 'structural-debt-scan.mjs');

const args = process.argv.slice(2);
let dir = 'packages';
let baselinePath = join('scripts', 'structural-debt-baseline.json');
for (let index = 0; index < args.length; index += 1) {
  const arg = args[index];
  if (arg === '--baseline') {
    const value = args[index + 1];
    if (value === undefined) {
      console.error('✖ structural-debt: --baseline needs a path.');
      process.exit(2);
    }
    baselinePath = value;
    index += 1;
  } else if (arg.startsWith('--')) {
    console.error(`✖ structural-debt: unknown option ${arg}.`);
    process.exit(2);
  } else {
    dir = arg;
  }
}

const baseline = JSON.parse(readFileSync(resolve(baselinePath), 'utf8'));
const accepted = Array.isArray(baseline.accepted) ? baseline.accepted : [];

const result = spawnSync(process.execPath, [scanner, dir, '--json'], {
  cwd: process.cwd(),
  encoding: 'utf8',
});
if (result.status !== 0) {
  console.error(result.stderr || `✖ structural-debt: scanner exited ${String(result.status)}.`);
  process.exit(2);
}

const report = JSON.parse(result.stdout);
const candidates = report.candidates ?? [];
const found = candidates.map((candidate) => candidate.pattern_signature);
const newGroups = candidates.filter((candidate) => !accepted.includes(candidate.pattern_signature));
const stale = accepted.filter((signature) => !found.includes(signature));

if (newGroups.length > 0) {
  console.error(
    '✖ structural-debt: new duplicate-declaration group(s) — extract a shared helper, or add the signature to the baseline with a reason:',
  );
  for (const group of newGroups) {
    console.error(`  [${group.pattern_signature}] ${group.reason}`);
    for (const file of group.files) console.error(`    - ${file}`);
  }
  process.exit(1);
}
if (stale.length > 0) {
  console.error('✖ structural-debt: baseline entries no longer present — remove them:');
  for (const signature of stale) console.error(`  ${signature}`);
  process.exit(1);
}

const pct = (report.ratio * 100).toFixed(1);
console.log(
  `✔ structural-debt: ${String(candidates.length)} known duplicate group(s), ratio ${pct}%.`,
);
