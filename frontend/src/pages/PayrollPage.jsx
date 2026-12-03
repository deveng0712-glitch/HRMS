import { useEffect, useMemo, useState } from 'react';
import { useSelector } from 'react-redux';
import ExpandableTableRow from '../components/ExpandableTableRow';
import ExportExcelButton from '../components/ExportExcelButton';
import RecordTimestamps from '../components/RecordTimestamps';
import api from '../services/api';
import { getTodayInIST } from '../services/dateTime';
import { hasPermission } from '../services/permissions';

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const AMOUNT_FIELDS = [
  { name: 'basicSalary', label: 'Basic Salary', required: true },
  { name: 'hra', label: 'HRA' },
  { name: 'allowances', label: 'Allowances' },
  { name: 'bonuses', label: 'Bonuses' },
  { name: 'deductions', label: 'Deductions' },
  { name: 'tax', label: 'Tax' },
];
const NEXT_STATUS = { Draft: 'Processed', Processed: 'Approved', Approved: 'Paid' };
const getErrorMessage = (error, fallback) => (
  error.response?.data?.message || error.message || fallback
);
const getDownloadErrorMessage = async (error) => {
  const responseData = error.response?.data;
  if (responseData instanceof Blob) {
    try {
      const body = JSON.parse(await responseData.text());
      if (body.message) return body.message;
    } catch {
      return error.message || 'Unable to download payslip.';
    }
  }
  return getErrorMessage(error, 'Unable to download payslip.');
};
const formatRupees = (value) => new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 2,
}).format(Number(value || 0));

const createEmptyForm = () => {
  const [year, month] = getTodayInIST().split('-').map(Number);
  return {
    employeeId: '',
    month: MONTHS[month - 1],
    year: String(year),
    basicSalary: '',
    hra: '0',
    allowances: '0',
    bonuses: '0',
    deductions: '0',
    tax: '0',
  };
};

