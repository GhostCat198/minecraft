import type { ConnectionConfig, ConnectionDiagnostics } from '../../main/types';

type Props = {
  config: ConnectionConfig;
  password: string;
  connected: boolean;
  busy: boolean;
  diagnostics: ConnectionDiagnostics | null;
  onConfigChange: (config: ConnectionConfig) => void;
  onPasswordChange: (value: string) => void;
  onConnect: () => void;
  onDisconnect: () => void;
  onDiagnose: () => void;
};

export default function ConnectionSettings({ config, password, connected, busy, diagnostics, onConfigChange, onPasswordChange, onConnect, onDisconnect, onDiagnose }: Props) {
  return (
    <div className="page-stack">
      <section className="card connection-card">
        <div className="card-title-row">
          <div>
            <p className="eyebrow">Подключение</p>
            <h2>Ubuntu SSH</h2>
          </div>
          <span className={`pill ${connected ? 'ok' : 'muted'}`}>{connected ? 'подключено' : 'не подключено'}</span>
        </div>

        <div className="form-grid">
          <label>
            <span>Host</span>
            <input value={config.host} onChange={(event) => onConfigChange({ ...config, host: event.target.value })} />
          </label>
          <label>
            <span>SSH port</span>
            <input type="number" value={config.port} onChange={(event) => onConfigChange({ ...config, port: Number(event.target.value) })} />
          </label>
          <label>
            <span>Username</span>
            <input value={config.username} onChange={(event) => onConfigChange({ ...config, username: event.target.value })} />
          </label>
          <label>
            <span>SSH password</span>
            <input type="password" value={password} placeholder="Не сохраняется" onChange={(event) => onPasswordChange(event.target.value)} />
          </label>
          <label>
            <span>Minecraft path</span>
            <input value={config.minecraftPath} onChange={(event) => onConfigChange({ ...config, minecraftPath: event.target.value })} />
          </label>
          <label>
            <span>Service name</span>
            <input value={config.serviceName} onChange={(event) => onConfigChange({ ...config, serviceName: event.target.value })} />
          </label>
        </div>

        <div className="inline-actions">
          <button className="primary" disabled={busy || connected || !password} onClick={onConnect}>Проверить подключение</button>
          <button disabled={busy || !connected} onClick={onDiagnose}>Диагностика</button>
          <button disabled={busy || !connected} onClick={onDisconnect}>Отключиться</button>
        </div>

        <div className="notice">
          Пароль хранится только в памяти текущего запуска. В локальный config сохраняются только host, port, username, путь и имя сервиса.
        </div>
      </section>

      <section className="card">
        <div className="card-title-row">
          <div>
            <p className="eyebrow">LAN Acceptance QA</p>
            <h2>Диагностика подключения</h2>
          </div>
          <span className="hint">{diagnostics?.checkedAt ?? 'ещё не запускалась'}</span>
        </div>
        {!diagnostics && <p className="hint">После подключения нажмите “Диагностика”. Проверяются hostname, user, папка сервера, systemd service, server.properties, latest.log и helper.</p>}
        {diagnostics && (
          <div className="diagnostic-grid">
            {diagnostics.items.map((item) => (
              <div className={item.ok ? 'diagnostic-row ok' : 'diagnostic-row bad'} key={`${item.label}-${item.value}`}>
                <strong>{item.label}</strong>
                <span>{item.ok ? 'OK' : 'Проблема'}</span>
                <code>{item.value}</code>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
