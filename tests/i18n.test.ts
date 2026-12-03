import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const gen = createRequire(`${process.cwd()}/`)('./scripts/gen-hant.cjs');
const HAN = /[一-鿿]/;

// Only the plugin name's slogan stays Chinese in every language (product convention).
const KEPT_CHINESE = ['把笔记排成公众号文章', '把筆記排成公眾號文章'];

// esbuild.test.mjs bundles tests/i18n-probe.ts next to the tests.
async function probe(lang: string | undefined): Promise<{ text: string[]; helper: string }> {
  const env = { ...process.env };
  delete env.CRISP_TEST_LANG;
  if (lang !== undefined) env.CRISP_TEST_LANG = lang;
  return JSON.parse(execFileSync(process.execPath, ['.test-dist/i18n-probe.cjs'], { env, encoding: 'utf8' }));
}

test('English UI has no Chinese except the slogan', async () => {
  for (const lang of ['en', 'ja']) {
    const { text, helper } = await probe(lang);
    const joined = text.filter((s) => !KEPT_CHINESE.includes(s));
    assert.ok(joined.length > 60, 'the probe should reach settings, commands and the ribbon menu');
    assert.deepEqual(joined.filter((s) => HAN.test(s)), []);
    assert.ok(joined.includes('Default theme'));
    assert.ok(text.some((s) => s.includes('Crisp WeChat: format for WeChat')));
    assert.equal(helper, 'Custom CSS');
  }
});

test('Simplified Chinese stays unchanged for zh, zh-CN and unreadable language', async () => {
  for (const lang of ['zh', 'zh-CN', undefined]) {
    const { text } = await probe(lang);
    assert.ok(text.includes('默认排版主题'));
    assert.ok(text.includes('清空上传缓存'));
    assert.ok(text.some((s) => s.includes('一键复制到微信公众号')));
  }
});

test('Traditional Chinese for zh-TW, zh-HK and zh-Hant-TW', async () => {
  for (const lang of ['zh-TW', 'zh-HK', 'zh-Hant-TW']) {
    const { text, helper } = await probe(lang);
    assert.ok(text.includes('預設排版主題'));
    assert.ok(text.includes('清空上傳快取'));
    assert.ok(!text.includes('默认排版主题'));
    assert.equal(helper, '自訂 CSS');
  }
});

test('Traditional Chinese table matches the current Chinese text (run npm run hant after editing)', () => {
  assert.equal(gen.readTable().fp, gen.fingerprint(gen.readSources()));
});

test('converting twice gives the same result', async () => {
  const { toHant } = await import('../src/hant');
  for (const run of gen.hanRuns(gen.readSources())) assert.equal(toHant(toHant(run)), toHant(run));
});

test('every Chinese literal in the translated sources goes through t()', () => {
  const files: string[] = [];
  const walk = (p: string) => {
    if (statSync(p).isDirectory()) readdirSync(p).forEach((n) => walk(join(p, n)));
    else if (p.endsWith('.ts')) files.push(p);
  };
  ['src/main.ts', 'src/settings.ts', 'src/types.ts', 'src/ui', 'src/uploader', 'src/preprocessor/image-resolver.ts'].forEach(walk);
  const bad: string[] = [];
  for (const f of files) {
    readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
      if (!HAN.test(line) || /^\s*(\/\/|\*|\/\*)/.test(line)) return;
      if (/\bt\(|\ben: /.test(line)) return;
      bad.push(`${f}:${i + 1}: ${line.trim()}`);
    });
  }
  assert.deepEqual(bad, []);
});
