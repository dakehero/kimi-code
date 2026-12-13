import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { targetTriple, nativeBinPath } from '../apps/kimi-code/scripts/native/paths.mjs';
import { isSupportedTarget } from '../apps/kimi-code/scripts/native/native-deps.mjs';
import { assetPattern } from './release-smoke/desktop.mjs';

const merge = fileURLToPath(new URL('./merge-windows-update-yml.mjs', import.meta.url));
const require = createRequire(new URL('../apps/desktop/package.json', import.meta.url));
const { GenericProvider } = require('electron-updater/out/providers/GenericProvider');
const { findFile } = require('electron-updater/out/providers/Provider');

function manifest(version, arch) {
  const name = `KimiCode${version.includes('canary') ? 'Canary' : ''}-${version}-win-${arch}.exe`;
  return `version: ${version}
files:
  - url: ${name}
    sha512: hash-${arch}
    size: 123
path: ${name}
sha512: hash-${arch}
releaseDate: '2026-12-10T08:48:06.408Z'
`;
}

function fixture(t, channel, version) {
  const dir = mkdtempSync(join(tmpdir(), 'windows-update-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const base = join(dir, `${channel}.yml`);
  const part = join(dir, `${channel}-win-arm64.yml`);
  writeFileSync(base, manifest(version, 'x64'));
  writeFileSync(part, manifest(version, 'arm64'));
  return { base, part, run: () => spawnSync(process.execPath, [merge, dir, channel], { encoding: 'utf8' }) };
}

for (const arch of ['arm64', 'x64']) {
  void test(`Windows ${arch} selects matching CLI and Desktop assets`, () => {
    const target = targetTriple({ platform: 'win32', arch, env: {} });
    assert.equal(target, `win32-${arch}`);
    assert.ok(isSupportedTarget(target));
    assert.ok(nativeBinPath(target, 'win32').endsWith(join(target, 'kimi.exe')));
    assert.equal(assetPattern('win32', arch), `*-win-${arch}.exe`);
  });
}

for (const [channel, version] of [['latest', '1.7.0'], ['canary', '1.7.1-canary.20261213032516-2c23a7c']]) {
  void test(`${channel} publishes both installers with the x64 fallback intact`, async (t) => {
    const { run, base, part } = fixture(t, channel, version);
    const result = run();
    assert.equal(result.status, 0, result.stderr);
    assert.ok(!existsSync(part));
    const provider = new GenericProvider(
      { url: 'https://example.com/desktop/', channel },
      { channel: null, isAddNoCacheQuery: false },
      { platform: 'win32', executor: { request: async () => readFileSync(base, 'utf8') } },
    );
    const info = await provider.getLatestVersion();
    assert.equal(info.version, version);
    assert.equal(info.sha512, 'hash-x64');
    assert.equal(info.path, info.files[0].url);
    assert.deepEqual(info.files.map((file) => file.sha512), ['hash-x64', 'hash-arm64']);
    const files = provider.resolveFiles(info);
    const original = Object.getOwnPropertyDescriptor(process, 'arch');
    try {
      for (const arch of ['x64', 'arm64']) {
        Object.defineProperty(process, 'arch', { value: arch });
        const installer = findFile(files, 'exe');
        assert.ok(installer.url.pathname.endsWith(`-win-${arch}.exe`));
        assert.equal(installer.info.sha512, `hash-${arch}`);
      }
    } finally {
      Object.defineProperty(process, 'arch', original);
    }
  });
}

void test('a mismatched or missing ARM64 manifest cannot publish a partial feed', (t) => {
  const { run, base, part } = fixture(t, 'latest', '1.7.0');
  for (const bad of [manifest('1.7.1', 'arm64'), manifest('1.7.0', 'x64'), 'files: []']) {
    writeFileSync(part, bad);
    assert.notEqual(run().status, 0);
    assert.equal(readFileSync(base, 'utf8'), manifest('1.7.0', 'x64'));
  }
  rmSync(part);
  assert.notEqual(run().status, 0);
});
