export class TFile {
  path = '';
  name = '';
  basename = '';
  extension = '';
  parent: { path: string } | null = null;
  stat = { ctime: 0, mtime: 0, size: 0 };
}

export class Notice {
  constructor(_message: string, _timeout?: number) {}
  setMessage(_message: string) {}
  hide() {}
}

export class App {}
export class WorkspaceLeaf {}
export class MarkdownView {}
type UiLog = string[];
const uiLog = (): UiLog => ((globalThis as { __uiText?: UiLog }).__uiText ??= []);
const logText = (v: unknown) => {
  if (typeof v === 'string') uiLog().push(v);
};

export class Menu {
  addItem(cb: (item: { setTitle(t: string): unknown; setIcon(i: string): unknown; onClick(f: unknown): unknown }) => void) {
    const item = {
      setTitle: (t: string) => (logText(t), item),
      setIcon: () => item,
      onClick: () => item,
    };
    cb(item);
    return this;
  }
  showAtMouseEvent() {}
}
export class Modal {}
export class ItemView {}

// Records the text of everything a setting tab renders, so tests can check the UI language.
class FakeEl {
  empty() {}
  addClass() {}
  setText(t: string) { logText(t); }
  createEl(_tag: string, o?: { text?: string }) { logText(o?.text); return new FakeEl(); }
  createDiv(o?: { text?: string }) { logText(o?.text); return new FakeEl(); }
  createSpan(o?: { text?: string }) { logText(o?.text); return new FakeEl(); }
}

export class PluginSettingTab {
  containerEl = new FakeEl() as unknown as HTMLElement;
  constructor(_app?: unknown, _plugin?: unknown) {}
}

export class Setting {
  constructor(_el?: unknown) {}
  setName(t: string) { logText(t); return this; }
  setDesc(t: string) { logText(t); return this; }
  private control() {
    const c: Record<string, unknown> = { inputEl: {} };
    for (const k of ['setValue', 'onChange', 'setDisabled', 'onClick']) c[k] = () => c;
    c.setPlaceholder = (t: string) => (logText(t), c);
    c.setButtonText = (t: string) => (logText(t), c);
    c.addOption = (_v: string, t: string) => (logText(t), c);
    return c;
  }
  addDropdown(cb: (c: never) => void) { cb(this.control() as never); return this; }
  addText(cb: (c: never) => void) { cb(this.control() as never); return this; }
  addTextArea(cb: (c: never) => void) { cb(this.control() as never); return this; }
  addToggle(cb: (c: never) => void) { cb(this.control() as never); return this; }
  addColorPicker(cb: (c: never) => void) { cb(this.control() as never); return this; }
  addButton(cb: (c: never) => void) { cb(this.control() as never); return this; }
}

export class Plugin {
  app: unknown;
}

export function requestUrl(): never {
  throw new Error('Network requests are unavailable in unit tests');
}

export function addIcon(_iconId: string, _svgContent: string): void {}

export function setIcon(_el: HTMLElement, _iconId: string): void {}


// Tests choose the UI language through CRISP_TEST_LANG; unset means the language cannot be read.
export function getLanguage(): string {
  const lang = process.env.CRISP_TEST_LANG;
  if (lang === undefined) throw new Error('language unavailable');
  return lang;
}
