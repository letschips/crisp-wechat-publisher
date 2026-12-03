// Bundled and run by i18n.test.ts once per language: prints every piece of UI text the plugin renders.
import { CrispWechatPlugin } from '../src/main';
import { CrispWechatSettingTab } from '../src/settings';
import { DEFAULT_SETTINGS } from '../src/types';
import { t } from '../src/i18n';

const log = ((globalThis as { __uiText?: string[] }).__uiText ??= []);
const plugin = Object.create(CrispWechatPlugin.prototype) as CrispWechatPlugin & Record<string, unknown>;
const commands: string[] = [];
let ribbon: ((evt: unknown) => void) | undefined;
plugin.addSettingTab = () => {};
plugin.registerView = () => {};
plugin.registerEvent = () => {};
plugin.addCommand = (c: { name: string }) => commands.push(c.name);
plugin.addRibbonIcon = (_icon: string, title: string, cb: (evt: unknown) => void) => {
  log.push(title);
  ribbon = cb;
};
plugin.app = { workspace: { on: () => ({}), getLeavesOfType: () => [] } };
plugin.manifest = { dir: 'x' };
plugin.loadData = async () => ({});

async function main() {
  await plugin.onload();
  ribbon?.({});
  log.push(...commands);

  for (const uploaderType of ['none', 's3', 'oss', 'cos', 'qiniu', 'github'] as const) {
    plugin.settings = { ...DEFAULT_SETTINGS, uploaderType, uploadedCache: { a: 'b' } };
    new CrispWechatSettingTab(plugin.app as never, plugin as never).display();
  }
  process.stdout.write(JSON.stringify({ text: log, helper: t('自定义 CSS', 'Custom CSS') }));
}
void main();
