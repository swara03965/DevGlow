import * as vscode from 'vscode';
import { DashboardController } from './dashboardController';
import { buildWebviewHtml } from './webviewHtml';

let current: vscode.WebviewPanel | undefined;

/** Opens the dashboard as an editor tab, which gives it room for the two-column layout. One panel at a time. */
export function openDashboardPanel(extensionUri: vscode.Uri, controller: DashboardController): void {
  if (current) {
    current.reveal();
    return;
  }
  const panel = vscode.window.createWebviewPanel('devglow.panel', 'DevGlow', vscode.ViewColumn.Active, {
    enableScripts: true,
    localResourceRoots: [vscode.Uri.joinPath(extensionUri, 'media')]
  });
  panel.iconPath = vscode.Uri.joinPath(extensionUri, 'media', 'icon.svg');
  panel.webview.html = buildWebviewHtml(panel.webview, extensionUri);
  current = panel;

  const attachment = controller.attach(panel.webview, () => panel.visible);
  const onView = panel.onDidChangeViewState(() => panel.visible && controller.refresh());
  panel.onDidDispose(() => {
    attachment.dispose();
    onView.dispose();
    current = undefined;
  });
}
