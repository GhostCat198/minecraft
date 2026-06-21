import { useMemo, useState } from 'react';
import type { PlayerListResult, RconActionHistoryEntry, RconCommandResult, RconEnableResult, RconOverview, RconPlayerFiles } from '../../main/types';

type Props = {
  overview: RconOverview | null;
  players: PlayerListResult | null;
  files: RconPlayerFiles | null;
  commandResult: RconCommandResult | null;
  enableResult: RconEnableResult | null;
  history: RconActionHistoryEntry[];
  busy: boolean;
  onRefresh: () => void;
  onEnable: () => void;
  onRestart: () => void;
  onListPlayers: () => void;
  onSay: (message: string) => void;
  onSaveAll: () => void;
  onWhitelist: (action: 'on' | 'off' | 'list' | 'reload' | 'add' | 'remove', player?: string) => void;
  onPlayerAction: (action: 'op' | 'deop' | 'kick' | 'ban' | 'pardon', player: string, reason?: string) => void;
};

type Tab = 'diagnostics' | 'players' | 'chat' | 'whitelist' | 'operators' | 'moderation' | 'history';

const tabs: Array<{ id: Tab; label: string }> = [
  { id: 'diagnostics', label: 'Диагностика RCON' },
  { id: 'players', label: 'Онлайн игроки' },
  { id: 'chat', label: 'Чат / Save' },
  { id: 'whitelist', label: 'Whitelist' },
  { id: 'operators', label: 'Операторы' },
  { id: 'moderation', label: 'Модерация' },
  { id: 'history', label: 'История' }
];

function SafeJsonList({ title, raw }: { title: string; raw: string }) {
  const parsed = useMemo(() => {
    try {
      const value = JSON.parse(raw || '[]') as Array<Record<string, unknown>>;
      return Array.isArray(value) ? value : [];
    } catch {
      return [];
    }
  }, [raw]);
  return (
    <div className="mini-panel">
      <h3>{title}</h3>
      {parsed.length === 0 ? <p className="hint">Записей нет или файл отсутствует.</p> : (
        <ul className="compact-list">
          {parsed.map((item, index) => <li key={index}><code>{String(item.name ?? item.uuid ?? JSON.stringify(item))}</code></li>)}
        </ul>
      )}
    </div>
  );
}

