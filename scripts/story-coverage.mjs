#!/usr/bin/env node
// Reports which user stories have at least one E2E test whose name starts
// with the story ID. Exits non-zero when an active story has none.
// Usage: node scripts/story-coverage.mjs
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const stories = readFileSync(join(root, 'UserStories.md'), 'utf8');

const active = [];
const deferred = [];
let inBacklog = false;
for (const line of stories.split('\n')) {
  if (/^#\s+Backlog/i.test(line)) inBacklog = true;
  const m = line.match(/^##\s+(US-\d+)\s+(.*)/);
  if (m) (inBacklog ? deferred : active).push({ id: m[1], title: m[2] });
}

const dir = join(root, 'tests', 'e2e');
const testText = readdirSync(dir)
  .filter(f => f.endsWith('.spec.ts'))
  .map(f => readFileSync(join(dir, f), 'utf8'))
  .join('\n');

let covered = 0;
for (const s of active) {
  const n = (testText.match(new RegExp(`test\\(\\s*['"\`]${s.id}:`, 'g')) || []).length;
  if (n > 0) covered++;
  console.log(`${n > 0 ? 'covered  ' : 'MISSING  '} ${s.id} ${s.title} (${n} E2E test${n === 1 ? '' : 's'})`);
}
for (const s of deferred) console.log(`backlog   ${s.id} ${s.title}`);
const pct = active.length ? Math.round((covered / active.length) * 100) : 100;
console.log(`\n${covered}/${active.length} active stories have an E2E test (${pct}%)`);
process.exit(covered === active.length ? 0 : 1);
