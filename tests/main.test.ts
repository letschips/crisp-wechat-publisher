import test from 'node:test';
import assert from 'node:assert/strict';
import { CrispWechatPlugin } from '../src/main';
import { TFile } from 'obsidian';

test('loading partial saved settings keeps nested defaults', async () => {
  const plugin = Object.create(CrispWechatPlugin.prototype) as CrispWechatPlugin & {
    loadData: () => Promise<unknown>;
  };
  plugin.loadData = async () => ({ s3: { bucket: 'docs-images' } });

  await plugin.loadSettings();

  assert.equal(plugin.settings.s3.bucket, 'docs-images');
  assert.equal(plugin.settings.s3.region, 'auto');
  assert.equal(plugin.settings.s3.pathPrefix, 'uploads');
});

test('loading drops images an old version embedded in the upload cache, and keeps CDN links', async () => {
  const plugin = Object.create(CrispWechatPlugin.prototype) as CrispWechatPlugin & {
    loadData: () => Promise<unknown>;
  };
  plugin.loadData = async () => ({
    uploadedCache: { old: 'data:image/gif;base64,R0lGOD', cdn: 'https://cdn.example/a.png' },
  });

  await plugin.loadSettings();

  assert.deepEqual(plugin.settings.uploadedCache, { cdn: 'https://cdn.example/a.png' });
});

test('HTML export uses a vault-relative non-conflicting path', async () => {
  const activeFile = new TFile();
  activeFile.path = 'note.md';
  activeFile.name = 'note.md';
  activeFile.basename = 'note';
  activeFile.extension = 'md';
  activeFile.parent = { path: '/' };

  let writtenPath = '';
  const plugin = Object.create(CrispWechatPlugin.prototype) as CrispWechatPlugin;
  plugin.settings = structuredClone((await import('../src/types')).DEFAULT_SETTINGS);
  plugin.app = {
    workspace: { getActiveFile: () => activeFile },
    metadataCache: { getFirstLinkpathDest: () => null },
    vault: {
      read: async () => '# Export me',
      getAbstractFileByPath: () => null,
      adapter: {
        exists: async (path: string) => path === 'note-wechat.html',
        write: async (path: string) => {
          writtenPath = path;
        },
      },
    },
  } as never;

  await plugin.exportHtmlFile();

  assert.equal(writtenPath, 'note-wechat-2.html');
});

