import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const version = (file) =>
  JSON.parse(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')).version;

// Both tools offer an update only when their manifest's version changes.
test('the package and both plugin manifests have the same version', () => {
  assert.match(version('package.json'), /^\d+\.\d+\.\d+(-nightly\.\d+)?$/);
  assert.equal(version('.claude-plugin/plugin.json'), version('package.json'));
  assert.equal(version('.antigravity-plugin/plugin.json'), version('package.json'));
});
