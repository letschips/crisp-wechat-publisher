import { ItemView, WorkspaceLeaf, Notice, TFile, MarkdownView } from 'obsidian';
import type { PluginSettings, ThemeName } from '../types';
import { inlineWechatCSS, RenderOverrides } from '../core/juice-inliner';
import { parseAndRenderMarkdown } from '../core/renderer';
import { transformObsidianSyntax } from '../preprocessor/obsidian-syntax';
import { resolveAndUploadImages } from '../preprocessor/image-resolver';
import { createImageUploader } from '../uploader';
import { CRISP_WECHAT_ICON_ID } from './icons';
import { t } from '../i18n';

export const WECHAT_PREVIEW_VIEW_TYPE = 'crisp-wechat-preview-view';
// 0.2.6：一次预览渲染约 40ms（长文 300ms+），打字时停手再渲染，不再每次按键排队重渲染
export const PREVIEW_LIVE_UPDATE_DELAY_MS = 300;

export class WechatPreviewView extends ItemView {
  private settings: PluginSettings;
  private contentContainer!: HTMLElement;
  private syncScrollBtn!: HTMLButtonElement;

  // Sync scroll state
  private isSyncScroll: boolean = true;
  private scrollCleanup: (() => void) | null = null;
  private isSyncing: boolean = false;
  private sourceView: MarkdownView | null = null;
  private debounceTimer: number | null = null;
  private pendingMarkdown: string | null = null;
  private pendingFile: TFile | null = null;
  private pendingEditor: { getValue(): string } | null = null;
  private isLiveUpdateRunning = false;
  private liveUpdateQueued = false;
  private updateVersion = 0;
  private openSession?: object;

  // Live overrides for sidebar
  private currentTheme?: ThemeName;
  private currentColor?: string;
  private publish: (file: TFile, overrides?: RenderOverrides) => Promise<boolean>;

  constructor(
    leaf: WorkspaceLeaf,
    settings: PluginSettings,
    publish: (file: TFile, overrides?: RenderOverrides) => Promise<boolean>
  ) {
    super(leaf);
    this.settings = settings;
    this.publish = publish;
  }

  getViewType(): string {
    return WECHAT_PREVIEW_VIEW_TYPE;
  }

  getDisplayText(): string {
    return t('微信公众号排版预览', 'WeChat layout preview');
  }

  getIcon(): string {
    return CRISP_WECHAT_ICON_ID;
  }

  async onOpen() {
    const session = this.openSession = {};
    const container = this.containerEl.children[1] as HTMLElement;
    container.empty();
    container.addClass('cwp-leaf-container');

    // ==================== Toolbar ====================
    const toolbar = container.createDiv({ cls: 'cwp-leaf-toolbar' });

    const leftControls = toolbar.createDiv({ cls: 'cwp-leaf-controls-left' });
    leftControls.style.display = 'flex';
    leftControls.style.gap = '6px';
    leftControls.style.alignItems = 'center';

    // Copy Button
    const copyBtn = leftControls.createEl('button', { cls: 'cwp-btn-primary' });
    copyBtn.setText(t('📋 复制排版', '📋 Copy layout'));
    copyBtn.title = t('复制内联样式的微信公众号富文本', 'Copy the article as WeChat rich text with inline styles');
    copyBtn.addEventListener('click', async () => {
      await this.copyCurrentContent(copyBtn);
    });

    // Sync Scroll Toggle Button
    this.syncScrollBtn = leftControls.createEl('button', {
      cls: `cwp-btn-secondary ${this.isSyncScroll ? 'is-active-btn' : ''}`,
    });
    this.updateSyncButtonState();
    this.syncScrollBtn.addEventListener('click', () => {
      this.isSyncScroll = !this.isSyncScroll;
      this.updateSyncButtonState();
      if (this.isSyncScroll) {
        this.bindEditorScroll();
        this.syncScrollFromEditor();
        new Notice(t('🔗 已开启左右编辑同步滚动', '🔗 Synced scrolling is on'));
      } else {
        new Notice(t('⛓️ 已关闭同步滚动', '⛓️ Synced scrolling is off'));
      }
    });

    const rightControls = toolbar.createDiv({ cls: 'cwp-leaf-controls-right' });
    rightControls.style.display = 'flex';
    rightControls.style.gap = '6px';
    rightControls.style.alignItems = 'center';

    // Theme Switcher Dropdown
    const themeSelect = rightControls.createEl('select', { cls: 'cwp-leaf-select' });
    themeSelect.createEl('option', { value: 'default', text: t('经典', 'Classic') });
    themeSelect.createEl('option', { value: 'grace', text: t('优雅', 'Grace') });
    themeSelect.createEl('option', { value: 'simple', text: t('简洁', 'Simple') });
    themeSelect.value = this.currentTheme || this.settings.theme;
    themeSelect.addEventListener('change', async () => {
      this.currentTheme = themeSelect.value as ThemeName;
      await this.update();
    });

    // ==================== Content Area ====================
    this.contentContainer = container.createDiv({ cls: 'cwp-leaf-content' });

    // Initial render may finish after the sidebar has closed or reopened.
    await this.update(false);
    if (this.openSession !== session) return;
    this.bindEditorScroll();

    // Rebind when switching leaves
    this.registerEvent(
      this.app.workspace.on('active-leaf-change', (leaf) => {
        if (leaf?.view instanceof MarkdownView) {
          this.sourceView = leaf.view;
          this.update();
          this.bindEditorScroll();
        }
      })
    );

    // Render from the editor buffer so the sidebar never waits for a vault read.
    this.registerEvent(
      this.app.workspace.on('editor-change', (editor, info) => {
        const activeFile = this.app.workspace.getActiveFile();
        if (!info.file || info.file.path !== activeFile?.path) return;

        if (info instanceof MarkdownView) this.sourceView = info;
        this.queueLiveUpdate(editor, info.file);
      })
    );
  }

