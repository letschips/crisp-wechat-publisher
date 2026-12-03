import { App, PluginSettingTab, Setting, Notice, setIcon } from 'obsidian';
import { CRISP_WECHAT_ICON_ID } from './ui/icons';
import type { CrispWechatPlugin } from './main';
import type { ThemeName, UploaderType } from './types';
import { createImageUploader } from './uploader';
import { t } from './i18n';

export class CrispWechatSettingTab extends PluginSettingTab {
  plugin: CrispWechatPlugin;

  constructor(app: App, plugin: CrispWechatPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    const brandHeader = containerEl.createDiv({ cls: 'crisp-brand-header' });
    setIcon(brandHeader.createDiv({ cls: 'crisp-brand-logo' }), CRISP_WECHAT_ICON_ID);
    brandHeader.createEl('h2', { text: 'Crisp WeChat Publisher' });
    containerEl.createEl('p', { text: t('把笔记排成公众号文章', '把笔记排成公众号文章'), cls: 'crisp-brand-slogan' });

    // ==================== 排版设置 ====================
    containerEl.createEl('h3', { text: t('🎨 微信排版与主题设置', '🎨 Layout and theme') });

    new Setting(containerEl)
      .setName(t('默认排版主题', 'Default theme'))
      .setDesc(t('选择默认文章排版风格 (也可在单篇笔记 Frontmatter 中使用 theme: grace 覆盖)', 'Layout style for new articles. A note can override it with theme: grace in its frontmatter.'))
      .addDropdown((dropdown) =>
        dropdown
          .addOption('default', t('默认经典 (Default)', 'Default'))
          .addOption('grace', t('优雅精致 (Grace)', 'Grace'))
          .addOption('simple', t('极简现代 (Simple)', 'Simple'))
          .setValue(this.plugin.settings.theme)
          .onChange(async (val) => {
            this.plugin.settings.theme = val as ThemeName;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName(t('主题主色调', 'Accent color'))
      .setDesc(t('用于标题底色、边框、超链接及高亮的主题强调色', 'Used for heading backgrounds, borders, links and highlights'))
      .addColorPicker((picker) =>
        picker.setValue(this.plugin.settings.primaryColor).onChange(async (val) => {
          this.plugin.settings.primaryColor = val;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName(t('正文字号', 'Body font size'))
      .setDesc(t('文章正文默认基准字号 (推荐 15px 或 16px)', 'Base font size of the article body (15px or 16px recommended)'))
      .addDropdown((dropdown) =>
        dropdown
          .addOption('14px', t('14px (紧凑)', '14px (compact)'))
          .addOption('15px', t('15px (推荐标准)', '15px (recommended)'))
          .addOption('16px', t('16px (舒适大字)', '16px (comfortable)'))
          .addOption('17px', t('17px (超大字)', '17px (large)'))
          .setValue(this.plugin.settings.fontSize)
          .onChange(async (val) => {
            this.plugin.settings.fontSize = val;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName(t('Mac 风格代码块', 'Mac-style code blocks'))
      .setDesc(t('在代码块顶部添加 macOS 经典红黄绿三色圆点与语言标识', 'Add the red, yellow and green dots and the language label to the top of code blocks'))
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.isMacCodeBlock).onChange(async (val) => {
          this.plugin.settings.isMacCodeBlock = val;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName(t('外链自动转文末脚注', 'Turn external links into footnotes'))
      .setDesc(t('微信公众号不支持外部跳转链接，开启后将正文外部超链接自动转换为文末带标号的参考文献引用', 'WeChat articles cannot link out. When on, external links in the body become numbered references at the end.'))
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.citeStatus).onChange(async (val) => {
          this.plugin.settings.citeStatus = val;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName(t('自定义 CSS', 'Custom CSS'))
      .setDesc(t('为导出的微信 HTML 添加额外的自定义 CSS 规则 (具有最高优先级)', 'Extra CSS rules for the exported WeChat HTML (highest priority)'))
      .addTextArea((text) =>
        text
          .setPlaceholder('/* e.g. h1 { letter-spacing: 2px; } */')
          .setValue(this.plugin.settings.customCSS)
          .onChange(async (val) => {
            this.plugin.settings.customCSS = val;
            await this.plugin.saveSettings();
          })
      );

    // ==================== 图床设置 ====================
    containerEl.createEl('h3', { text: t('☁️ 图片自动上传与图床配置', '☁️ Image hosting') });

    new Setting(containerEl)
      .setName(t('图床服务驱动', 'Image host'))
      .setDesc(t('选择在排版时将本地图片自动上传到的图床存储服务', 'Where local images are uploaded when you format an article'))
      .addDropdown((dropdown) =>
        dropdown
          .addOption('none', t('离线 Base64 嵌入 (无需外部存储)', 'Embed as Base64 (no external storage)'))
          .addOption('s3', t('AWS S3 / Cloudflare R2 / MinIO (S3 兼容)', 'AWS S3 / Cloudflare R2 / MinIO (S3 compatible)'))
          .addOption('oss', t('阿里云 OSS', 'Alibaba Cloud OSS'))
          .addOption('cos', t('腾讯云 COS', 'Tencent Cloud COS'))
          .addOption('qiniu', t('七牛云 Kodo', 'Qiniu Kodo'))
          .addOption('github', t('GitHub 图床', 'GitHub'))
          .setValue(this.plugin.settings.uploaderType)
          .onChange(async (val) => {
            this.plugin.settings.uploaderType = val as UploaderType;
            await this.plugin.saveSettings();
            this.display(); // Refresh UI for selected uploader
          })
      );

    // S3 / R2 Config
    if (this.plugin.settings.uploaderType === 's3') {
      containerEl.createEl('h4', { text: t('S3 / Cloudflare R2 配置', 'S3 / Cloudflare R2') });

      new Setting(containerEl).setName('Endpoint').setDesc(t('如 https://<account_id>.r2.cloudflarestorage.com 或 s3.amazonaws.com', 'e.g. https://<account_id>.r2.cloudflarestorage.com or s3.amazonaws.com')).addText((t) =>
        t.setValue(this.plugin.settings.s3.endpoint).onChange(async (v) => {
          this.plugin.settings.s3.endpoint = v.trim();
          await this.plugin.saveSettings();
        })
      );

      new Setting(containerEl).setName('Region').setDesc(t('默认 auto 或 us-east-1', 'auto or us-east-1 by default')).addText((t) =>
        t.setValue(this.plugin.settings.s3.region).onChange(async (v) => {
          this.plugin.settings.s3.region = v.trim();
          await this.plugin.saveSettings();
        })
      );

      new Setting(containerEl).setName('Bucket Name').setDesc(t('存储桶名称', 'Name of the storage bucket')).addText((t) =>
        t.setValue(this.plugin.settings.s3.bucket).onChange(async (v) => {
          this.plugin.settings.s3.bucket = v.trim();
          await this.plugin.saveSettings();
        })
      );

      new Setting(containerEl).setName('Access Key ID').addText((t) =>
        t.setValue(this.plugin.settings.s3.accessKeyId).onChange(async (v) => {
          this.plugin.settings.s3.accessKeyId = v.trim();
          await this.plugin.saveSettings();
        })
      );

      new Setting(containerEl).setName('Secret Access Key').addText((t) => {
        t.inputEl.type = 'password';
        t.setValue(this.plugin.settings.s3.secretAccessKey).onChange(async (v) => {
          this.plugin.settings.s3.secretAccessKey = v.trim();
          await this.plugin.saveSettings();
        });
      });

      new Setting(containerEl).setName(t('自定义公网访问域名 (可选)', 'Custom public domain (optional)')).setDesc(t('如 https://cdn.example.com', 'e.g. https://cdn.example.com')).addText((t) =>
        t.setValue(this.plugin.settings.s3.customDomain || '').onChange(async (v) => {
          this.plugin.settings.s3.customDomain = v.trim();
          await this.plugin.saveSettings();
        })
      );

      this.addTestUploadButton(containerEl);
    }

    // 阿里云 OSS Config
    if (this.plugin.settings.uploaderType === 'oss') {
      containerEl.createEl('h4', { text: t('阿里云 OSS 配置', 'Alibaba Cloud OSS') });

      new Setting(containerEl).setName('Region').setDesc(t('如 oss-cn-hangzhou', 'e.g. oss-cn-hangzhou')).addText((t) =>
        t.setValue(this.plugin.settings.oss.region).onChange(async (v) => {
          this.plugin.settings.oss.region = v.trim();
          await this.plugin.saveSettings();
        })
      );

      new Setting(containerEl).setName('Bucket Name').addText((t) =>
        t.setValue(this.plugin.settings.oss.bucket).onChange(async (v) => {
          this.plugin.settings.oss.bucket = v.trim();
          await this.plugin.saveSettings();
        })
      );

      new Setting(containerEl).setName('AccessKey ID').addText((t) =>
        t.setValue(this.plugin.settings.oss.accessKeyId).onChange(async (v) => {
          this.plugin.settings.oss.accessKeyId = v.trim();
          await this.plugin.saveSettings();
        })
      );

      new Setting(containerEl).setName('AccessKey Secret').addText((t) => {
        t.inputEl.type = 'password';
        t.setValue(this.plugin.settings.oss.accessKeySecret).onChange(async (v) => {
          this.plugin.settings.oss.accessKeySecret = v.trim();
          await this.plugin.saveSettings();
        });
      });

      new Setting(containerEl).setName(t('自定义加速域名 (可选)', 'Custom accelerated domain (optional)')).addText((t) =>
        t.setValue(this.plugin.settings.oss.customDomain || '').onChange(async (v) => {
          this.plugin.settings.oss.customDomain = v.trim();
          await this.plugin.saveSettings();
        })
      );

      this.addTestUploadButton(containerEl);
    }

    // 腾讯云 COS Config
    if (this.plugin.settings.uploaderType === 'cos') {
      containerEl.createEl('h4', { text: t('腾讯云 COS 配置', 'Tencent Cloud COS') });

      new Setting(containerEl).setName('Region').setDesc(t('如 ap-guangzhou / ap-beijing', 'e.g. ap-guangzhou / ap-beijing')).addText((t) =>
        t.setValue(this.plugin.settings.cos.region).onChange(async (v) => {
          this.plugin.settings.cos.region = v.trim();
          await this.plugin.saveSettings();
        })
      );

      new Setting(containerEl).setName('Bucket Name').setDesc(t('如 mybucket-1250000000', 'e.g. mybucket-1250000000')).addText((t) =>
        t.setValue(this.plugin.settings.cos.bucket).onChange(async (v) => {
          this.plugin.settings.cos.bucket = v.trim();
          await this.plugin.saveSettings();
        })
      );

      new Setting(containerEl).setName('SecretId').addText((t) =>
        t.setValue(this.plugin.settings.cos.secretId).onChange(async (v) => {
          this.plugin.settings.cos.secretId = v.trim();
          await this.plugin.saveSettings();
        })
      );

      new Setting(containerEl).setName('SecretKey').addText((t) => {
        t.inputEl.type = 'password';
        t.setValue(this.plugin.settings.cos.secretKey).onChange(async (v) => {
          this.plugin.settings.cos.secretKey = v.trim();
          await this.plugin.saveSettings();
        });
      });

      this.addTestUploadButton(containerEl);
    }

    // 七牛云 Config
    if (this.plugin.settings.uploaderType === 'qiniu') {
      containerEl.createEl('h4', { text: t('七牛云 Kodo 配置', 'Qiniu Kodo') });

      new Setting(containerEl).setName('AccessKey').addText((t) =>
        t.setValue(this.plugin.settings.qiniu.accessKey).onChange(async (v) => {
          this.plugin.settings.qiniu.accessKey = v.trim();
          await this.plugin.saveSettings();
        })
      );

      new Setting(containerEl).setName('SecretKey').addText((t) => {
        t.inputEl.type = 'password';
        t.setValue(this.plugin.settings.qiniu.secretKey).onChange(async (v) => {
          this.plugin.settings.qiniu.secretKey = v.trim();
          await this.plugin.saveSettings();
        });
      });

      new Setting(containerEl).setName('Bucket Name').addText((t) =>
        t.setValue(this.plugin.settings.qiniu.bucket).onChange(async (v) => {
          this.plugin.settings.qiniu.bucket = v.trim();
          await this.plugin.saveSettings();
        })
      );

      new Setting(containerEl).setName(t('绑定加速域名', 'Bound domain')).setDesc(t('如 https://img.example.com', 'e.g. https://img.example.com')).addText((t) =>
        t.setValue(this.plugin.settings.qiniu.domain).onChange(async (v) => {
          this.plugin.settings.qiniu.domain = v.trim();
          await this.plugin.saveSettings();
        })
      );

      this.addTestUploadButton(containerEl);
    }

    // GitHub Config
    if (this.plugin.settings.uploaderType === 'github') {
      containerEl.createEl('h4', { text: t('GitHub 图床配置', 'GitHub') });

      new Setting(containerEl).setName('GitHub Token').setDesc(t('具有 repo 写入权限的 Personal Access Token', 'A personal access token with write access to the repository')).addText((t) => {
        t.inputEl.type = 'password';
        t.setValue(this.plugin.settings.github.token).onChange(async (v) => {
          this.plugin.settings.github.token = v.trim();
          await this.plugin.saveSettings();
        });
      });

      new Setting(containerEl).setName('Repository').setDesc(t('用户名/仓库名 (如 owner/img-repo)', 'username/repository, e.g. owner/img-repo')).addText((t) =>
        t.setValue(this.plugin.settings.github.repo).onChange(async (v) => {
          this.plugin.settings.github.repo = v.trim();
          await this.plugin.saveSettings();
        })
      );

      new Setting(containerEl).setName('Branch').setDesc(t('分支 (默认 main)', 'Branch (main by default)')).addText((t) =>
        t.setValue(this.plugin.settings.github.branch).onChange(async (v) => {
          this.plugin.settings.github.branch = v.trim();
          await this.plugin.saveSettings();
        })
      );

      new Setting(containerEl).setName(t('CDN 加速前缀', 'CDN prefix')).setDesc(t('例如 https://fastly.jsdelivr.net/gh/', 'e.g. https://fastly.jsdelivr.net/gh/')).addText((t) =>
        t.setValue(this.plugin.settings.github.customCdn || '').onChange(async (v) => {
          this.plugin.settings.github.customCdn = v.trim();
          await this.plugin.saveSettings();
        })
      );

      this.addTestUploadButton(containerEl);
    }

    // ==================== 图片压缩设置 ====================
    containerEl.createEl('h3', { text: t('🖼️ 图片无损压缩设置 (防微信 10M 限制)', '🖼️ Image compression (WeChat 10 MB limit)') });
    containerEl.createEl('p', {
      text: t('微信公众号单篇图文限制素材总大小不得超过 10MB。本功能在复制排版或上传前，自动对大图进行等比缩放与视觉无损压缩，将多张数兆截图骤降至几百 KB，彻底解决超限问题。', 'WeChat limits the total media size of one article to 10 MB. Before copying or uploading, large images are scaled down and compressed with no visible loss, so multi-megabyte screenshots shrink to a few hundred KB.'),
      cls: 'setting-item-description',
    });

    new Setting(containerEl)
      .setName(t('启用图片智能压缩', 'Compress images'))
      .setDesc(t('开启后，在复制排版到公众号或上传图床前，自动对大图进行无损/高质量压缩（默认开启）', 'Compress large images before copying the layout or uploading (on by default)'))
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.imageCompress.enabled).onChange(async (val) => {
          this.plugin.settings.imageCompress.enabled = val;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName(t('图片最大宽度 (px)', 'Max image width (px)'))
      .setDesc(t('超过此宽度的超高分大图（如 4K/5K Mac 视网膜截图）将等比缩小。微信文章宽度上限 677px，1600px 可达 2.4x 超视网膜清晰度。设为 0 则不缩小尺寸。', 'Wider images (such as 4K/5K Retina screenshots) are scaled down proportionally. WeChat articles are at most 677px wide, so 1600px still looks sharp on Retina screens. Set 0 to keep the original size.'))
      .addText((text) =>
        text
          .setPlaceholder('1600')
          .setValue(String(this.plugin.settings.imageCompress.maxWidth))
          .onChange(async (val) => {
            const num = parseInt(val, 10);
            this.plugin.settings.imageCompress.maxWidth = isNaN(num) ? 1600 : Math.max(0, num);
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName(t('压缩质量', 'Compression quality'))
      .setDesc(t('输出图像编码质量。推荐 0.88，在此档位下人眼完全无法察觉画质差异，同时体积降低 80%~95%', 'Encoding quality of the output. 0.88 is recommended: the difference is not visible and the size drops by 80% to 95%.'))
      .addDropdown((dropdown) =>
        dropdown
          .addOption('0.92', t('0.92 (超高清 · 细节优先)', '0.92 (highest detail)'))
          .addOption('0.88', t('0.88 (推荐标准 · 视觉无损)', '0.88 (recommended, visually lossless)'))
          .addOption('0.82', t('0.82 (均衡型 · 配图极多时推荐)', '0.82 (balanced, for many images)'))
          .addOption('0.75', t('0.75 (强力压缩 · 超大长图保底)', '0.75 (strong, for very long images)'))
          .setValue(String(this.plugin.settings.imageCompress.quality))
          .onChange(async (val) => {
            this.plugin.settings.imageCompress.quality = parseFloat(val);
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName(t('压缩策略', 'Compression mode'))
      .setDesc(t('推荐智能转换：将无透明要求的 PNG 大截图转换为高质量 JPEG 并补齐白底，极大缩减体积；GIF 动图与矢量图严格保持原样', 'Smart convert turns large PNG screenshots without transparency into high-quality JPEG on a white background. GIFs and vector images are never changed.'))
      .addDropdown((dropdown) =>
        dropdown
          .addOption('auto', t('智能转换 (大图转高质量 JPEG，体积最小，推荐)', 'Smart convert (large images to JPEG, smallest, recommended)'))
          .addOption('keep', t('保持原格式 (PNG 仅缩放尺寸，JPEG 重新优化)', 'Keep format (PNG is only resized, JPEG is re-optimized)'))
          .setValue(this.plugin.settings.imageCompress.format)
          .onChange(async (val) => {
            this.plugin.settings.imageCompress.format = val as 'auto' | 'jpeg' | 'png';
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName(t('压缩触发体积阈值 (KB)', 'Compression threshold (KB)'))
      .setDesc(t('仅对体积大于此阈值的图片进行压缩。小于此阈值的小图标、徽章将直接保留原图', 'Only images larger than this are compressed. Smaller icons and badges are kept as they are.'))
      .addText((text) =>
        text
          .setPlaceholder('200')
          .setValue(String(this.plugin.settings.imageCompress.minSizeKB))
          .onChange(async (val) => {
            const num = parseInt(val, 10);
            this.plugin.settings.imageCompress.minSizeKB = isNaN(num) ? 200 : Math.max(0, num);
            await this.plugin.saveSettings();
          })
      );

    // Cache management
    containerEl.createEl('h3', { text: t('⚡ 缓存与优化', '⚡ Cache') });
    const cacheCount = Object.keys(this.plugin.settings.uploadedCache).length;
    new Setting(containerEl)
      .setName(t('本地图片上传缓存', 'Upload cache'))
      .setDesc(t(`当前已记录 ${cacheCount} 张图片的 SHA-256 缓存，再次排版相同图片将秒级复用 CDN URL`, `${cacheCount} images are cached by SHA-256. Formatting the same image again reuses its CDN URL instantly.`))
      .addButton((btn) =>
        btn.setButtonText(t('清空上传缓存', 'Clear upload cache')).onClick(async () => {
          this.plugin.settings.uploadedCache = {};
          await this.plugin.saveSettings();
          new Notice(t('✅ 上传缓存已清空', '✅ Upload cache cleared'));
          this.display();
        })
      );
  }

  private addTestUploadButton(containerEl: HTMLElement) {
    new Setting(containerEl)
      .setName(t('测试图床连接', 'Test image host'))
      .setDesc(t('上传一张 1x1 测试图片验证配置是否正确', 'Upload a 1x1 test image to check the settings'))
      .addButton((btn) =>
        btn.setButtonText(t('🚀 发送测试上传', '🚀 Send test upload')).onClick(async () => {
          btn.setDisabled(true);
          btn.setButtonText(t('上传中…', 'Uploading…'));

          try {
            const uploader = createImageUploader(this.plugin.settings);
            // 1x1 transparent PNG sample
            const testPngBytes = new Uint8Array([
              0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
              0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
              0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
              0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
              0x42, 0x60, 0x82,
            ]);

            const url = await uploader.upload(`test-upload-${Date.now()}.png`, testPngBytes.buffer);
            new Notice(t('✅ 图床测试成功！\n文件访问 URL: ', '✅ Image host works.\nFile URL: ') + url, 8000);
          } catch (err) {
            console.error('[Crisp WeChat] Test upload failed:', err);
            new Notice(t('❌ 测试上传失败: ', '❌ Test upload failed: ') + (err instanceof Error ? err.message : String(err)), 8000);
          } finally {
            btn.setDisabled(false);
            btn.setButtonText(t('🚀 发送测试上传', '🚀 Send test upload'));
          }
        })
      );
  }
}