test('HTML export applies per-note color, size, and citation overrides', async () => {
  const activeFile = new TFile();
  activeFile.path = 'articles/note.md';
  activeFile.name = 'note.md';
  activeFile.basename = 'note';
  activeFile.extension = 'md';
  activeFile.parent = { path: 'articles' };

  let writtenHtml = '';
  const plugin = Object.create(CrispWechatPlugin.prototype) as CrispWechatPlugin;
  plugin.settings = structuredClone((await import('../src/types')).DEFAULT_SETTINGS);
  plugin.app = {
    workspace: { getActiveFile: () => activeFile },
    metadataCache: { getFirstLinkpathDest: () => null },
    vault: {
      read: async () => `---
primaryColor: "#123456"
fontSize: 18px
citeStatus: false
---
[OpenAI](https://openai.com)`,
      getAbstractFileByPath: () => null,
      adapter: {
        exists: async () => false,
        write: async (_path: string, html: string) => {
          writtenHtml = html;
        },
      },
    },
  } as never;

  await plugin.exportHtmlFile();

  assert.match(writtenHtml, /#123456/);
  assert.match(writtenHtml, /font-size: 18px/);
  assert.match(writtenHtml, /href="https:\/\/openai\.com"/);
  assert.doesNotMatch(writtenHtml, /引用链接与参考资料/);
});

test('plugin registers custom svg icon and uses it for preview view and ribbon', async () => {
  const { CRISP_WECHAT_ICON_ID, CRISP_WECHAT_SVG } = await import('../src/ui/icons');
  const { WechatPreviewView } = await import('../src/ui/preview-view');

  assert.equal(CRISP_WECHAT_ICON_ID, 'crisp-wechat');
  assert.match(CRISP_WECHAT_SVG, /viewBox="0 0 24 24"/);
  assert.match(CRISP_WECHAT_SVG, /<path/);

  const view = Object.create(WechatPreviewView.prototype) as WechatPreviewView;
  assert.equal(view.getIcon(), CRISP_WECHAT_ICON_ID);
});


test('typing in the editor renders the sidebar preview once after a pause, not on every keystroke', async () => {
  const { WechatPreviewView, PREVIEW_LIVE_UPDATE_DELAY_MS } = await import('../src/ui/preview-view');
  // One preview render costs ~40ms for a typical article and ~350ms for a long one.
  assert.ok(PREVIEW_LIVE_UPDATE_DELAY_MS >= 250, `waits ${PREVIEW_LIVE_UPDATE_DELAY_MS}ms`);
  const timers = new Map<number, () => void>();
  const delays: number[] = [];
  let id = 0;
  const previousWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = {
    setTimeout: (fn: () => void, ms: number) => { delays.push(ms); timers.set(++id, fn); return id; },
    clearTimeout: (key: number) => { timers.delete(key); },
  };
  try {
    const view = Object.create(WechatPreviewView.prototype) as InstanceType<typeof WechatPreviewView> & Record<string, unknown>;
    Object.assign(view, { debounceTimer: null, pendingMarkdown: null, pendingFile: null, pendingEditor: null, isLiveUpdateRunning: false, liveUpdateQueued: false });
    const updates: string[] = [];
    view.update = async (_rebind?: boolean, markdown?: string) => { updates.push(markdown ?? ''); };
    let text = '';
    let reads = 0;
    const editor = { getValue: () => { reads++; return text; } };
    const file = new TFile();
    file.path = 'a.md';
    const queue = (view as unknown as { queueLiveUpdate(e: unknown, f: TFile): void }).queueLiveUpdate.bind(view);
    for (const ch of 'hello') { text += ch; queue(editor, file); }
    assert.equal(timers.size, 1);
    assert.equal(reads, 0, 'the note text is read once, when the preview renders');
    assert.equal(delays.at(-1), PREVIEW_LIVE_UPDATE_DELAY_MS);
    [...timers.values()][0]();
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(updates, ['hello']);
    assert.equal(reads, 1);
  } finally {
    (globalThis as { window?: unknown }).window = previousWindow;
  }
});

test('edits typed while a preview render is running are rendered right after it', async () => {
  const { WechatPreviewView } = await import('../src/ui/preview-view');
  const timers = new Map<number, () => void>();
  let id = 0;
  const previousWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = {
    setTimeout: (fn: () => void) => { timers.set(++id, fn); return id; },
    clearTimeout: (key: number) => { timers.delete(key); },
  };
  try {
    const view = Object.create(WechatPreviewView.prototype) as InstanceType<typeof WechatPreviewView> & Record<string, unknown>;
    Object.assign(view, { debounceTimer: null, pendingMarkdown: null, pendingFile: null, pendingEditor: null, isLiveUpdateRunning: false, liveUpdateQueued: false });
    const updates: string[] = [];
    let release: () => void = () => {};
    view.update = (_rebind?: boolean, markdown?: string) => {
      updates.push(markdown ?? '');
      return updates.length === 1 ? new Promise<void>((resolve) => { release = resolve; }) : Promise.resolve();
    };
    let text = 'a';
    const editor = { getValue: () => text };
    const file = new TFile();
    file.path = 'a.md';
    const queue = (view as unknown as { queueLiveUpdate(e: unknown, f: TFile): void }).queueLiveUpdate.bind(view);
    queue(editor, file);
    [...timers.values()].pop()!();
    assert.deepEqual(updates, ['a']);
    text = 'ab';queue(editor, file);
    [...timers.values()].pop()!();
    text = 'abc';queue(editor, file);
    release();
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(updates.at(-1), 'abc');
  } finally {
    (globalThis as { window?: unknown }).window = previousWindow;
  }
});

test('a delayed change from the previous file cannot invalidate the active preview', async () => {
  const { WechatPreviewView } = await import('../src/ui/preview-view');
  const current = Object.assign(new TFile(), { path: 'b.md', extension: 'md' });
  const previous = Object.assign(new TFile(), { path: 'a.md', extension: 'md' });
  const contentContainer = { innerHTML: '', scrollTop: 0 };
  const view = Object.assign(Object.create(WechatPreviewView.prototype), {
    app: { workspace: { getActiveFile: () => current }, vault: { read: async () => 'Active document' } },
    contentContainer, settings: structuredClone((await import('../src/types')).DEFAULT_SETTINGS),
    updateVersion: 0, isSyncScroll: false,
  });
  const rendering = view.update(false);
  await view.update(false, 'Old document', previous);
  await rendering;
  assert.match(contentContainer.innerHTML, /Active document/);
  assert.doesNotMatch(contentContainer.innerHTML, /Old document/);
});

test('copy with no active file restores the original button label', async () => {
  const { WechatPreviewView } = await import('../src/ui/preview-view');
  const view = Object.assign(Object.create(WechatPreviewView.prototype), {
    app: { workspace: { getActiveFile: () => null } },
  });
  const button = { disabled: false, innerText: 'Copy layout', setText(text: string) { this.innerText = text; } };
  await view.copyCurrentContent(button);
  assert.equal(button.innerText, 'Copy layout');
  assert.equal(button.disabled, false);
});

test('two overlapping exports use different paths instead of overwriting the first', async () => {
  const file = Object.assign(new TFile(), { path: 'a.md', extension: 'md', basename: 'a' });
  const written = new Map<string, string>();
  let read = 0;
  const plugin = Object.assign(Object.create(CrispWechatPlugin.prototype), {
    settings: structuredClone((await import('../src/types')).DEFAULT_SETTINGS),
    app: {
      workspace: { getActiveFile: () => file },
      vault: {
        read: async () => ++read === 1 ? 'First version' : 'Second version',
        adapter: {
          exists: async (path: string) => written.has(path),
          write: async (path: string, html: string) => { written.set(path, html); },
        },
      },
    },
  });
  await Promise.all([plugin.exportHtmlFile(), plugin.exportHtmlFile()]);
  assert.equal(written.size, 2);
  assert.match(written.get('a-wechat.html')!, /First version/);
  assert.match(written.get('a-wechat-2.html')!, /Second version/);
});

test('a delayed settings write cannot overwrite newer settings or the upload cache', async () => {
  let stored = '';
  const plugin = Object.assign(Object.create(CrispWechatPlugin.prototype), {
    manifest: { dir: 'mock' },
    settings: structuredClone((await import('../src/types')).DEFAULT_SETTINGS),
    app: { vault: { adapter: { read: async () => stored } } },
    saveData: async (data: unknown) => {
      if (!('key' in (data as {uploadedCache: object}).uploadedCache)) await new Promise(resolve => setImmediate(resolve));
      stored = JSON.stringify(data);
    },
  });
  const first = plugin.saveSettings();
  plugin.settings.uploadedCache.key = 'mock';
  await Promise.all([first, plugin.saveSettings()]);
  assert.equal(JSON.parse(stored).uploadedCache.key, 'mock');
});

test('closing during the initial preview read does not bind scroll or workspace handlers again', async () => {
  const { WechatPreviewView } = await import('../src/ui/preview-view');
  const node = {
    style: {},
    empty() {}, addClass() {}, addEventListener() {}, setText() {},
    createDiv() { return node; }, createEl() { return node; },
  };
  const events: string[] = [];
  const view = Object.assign(Object.create(WechatPreviewView.prototype), {
    containerEl: { children: [null, node] },
    settings: structuredClone((await import('../src/types')).DEFAULT_SETTINGS),
    app: { workspace: { on: (name: string) => events.push(name) } },
    updateVersion: 0,
    registerEvent() {},
    update: async () => {},
    bindEditorScroll: () => events.push('scroll'),
  });
  const opening = view.onOpen();
  await view.onClose();
  await opening;
  assert.deepEqual(events, []);
});
