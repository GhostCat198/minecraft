import type { LogFilter } from '../../main/types';

const filters: LogFilter[] = ['ALL', 'ERROR', 'WARN', 'joined', 'left', 'Done'];
const lineOptions = [100, 300, 500];

type Props = {
  logs: string;
  filter: LogFilter;
  autoRefresh: boolean;
  busy: boolean;
  lines: number;
  onLinesChange: (lines: number) => void;
  onFilterChange: (filter: LogFilter) => void;
  onAutoRefreshChange: (value: boolean) => void;
  onRefresh: () => void;
};

function filterLogs(logs: string, filter: LogFilter): string {
  if (filter === 'ALL') return logs;
  return logs
    .split(/\r?\n/)
    .filter((line) => line.toLowerCase().includes(filter.toLowerCase()))
    .join('\n') || `Нет строк по фильтру ${filter}`;
}

export default function LogsPanel({ logs, filter, autoRefresh, busy, lines, onLinesChange, onFilterChange, onAutoRefreshChange, onRefresh }: Props) {
  return (
    <section className="card logs-card">
      <div className="card-title-row">
        <div>
          <p className="eyebrow">Логи</p>
          <h2>latest.log → journalctl fallback</h2>
        </div>
        <button disabled={busy} onClick={onRefresh}>Обновить</button>
      </div>

      <div className="toolbar-line">
        {lineOptions.map((item) => (
          <button key={item} className={lines === item ? 'active small' : 'small'} onClick={() => onLinesChange(item)}>{item} строк</button>
        ))}
        {filters.map((item) => (
          <button key={item} className={filter === item ? 'active small' : 'small'} onClick={() => onFilterChange(item)}>{item}</button>
        ))}
        <label className="toggle">
          <input type="checkbox" checked={autoRefresh} onChange={(event) => onAutoRefreshChange(event.target.checked)} />
          auto-refresh 5 сек.
        </label>
      </div>

      <pre className="log-output">{filterLogs(logs || 'Логи ещё не загружены.', filter)}</pre>
    </section>
  );
}
