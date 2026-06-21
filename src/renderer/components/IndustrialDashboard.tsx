import type { MinecraftStatus, PlayerListResult, RconOverview, VersionManagerOverview } from '../../main/types';

type Props = {
  connected: boolean;
  busy: boolean;
  status: MinecraftStatus | null;
  logs: string;
  versionOverview: VersionManagerOverview | null;
  rconOverview: RconOverview | null;
  players: PlayerListResult | null;
  onStart: () => void;
  onStop: () => void;
  onRestart: () => void;
  onRefresh: () => void;
  onBackup: () => void;
  onWhitelist: () => void;
  onRcon: () => void;
  onLogs: () => void;
};

function runtimeLabel(status: MinecraftStatus | null): string {
  if (!status) return 'UNKNOWN';
  if (status.runtimeState === 'online') return 'ONLINE';
  if (status.runtimeState === 'starting') return 'STARTING';
  if (status.runtimeState === 'failed') return 'FAILED';
  if (status.runtimeState === 'offline') return 'OFFLINE';
  return 'UNKNOWN';
}

function runtimeClass(status: MinecraftStatus | null): string {
  if (!status) return 'muted';
  if (status.runtimeState === 'online') return 'ok';
  if (status.runtimeState === 'starting') return 'warn';
  if (status.runtimeState === 'failed') return 'danger';
  return 'danger';
}

function shortLog(logs: string, limit = 38): string {
  const source = logs.trim();
  if (!source) return 'Логи ещё не загружены. Подключитесь к SSH и обновите статус сервера.';
  return source.split(/\r?\n/).slice(-limit).join('\n');
}

function inferOs(status: MinecraftStatus | null): string {
  if (!status?.statusFull) return 'Ubuntu Server';
  if (/ubuntu/i.test(status.statusFull)) return 'Ubuntu Server';
  return 'Linux / systemd';
}