  private queueLiveUpdate(editor: { getValue(): string }, file: TFile) {
    // 按键时只记下编辑器，渲染时才取全文
    this.pendingEditor = editor;
    this.pendingFile = file;
    if (this.debounceTimer) window.clearTimeout(this.debounceTimer);
    this.debounceTimer = window.setTimeout(() => {
      this.debounceTimer = null;
      if (this.pendingEditor) {
        this.pendingMarkdown = this.pendingEditor.getValue();
        this.pendingEditor = null;
      }
      void this.flushLiveUpdate();
    }, PREVIEW_LIVE_UPDATE_DELAY_MS);
  }

  private async flushLiveUpdate() {
    if (this.isLiveUpdateRunning) {
      this.liveUpdateQueued = true;
      return;
    }

    const markdown = this.pendingMarkdown;
    const file = this.pendingFile;
    if (markdown === null || !file) return;

    this.pendingMarkdown = null;
    this.pendingFile = null;
    this.isLiveUpdateRunning = true;

    try {
      await this.update(false, markdown, file);
    } finally {
      this.isLiveUpdateRunning = false;
      if (this.pendingMarkdown !== null || this.liveUpdateQueued) {
        this.liveUpdateQueued = false;
        if (this.debounceTimer) {
          window.clearTimeout(this.debounceTimer);
          this.debounceTimer = null;
        }
        // 渲染期间又打的字：计时器已取消，这里直接取最新全文
        if (this.pendingEditor) {
          this.pendingMarkdown = this.pendingEditor.getValue();
          this.pendingEditor = null;
        }
        void this.flushLiveUpdate();
      }
    }
  }

  private updateSyncButtonState() {
    if (this.syncScrollBtn) {
      if (this.isSyncScroll) {
        this.syncScrollBtn.setText(t('🔗 同步滚动', '🔗 Synced scroll'));
        this.syncScrollBtn.style.color = 'var(--text-accent)';
        this.syncScrollBtn.style.borderColor = 'var(--interactive-accent)';
      } else {
        this.syncScrollBtn.setText(t('⛓️ 自由滚动', '⛓️ Free scroll'));
        this.syncScrollBtn.style.color = 'var(--text-muted)';
        this.syncScrollBtn.style.borderColor = 'var(--background-modifier-border)';
      }
    }
  }

  /**
   * Bind scroll listener to active Markdown editor DOM
   */
  public bindEditorScroll() {
    const activeView = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (activeView) this.sourceView = activeView;
    const mdView = activeView || this.sourceView;
    if (!mdView) return;

    if (this.scrollCleanup) {
      this.scrollCleanup();
      this.scrollCleanup = null;
    }

    // Find CodeMirror 6 scroller or preview element
    const scroller =
      mdView.contentEl.querySelector('.cm-scroller') ||
      mdView.contentEl.querySelector('.markdown-preview-view');

    if (!scroller) return;

    const onEditorScroll = () => {
      if (!this.isSyncScroll || this.isSyncing || !scroller || !this.contentContainer) return;

      const maxEditorScroll = scroller.scrollHeight - scroller.clientHeight;
      if (maxEditorScroll <= 0) return;

      const scrollRatio = scroller.scrollTop / maxEditorScroll;
      const maxPreviewScroll = this.contentContainer.scrollHeight - this.contentContainer.clientHeight;

      if (maxPreviewScroll > 0) {
        this.isSyncing = true;
        this.contentContainer.scrollTop = scrollRatio * maxPreviewScroll;
        window.requestAnimationFrame(() => {
          this.isSyncing = false;
        });
      }
    };

    scroller.addEventListener('scroll', onEditorScroll, { passive: true });
    this.scrollCleanup = () => {
      scroller.removeEventListener('scroll', onEditorScroll);
    };
  }

