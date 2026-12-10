/** Messages the webview may send. Pure module so the validator can be unit-tested without VS Code. */

export type FocusAction = 'start' | 'stop' | 'startBreak' | 'skipBreak';
export type Incoming =
  | { type: 'ready' }
  | { type: 'openFile'; path: string }
  | { type: 'setPaused'; paused: boolean }
  | { type: 'focus'; action: FocusAction }
  | { type: 'updateSetting'; key: string; value: unknown }
  | { type: 'export'; format: 'json' | 'csv' }
  | { type: 'reset' };

const FOCUS_ACTIONS: FocusAction[] = ['start', 'stop', 'startBreak', 'skipBreak'];

/** Treats every webview message as untrusted input: only known shapes with the right types get through. */
export function parseIncoming(raw: unknown): Incoming | undefined {
  if (typeof raw !== 'object' || raw === null) {
    return undefined;
  }
  const m = raw as Record<string, unknown>;
  switch (m.type) {
    case 'ready': return { type: 'ready' };
    case 'openFile': return typeof m.path === 'string' ? { type: 'openFile', path: m.path } : undefined;
    case 'setPaused': return typeof m.paused === 'boolean' ? { type: 'setPaused', paused: m.paused } : undefined;
    case 'focus': return FOCUS_ACTIONS.includes(m.action as FocusAction) ? { type: 'focus', action: m.action as FocusAction } : undefined;
    case 'updateSetting': return typeof m.key === 'string' ? { type: 'updateSetting', key: m.key, value: m.value } : undefined;
    case 'export': return m.format === 'json' || m.format === 'csv' ? { type: 'export', format: m.format } : undefined;
    case 'reset': return { type: 'reset' };
    default: return undefined;
  }
}