export default function IndustrialDashboard({
  connected,
  busy,
  status,
  logs,
  versionOverview,
  rconOverview,
  players,
  onStart,
  onStop,
  onRestart,
  onRefresh,
  onBackup,
  onWhitelist,
  onRcon,
  onLogs
}: Props) {
  const current = versionOverview?.current;
  const effectivePlayers = players ?? rconOverview?.players ?? null;
  const onlinePlayers = effectivePlayers?.online ?? 0;
  const maxPlayers = effectivePlayers?.max ?? Number.NaN;
  const core = current?.core ?? 'vanilla';
  const version = status?.version || current?.minecraftVersion || '26.1.2';
  const java = current?.javaVersion || 'Не определено';
  const rconReady = rconOverview?.preflight.status === 'connected';
  const portOk = status?.listenState === 'listening';
  const memoryHint = status?.statusFull.match(/Memory:\s*([^\n]+)/i)?.[1] ?? 'Xmx из systemd';

  return (
    <div className="dashboard-industrial">
      <section className="hero-panel minecraft-hero-panel">
        <div className="hero-copy">
          <div className="hero-kicker">LOCAL SERVER CONTROL NODE</div>
          <h2>Minecraft Server</h2>
          <p className="hero-subtitle">Индустриальная панель управления локальным миром через SSH/RCON. Все опасные действия остаются только через подтверждение.</p>
          <div className="hero-status-row">
            <span className={`status-orb ${runtimeClass(status)}`} />
            <span className={`pill ${runtimeClass(status)}`}>{runtimeLabel(status)}</span>
            <span className={portOk ? 'pill ok' : 'pill warn'}>25565 {portOk ? 'LISTENING' : 'NO PORT'}</span>
            <span className={connected ? 'pill ok' : 'pill muted'}>{connected ? 'SSH LINKED' : 'SSH OFFLINE'}</span>
          </div>
        </div>
        <div className="server-illustration" aria-hidden="true">
          <div className="voxel-cube cube-top" />
          <div className="voxel-cube cube-mid" />
          <div className="voxel-cube cube-small" />
          <div className="lava-core" />
          <div className="server-plinth">MC</div>
        </div>
      </section>

      <section className="industrial-grid dashboard-metrics">
        <div className="metal-stat primary-stat"><span>Uptime</span><strong>{status?.uptime || '—'}</strong></div>
        <div className="metal-stat"><span>Players</span><strong>{Number.isNaN(maxPlayers) ? `${onlinePlayers}` : `${onlinePlayers}/${maxPlayers}`}</strong></div>
        <div className="metal-stat"><span>TPS</span><strong title="RCON TPS не включён в v0.4">—</strong><em>not exposed</em></div>
        <div className="metal-stat"><span>Version</span><strong>{version}</strong></div>
        <div className="metal-stat"><span>Core</span><strong>{core}</strong></div>
        <div className="metal-stat"><span>Java</span><strong>{java}</strong></div>
        <div className="metal-stat"><span>OS</span><strong>{inferOs(status)}</strong></div>
        <div className="metal-stat"><span>Memory</span><strong>{memoryHint}</strong></div>
      </section>

      {(status?.warning || status?.versionWarning || current?.warnings?.[0]) && (
        <section className="forge-alert warning">
          <strong>Предупреждение</strong>
          <span>{status?.warning || status?.versionWarning || current?.warnings?.[0]}</span>
        </section>
      )}

      <section className="dashboard-layout-grid">
        <div className="panel-stack">
          <section className="card industrial-panel action-panel">
            <div className="card-title-row">
              <div>
                <p className="eyebrow">POWER CONTROLS</p>
                <h2>Быстрые действия</h2>
              </div>
              {busy && <span className="pill warn">BUSY</span>}
            </div>
            <div className="hero-actions-grid">
              <button className="primary blocky-button" disabled={!connected || busy} onClick={onStart}>Start</button>
              <button className="danger blocky-button" disabled={!connected || busy} onClick={onStop}>Stop</button>
              <button className="warning blocky-button" disabled={!connected || busy} onClick={onRestart}>Restart</button>
              <button className="blocky-button" disabled={!connected || busy} onClick={onBackup}>Backup</button>
              <button className="blocky-button" disabled={!connected || busy || !rconReady} onClick={onWhitelist}>Whitelist</button>
              <button className="blocky-button" disabled title="Autostart управляется systemd; отдельный переключатель будет после QA." >Autostart</button>
            </div>
            <p className="hint">Stop/Restart, whitelist off/remove, OP/Ban и profile switch остаются через confirm. Кнопки без доступного состояния честно disabled.</p>
          </section>

          <section className="card industrial-panel info-panel">
            <div className="card-title-row">
              <div>
                <p className="eyebrow">SERVER INFO</p>
                <h2>Информация о сервере</h2>
              </div>
              <button className="small" disabled={!connected || busy} onClick={onRefresh}>Обновить</button>
            </div>
            <div className="info-lines">
              <div><span>Адрес</span><code>{status?.address ?? '192.168.0.116:25565'}</code></div>
              <div><span>Service</span><code>{status?.serviceName ?? 'minecraft.service'}</code></div>
              <div><span>ActiveState</span><code>{status?.activeState || 'unknown'} / {status?.subState || 'unknown'}</code></div>
              <div><span>MainPID</span><code>{status?.mainPid || '0'}</code></div>
              <div><span>Profile mode</span><code>{current?.mode ?? 'legacy/unknown'}</code></div>
              <div><span>RCON</span><code>{rconOverview?.preflight.status ?? 'not checked'}</code></div>
            </div>
          </section>
        </div>

        <div className="panel-stack">
          <section className="card industrial-panel players-panel">
            <div className="card-title-row">
              <div>
                <p className="eyebrow">PLAYERS</p>
                <h2>Игроки онлайн</h2>
              </div>
              <button className="small" disabled={!connected || busy} onClick={onRcon}>RCON</button>
            </div>
            <div className="players-count-ring"><strong>{onlinePlayers}</strong><span>{Number.isNaN(maxPlayers) ? 'online' : `из ${maxPlayers}`}</span></div>
            {effectivePlayers?.players?.length ? (
              <div className="player-chip-list">{effectivePlayers.players.map((player) => <span key={player}>{player}</span>)}</div>
            ) : (
              <p className="hint">Игроков онлайн нет или RCON ещё не подключён.</p>
            )}
          </section>

          <section className="card industrial-panel backup-panel-mini">
            <div className="card-title-row">
              <div>
                <p className="eyebrow">BACKUP</p>
                <h2>Сохранность мира</h2>
              </div>
              <span className="pill ok">WORLD SAFE</span>
            </div>
            <p>Quick backup архивирует миры и основные конфиги. Full backup исключает папку backups, чтобы архив не рос сам в себя.</p>
            <button disabled={!connected || busy} onClick={onBackup}>Создать backup</button>
          </section>

          <section className="card industrial-panel rcon-panel-mini">
            <div className="card-title-row">
              <div>
                <p className="eyebrow">RCON ACTIONS</p>
                <h2>Операции игроков</h2>
              </div>
              <span className={rconReady ? 'pill ok' : 'pill warn'}>{rconReady ? 'READY' : 'CHECK'}</span>
            </div>
            <p>Allowlist-команды: list, say, save-all, whitelist, op/deop, kick/ban/pardon. Raw console отсутствует.</p>
            <button disabled={!connected || busy} onClick={onRcon}>Открыть RCON</button>
          </section>
        </div>

        <section className="card industrial-panel console-panel-large">
          <div className="card-title-row">
            <div>
              <p className="eyebrow">SERVER CONSOLE</p>
              <h2>Последние логи</h2>
            </div>
            <button className="small" disabled={!connected || busy} onClick={onLogs}>Открыть логи</button>
          </div>
          <pre className="log-output industrial-log">{shortLog(logs || status?.recentLogs || '')}</pre>
        </section>
      </section>
    </div>
  );
}