  private syncScrollFromEditor() {
    const mdView = this.app.workspace.getActiveViewOfType(MarkdownView) || this.sourceView;
    if (!mdView || !this.contentContainer) return;

    const scroller =
      mdView.contentEl.querySelector('.cm-scroller') ||
      mdView.contentEl.querySelector('.markdown-preview-view');

    if (!scroller) return;

    const maxEditorScroll = scroller.scrollHeight - scroller.clientHeight;
    if (maxEditorScroll <= 0) return;

    const scrollRatio = scroller.scrollTop / maxEditorScroll;
    const maxPreviewScroll = this.contentContainer.scrollHeight - this.contentContainer.clientHeight;
    if (maxPreviewScroll > 0) {
      this.contentContainer.scrollTop = scrollRatio * maxPreviewScroll;
    }
  }

  async update(
    rebindScroll: boolean = true,
    rawMarkdownOverride?: string,
    sourceFile?: TFile
  ) {
    if (!this.contentContainer) return;
    const workspaceFile = this.app.workspace.getActiveFile();
    // A debounced edit from the previous note must not cancel the new note's render.
    if (sourceFile && sourceFile.path !== workspaceFile?.path) return;
    const requestVersion = ++this.updateVersion;
    const activeFile = sourceFile || workspaceFile;
    if (!activeFile || activeFile.extension !== 'md') {
      this.contentContainer.innerHTML =
        `<div style="color: #999; text-align: center; margin-top: 40px; font-size: 13px;">${t('请在左侧打开一篇 Markdown 笔记查看微信排版实时预览', 'Open a Markdown note on the left to see its live WeChat preview')}</div>`;
      return;
    }

    const savedScrollTop = this.contentContainer.scrollTop;

    const rawMarkdown = rawMarkdownOverride ?? (await this.app.vault.read(activeFile));
    const { content, themeOverride, primaryColorOverride, fontSizeOverride, citeStatusOverride } =
      transformObsidianSyntax(rawMarkdown);

    const activeSettings: PluginSettings = {
      ...this.settings,
      theme: this.currentTheme || themeOverride || this.settings.theme,
      primaryColor: this.currentColor || primaryColorOverride || this.settings.primaryColor,
      fontSize: fontSizeOverride || this.settings.fontSize,
      citeStatus: citeStatusOverride ?? this.settings.citeStatus,
    };

    const previewSettings: PluginSettings = {
      ...activeSettings,
      uploaderType: 'none',
      uploadedCache: {},
    };
    const { processedMarkdown } = await resolveAndUploadImages(
      content,
      activeFile.path,
      this.app,
      previewSettings,
      createImageUploader(previewSettings),
      async () => undefined,
      { localResourceUrl: (file) => this.app.vault.getResourcePath(file) }
    );
    if (requestVersion !== this.updateVersion) return;

    const { html } = parseAndRenderMarkdown(processedMarkdown, activeSettings);
    const overrides: RenderOverrides = {
      theme: activeSettings.theme,
      primaryColor: activeSettings.primaryColor,
    };

    const inlinedHtml = inlineWechatCSS(html, activeSettings, overrides);
    this.contentContainer.innerHTML = inlinedHtml;

    if (this.isSyncScroll) {
      this.syncScrollFromEditor();
    } else {
      this.contentContainer.scrollTop = savedScrollTop;
    }

    if (rebindScroll) {
      this.bindEditorScroll();
    }
  }

  private async copyCurrentContent(btn: HTMLButtonElement) {
    const origText = btn.innerText;
    btn.disabled = true;
    btn.setText(t('正在准备…', 'Preparing…'));
    try {
      const activeFile = this.app.workspace.getActiveFile();
      if (!activeFile) {
        btn.setText(origText);
        return;
      }
      const copied = await this.publish(activeFile, {
        theme: this.currentTheme,
        primaryColor: this.currentColor,
      });
      if (copied) {
        btn.setText(t('✅ 已复制！', '✅ Copied'));
        setTimeout(() => btn.setText(origText), 2000);
      } else {
        btn.setText(origText);
      }
    } catch (err) {
      console.error('[Crisp WeChat] Copy error:', err);
      new Notice(t('❌ 复制失败: ', '❌ Copy failed: ') + (err instanceof Error ? err.message : String(err)));
      btn.setText(origText);
    } finally {
      btn.disabled = false;
    }
  }

  async onClose() {
    this.openSession = undefined;
    this.updateVersion += 1;
    this.pendingMarkdown = null;
    this.pendingFile = null;
    this.pendingEditor = null;
    this.liveUpdateQueued = false;
    if (this.debounceTimer) {
      window.clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    if (this.scrollCleanup) {
      this.scrollCleanup();
      this.scrollCleanup = null;
    }
  }
}
