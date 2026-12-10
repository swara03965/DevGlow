import * as vscode from 'vscode';
import { DashboardController } from './dashboardController';
import { buildWebviewHtml } from './webviewHtml';

export class SidebarProvider implements vscode.WebviewViewProvider {
  static readonly viewType = 'devglow.dashboard';

  constructor(private readonly extensionUri: vscode.Uri, private readonly controller: DashboardController) {}

  resolveWebviewView(view: vscode.WebviewView): void {
    view.webview.options = { enableScripts: true, localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, 'media')] };
    view.webview.html = buildWebviewHtml(view.webview, this.extensionUri);

    const attachment = this.controller.attach(view.webview, () => view.visible);
    const onVisible = view.onDidChangeVisibility(() => view.visible && this.controller.refresh());
    view.onDidDispose(() => {
      attachment.dispose();
      onVisible.dispose();
    });
  }
}
