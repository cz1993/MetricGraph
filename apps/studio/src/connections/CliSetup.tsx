import { useState } from 'react';
import { ArrowExportRegular, DocumentArrowUpRegular } from '@fluentui/react-icons';
import { cli, parseManifest, sampleOutput, type Workspace, type CliMethod } from './manifest.js';
import { Copy } from './Clipboard.js';

export function CliSetup({
  method,
  demo,
  onResolve,
  onChange,
  busy,
}: {
  method: CliMethod;
  demo: boolean;
  onResolve: (rows: Workspace[]) => void;
  onChange: () => void;
  busy: boolean;
}) {
  const [text, setText] = useState('');
  const [rows, setRows] = useState<Workspace[]>([]);
  const [picked, pick] = useState(new Set<string>());
  const [error, setError] = useState('');
  const choice = cli[method];
  function edit(value: string) {
    onChange();
    setText(value);
    setRows([]);
    pick(new Set());
    setError('');
  }
  function review(value: string) {
    edit(value);
    try {
      const parsed = parseManifest(value, method);
      setRows(parsed);
      setText('');
    } catch (e) {
      setText('');
      setError((e as Error).message);
    }
  }
  return (
    <>
      <h2>Import from {choice.title}</h2>
      <p>
        {demo
          ? 'Try the local example without running any commands. Only sample workspaces can match.'
          : 'Run these commands on your device in the intended tenant. Sign-in stays in your terminal.'}
      </p>
      <div className="cx-command">
        <div>
          <span>{method === 'fabric' ? 'Fabric CLI' : 'PowerShell 7'}</span>
          <Copy label="Copy commands" text={choice.commands.join('\n')} />
        </div>
        <pre>{choice.commands.join('\n')}</pre>
      </div>
      <p className="cx-note">
        Use just the JSON from the second command. Never include a token or login output.{' '}
        <a href={choice.doc} target="_blank" rel="noreferrer">
          Microsoft guide <ArrowExportRegular />
        </a>
      </p>
      {!rows.length ? (
        <>
          <label className="field">
            Workspace JSON
            <textarea
              autoComplete="off"
              spellCheck={false}
              rows={3}
              value={text}
              onChange={(e) => edit(e.currentTarget.value)}
              placeholder={
                method === 'fabric' ? 'Paste id and displayName here' : 'Paste Id and Name here'
              }
            />
          </label>
          <div className="cx-actions">
            <button
              className="button-link primary"
              disabled={!text.trim()}
              onClick={() => review(text)}
            >
              Review JSON locally
            </button>
            <label className="button-link cx-file">
              <DocumentArrowUpRegular />
              Choose JSON
              <input
                type="file"
                accept=".json,application/json"
                aria-label="Choose JSON file"
                onChange={(evt) => {
                  const file = evt.target.files?.[0];
                  evt.target.value = '';
                  if (!file) return;
                  if (file.size > 512000) {
                    edit('');
                    setError('Choose a JSON export up to 500 KB.');
                    return;
                  }
                  void file.text().then(review, () => {
                    edit('');
                    setError('The selected file could not be read.');
                  });
                }}
              />
            </label>
            {demo && (
              <button className="text-link" onClick={() => review(sampleOutput(method))}>
                Use sample JSON
              </button>
            )}
          </div>
          {error && <p role="alert">{error}</p>}
        </>
      ) : (
        <>
          <div className="cx-between">
            <strong>
              Review locally · {picked.size} of {rows.length} selected
            </strong>
            <button className="text-link" disabled={busy} onClick={() => edit('')}>
              Clear import
            </button>
          </div>
          <div className="cx-import">
            {rows.map((row) => (
              <label key={row.id}>
                <input
                  type="checkbox"
                  checked={picked.has(row.id)}
                  disabled={busy}
                  onChange={() => {
                    onChange();
                    const next = new Set(picked);
                    if (next.has(row.id)) next.delete(row.id);
                    else next.add(row.id);
                    pick(next);
                  }}
                />
                <span>
                  {row.name}
                  <code>{row.id}</code>
                </span>
              </label>
            ))}
          </div>
          <p className="cx-note">
            Only selected names are sent for the directory check. Each returned ID must match before
            preflight.
          </p>
          <button
            className="button-link primary"
            disabled={!picked.size || busy}
            onClick={() => onResolve(rows.filter((r) => picked.has(r.id)))}
          >
            {busy ? 'Checking…' : 'Check selected workspaces'}
          </button>
        </>
      )}
    </>
  );
}
