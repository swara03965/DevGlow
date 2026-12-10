import * as vscode from 'vscode';

/** Thin wrapper over an OutputChannel so every module logs the same way. */
export class Logger implements vscode.Disposable {
  private readonly channel = vscode.window.createOutputChannel('DevGlow');

  info(message: string): void {
    this.channel.appendLine(`[info] ${message}`);
  }

  error(message: string, err?: unknown): void {
    const detail = err instanceof Error ? `${err.message}\n${err.stack ?? ''}` : err !== undefined ? String(err) : '';
    this.channel.appendLine(`[error] ${message}${detail ? `: ${detail}` : ''}`);
  }

  dispose(): void {
    this.channel.dispose();
  }
}
