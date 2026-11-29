import type { App, TFile } from 'obsidian';
import { FuzzySuggestModal, moment, Notice } from 'obsidian';

import { t } from '../../../i18n/i18n';
import type { ComposerSession } from '../composer/types';

/** The minimal composer surface a template insertion needs. */
export interface TemplateInsertTarget {
  composerSession: ComposerSession | null;
  inputEl: HTMLTextAreaElement;
}

interface TemplatesConfig {
  folder: string;
  dateFormat: string;
}

const DEFAULT_DATE_FORMAT = 'YYYY-MM-DD';

function normalizeFolder(folder: string): string {
  return folder.trim().replace(/^\/+/, '').replace(/\/+$/, '');
}

/**
 * Reads the core Templates plugin configuration. The vault config file is the stable
 * source: `app.internalPlugins` is private API and changes between Obsidian releases.
 */
async function readTemplatesConfig(app: App): Promise<TemplatesConfig> {
  const fallback: TemplatesConfig = { folder: '', dateFormat: DEFAULT_DATE_FORMAT };
  try {
    const raw = await app.vault.adapter.read(`${app.vault.configDir}/templates.json`);
    const parsed = JSON.parse(raw) as { folder?: unknown; dateFormat?: unknown };
    return {
      folder: typeof parsed.folder === 'string' ? normalizeFolder(parsed.folder) : '',
      dateFormat: typeof parsed.dateFormat === 'string' && parsed.dateFormat.trim()
        ? parsed.dateFormat.trim()
        : DEFAULT_DATE_FORMAT,
    };
  } catch {
    return fallback;
  }
}

function listTemplateFiles(app: App, folder: string): TFile[] {
  if (!folder) return [];
  const prefix = `${folder}/`;
  return app.vault.getMarkdownFiles()
    .filter(file => file.path.startsWith(prefix))
    .sort((left, right) => left.path.localeCompare(right.path, 'zh-Hans-CN'));
}

/** Minimal shape of a moment-like formatter, kept structural to avoid a type dependency. */
interface DateFormatter {
  format(pattern: string): string;
}

// Obsidian re-exports moment as a const whose declared type has no call signature.
const createNow = (): DateFormatter => (moment as unknown as () => DateFormatter)();

/**
 * Expands the placeholders the core Templates plugin supports, in the same precedence:
 * `{{date:FORMAT}}` / `{{time:FORMAT}}` before the bare forms.
 */
export function renderTemplateVariables(
  content: string,
  options: { title: string; dateFormat: string; now?: DateFormatter },
): string {
  const now = options.now ?? createNow();
  return content
    .replace(/\{\{date:([^{}]+)\}\}/g, (_match, format: string) => now.format(format))
    .replace(/\{\{time:([^{}]+)\}\}/g, (_match, format: string) => now.format(format))
    .replace(/\{\{title\}\}/g, options.title)
    .replace(/\{\{date\}\}/g, now.format(options.dateFormat))
    .replace(/\{\{time\}\}/g, now.format('HH:mm'));
}

/** Inserts text at the caret of the composer, falling back to the hidden textarea. */
export function insertTextIntoTarget(target: TemplateInsertTarget, text: string): void {
  if (!text) return;
  if (target.composerSession) {
    target.composerSession.insertText(text);
    return;
  }

  const el = target.inputEl;
  const start = el.selectionStart ?? el.value.length;
  const end = el.selectionEnd ?? start;
  el.value = `${el.value.slice(0, start)}${text}${el.value.slice(end)}`;
  const caret = start + text.length;
  el.setSelectionRange(caret, caret);
  el.focus();
  const EventConstructor = el.ownerDocument.defaultView?.Event ?? Event;
  el.dispatchEvent(new EventConstructor('input', { bubbles: true }));
}

class TemplatePickerModal extends FuzzySuggestModal<TFile> {
  private chosen = false;

  constructor(
    app: App,
    private readonly files: readonly TFile[],
    private readonly onPick: (file: TFile) => void,
  ) {
    super(app);
    this.setPlaceholder(t('chat.templates.pickerPlaceholder'));
  }

  getItems(): TFile[] {
    return [...this.files];
  }

  getItemText(file: TFile): string {
    return file.basename;
  }

  onChooseItem(file: TFile): void {
    // FuzzySuggestModal fires this before closing; dismissing the modal fires nothing,
    // so a cancelled pick simply leaves the composer untouched.
    if (this.chosen) return;
    this.chosen = true;
    this.onPick(file);
  }
}

function openTemplatePicker(app: App, files: readonly TFile[], onPick: (file: TFile) => void): void {
  new TemplatePickerModal(app, files, onPick).open();
}

/**
 * Opens the template picker and inserts the chosen template at the composer caret.
 * Entry point for both the toolbar button and the command palette command.
 */
export async function insertTemplateFromVault(
  app: App,
  target: TemplateInsertTarget,
): Promise<void> {
  const config = await readTemplatesConfig(app);
  if (!config.folder) {
    new Notice(t('chat.templates.folderMissing'));
    return;
  }

  const files = listTemplateFiles(app, config.folder);
  if (files.length === 0) {
    new Notice(t('chat.templates.empty', { folder: config.folder }));
    return;
  }

  openTemplatePicker(app, files, (file) => {
    void insertTemplateFile(app, target, file, config);
  });
}

async function insertTemplateFile(
  app: App,
  target: TemplateInsertTarget,
  file: TFile,
  config: TemplatesConfig,
): Promise<void> {
  let content: string;
  try {
    content = await app.vault.cachedRead(file);
  } catch {
    new Notice(t('chat.templates.readFailed'));
    return;
  }

  const title = app.workspace.getActiveFile()?.basename ?? file.basename;
  insertTextIntoTarget(target, renderTemplateVariables(content, {
    title,
    dateFormat: config.dateFormat,
  }));
}