const PayrollPage = () => {
  const user = useSelector((state) => state.auth.user);
  const canPayroll = (action) => hasPermission(user, 'payroll', action);
  const [payrolls, setPayrolls] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [summary, setSummary] = useState({ totalNet: 0, totalRuns: 0, processed: 0, approved: 0, paid: 0 });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(createEmptyForm);
  const [attendanceSummary, setAttendanceSummary] = useState(null);
  const [attendanceLoading, setAttendanceLoading] = useState(false);
  const [attendanceError, setAttendanceError] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [downloadingId, setDownloadingId] = useState('');
  const [search, setSearch] = useState('');
  const [monthFilter, setMonthFilter] = useState('');
  const [yearFilter, setYearFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const fetchData = async () => {
    setLoadError('');
    setLoading(true);
    const [payrollResult, employeeResult, summaryResult] = await Promise.allSettled([
      api.get('/payroll'),
      api.get('/employees'),
      api.get('/payroll/summary'),
    ]);
    const failures = [];

    if (payrollResult.status === 'fulfilled') {
      setPayrolls(payrollResult.value.data.data || []);
    } else {
      failures.push(`Payroll: ${getErrorMessage(payrollResult.reason, 'request failed.')}`);
      console.error('Fetch payroll error:', payrollResult.reason);
    }

    if (employeeResult.status === 'fulfilled') {
      setEmployees((employeeResult.value.data.data || []).filter((employee) => employee.isDeleted !== true));
    } else {
      failures.push(`Employees: ${getErrorMessage(employeeResult.reason, 'request failed.')}`);
      console.error('Fetch payroll employees error:', employeeResult.reason);
    }

    if (summaryResult.status === 'fulfilled') {
      setSummary(summaryResult.value.data.data || { totalNet: 0, totalRuns: 0, processed: 0, approved: 0, paid: 0 });
    } else {
      failures.push(`Summary: ${getErrorMessage(summaryResult.reason, 'request failed.')}`);
      console.error('Fetch payroll summary error:', summaryResult.reason);
    }

    setLoadError(failures.join(' '));
    setLoading(false);
  };

  useEffect(() => {
    fetchData();
  }, []);

  useEffect(() => {
    if (!showForm || editingId || !form.employeeId) {
      if (!editingId) {
        setAttendanceSummary(null);
        setAttendanceError('');
        setAttendanceLoading(false);
      }
      return undefined;
    }

    let active = true;
    setAttendanceSummary(null);
    setAttendanceError('');
    setAttendanceLoading(true);
    api.get('/payroll/preview', {
      params: { employeeId: form.employeeId, month: form.month, year: form.year },
    }).then(({ data }) => {
      if (active) setAttendanceSummary(data.data);
    }).catch((previewError) => {
      if (active) {
        setAttendanceError(getErrorMessage(previewError, 'Unable to load attendance for payroll.'));
        console.error('Fetch payroll attendance preview error:', previewError);
      }
    }).finally(() => {
      if (active) setAttendanceLoading(false);
    });

    return () => { active = false; };
  }, [showForm, editingId, form.employeeId, form.month, form.year]);

  const resetForm = () => {
    setForm(createEmptyForm());
    setAttendanceSummary(null);
    setAttendanceError('');
    setEditingId(null);
    setShowForm(false);
    setError('');
  };

  const handleOpenForm = () => {
    if (showForm) {
      resetForm();
      return;
    }
    setForm(createEmptyForm());
    setAttendanceSummary(null);
    setAttendanceError('');
    setEditingId(null);
    setError('');
    setShowForm(true);
  };

  const handleEdit = (payroll) => {
    setForm({
      employeeId: payroll.employee?._id || payroll.employee || '',
      month: payroll.month,
      year: String(payroll.year),
      basicSalary: String(payroll.salaryBasis?.basicSalary ?? payroll.basicSalary ?? 0),
      hra: String(payroll.salaryBasis?.hra ?? payroll.hra ?? 0),
      allowances: String(payroll.salaryBasis?.allowances ?? payroll.allowances ?? 0),
      bonuses: String(payroll.salaryBasis?.bonuses ?? payroll.bonuses ?? 0),
      deductions: String(payroll.salaryBasis?.deductions ?? payroll.deductions ?? 0),
      tax: String(payroll.salaryBasis?.tax ?? payroll.tax ?? 0),
    });
    setAttendanceSummary(payroll.attendanceSummary || null);
    setAttendanceError('');
    setEditingId(payroll._id);
    setShowForm(true);
    setError('');
  };

  const handleChange = (event) => {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSubmitting(true);
    setError('');

    const payload = {
      ...form,
      year: Number(form.year),
      basicSalary: Number(form.basicSalary),
      hra: Number(form.hra),
      allowances: Number(form.allowances),
      bonuses: Number(form.bonuses),
      deductions: Number(form.deductions),
      tax: Number(form.tax),
    };

    if (
      !payload.employeeId
      || !Number.isInteger(payload.year)
      || !form.basicSalary.trim()
      || AMOUNT_FIELDS.some(({ name }) => !Number.isFinite(payload[name]) || payload[name] < 0)
    ) {
      setError('Select an employee and enter a valid period and non-negative salary amounts.');
      setSubmitting(false);
      return;
    }
    if (!editingId && (attendanceLoading || !attendanceSummary)) {
      setError(attendanceError || 'Wait for the attendance calculation to finish before processing payroll.');
      setSubmitting(false);
      return;
    }

    try {
      if (editingId) {
        await api.put(`/payroll/${editingId}`, payload);
      } else {
        await api.post('/payroll/generate', payload);
      }
      resetForm();
      await fetchData();
    } catch (submitError) {
      setError(getErrorMessage(submitError, `Unable to ${editingId ? 'update' : 'process'} payroll.`));
    } finally {
      setSubmitting(false);
    }
  };

  const handleStatusChange = async (payroll, status) => {
    const action = status === 'Paid' ? 'mark as paid' : `move to ${status.toLowerCase()}`;
    if (!window.confirm(`${payroll.employee?.fullName || 'This employee'}'s payroll will be ${action}. Continue?`)) return;

    setBusyId(payroll._id);
    setError('');
    try {
      await api.put(`/payroll/${payroll._id}`, { status });
      await fetchData();
    } catch (statusError) {
      setError(getErrorMessage(statusError, 'Unable to update payroll status.'));
    } finally {
      setBusyId('');
    }
  };

  const handleDelete = async (payroll) => {
    if (!window.confirm(`Delete the ${payroll.month} ${payroll.year} payroll for ${payroll.employee?.fullName || 'this employee'}?`)) return;

    setBusyId(payroll._id);
    setError('');
    try {
      await api.delete(`/payroll/${payroll._id}`);
      await fetchData();
    } catch (deleteError) {
      setError(getErrorMessage(deleteError, 'Unable to delete payroll.'));
    } finally {
      setBusyId('');
    }
  };

  const handleDownloadPayslip = async (payroll) => {
    setDownloadingId(payroll._id);
    setError('');
    try {
      const { data } = await api.get(`/payroll/${payroll._id}/payslip`, { responseType: 'blob' });
      const objectUrl = window.URL.createObjectURL(new Blob([data], { type: 'application/pdf' }));
      const link = document.createElement('a');
      const employeeCode = payroll.employee?.employeeCode || payroll.employee?.fullName || 'employee';
      link.href = objectUrl;
      link.download = `payslip-${employeeCode}-${payroll.month}-${payroll.year}`.replace(/[^a-z0-9._-]/gi, '-') + '.pdf';
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => window.URL.revokeObjectURL(objectUrl), 1000);
    } catch (downloadError) {
      setError(await getDownloadErrorMessage(downloadError));
    } finally {
      setDownloadingId('');
    }
  };

  const filteredPayrolls = useMemo(() => payrolls.filter((payroll) => {
    const employeeName = payroll.employee?.fullName || '';
    return (
      employeeName.toLowerCase().includes(search.trim().toLowerCase())
      && (!monthFilter || payroll.month === monthFilter)
      && (!yearFilter || String(payroll.year) === yearFilter)
      && (!statusFilter || payroll.status === statusFilter)
    );
  }), [payrolls, search, monthFilter, yearFilter, statusFilter]);

  const salaryFactor = attendanceSummary?.adjustmentFactor ?? 1;
  const previewNet = AMOUNT_FIELDS.reduce((net, { name }) => {
    const amount = Number(form[name]) || 0;
    const adjustedAmount = ['basicSalary', 'hra', 'allowances'].includes(name)
      ? amount * salaryFactor
      : amount;
    return ['deductions', 'tax'].includes(name) ? net - adjustedAmount : net + adjustedAmount;
  }, 0);
  const years = [...new Set(payrolls.map((payroll) => String(payroll.year)))].sort((a, b) => Number(b) - Number(a));

  return (
    <div className="section-panel">
      <div className="page-header">
        <h3>Payroll</h3>
        {canPayroll('create') && (
          <button type="button" className="btn btn-primary" onClick={handleOpenForm}>
            {showForm ? 'Close Form' : 'Process Payroll'}
          </button>
        )}
      </div>

      {loadError && (
        <div className="alert alert-warning d-flex justify-content-between align-items-center">
          <span>{loadError}</span>
          <button type="button" className="btn btn-sm btn-outline-secondary" onClick={fetchData} disabled={loading}>
            Retry
          </button>
        </div>
      )}
      {!showForm && error && <div className="alert alert-danger">{error}</div>}

      <div className="row g-3 mb-4">
        <div className="col-md-3"><div className="card p-3 h-100"><div className="text-muted">Payroll Runs</div><strong className="fs-4">{summary.totalRuns}</strong></div></div>
        <div className="col-md-3"><div className="card p-3 h-100"><div className="text-muted">Total Net Payroll</div><strong className="fs-4">{formatRupees(summary.totalNet)}</strong></div></div>
        <div className="col-md-3"><div className="card p-3 h-100"><div className="text-muted">Awaiting Approval</div><strong className="fs-4">{summary.processed}</strong></div></div>
        <div className="col-md-3"><div className="card p-3 h-100"><div className="text-muted">Paid</div><strong className="fs-4">{summary.paid}</strong></div></div>
      </div>

      {showForm && (
        <div className="card p-4 mb-4">
          <form onSubmit={handleSubmit}>
            <h5 className="mb-3">{editingId ? 'Edit Payroll' : 'Process Payroll'}</h5>
            {error && <div className="alert alert-danger">{error}</div>}
            <div className="row g-3">
              <div className="col-md-4">
                <label className="form-label" htmlFor="payroll-employee">Employee</label>
                <select
                  id="payroll-employee"
                  className="form-select"
                  name="employeeId"
                  value={form.employeeId}
                  onChange={handleChange}
                  disabled={Boolean(editingId)}
                  required
                >
                  <option value="">Select employee</option>
                  {employees.map((employee) => (
                    <option key={employee._id} value={employee._id}>{employee.fullName} ({employee.employeeCode})</option>
                  ))}
                </select>
                {employees.length === 0 && <div className="form-text">No employee records are available.</div>}
              </div>
              <div className="col-md-4">
                <label className="form-label" htmlFor="payroll-month">Month</label>
                <select id="payroll-month" className="form-select" name="month" value={form.month} onChange={handleChange} disabled={Boolean(editingId)}>
                  {MONTHS.map((month) => <option key={month} value={month}>{month}</option>)}
                </select>
              </div>
              <div className="col-md-4">
                <label className="form-label" htmlFor="payroll-year">Year</label>
                <input
                  id="payroll-year"
                  className="form-control"
                  type="number"
                  min="2000"
                  max="2100"
                  name="year"
                  value={form.year}
                  onChange={handleChange}
                  disabled={Boolean(editingId)}
                  required
                />
              </div>
              {AMOUNT_FIELDS.map(({ name, label, required }) => (
                <div className="col-md-4" key={name}>
                  <label className="form-label" htmlFor={`payroll-${name}`}>{label} (₹)</label>
                  <input
                    id={`payroll-${name}`}
                    className="form-control"
                    type="number"
                    min="0"
                    step="0.01"
                    name={name}
                    value={form[name]}
                    onChange={handleChange}
                    required={required}
                  />
                </div>
              ))}
            </div>
            {attendanceLoading && <div className="alert alert-info mt-3 mb-0">Loading attendance and leave details…</div>}
            {attendanceError && <div className="alert alert-danger mt-3 mb-0">{attendanceError}</div>}
            {attendanceSummary && (
              <div className="payroll-attendance-summary mt-3">
                <h6 className="mb-2">Attendance and leave for {form.month} {form.year}</h6>
                <div className="payroll-attendance-grid">
                  <div><small>Present</small><strong>{attendanceSummary.presentDays}</strong></div>
                  <div><small>Absent</small><strong>{attendanceSummary.absentDays}</strong></div>
                  <div><small>Paid leaves</small><strong>{attendanceSummary.paidLeaves}</strong></div>
                  <div><small>Unpaid leaves</small><strong>{attendanceSummary.unpaidLeaves}</strong></div>
                  <div><small>Holidays</small><strong>{attendanceSummary.holidays}</strong></div>
                  <div><small>Weekly offs</small><strong>{attendanceSummary.weeklyOffs}</strong></div>
                  <div><small>Payable days</small><strong>{attendanceSummary.payableDays} / {attendanceSummary.eligibleDays}</strong></div>
                </div>
                <small className="text-muted d-block mt-2">
                  Basic salary, HRA, and allowances are prorated by payable calendar days. Bonuses and deductions remain unchanged.
                </small>
              </div>
            )}
            <div className="alert alert-light border mt-3 mb-0">
              Net salary preview: <strong>{formatRupees(previewNet)}</strong>
              {attendanceSummary && <span className="text-muted"> · after attendance adjustment</span>}
            </div>
            <div className="mt-4 d-flex gap-2">
              <button
                type="submit"
                className="btn btn-primary"
                disabled={submitting || employees.length === 0 || attendanceLoading || (!editingId && Boolean(attendanceError))}
              >
                {submitting ? 'Saving...' : editingId ? 'Update Payroll' : 'Process Payroll'}
              </button>
              <button type="button" className="btn btn-outline-secondary" onClick={resetForm}>
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      <div className="row g-2 mb-3">
        <div className="col-md-4">
          <input
            type="search"
            className="form-control"
            aria-label="Search employee"
            placeholder="Search employee"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        <div className="col-md-2">
          <select className="form-select" aria-label="Filter by month" value={monthFilter} onChange={(event) => setMonthFilter(event.target.value)}>
            <option value="">All months</option>
            {MONTHS.map((month) => <option key={month} value={month}>{month}</option>)}
          </select>
        </div>
        <div className="col-md-2">
          <select className="form-select" aria-label="Filter by year" value={yearFilter} onChange={(event) => setYearFilter(event.target.value)}>
            <option value="">All years</option>
            {years.map((year) => <option key={year} value={year}>{year}</option>)}
          </select>
        </div>
        <div className="col-md-2">
          <select className="form-select" aria-label="Filter by status" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
            <option value="">All statuses</option>
            {['Draft', 'Processed', 'Approved', 'Paid'].map((status) => <option key={status} value={status}>{status}</option>)}
          </select>
        </div>
        <div className="col-md-2">
          <button type="button" className="btn btn-outline-secondary w-100" onClick={fetchData} disabled={loading}>
            Refresh
          </button>
        </div>
      </div>

      {loading ? (
        <div>Loading payroll...</div>
      ) : loadError && payrolls.length === 0 ? (
        <div className="empty-state">Payroll records are unavailable. Retry the request above.</div>
      ) : filteredPayrolls.length === 0 ? (
        <div className="empty-state">No payroll records match your filters</div>
      ) : (
        <div className="table-responsive">
          <ExportExcelButton fileName="payroll-records" sheetName="Payroll" visible={canPayroll('export')} />
          <table className="table align-middle">
            <thead>
              <tr>
                <th className="table-expand-heading" data-export-ignore><span className="visually-hidden">Details</span></th>
                <th>Employee</th>
                <th>Period</th>
                <th>Net Salary</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredPayrolls.map((payroll) => {
                const nextStatus = NEXT_STATUS[payroll.status];
                const isBusy = busyId === payroll._id;
                return (
                  <ExpandableTableRow
                    key={payroll._id}
                    label={payroll.employee?.fullName || 'payroll record'}
                    colSpan={6}
                    details={[
                      { label: 'Basic salary', value: formatRupees(payroll.basicSalary) },
                      { label: 'HRA', value: formatRupees(payroll.hra) },
                      { label: 'Allowances', value: formatRupees(payroll.allowances) },
                      { label: 'Bonuses', value: formatRupees(payroll.bonuses) },
                      { label: 'Deductions', value: formatRupees(payroll.deductions) },
                      { label: 'Tax', value: formatRupees(payroll.tax) },
                      { label: 'Reimbursements', value: formatRupees(payroll.reimbursements) },
                      { label: 'Record timestamps', value: <RecordTimestamps record={payroll} /> },
                    ]}
                  >
                    <td>{payroll.employee?.fullName || '—'}</td>
                    <td>{payroll.month} {payroll.year}</td>
                    <td className="table-currency"><strong>{formatRupees(payroll.netSalary)}</strong></td>
                    <td>
                      <span className={`status-badge ${payroll.status === 'Paid' || payroll.status === 'Approved' ? 'success' : payroll.status === 'Processed' ? 'warning' : 'info'}`}>
                        {payroll.status}
                      </span>
                    </td>
                    <td>
                      <div className="d-flex gap-2 flex-wrap">
                        {['Draft', 'Processed'].includes(payroll.status) && (
                          canPayroll('edit') && (
                          <button type="button" className="btn btn-sm btn-outline-primary" onClick={() => handleEdit(payroll)}>
                            Edit
                          </button>
                          )
                        )}
                        {nextStatus && (
                          (['Approved', 'Paid'].includes(nextStatus) ? canPayroll('approve') : canPayroll('edit')) && (
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-success"
                            onClick={() => handleStatusChange(payroll, nextStatus)}
                            disabled={isBusy}
                          >
                            {isBusy ? 'Saving...' : nextStatus === 'Paid' ? 'Mark Paid' : nextStatus === 'Approved' ? 'Approve' : nextStatus}
                          </button>
                          )
                        )}
                        {payroll.status === 'Paid' && canPayroll('download') && (
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-primary"
                            onClick={() => handleDownloadPayslip(payroll)}
                            disabled={downloadingId === payroll._id}
                          >
                            {downloadingId === payroll._id ? 'Preparing PDF...' : 'Download Payslip PDF'}
                          </button>
                        )}
                        {!['Paid', 'Approved'].includes(payroll.status) && canPayroll('delete') && (
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-danger"
                            onClick={() => handleDelete(payroll)}
                            disabled={isBusy}
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    </td>
                  </ExpandableTableRow>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export default PayrollPage;
