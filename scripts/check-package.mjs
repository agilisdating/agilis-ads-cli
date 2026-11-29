// Checks the built command runs and the package holds only what it should.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const bin = pkg.bin['agilis-ads'];
assert.ok(readFileSync(bin, 'utf8').startsWith('#!/usr/bin/env node\n'), `${bin}: shebang`);

const env = { ...process.env, AGILIS_API_KEY: '' };
function cli(...args) {
  return spawnSync(process.execPath, [bin, ...args], { encoding: 'utf8', env });
}

const version = cli('--version');
assert.equal(version.status, 0, '--version exit code');
assert.equal(version.stdout.trim(), pkg.version, '--version matches package.json');

const help = cli('--help');
assert.equal(help.status, 0, '--help exit code');
assert.match(help.stdout, /Usage: agilis-ads <command>/, '--help text');

const noKey = cli('categories');
assert.equal(noKey.status, 2, 'no key: exit code 2');

const pack = spawnSync('npm', ['pack', '--dry-run', '--json'], {
  encoding: 'utf8',
  shell: process.platform === 'win32',
});
assert.equal(pack.status, 0, 'npm pack --dry-run');
const files = JSON.parse(pack.stdout)[0]
  .files.map((file) => file.path.replace(/\\/g, '/'))
  .sort();
const expected = ['CHANGELOG.md', 'LICENSE', 'README.md', 'SECURITY.md', 'dist/cli.js'];
for (const file of [...expected, 'package.json']) {
  assert.ok(files.includes(file), `the package includes ${file}`);
}
for (const file of files) {
  assert.ok(!/^(src|tests|scripts|\.github)\//.test(file), `the package must not include ${file}`);
}
console.log(`Package OK: agilis-ads ${pkg.version}, ${files.length} files.`);
