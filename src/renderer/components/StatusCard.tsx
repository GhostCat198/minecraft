import type { MinecraftStatus } from '../../main/types';

type Props = {
  status: MinecraftStatus | null;
  loading: boolean;
};

function stateLabel(status: MinecraftStatus | null): string {
  if (!status) return 'UNKNOWN';
  switch (status.runtimeState) {
    case 'online': return 'ONLINE';
    case 'offline': return 'OFFLINE';
    case 'starting': return 'STARTING';
    case 'failed': return 'FAILED';
    default: return 'UNKNOWN';
  }
}

function stateClass(status: MinecraftStatus | null): string {
  if (!status) return 'muted';
  if (status.runtimeState === 'online') return 'ok';
  if (status.runtimeState === 'starting') return 'warn';
  return 'danger';
}

export default function StatusCard({ status, loading }: Props) {
  const portOk = status?.listenState === 'listening';

  return (
    <section className="card status-card">
      <div className="card-title-row">
        <div>
          <p className="eyebrow">Обзор</p>
          <h2>Minecraft Server</h2>
        </div>
        <span className={`pill ${stateClass(status)}`}>{loading ? 'Проверка...' : stateLabel(status)}</span>
      </div>

      {(status?.warning || status?.versionWarning) && (
        <div className="notice warn">{status.warning || status.versionWarning}</div>
      )}

      <div className="status-grid">
        <div>
          <span>Адрес</span>
          <strong>{status?.address ?? '192.168.0.116:25565'}</strong>
        </div>
        <div>
          <span>Сервис</span>
          <strong>{status?.serviceName ?? 'minecraft.service'}</strong>
        </div>
        <div>
          <span>ActiveState</span>
          <strong>{status?.activeState || 'unknown'}</strong>
        </div>
        <div>
          <span>SubState</span>
          <strong>{status?.subState || 'unknown'}</strong>
        </div>
        <div>
          <span>MainPID</span>
          <strong>{status?.mainPid || '0'}</strong>
        </div>
        <div>
          <span>NRestarts</span>
          <strong>{status?.nRestarts || '0'}</strong>
        </div>
        <div>
          <span>Enabled</span>
          <strong>{status?.serviceEnabled || 'unknown'}</strong>
        </div>
        <div>
          <span>Порт 25565</span>
          <strong className={portOk ? 'text-ok' : 'text-warn'}>{portOk ? 'слушается' : 'не слушается'}</strong>
        </div>
        <div>
          <span>Версия</span>
          <strong>{status?.version || 'Не удалось определить'}</strong>
        </div>
        <div>
          <span>Ожидаемая версия</span>
          <strong>{status?.expectedVersion || '26.1.2'}</strong>
        </div>
        <div className="wide">
          <span>Uptime / Active since</span>
          <strong>{status?.uptime || 'неизвестно'}</strong>
        </div>
        {status?.lastError && (
          <div className="wide">
            <span>Последняя ошибка journalctl</span>
            <pre className="inline-pre">{status.lastError}</pre>
          </div>
        )}
      </div>
    </section>
  );
}
