import * as os from 'os';
import * as vscode from 'vscode';
import { dayKey } from '../../core/dates';
import { Logger } from '../../core/logger';
import { ActivityStore } from '../../data/activityStore';
import { buildCsv, buildJson } from './exporter';

export async function exportData(format: 'json' | 'csv', store: ActivityStore, log: Logger): Promise<void> {
  try {
    const dir = vscode.workspace.workspaceFolders?.[0]?.uri ?? vscode.Uri.file(os.homedir());
    const target = await vscode.window.showSaveDialog({
      defaultUri: vscode.Uri.joinPath(dir, `devglow-export-${dayKey()}.${format}`),
      filters: format === 'json' ? { JSON: ['json'] } : { CSV: ['csv'] },
      title: `Export DevGlow data as ${format.toUpperCase()}`
    });
    if (!target) {
      return;
    }
    const text = format === 'json' ? buildJson(store.snapshot, new Date()) : buildCsv(store.snapshot);
    await vscode.workspace.fs.writeFile(target, Buffer.from(text, 'utf8'));
    const choice = await vscode.window.showInformationMessage(`DevGlow data exported to ${target.fsPath}`, 'Reveal');
    if (choice === 'Reveal') {
      await vscode.commands.executeCommand('revealFileInOS', target);
    }
  } catch (err) {
    log.error('Export failed', err);
    void vscode.window.showErrorMessage('DevGlow could not export your data. See the "DevGlow" output channel for details.');
  }
}
