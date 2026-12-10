import * as vscode from 'vscode';
import { randomBytes } from 'crypto';

/** Builds the webview shell. Scripts run only with a per-load nonce; no inline styles/scripts, no remote resources. */
export function buildWebviewHtml(webview: vscode.Webview, extensionUri: vscode.Uri): string {
  const nonce = randomBytes(16).toString('base64');
  const asset = (...segments: string[]): vscode.Uri =>
    webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'media', 'webview', ...segments));

  const csp = [
    `default-src 'none'`,
    `style-src ${webview.cspSource}`,
    `script-src 'nonce-${nonce}'`,
    `img-src ${webview.cspSource} data:`,
    `font-src ${webview.cspSource}`
  ].join('; ');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="${csp}">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <link rel="stylesheet" href="${asset('dashboard.css')}">
  <title>DevGlow</title>
</head>
<body>
  <div id="root"></div>
  <script nonce="${nonce}" src="${asset('dashboard.js')}"></script>
</body>
</html>`;
}
