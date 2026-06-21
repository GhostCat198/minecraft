type Props = {
  connected: boolean;
  busy: boolean;
  onStart: () => void;
  onStop: () => void;
  onRestart: () => void;
  onRefresh: () => void;
  onBackup: () => void;
};

export default function ControlButtons({ connected, busy, onStart, onStop, onRestart, onRefresh, onBackup }: Props) {
  return (
    <section className="card">
      <div className="card-title-row">
        <div>
          <p className="eyebrow">Управление</p>
          <h2>Действия сервера</h2>
        </div>
        {busy && <span className="pill warn">выполняется</span>}
      </div>
      <div className="button-grid">
        <button className="primary" disabled={!connected || busy} onClick={onStart}>Запустить</button>
        <button className="danger" disabled={!connected || busy} onClick={onStop}>Остановить</button>
        <button className="warning" disabled={!connected || busy} onClick={onRestart}>Перезапустить</button>
        <button disabled={!connected || busy} onClick={onRefresh}>Обновить статус</button>
        <button disabled={!connected || busy} onClick={onBackup}>Quick backup</button>
      </div>
      {!connected && <p className="hint">Сначала подключитесь к Ubuntu по SSH.</p>}
      <div className="notice warn">Stop/Restart всегда требуют подтверждение. На время выполнения кнопки блокируются, чтобы команда не ушла несколько раз подряд.</div>
    </section>
  );
}
