import * as vscode from 'vscode';
import { buildSettings, DevGlowSettings, flatSettings, SettingKey, SettingValue } from './settings';

/** Settings live in VS Code's own configuration (settings.json / Settings UI), the standard store for extension preferences. */
export function readFlatSettings(): Record<SettingKey, SettingValue> {
  const cfg = vscode.workspace.getConfiguration('devglow');
  return flatSettings(key => cfg.get(key));
}

export function readSettings(): DevGlowSettings {
  return buildSettings(readFlatSettings());
}

export async function writeSetting(key: SettingKey, value: SettingValue): Promise<void> {
  await vscode.workspace.getConfiguration('devglow').update(key, value, vscode.ConfigurationTarget.Global);
}

export type { DevGlowSettings };