export default function RconPlayersPanel({ overview, players, files, commandResult, enableResult, history, busy, onRefresh, onEnable, onRestart, onListPlayers, onSay, onSaveAll, onWhitelist, onPlayerAction }: Props) {
  const [tab, setTab] = useState<Tab>('diagnostics');
  const [message, setMessage] = useState('');
  const [player, setPlayer] = useState('');
  const [reason, setReason] = useState('');
  const preflight = overview?.preflight;
  const effectivePlayers = players ?? overview?.players ?? null;
  const effectiveFiles = files ?? overview?.files ?? null;
  const connected = preflight?.status === 'connected';

  const actionDisabled = busy || !connected;

  function submitSay() {
    onSay(message);
    setMessage('');
  }

  function playerAction(action: 'op' | 'deop' | 'kick' | 'ban' | 'pardon') {
    onPlayerAction(action, player, reason);
  }

  return (
    <div className="page-stack">
      <section className="card">
        <div className="card-title-row">
          <div>
            <p className="eyebrow">RCON и игроки</p>
            <h2>Safe Player Operations</h2>
          </div>
          <div className="inline-actions">
            <span className={`pill ${connected ? 'ok' : preflight?.status === 'disabled' ? 'warn' : 'muted'}`}>{preflight?.status ?? 'не проверено'}</span>
            <button disabled={busy} onClick={onRefresh}>Обновить</button>
          </div>
        </div>
        <div className="notice warn">Raw RCON console отсутствует. Доступны только allowlist-команды: list, say, save-all, whitelist, op/deop, kick/ban/pardon.</div>
        <div className="tabs">
          {tabs.map((item) => <button key={item.id} className={tab === item.id ? 'active' : ''} onClick={() => setTab(item.id)}>{item.label}</button>)}
        </div>
      </section>

      {tab === 'diagnostics' && (
        <section className="card">
          <div className="card-title-row">
            <div><p className="eyebrow">Preflight</p><h2>Диагностика RCON</h2></div>
            <div className="inline-actions">
              <button className="primary" disabled={busy || preflight?.enableRcon === true} onClick={onEnable}>Включить RCON</button>
              <button className="warning" disabled={busy} onClick={onRestart}>Restart Minecraft</button>
            </div>
          </div>
          {!preflight ? <p className="hint">Нажмите “Обновить”, чтобы проверить server.properties, порт 25575 и RCON auth.</p> : (
            <div className="stats-grid">
              <div><span>Service active</span><strong>{preflight.serviceActive ? 'yes' : 'no'}</strong></div>
              <div><span>server.properties</span><strong>{preflight.serverPropertiesFound ? 'found' : 'missing'}</strong></div>
              <div><span>enable-rcon</span><strong>{preflight.enableRcon ? 'true' : 'false'}</strong></div>
              <div><span>rcon.port</span><strong>{preflight.port}</strong></div>
              <div><span>password</span><strong>{preflight.passwordSet ? 'set' : 'empty'}</strong></div>
              <div><span>local port</span><strong>{preflight.localPortListening ? 'listening' : 'not listening'}</strong></div>
              <div><span>auth</span><strong>{preflight.authOk ? 'ok' : 'failed/not tested'}</strong></div>
            </div>
          )}
          {preflight?.warning && <div className="notice warn">{preflight.warning}</div>}
          {enableResult && <div className="notice safe">RCON включён. Backup: <code>{enableResult.backupPath}</code>. Пароль: <code>{enableResult.passwordMasked}</code>. Требуется restart.</div>}
          {preflight?.raw && <pre className="details-output">{preflight.raw}</pre>}
        </section>
      )}

      {tab === 'players' && (
        <section className="card">
          <div className="card-title-row"><div><p className="eyebrow">Players</p><h2>Онлайн игроки</h2></div><button disabled={actionDisabled} onClick={onListPlayers}>Обновить list</button></div>
          {!effectivePlayers ? <p className="hint">RCON list ещё не выполнен.</p> : (
            <>
              <div className="stats-grid"><div><span>Online</span><strong>{effectivePlayers.online}</strong></div><div><span>Max</span><strong>{effectivePlayers.max || 'unknown'}</strong></div><div><span>Checked</span><strong>{effectivePlayers.checkedAt}</strong></div></div>
              {effectivePlayers.players.length === 0 ? <p className="hint">Сейчас игроков онлайн нет или output не содержит список.</p> : <ul className="compact-list">{effectivePlayers.players.map((name) => <li key={name}><code>{name}</code></li>)}</ul>}
              <pre className="details-output">{effectivePlayers.raw}</pre>
            </>
          )}
        </section>
      )}

      {tab === 'chat' && (
        <section className="card">
          <div className="form-grid">
            <label><span>Сообщение в чат, максимум 200 символов</span><input value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Например: Сервер будет перезапущен через 5 минут" /></label>
          </div>
          <div className="inline-actions"><button className="primary" disabled={actionDisabled || !message.trim()} onClick={submitSay}>Отправить say</button><button disabled={actionDisabled} onClick={onSaveAll}>Сохранить мир / save-all</button></div>
          <div className="notice">save-all сохраняет chunks, но не заменяет архивный backup мира.</div>
        </section>
      )}

      {tab === 'whitelist' && (
        <section className="card">
          <div className="form-grid"><label><span>Игрок [A-Za-z0-9_], 3–16</span><input value={player} onChange={(e) => setPlayer(e.target.value)} placeholder="PlayerName" /></label></div>
          <div className="inline-actions"><button disabled={actionDisabled} onClick={() => onWhitelist('list')}>whitelist list</button><button disabled={actionDisabled} onClick={() => onWhitelist('reload')}>reload</button><button disabled={actionDisabled} onClick={() => onWhitelist('on')}>Включить</button><button className="warning" disabled={actionDisabled} onClick={() => onWhitelist('off')}>Выключить</button><button className="primary" disabled={actionDisabled || !player.trim()} onClick={() => onWhitelist('add', player)}>Добавить</button><button className="danger" disabled={actionDisabled || !player.trim()} onClick={() => onWhitelist('remove', player)}>Удалить</button></div>
          {effectiveFiles && <SafeJsonList title="whitelist.json" raw={effectiveFiles.whitelistJson} />}
        </section>
      )}

      {tab === 'operators' && (
        <section className="card">
          <div className="notice warn">OP даёт административные права в игре. Действие всегда подтверждается.</div>
          <div className="form-grid"><label><span>Игрок</span><input value={player} onChange={(e) => setPlayer(e.target.value)} placeholder="PlayerName" /></label></div>
          <div className="inline-actions"><button className="warning" disabled={actionDisabled || !player.trim()} onClick={() => playerAction('op')}>OP</button><button className="danger" disabled={actionDisabled || !player.trim()} onClick={() => playerAction('deop')}>DEOP</button></div>
          {effectiveFiles && <SafeJsonList title="ops.json" raw={effectiveFiles.opsJson} />}
        </section>
      )}

      {tab === 'moderation' && (
        <section className="card">
          <div className="form-grid"><label><span>Игрок</span><input value={player} onChange={(e) => setPlayer(e.target.value)} placeholder="PlayerName" /></label><label><span>Причина, максимум 120 символов</span><input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="optional" /></label></div>
          <div className="inline-actions"><button className="warning" disabled={actionDisabled || !player.trim()} onClick={() => playerAction('kick')}>Kick</button><button className="danger" disabled={actionDisabled || !player.trim()} onClick={() => playerAction('ban')}>Ban</button><button disabled={actionDisabled || !player.trim()} onClick={() => playerAction('pardon')}>Pardon</button><button disabled>ban-ip отключён в v0.4</button></div>
          {effectiveFiles && <div className="two-column"><SafeJsonList title="banned-players.json" raw={effectiveFiles.bannedPlayersJson} /><SafeJsonList title="banned-ips.json read-only" raw={effectiveFiles.bannedIpsJson} /></div>}
        </section>
      )}

      {tab === 'history' && (
        <section className="card">
          <div className="card-title-row"><div><p className="eyebrow">Audit</p><h2>История действий</h2></div></div>
          {history.length === 0 ? <p className="hint">История пока пустая.</p> : <div className="table-wrap"><table><thead><tr><th>Время</th><th>Действие</th><th>Target</th><th>Result</th><th>Preview</th><th>Ответ</th></tr></thead><tbody>{history.map((item) => <tr key={item.id}><td>{item.timestamp}</td><td>{item.actionType}</td><td>{item.target || '-'}</td><td><span className={`pill ${item.result === 'success' ? 'ok' : 'danger'}`}>{item.result}</span></td><td><code>{item.commandPreview}</code></td><td>{item.message}</td></tr>)}</tbody></table></div>}
        </section>
      )}

      {commandResult && <section className="card"><p className="eyebrow">Последний RCON result</p><h2>{commandResult.preview}</h2><pre className="details-output">{commandResult.output || 'Команда выполнена без текстового ответа.'}</pre></section>}
    </div>
  );
}
