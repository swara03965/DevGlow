/** Language identification from VS Code language ids plus file extensions. Pure, no vscode import. */

const ALIASES: Record<string, string> = {
  typescriptreact: 'typescript',
  javascriptreact: 'javascript',
  jsonc: 'json',
  shellscript: 'shell',
  bat: 'batch',
  'c++': 'cpp',
  scss: 'css',
  less: 'css',
  sass: 'css'
};

const EXTENSIONS: Record<string, string> = {
  java: 'java', ts: 'typescript', tsx: 'typescript', js: 'javascript', jsx: 'javascript', mjs: 'javascript', cjs: 'javascript',
  py: 'python', css: 'css', scss: 'css', less: 'css', html: 'html', htm: 'html', json: 'json', md: 'markdown',
  go: 'go', rs: 'rust', c: 'c', h: 'c', cpp: 'cpp', cc: 'cpp', hpp: 'cpp', cs: 'csharp', kt: 'kotlin', kts: 'kotlin',
  swift: 'swift', rb: 'ruby', php: 'php', sh: 'shell', bash: 'shell', sql: 'sql', yml: 'yaml', yaml: 'yaml', xml: 'xml',
  gradle: 'groovy', vue: 'vue', dart: 'dart', lua: 'lua', r: 'r', scala: 'scala', toml: 'toml'
};

const INFO: Record<string, { name: string; color: string }> = {
  java: { name: 'Java', color: '#ff8a4c' },
  typescript: { name: 'TypeScript', color: '#4aa8ff' },
  javascript: { name: 'JavaScript', color: '#f2cf4a' },
  python: { name: 'Python', color: '#5fd38d' },
  css: { name: 'CSS', color: '#b78cff' },
  html: { name: 'HTML', color: '#ff6f61' },
  json: { name: 'JSON', color: '#8d95a9' },
  markdown: { name: 'Markdown', color: '#6fd6c4' },
  go: { name: 'Go', color: '#35d0e0' },
  rust: { name: 'Rust', color: '#e0875a' },
  c: { name: 'C', color: '#8aa4ff' },
  cpp: { name: 'C++', color: '#6f8cff' },
  csharp: { name: 'C#', color: '#a07bff' },
  kotlin: { name: 'Kotlin', color: '#c58bff' },
  swift: { name: 'Swift', color: '#ff9a62' },
  ruby: { name: 'Ruby', color: '#ff5d73' },
  php: { name: 'PHP', color: '#8892d6' },
  shell: { name: 'Shell', color: '#7fe0a0' },
  sql: { name: 'SQL', color: '#e0b050' },
  yaml: { name: 'YAML', color: '#ff9bd0' },
  xml: { name: 'XML', color: '#b9c2d6' },
  vue: { name: 'Vue', color: '#4fd1a0' },
  plaintext: { name: 'Plain text', color: '#7a8296' },
  other: { name: 'Other', color: '#5d6579' },
  rest: { name: 'Everything else', color: '#4a5266' }
};

/** Maps legacy / variant ids onto the canonical id used for aggregation (e.g. typescriptreact → typescript). */
export function canonicalLanguage(id: string): string {
  const lower = id.toLowerCase();
  return ALIASES[lower] ?? lower;
}

function extensionOf(fsPath: string | undefined): string {
  if (!fsPath) {
    return '';
  }
  const base = fsPath.slice(Math.max(fsPath.lastIndexOf('/'), fsPath.lastIndexOf('\\')) + 1);
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : '';
}

/** Uses the language id when it is informative, otherwise falls back to the file extension. */
export function resolveLanguage(languageId: string | undefined, fsPath?: string): string {
  const id = (languageId ?? '').toLowerCase();
  if (id && id !== 'plaintext') {
    return canonicalLanguage(id);
  }
  const fromExt = EXTENSIONS[extensionOf(fsPath)];
  return fromExt ?? (id || 'other');
}

export function languageInfo(id: string): { id: string; name: string; color: string } {
  const known = INFO[id];
  if (known) {
    return { id, ...known };
  }
  let hash = 0;
  for (const ch of id) {
    hash = (hash * 31 + ch.charCodeAt(0)) % 360;
  }
  return { id, name: id.charAt(0).toUpperCase() + id.slice(1), color: `hsl(${hash}, 70%, 64%)` };
}
