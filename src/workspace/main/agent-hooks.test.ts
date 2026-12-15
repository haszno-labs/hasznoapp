// Tests for the agent-hooks module.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { after, test } from 'node:test';

import {
  claudeSettings,
  parseActivity,
  parseClaudeUsage,
  outputActivity,
} from './agent-hooks';

// Helper to create a temporary directory with a space and a single quote in its name.
function makeTempDir(): string {
  const prefix = path.join(tmpdir(), "tmp space' quotes-XXXXXX");
  const dir = mkdtempSync(prefix);
  // Cleanup after tests.
  after(() => {
    try { rmSync(dir, { recursive: true, force: true }); } catch {}
  });
  return dir;
}

// The workspace deliberately generates these POSIX hooks only off Windows.
const posix = { skip: process.platform === 'win32' }

test('claudeSettings JSON structure and quoting', posix, () => {
  const dir = makeTempDir();
  const jsonStr = claudeSettings(dir, null);
  const settings = JSON.parse(jsonStr);

  // Verify that the keys exist.
  assert.ok(settings.hooks.UserPromptSubmit);
  assert.ok(settings.statusLine);

  // Verify that the activity command is correctly quoted.
  const cmd = settings.hooks.UserPromptSubmit[0].hooks[0].command as string;
  assert.match(cmd, /printf working > '\/.*\/activity'/);

  // Verify statusLine command for null userStatusLine.
  const statusCmd = settings.statusLine.command as string;
  assert.match(statusCmd, /cat > '\/.*\/status\.json'/);
});

test('activity command writes the correct file', posix, () => {
  const dir = makeTempDir();
  const settings = JSON.parse(claudeSettings(dir, null));
  const cmd = settings.hooks.UserPromptSubmit[0].hooks[0].command as string;
  execFileSync('/bin/sh', ['-c', cmd]);
  const activityPath = path.join(dir, 'activity');
  const content = readFileSync(activityPath, 'utf8').trim();
  assert.equal(content, 'working');
});

test('statusLine command creates status.json (null status line)', posix, () => {
  const dir = makeTempDir();
  const settings = JSON.parse(claudeSettings(dir, null));
  const cmd = settings.statusLine.command as string;
  execFileSync('/bin/sh', ['-c', cmd]);
  const statusPath = path.join(dir, 'status.json');
  assert.ok(readFileSync(statusPath, 'utf8') !== undefined);
});

test('statusLine command with custom status line', posix, () => {
  const dir = makeTempDir();
  const settings = JSON.parse(claudeSettings(dir, 'cat'));
  const cmd = settings.statusLine.command as string;
  // The command should run without error; it writes an empty file.
  execFileSync('/bin/sh', ['-c', cmd]);
  const statusPath = path.join(dir, 'status.json');
  assert.ok(readFileSync(statusPath, 'utf8') !== undefined);
});

test('parseActivity returns correct Activity or null', () => {
  assert.equal(parseActivity(' working '), 'working');
  assert.equal(parseActivity('\nwaiting\n'), 'waiting');
  assert.equal(parseActivity('done'), 'done');
  assert.equal(parseActivity('idle'), 'idle');
  assert.equal(parseActivity('unknown'), null);
});

test('parseClaudeUsage parses windows and limits', () => {
  const now = Math.floor(Date.now() / 1000);
  const json = JSON.stringify({
    rate_limits: {
      five_hour: { used_percentage: 30, resets_at: now + 100 },
      seven_day: { used_percentage: 110, resets_at: now + 200 },
    },
  });
  const measured = new Date().toISOString();
  const usage = parseClaudeUsage(json, measured);
  assert.ok(usage);
  assert.equal(usage?.provider, 'claude');
  assert.equal(usage?.state, 'limited'); // because one window is >=100
  const five = usage?.windows.find((w) => w.label === '5 óra');
  const seven = usage?.windows.find((w) => w.label === '7 nap');
  assert.ok(five);
  assert.equal(five?.usedPct, 30);
  assert.ok(five?.resetsAt?.endsWith('Z'));
  assert.ok(seven);
  assert.equal(seven?.usedPct, 100); // clamped to 100
});

test('parseClaudeUsage returns null for malformed input', () => {
  assert.equal(parseClaudeUsage('not json', new Date().toISOString()), null);
  for (const bad of ['{}', 'null', '3', '{"rate_limits":[]}', '{"rate_limits":{"five_hour":{"used_percentage":"9"}}}']) assert.equal(parseClaudeUsage(bad, 'x'), null);
  assert.equal(parseClaudeUsage('{"rate_limits":{"five_hour":{"used_percentage":9,"resets_at":1e300}}}', 'x')?.windows[0]?.resetsAt, null);
});

test('outputActivity works according to timing rules', () => {
  const now = 10_000;
  // Recent output within 2000ms and at least 400ms after input => working.
  assert.equal(outputActivity(now, 8_600, 8_100), 'working');
  // Output too old => idle.
  assert.equal(outputActivity(now, 7_000, 6_500), 'idle');
  // Output not sufficiently after input => idle.
  assert.equal(outputActivity(now, 8_300, 8_100), 'idle');
});
