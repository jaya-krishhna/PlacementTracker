import { Link } from 'react-router';
import { api } from '../api.js';
import {
  Empty, ErrorBox, Loading, PageHeader, STATUSES, StatusBadge, fmtDeadline, label, relativeDay, useAsync,
} from '../ui.jsx';

export default function Dashboard() {
  const { data, error, loading, reload } = useAsync(() => api.dashboard());

  return (
    <>
      <PageHeader
        title="Dashboard"
        subtitle="Where every application stands, and what is coming up."
        actions={<button className="btn ghost" onClick={reload} disabled={loading}>Refresh</button>}
      />
      <ErrorBox error={error} onRetry={reload} />
      {loading && !data && <Loading />}

      {data && (
        <>
          <div className="stats">
            <div className="stat accent">
              <span className="stat-label">Total</span>
              <span className="stat-value">{data.total}</span>
            </div>
            <div className={`stat ${data.actionRequired ? 'warn' : ''}`}>
              <span className="stat-label">Action required</span>
              <span className="stat-value">{data.actionRequired}</span>
            </div>
            {STATUSES.map((s) => (
              <div className="stat" key={s}>
                <span className="stat-label"><i className={`dot s-${s.toLowerCase()}`} />{label(s)}</span>
                <span className="stat-value">{data.byStatus[s] ?? 0}</span>
              </div>
            ))}
          </div>

          {data.total > 0 && <Pipeline byStatus={data.byStatus} total={data.total} />}

          <section className="card">
            <div className="card-head">
              <h2>Upcoming deadlines</h2>
              <span className="muted small">Next {data.upcomingWindowDays} days</span>
            </div>
            {data.upcomingDeadlines.length === 0 ? (
              <Empty title="Nothing due in the next two weeks">
                Interview and assessment dates found in your emails, or added by hand, show up here.
              </Empty>
            ) : (
              <ul className="deadlines">
                {data.upcomingDeadlines.map((d) => (
                  <li key={d.id}>
                    <div className="when">
                      <strong>{relativeDay(d.nextAt)}</strong>
                      <span className="muted small">{fmtDeadline(d.nextAt, d.nextAtHasTime)}</span>
                    </div>
                    <div className="what">
                      <strong>{d.companyName}</strong>
                      <span className="muted">{d.role ?? 'Role not specified'}</span>
                      <span className="small">
                        {d.nextType ? label(d.nextType) : 'Deadline'}
                        {d.stageDetail ? ` · ${d.stageDetail}` : ''}
                      </span>
                    </div>
                    <div className="row gap">
                      {d.actionRequired && <span className="badge action">Action</span>}
                      <StatusBadge status={d.status} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {data.total === 0 && (
            <Empty title="No applications yet">
              <Link to="/applications">Add one by hand</Link> or <Link to="/settings/gmail">connect Gmail</Link> to
              fill this in automatically.
            </Empty>
          )}
        </>
      )}
    </>
  );
}

/** One stacked bar showing the share of each status. */
function Pipeline({ byStatus, total }) {
  return (
    <section className="card">
      <div className="card-head"><h2>Pipeline</h2></div>
      <div className="bar">
        {STATUSES.filter((s) => byStatus[s]).map((s) => (
          <span
            key={s}
            className={`seg s-${s.toLowerCase()}`}
            style={{ flexGrow: byStatus[s] }}
            title={`${label(s)}: ${byStatus[s]}`}
          />
        ))}
      </div>
      <div className="legend">
        {STATUSES.filter((s) => byStatus[s]).map((s) => (
          <span key={s}><i className={`dot s-${s.toLowerCase()}`} />{label(s)} {Math.round((byStatus[s] / total) * 100)}%</span>
        ))}
      </div>
    </section>
  );
}