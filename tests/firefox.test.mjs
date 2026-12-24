import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  mkdtempSync, readFileSync, existsSync, readdirSync, rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildFirefox, firefoxManifest, transformForFirefox,
} from '../scripts/pack-firefox.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

test('Firefox manifest：后台脚本、Gecko ID 和数据收集声明', () => {
  const base = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'));
  const manifest = firefoxManifest(base);
  assert.deepEqual(manifest.background, { scripts: ['background.js'], type: 'module' });
  assert.equal(manifest.browser_specific_settings.gecko.id, 'gzh-sync@imoowi.github.io');
  assert.equal(manifest.browser_specific_settings.gecko.strict_min_version, '142.0');
  assert.deepEqual(
    manifest.browser_specific_settings.gecko.data_collection_permissions.required,
    ['authenticationInfo', 'websiteContent'],
  );
  assert.equal(base.background.service_worker, 'background.js', '不得改动 Chrome 源 manifest');
});

test('Firefox 转换只切换扩展 API，并把 vendor 原样复制', () => {
  assert.equal(
    transformForFirefox("chrome.tabs.query({});\nif (globalThis.chrome?.tabs) {}\n"),
    "browser.tabs.query({});\nif (globalThis.browser?.tabs) {}\n",
  );
  const outDir = mkdtempSync(join(tmpdir(), 'gzh-sync-firefox-'));
  try {
    const { files } = buildFirefox({ outDir });
    assert.ok(existsSync(join(outDir, 'manifest.json')));
    assert.ok(existsSync(join(outDir, 'background.js')));
    assert.ok(existsSync(join(outDir, 'popup/editor.html')));
    assert.equal(
      readFileSync(join(outDir, 'popup/vendor/mermaid.min.js')).length,
      readFileSync(join(root, 'popup/vendor/mermaid.min.js')).length,
    );
    for (const file of files.filter((f) => f.endsWith('.js') && !f.startsWith('popup/vendor/'))) {
      const code = readFileSync(join(outDir, file), 'utf8');
      assert.doesNotMatch(code, /(?<![\w$])chrome\./, file);
      execFileSync(process.execPath, ['--check', join(outDir, file)]);
    }
    const background = readFileSync(join(outDir, 'background.js'), 'utf8');
    assert.match(background, /browser\.runtime\.onMessage\.addListener\(onMessage\)/);
    assert.match(background, /const onMessage = globalThis\.browser/);
    assert.match(readFileSync(join(outDir, 'adapters/zsxq.js'), 'utf8'), /globalThis\.browser\?\.tabs/);
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }
});

test('Firefox 输出只包含运行所需文件', () => {
  const outDir = mkdtempSync(join(tmpdir(), 'gzh-sync-firefox-'));
  try {
    const { files } = buildFirefox({ outDir });
    const top = readdirSync(outDir).sort();
    assert.deepEqual(top, [
      'adapters', 'background.js', 'content', 'icons', 'lib', 'manifest.json', 'options', 'popup',
    ]);
    assert.ok(files.includes('manifest.json'));
    assert.ok(!files.some((f) => f.startsWith('tests/') || f.startsWith('scripts/') || f.startsWith('docs/')));
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }
});
