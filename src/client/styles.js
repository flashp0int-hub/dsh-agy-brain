const BRAIN_CSS = `
.ab-root {
  --ab-accent: #2563eb;
  --ab-accent-soft: rgba(37, 99, 235, 0.12);
  --ab-ok: #059669;
  --ab-ok-soft: rgba(5, 150, 105, 0.12);
  --ab-warn: #d97706;
  --ab-warn-soft: rgba(217, 119, 6, 0.14);
  --ab-err: #dc2626;
  --ab-err-soft: rgba(220, 38, 38, 0.12);
  --ab-think: #7c3aed;
  --ab-think-soft: rgba(124, 58, 237, 0.10);
  --ab-border: rgba(128, 128, 128, 0.24);
  --ab-surface: rgba(128, 128, 128, 0.06);
  --ab-surface-2: rgba(128, 128, 128, 0.11);
  --ab-muted: rgba(128, 128, 128, 0.85);
  color: inherit;
  font-size: 13px;
  line-height: 1.5;
}
.ab-fallback {
  padding: 6px 10px;
  font-size: 12px;
  border: 1px dashed rgba(217, 119, 6, 0.5);
  border-radius: 8px;
  opacity: 0.88;
}
.ab-pill-wrap {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.ab-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 26px;
  padding: 0 9px;
  border-radius: 999px;
  border: 1px solid rgba(128, 128, 128, 0.28);
  background: rgba(128, 128, 128, 0.08);
  color: inherit;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.15s, border-color 0.15s;
}
.ab-pill:hover { background: rgba(128, 128, 128, 0.16); }
.ab-pill-on {
  border-color: rgba(37, 99, 235, 0.45);
  background: rgba(37, 99, 235, 0.14);
  color: #3b82f6;
}
.ab-pill-live {
  border-color: rgba(16, 185, 129, 0.55);
  background: rgba(16, 185, 129, 0.14);
  color: #10b981;
}
.ab-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: currentColor;
  flex-shrink: 0;
}
.ab-dot-pulse {
  animation: ab-pulse 1.1s ease-in-out infinite;
}
@keyframes ab-pulse {
  0%, 100% { opacity: 1; transform: scale(1); }
  50% { opacity: 0.45; transform: scale(0.82); }
}
.ab-popover {
  position: fixed;
  z-index: 9999;
  width: 290px;
  padding: 12px;
  border-radius: 12px;
  border: 1px solid rgba(128, 128, 128, 0.3);
  background: var(--bg-elevated, #1e2430);
  color: var(--fg-primary, #f1f5f9);
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.28);
  font-size: 12.5px;
}
@media (prefers-color-scheme: light) {
  .ab-popover {
    background: var(--bg-elevated, #ffffff);
    color: var(--fg-primary, #0f172a);
  }
}
.ab-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.ab-col {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.ab-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  padding: 5px 10px;
  border-radius: 7px;
  border: 1px solid var(--ab-border, rgba(128, 128, 128, 0.28));
  background: rgba(128, 128, 128, 0.08);
  color: inherit;
  font-size: 12px;
  cursor: pointer;
  transition: background 0.15s;
}
.ab-btn:hover:not(:disabled) { background: rgba(128, 128, 128, 0.18); }
.ab-btn:disabled { opacity: 0.45; cursor: not-allowed; }
.ab-btn-primary {
  background: #2563eb;
  border-color: #2563eb;
  color: #ffffff;
}
.ab-btn-primary:hover:not(:disabled) { background: #1d4ed8; }
.ab-btn-danger {
  border-color: rgba(220, 38, 38, 0.45);
  color: #ef4444;
  background: rgba(220, 38, 38, 0.08);
}
.ab-btn-ok {
  border-color: rgba(5, 150, 105, 0.45);
  color: #10b981;
  background: rgba(5, 150, 105, 0.10);
}
.ab-card {
  padding: 12px;
  border-radius: 10px;
  border: 1px solid var(--ab-border, rgba(128, 128, 128, 0.24));
  background: var(--ab-surface, rgba(128, 128, 128, 0.05));
}
.ab-panel {
  height: 100%;
  overflow-y: auto;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  box-sizing: border-box;
}
.ab-title {
  font-weight: 600;
  font-size: 13.5px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.ab-sub {
  font-size: 11.5px;
  opacity: 0.72;
}
.ab-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
}
.ab-badge-ok { background: rgba(5, 150, 105, 0.14); color: #10b981; }
.ab-badge-err { background: rgba(220, 38, 38, 0.14); color: #ef4444; }
.ab-badge-warn { background: rgba(217, 119, 6, 0.16); color: #f59e0b; }
.ab-badge-blue { background: rgba(37, 99, 235, 0.14); color: #3b82f6; }
.ab-badge-think { background: rgba(124, 58, 237, 0.14); color: #a78bfa; }
.ab-select, .ab-input {
  width: 100%;
  box-sizing: border-box;
  padding: 6px 8px;
  border-radius: 7px;
  border: 1px solid rgba(128, 128, 128, 0.3);
  background: rgba(128, 128, 128, 0.08);
  color: inherit;
  font-size: 12.5px;
  outline: none;
}
.ab-select:focus, .ab-input:focus { border-color: #2563eb; }
.ab-label {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
  font-weight: 500;
}
.ab-stream-box {
  max-height: 360px;
  overflow-y: auto;
  padding: 10px;
  border-radius: 8px;
  border: 1px solid rgba(128, 128, 128, 0.22);
  background: rgba(0, 0, 0, 0.16);
  font-size: 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.ab-pre {
  margin: 0;
  white-space: pre-wrap;
  word-break: break-word;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 11.5px;
  line-height: 1.5;
}
.ab-think-block {
  padding: 7px 9px;
  border-left: 3px solid #7c3aed;
  background: rgba(124, 58, 237, 0.09);
  border-radius: 0 6px 6px 0;
}
.ab-step-item {
  display: flex;
  align-items: baseline;
  gap: 6px;
  padding: 3px 6px;
  border-radius: 5px;
  background: rgba(128, 128, 128, 0.09);
  font-size: 11.5px;
}
.ab-tool-card {
  border: 1px solid rgba(37, 99, 235, 0.28);
  border-radius: 10px;
  padding: 9px 11px;
  margin: 4px 0;
  background: rgba(37, 99, 235, 0.05);
}
.ab-tool-card-ok { border-color: rgba(5, 150, 105, 0.34); background: rgba(5, 150, 105, 0.05); }
.ab-tool-card-err { border-color: rgba(220, 38, 38, 0.38); background: rgba(220, 38, 38, 0.06); }
.ab-tool-card-exec { border-color: rgba(217, 119, 6, 0.42); background: rgba(217, 119, 6, 0.06); }
.ab-divider {
  height: 1px;
  background: rgba(128, 128, 128, 0.2);
  margin: 2px 0;
}
.ab-switch {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  user-select: none;
}
`
