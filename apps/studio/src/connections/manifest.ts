import type { ResolvedWorkspace } from '@metricgraph/contracts';

export type CliMethod = 'fabric' | 'powerbi';
export type Workspace = { id: string; name: string };

export const cli = {
  fabric: {
    title: 'Fabric CLI',
    commands: ['fab auth login', 'fab api workspaces -q "value[].{id:id,displayName:displayName}"'],
    doc: 'https://microsoft.github.io/fabric-cli/commands/api/',
  },
  powerbi: {
    title: 'Power BI PowerShell',
    commands: [
      'Connect-PowerBIServiceAccount',
      'Get-PowerBIWorkspace -All | Select-Object Id, Name | ConvertTo-Json -AsArray',
    ],
    doc: 'https://learn.microsoft.com/en-us/powershell/module/microsoftpowerbimgmt.workspaces/get-powerbiworkspace',
  },
};
const example = [
  { id: '6e335e92-a2a2-4b5a-970a-bd6a89fbb765', name: 'Corporate Finance' },
  { id: '3546052c-ae64-4526-b1a8-52af7761426f', name: 'Sales Analytics' },
];
export function sampleOutput(method: CliMethod) {
  return JSON.stringify(
    example.map(({ id, name }) =>
      method === 'powerbi' ? { Id: id, Name: name } : { id, displayName: name },
    ),
    null,
    2,
  );
}
export const looksSensitive = (s: string) =>
  /(?:\bbearer\s+|\b(?:access[_-]?token|refresh[_-]?token|client[_-]?secret|password|api[_-]?key)\s*["']?\s*[:=]|eyJ[\w-]{12,}\.[\w-]+\.)/i.test(
    s,
  );
export function parseManifest(text: string, mode: CliMethod): Workspace[] {
  if (text.length > 512000) throw new Error('Choose a smaller export, up to 500 KB.');
  if (looksSensitive(text))
    throw new Error(
      'Possible credential detected. Discard this text and export only workspace IDs and names.',
    );
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('Paste the JSON returned by the workspace command.');
  }
  const rows = Array.isArray(data) ? data : [data];
  if (!rows.length || rows.length > 1000) throw new Error('Import between 1 and 1,000 workspaces.');
  const seen = new Set<string>();
  return rows.map((row: unknown, index) => {
    const idField = mode === 'fabric' ? 'id' : 'Id';
    const nameField = mode === 'fabric' ? 'displayName' : 'Name';
    const fail = () =>
      new Error(
        'Row ' +
          (index + 1) +
          ' must contain only ' +
          idField +
          ' (a workspace UUID) and ' +
          nameField +
          '. Use the command above.',
      );
    if (!row || typeof row !== 'object' || Object.keys(row).length !== 2) throw fail();
    const raw = row as Record<string, unknown>;
    const id = raw[idField],
      name = raw[nameField];
    if (
      typeof id !== 'string' ||
      !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id) ||
      typeof name !== 'string' ||
      !name.trim() ||
      name.length > 256 ||
      /[\p{Cc}\p{Cf}]/u.test(name)
    )
      throw fail();
    if (seen.has(id.toLowerCase())) throw new Error('Remove duplicate IDs before continuing.');
    seen.add(id.toLowerCase());
    return { id: id.toLowerCase(), name: name.trim() };
  });
}
export function matchManifest(
  requested: Workspace[],
  rows: ResolvedWorkspace[],
): ResolvedWorkspace[] {
  return requested.map(({ name, id }) => {
    const found = rows.find((r) => r.inputName.toLowerCase() === name.toLowerCase());
    const match = found?.candidates.find(
      (c) =>
        c.workspaceId.toLowerCase() === id && c.displayName.toLowerCase() === name.toLowerCase(),
    );
    return {
      inputName: name,
      displayName: match?.displayName ?? name,
      workspaceId: match?.workspaceId ?? null,
      candidates: match ? [match] : [],
      status: match ? 'MATCHED' : 'INACCESSIBLE',
      message: match
        ? null
        : 'ID and name did not match this directory. Check the tenant or export again.',
    };
  });
}
