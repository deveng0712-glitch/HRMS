import { useCallback, useEffect, useState } from 'react';
import { useSelector } from 'react-redux';
import ExpandableTableRow from '../components/ExpandableTableRow';
import api from '../services/api';
import { formatDateTimeInIST } from '../services/dateTime';
import { hasPermission } from '../services/permissions';

const PAGE_SIZE = 25;

const SystemLogsPage = () => {
  const user = useSelector((state) => state.auth.user);
  const can = (action) => hasPermission(user, 'system-logs', action);
  const [logs, setLogs] = useState([]);
  const [modules, setModules] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState({
    search: '',
    module: '',
    severity: '',
    from: '',
    to: '',
  });
  const [filterForm, setFilterForm] = useState(filters);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [retentionDays, setRetentionDays] = useState('');
  const [retentionSaving, setRetentionSaving] = useState(false);

  const loadLogs = useCallback(async (requestedPage = 1) => {
    setLoading(true);
    setError('');
    try {
      const { data } = await api.get('/system-logs', {
        params: { ...filters, page: requestedPage, limit: PAGE_SIZE },
      });
      setLogs(data.data.logs || []);
      setModules(data.data.modules || []);
      setTotal(data.data.total || 0);
      setPage(data.data.page || requestedPage);
    } catch (requestError) {
      setError(requestError.response?.data?.message || requestError.message || 'Unable to load system logs.');
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    loadLogs(1);
  }, [loadLogs]);

  useEffect(() => {
    if (!can('manage')) return;
    api.get('/system-logs/retention')
      .then(({ data }) => setRetentionDays(String(data.data.retentionDays)))
      .catch((requestError) => {
        setError(requestError.response?.data?.message || requestError.message || 'Unable to load log retention settings.');
      });
  }, [user]);

  const exportLogs = async () => {
    setError('');
    try {
      const { data } = await api.get('/system-logs/export', {
        params: filters,
        responseType: 'blob',
      });
      const url = URL.createObjectURL(data);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'system-logs.json';
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (requestError) {
      setError(requestError.response?.data?.message || requestError.message || 'Unable to export system logs.');
    }
  };

  const saveRetention = async (event) => {
    event.preventDefault();
    setRetentionSaving(true);
    setError('');
    setNotice('');
    try {
      const { data } = await api.put('/system-logs/retention', {
        retentionDays: Number(retentionDays),
      });
      setRetentionDays(String(data.data.retentionDays));
      setNotice('Log retention policy updated.');
    } catch (requestError) {
      setError(requestError.response?.data?.message || requestError.message || 'Unable to update log retention.');
    } finally {
      setRetentionSaving(false);
    }
  };

  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <section className="section-panel system-logs-page">
      <div className="page-header">
        <div>
          <h3>System Logs</h3>
          <p className="text-muted mb-0">Search sanitized application, API, authentication, and activity events.</p>
        </div>
        <div className="d-flex flex-wrap gap-2">
          {can('export') && <button type="button" className="btn btn-outline-primary" onClick={exportLogs}>Export JSON</button>}
          <button type="button" className="btn btn-outline-secondary" onClick={() => loadLogs(page)} disabled={loading}>
            {loading ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
      </div>

      {error && <div className="alert alert-danger" role="alert">{error}</div>}
      {notice && <div className="alert alert-success" role="status">{notice}</div>}

      {can('manage') && (
        <form className="card p-3 mb-3" onSubmit={saveRetention}>
          <div className="row g-2 align-items-end">
            <div className="col-12 col-sm-6 col-lg-3">
              <label htmlFor="log-retention-days" className="form-label">Retention (days)</label>
              <input
                id="log-retention-days"
                className="form-control"
                type="number"
                min="1"
                max="3650"
                value={retentionDays}
                onChange={(event) => setRetentionDays(event.target.value)}
                required
              />
            </div>
            <div className="col-12 col-sm-auto">
              <button className="btn btn-primary" type="submit" disabled={retentionSaving}>
                {retentionSaving ? 'Saving…' : 'Save retention'}
              </button>
            </div>
            <div className="col-12 col-lg">
              <small className="text-muted">Logs rotate at 20 MB or daily. Retention cleanup follows the configured period.</small>
            </div>
          </div>
        </form>
      )}

      <form
        className="row g-2 align-items-end mb-3"
        onSubmit={(event) => {
          event.preventDefault();
          setFilters(filterForm);
        }}
      >
        <div className="col-12 col-md-6 col-xl-3">
          <label htmlFor="system-log-search" className="form-label">Search</label>
          <input
            id="system-log-search"
            className="form-control"
            value={filterForm.search}
            onChange={(event) => setFilterForm({ ...filterForm, search: event.target.value })}
            maxLength="200"
          />
        </div>
        <div className="col-6 col-md-3 col-xl-2">
          <label htmlFor="system-log-module" className="form-label">Module</label>
          <select id="system-log-module" className="form-select" value={filterForm.module} onChange={(event) => setFilterForm({ ...filterForm, module: event.target.value })}>
            <option value="">All modules</option>
            {modules.map((module) => <option key={module} value={module}>{module}</option>)}
          </select>
        </div>
        <div className="col-6 col-md-3 col-xl-2">
          <label htmlFor="system-log-severity" className="form-label">Severity</label>
          <select id="system-log-severity" className="form-select" value={filterForm.severity} onChange={(event) => setFilterForm({ ...filterForm, severity: event.target.value })}>
            <option value="">All severities</option>
            {['INFO', 'WARNING', 'ERROR', 'CRITICAL'].map((severity) => <option key={severity} value={severity}>{severity}</option>)}
          </select>
        </div>
        <div className="col-6 col-md-3 col-xl-2">
          <label htmlFor="system-log-from" className="form-label">From</label>
          <input id="system-log-from" className="form-control" type="date" value={filterForm.from} onChange={(event) => setFilterForm({ ...filterForm, from: event.target.value })} />
        </div>
        <div className="col-6 col-md-3 col-xl-2">
          <label htmlFor="system-log-to" className="form-label">To</label>
          <input id="system-log-to" className="form-control" type="date" value={filterForm.to} onChange={(event) => setFilterForm({ ...filterForm, to: event.target.value })} />
        </div>
        <div className="col-12 col-md-auto">
          <button className="btn btn-primary" type="submit" disabled={loading}>Apply filters</button>
        </div>
      </form>

      <div className="table-responsive">
        <table className="table align-middle expandable-table">
          <thead>
            <tr>
              <th scope="col" aria-label="Expand details" />
              <th scope="col">Date &amp; time (IST)</th>
              <th scope="col">Severity</th>
              <th scope="col">Module</th>
              <th scope="col">Operation</th>
              <th scope="col">Status</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan="6">Loading system logs…</td></tr>
            ) : logs.length === 0 ? (
              <tr><td colSpan="6" className="text-center text-muted">No log entries match these filters.</td></tr>
            ) : logs.map((entry, index) => (
              <ExpandableTableRow
                key={`${entry.requestId || entry.timestamp}-${index}`}
                colSpan={6}
                label={`${entry.severity} ${entry.module} log`}
                details={[
                  { label: 'Log ID', value: entry.logId || '—' },
                  { label: 'Request ID', value: entry.requestId || '—' },
                  { label: 'Message', value: entry.message || '—' },
                  { label: 'Endpoint', value: entry.endpoint || '—' },
                  { label: 'HTTP method / status', value: `${entry.method || '—'} / ${entry.statusCode || '—'}` },
                  { label: 'User', value: `${entry.userId || 'Unauthenticated'}${entry.userRole ? ` · ${entry.userRole}` : ''}` },
                  { label: 'Tenant', value: entry.tenantId || 'System' },
                  { label: 'Sanitized stack', value: entry.stack ? <pre className="system-log-stack">{entry.stack}</pre> : '—' },
                ]}
              >
                <td>{formatDateTimeInIST(entry.timestamp)}</td>
                <td><span className={`badge text-bg-${entry.severity === 'CRITICAL' || entry.severity === 'ERROR' ? 'danger' : entry.severity === 'WARNING' ? 'warning' : 'info'}`}>{entry.severity || 'INFO'}</span></td>
                <td>{entry.module || 'System'}</td>
                <td className="system-log-operation">{entry.operation || '—'}</td>
                <td>{entry.statusCode || '—'}</td>
              </ExpandableTableRow>
            ))}
          </tbody>
        </table>
      </div>

      <div className="d-flex flex-wrap align-items-center justify-content-between gap-2">
        <span className="text-muted">{total} log entries · Page {page} of {pageCount}</span>
        <div className="d-flex gap-2">
          <button type="button" className="btn btn-outline-secondary" onClick={() => loadLogs(page - 1)} disabled={loading || page <= 1}>Previous</button>
          <button type="button" className="btn btn-outline-secondary" onClick={() => loadLogs(page + 1)} disabled={loading || page >= pageCount}>Next</button>
        </div>
      </div>
    </section>
  );
};

export default SystemLogsPage;
