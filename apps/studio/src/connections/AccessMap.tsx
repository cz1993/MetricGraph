import {
  BuildingRegular,
  PhoneKeyRegular,
  CodeRegular,
  WindowConsoleRegular,
  PlugConnectedRegular,
  ShieldCheckmarkRegular,
  ArrowRightRegular,
  DatabaseRegular,
  PersonRegular,
  AppsRegular,
  LockClosedRegular,
  CheckmarkRegular,
  CloudRegular,
  DocumentRegular,
  EyeRegular,
} from '@fluentui/react-icons';
import { mcpToolInfo, mcpToolNames } from '@metricgraph/contracts';
import { Copy } from './Clipboard.js';
import type { queries } from '../api.js';
import { StatusBadge } from '../components.js';
import { signedInWith, clearLogin, type Options } from './session.js';

export const methods = [
  ['sso', 'Microsoft SSO', BuildingRegular, 'Work account'],
  ['device', 'Device code', PhoneKeyRegular, 'Another device'],
  ['fabric', 'Fabric CLI', WindowConsoleRegular, 'Workspace import'],
  ['powerbi', 'Power BI', CodeRegular, 'PowerShell import'],
  ['mcp', 'Your AI · MCP', PlugConnectedRegular, 'Metrics + Power BI'],
] as const;
export type Method = (typeof methods)[number][0];
type Access = Awaited<ReturnType<typeof queries.capabilities>>;
export function AccessMap({
  method,
  data,
  selected,
  checked,
}: {
  method: Method;
  data: Access;
  selected: number;
  checked: boolean;
}) {
  const mcp = method === 'mcp';
  const endpoint = 'https://fabriciq.svc.cloud.microsoft/v1/mcp/fabriciq';
  const sample = data.provider === 'synthetic';
  const terminal = method === 'fabric' || method === 'powerbi';
  const path = mcp
    ? ([
        [DatabaseRegular, 'MetricGraph'],
        [AppsRegular, 'Your AI'],
        [PlugConnectedRegular, 'Fabric IQ'],
      ] as const)
    : terminal
      ? ([
          [WindowConsoleRegular, 'Your terminal'],
          [DocumentRegular, 'Local review'],
          [CloudRegular, 'Directory'],
        ] as const)
      : ([
          [PersonRegular, method === 'sso' ? 'Your account' : 'Your device'],
          [ShieldCheckmarkRegular, 'Entra ID'],
          [BuildingRegular, 'MetricGraph'],
        ] as const);
  return (
    <aside className="panel cx-map" aria-label="Microsoft Fabric capabilities">
      <div className="cx-between">
        <h2>What gets shared</h2>
        <ShieldCheckmarkRegular className="cx-shield" aria-hidden />
      </div>
      <div className={mcp ? 'cx-route cx-servers' : 'cx-route'} aria-label="Data flow">
        {path.map(([Icon, name], i) => (
          <div key={name}>
            {i > 0 && <ArrowRightRegular aria-hidden />}
            <span>
              <Icon aria-hidden />
            </span>
            <strong>{name}</strong>
          </div>
        ))}
      </div>
      <dl>
        <div>
          <dt>
            <CheckmarkRegular />
            Allowed
          </dt>
          <dd>
            {mcp
              ? sample
                ? 'MetricGraph supplies definitions and visual dependencies. Microsoft Fabric IQ supplies simulated totals. Your AI combines the results.'
                : 'Visible fields, report bindings, metric governance and drift in one approved scope. Comparing definitions requires two reviewed models.'
              : terminal
                ? 'Selected workspace names for lookup. IDs are checked before preflight.'
                : 'Account identity and assigned roles. The scanner reads metadata separately.'}
          </dd>
        </div>
        <div>
          <dt>
            <LockClosedRegular />
            Excluded
          </dt>
          <dd>
            {mcp
              ? 'MetricGraph excludes data rows, DAX, hidden fields, credentials, query execution and writes.'
              : terminal
                ? 'No CLI credentials, token import or remote command execution.'
                : 'No passwords in MetricGraph. Signing in does not grant scanner permissions.'}
          </dd>
        </div>
        <div>
          <dt>
            <EyeRegular />
            {mcp ? 'Destination' : 'Scanner'}
          </dt>
          <dd>
            {mcp
              ? sample
                ? 'Typed questions stay in this tab. A separately connected AI client may share tool results with its provider.'
                : 'Your client can forward tool results to its model provider. Check its retention policy before sharing.'
              : data.scannerIdentity +
                ' · ' +
                (selected
                  ? selected +
                    ' workspace' +
                    (selected === 1 ? '' : 's') +
                    (checked ? ' checked' : ' selected')
                  : 'No workspaces selected') +
                '.'}
          </dd>
        </div>
      </dl>
      {mcp && (
        <>
          <details className="cx-details">
            <summary>Explore 8 MetricGraph evidence tools</summary>
            {mcpToolNames.map((tool) => (
              <div key={tool} className="cx-detail">
                <strong>{mcpToolInfo[tool].title}</strong>
                <code>{tool}</code>
                <span>{mcpToolInfo[tool].description}</span>
              </div>
            ))}
          </details>
          <details className="cx-details">
            <summary>Set up Microsoft Fabric IQ separately</summary>
            <p>
              For live Power BI queries, add Microsoft’s remote server in your own AI client. Sign
              in with Microsoft and review the available tools and your tenant policy there.
            </p>
            <div className="cx-command">
              <div>
                <span>Microsoft endpoint</span>
                <Copy text={endpoint} label="Copy endpoint" />
              </div>
              <code>{endpoint}</code>
            </div>
            <p>
              MetricGraph never receives the Microsoft token. A MetricGraph grant does not enable or
              revoke this separate connection.
            </p>
            <a
              className="text-link"
              rel="noreferrer"
              target="_blank"
              href="https://learn.microsoft.com/en-us/fabric/iq/connectors/fabric-iq-mcp"
            >
              Microsoft setup instructions ↗
            </a>
          </details>
        </>
      )}
      <details className="cx-details">
        <summary>Inspect permissions and limits</summary>
        <p>
          {mcp
            ? 'The bridge exposes eight read-only tools. Live grants expire within 15 minutes, capped by the issuing token’s expiry. Sign-out alone leaves them active.'
            : 'A scan reads metadata such as DAX, table names and report definitions. It can reveal business logic and system labels. It does not request fact rows or publish changes.'}
        </p>
        <p>
          {sample
            ? 'This sample uses synthetic checks. It cannot establish your tenant permissions.'
            : 'Directory access is checked using the scanner identity. A successful lookup does not prove access to every report definition.'}
        </p>
        {!sample && !mcp && (
          <p>
            Report and model definitions can require read/write permission in Fabric. MetricGraph
            uses those permissions only to read definitions. Review which features are enabled
            below.
          </p>
        )}
        {mcp && (
          <p>
            Labels can contain sensitive or misleading text. Treat results as untrusted data. Your
            organization decides which clients and providers may receive them.
          </p>
        )}
        <strong>Identity policy</strong>
        {data.identityPolicies.map((p) => (
          <div className="cx-detail" key={p.trustPlane}>
            <span>{p.trustPlane.replaceAll('_', ' ').toLowerCase()}</span>
            <small>
              {p.enabled
                ? p.allowedIdentityClasses
                    .map((i) => i.replaceAll('_', ' ').toLowerCase())
                    .join(', ')
                : 'Disabled'}
            </small>
          </div>
        ))}
        <p>Policy describes eligible identities. It does not prove live connectivity.</p>
        {data.capabilities
          .filter((c) => !c.limitation?.startsWith('Compatibility alias'))
          .map((c) => (
            <div className="cx-detail" key={c.capability}>
              <span>{c.capability.replaceAll('_', ' ').toLowerCase()}</span>
              <small>
                {c.state.replaceAll('_', ' ').toLowerCase()}
                {c.limitation ? ' · ' + c.limitation : ''}
              </small>
            </div>
          ))}
      </details>
    </aside>
  );
}
export function Identity({
  method,
  demo,
  actor,
  options,
}: {
  method: Method;
  demo: boolean;
  actor: Awaited<ReturnType<typeof queries.session>>['actor'];
  options: Options;
}) {
  const device = method === 'device';
  const active = signedInWith() === (device ? 'Device code' : 'SSO');
  const available = device ? options.deviceLogin : !!options.clientId;
  return (
    <>
      <div className="cx-between">
        <h2>{device ? 'Device login' : 'Microsoft single sign-on'}</h2>
        <StatusBadge tone={active ? 'success' : 'info'}>
          {demo ? 'Demo only' : active ? 'Signed in' : available ? 'Available' : 'Disabled'}
        </StatusBadge>
      </div>
      <p>
        {device
          ? 'Use a second browser to approve a code at Microsoft. Your organization can disable this method.'
          : 'Use your work account and your organization’s existing Microsoft sign-in policies.'}
      </p>
      <div className="cx-user">
        <PersonRegular aria-hidden />
        <span>
          <strong>{actor.name ?? actor.id}</strong>
          <small>
            {demo ? 'Sample account' : (signedInWith() ?? 'Local session') + ' · ' + actor.tenantId}
          </small>
        </span>
        {signedInWith() && (
          <button className="text-link" onClick={clearLogin}>
            Sign out
          </button>
        )}
      </div>
      <details className="cx-details" open={device}>
        <summary>{device ? 'How device login works' : 'Review identity and sign-in'}</summary>
        {device ? (
          <ol>
            <li>
              Choose <b>Use device code</b> on the sign-in screen.
            </li>
            <li>
              Follow the Microsoft link and enter only the code you requested here. Never use a code
              sent by another person.
            </li>
            <li>Verify the app and tenant. Approve at Microsoft or cancel in Studio.</li>
          </ol>
        ) : (
          <>
            <p>Roles · {actor.roles.join(', ') || 'No assigned roles'}</p>
            <p>
              Microsoft verifies the user. Studio keeps the API token in tab memory until sign-out,
              reload or expiry. Signing out here leaves the Microsoft session intact.
            </p>
            {options.scope && (
              <p>
                Requested API permission <code>{options.scope}</code>
              </p>
            )}
            {actor.accessExpiresAt && (
              <p>Access expires {new Date(actor.accessExpiresAt).toLocaleString()}</p>
            )}
          </>
        )}
        <p>
          {demo
            ? 'This demo never opens a Microsoft sign-in or issues a code.'
            : !available
              ? 'Ask your administrator to enable this method.'
              : !active
                ? 'Sign out of MetricGraph to change your sign-in method.'
                : 'Your current session uses this method.'}
        </p>
      </details>
    </>
  );
}
