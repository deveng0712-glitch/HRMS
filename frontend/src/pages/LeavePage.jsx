import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSelector } from 'react-redux';
import ExpandableTableRow from '../components/ExpandableTableRow';
import ExportExcelButton from '../components/ExportExcelButton';
import RecordTimestamps from '../components/RecordTimestamps';
import api from '../services/api';
import { formatDateInIST } from '../services/dateTime';
import { subscribeToLeaveUpdates } from '../services/leaveUpdates';
import { hasPermission } from '../services/permissions';

const currentYear = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Kolkata', year: 'numeric' }).format(new Date()));
const emptyType = {
  name: '', code: '', duration: 0, isPaid: true, isActive: true, description: '',
  carryForward: false, maxCarryForward: 0, carryForwardExpiryMonths: 12, maxDaysPerRequest: 0,
};
const makeBatchKey = () => globalThis.crypto?.randomUUID?.()
  || `leave-${Date.now()}-${Math.random().toString(36).slice(2)}`;
const getErrorMessage = (error, fallback) => error.response?.data?.message || error.message || fallback;

const LeavePage = () => {
  const user = useSelector((state) => state.auth.user);
  const canViewRequests = hasPermission(user, 'leave-requests', 'view');
  const canViewBalances = hasPermission(user, 'leave-balances', 'view');
  const canViewTypes = hasPermission(user, 'leave-types', 'view');
  const canApproveRequests = hasPermission(user, 'leave-requests', 'approve');
  const canRejectRequests = hasPermission(user, 'leave-requests', 'reject');
  const canCancelRequests = hasPermission(user, 'leave-requests', 'delete');
  const canEditBalances = hasPermission(user, 'leave-balances', 'edit');
  const canCreateBalances = hasPermission(user, 'leave-balances', 'create');
  const canDeleteBalances = hasPermission(user, 'leave-balances', 'delete');
  const canCreateTypes = hasPermission(user, 'leave-types', 'create');
  const canEditTypes = hasPermission(user, 'leave-types', 'edit');
  const canDeleteTypes = hasPermission(user, 'leave-types', 'delete');
  const canExportRequests = hasPermission(user, 'leave-requests', 'export');
  const canExportBalances = hasPermission(user, 'leave-balances', 'export');
  const canExportTypes = hasPermission(user, 'leave-types', 'export');
  const canViewAnyLeaveSection = canViewRequests || canViewBalances || canViewTypes;
  const [types, setTypes] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [applications, setApplications] = useState([]);
  const [balances, setBalances] = useState([]);
  const [allocations, setAllocations] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0 });
  const [balancePagination, setBalancePagination] = useState({ page: 1, pages: 1, total: 0 });
  const [activeTab, setActiveTab] = useState('requests');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [yearFilter, setYearFilter] = useState(String(currentYear));
  const [typeFormOpen, setTypeFormOpen] = useState(false);
  const [editingTypeId, setEditingTypeId] = useState('');
  const [typeForm, setTypeForm] = useState(emptyType);
  const [allocationForm, setAllocationForm] = useState({
    leaveType: '', year: currentYear, amount: '', reason: '', target: 'all',
    employeeIds: [], departmentIds: [], batchKey: makeBatchKey(),
  });

  const requestQuery = useMemo(() => {
    const params = new URLSearchParams({ page: String(pagination.page || 1), limit: '20' });
    if (statusFilter) params.set('status', statusFilter);
    if (yearFilter) params.set('year', yearFilter);
    if (search.trim()) params.set('search', search.trim());
    return params.toString();
  }, [pagination.page, search, statusFilter, yearFilter]);
  const balanceQuery = useMemo(() => {
    const params = new URLSearchParams({ page: String(balancePagination.page || 1), limit: '25', year: String(currentYear) });
    if (search.trim()) params.set('search', search.trim());
    return params.toString();
  }, [balancePagination.page, search]);

  const loadTypesAndOptions = useCallback(async () => {
    const [typeResult, optionsResult] = await Promise.all([
      canViewTypes ? api.get('/leaves/types') : Promise.resolve(null),
      canViewAnyLeaveSection ? api.get('/leaves/options') : Promise.resolve(null),
    ]);
    setTypes(typeResult?.data.data || []);
    setEmployees(optionsResult?.data.data?.employees || []);
    setDepartments(optionsResult?.data.data?.departments || []);
  }, [canViewAnyLeaveSection, canViewTypes]);

  const loadApplications = useCallback(async () => {
    if (!canViewRequests) {
      setApplications([]);
      return;
    }
    const { data } = await api.get(`/leaves/applications?${requestQuery}`);
    setApplications(data.data || []);
    setPagination((current) => ({ ...current, ...(data.pagination || {}) }));
  }, [canViewRequests, requestQuery]);

  const loadBalancesAndHistory = useCallback(async () => {
    if (!canViewBalances) {
      setBalances([]);
      setAllocations([]);
      return;
    }
    const [balanceResult, allocationResult] = await Promise.all([
      api.get(`/leaves/balances?${balanceQuery}`),
      api.get('/leaves/allocations?page=1&limit=100'),
    ]);
    setBalances(balanceResult.data.data || []);
    setBalancePagination((current) => ({ ...current, ...(balanceResult.data.pagination || {}) }));
    setAllocations(allocationResult.data.data || []);
  }, [balanceQuery, canViewBalances]);

  const refresh = useCallback(async () => {
    setError('');
    try {
      await Promise.all([loadTypesAndOptions(), loadApplications(), loadBalancesAndHistory()]);
    } catch (loadError) {
      setError(getErrorMessage(loadError, 'Unable to load leave management data.'));
    } finally {
      setLoading(false);
    }
  }, [loadTypesAndOptions, loadApplications, loadBalancesAndHistory]);

  const refreshRef = useRef(refresh);
  useEffect(() => { refreshRef.current = refresh; }, [refresh]);
  useEffect(() => subscribeToLeaveUpdates(() => refreshRef.current()), []);
  useEffect(() => { refresh(); }, [refresh]);

  const availableTabs = useMemo(() => [
    ...(canViewRequests ? [['requests', 'Requests']] : []),
    ...(canViewBalances ? [['balances', 'Balances & allocations']] : []),
    ...(canViewTypes ? [['types', 'Leave types & policies']] : []),
  ], [canViewBalances, canViewRequests, canViewTypes]);

  useEffect(() => {
    if (!availableTabs.some(([tab]) => tab === activeTab) && availableTabs[0]) {
      setActiveTab(availableTabs[0][0]);
    }
  }, [activeTab, availableTabs]);

  const submitType = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const payload = {
        ...typeForm,
        name: typeForm.name.trim(),
        code: typeForm.code.trim().toUpperCase(),
        duration: Number(typeForm.duration),
        maxCarryForward: Number(typeForm.maxCarryForward),
        carryForwardExpiryMonths: Number(typeForm.carryForwardExpiryMonths),
        maxDaysPerRequest: Number(typeForm.maxDaysPerRequest),
      };
      if (editingTypeId) await api.put(`/leaves/types/${editingTypeId}`, payload);
      else await api.post('/leaves/types', payload);
      setTypeForm(emptyType);
      setTypeFormOpen(false);
      setEditingTypeId('');
      setNotice(`Leave type ${editingTypeId ? 'updated' : 'created'}.`);
      await refresh();
    } catch (submitError) {
      setError(getErrorMessage(submitError, 'Unable to save leave type.'));
    } finally {
      setSaving(false);
    }
  };

  const editType = (type) => {
    setEditingTypeId(type._id);
    setTypeForm({
      ...emptyType,
      ...type,
      duration: type.duration ?? 0,
      maxCarryForward: type.maxCarryForward ?? 0,
      carryForwardExpiryMonths: type.carryForwardExpiryMonths ?? 12,
      maxDaysPerRequest: type.maxDaysPerRequest ?? 0,
    });
    setTypeFormOpen(true);
  };

  const deleteType = async (type) => {
    if (!window.confirm(`Delete ${type.name}? Types with leave history can only be deactivated.`)) return;
    setError('');
    try {
      await api.delete(`/leaves/types/${type._id}`);
      setNotice('Leave type deleted.');
      await refresh();
    } catch (deleteError) {
      setError(getErrorMessage(deleteError, 'Unable to delete leave type.'));
    }
  };

  const updateApplication = async (application, status) => {
    const remarks = window.prompt(`Remarks for ${status.toLowerCase()} this request:`, '');
    if (remarks === null) return;
    if (!remarks.trim()) {
      setError('Remarks are required for an application decision.');
      return;
    }
    setError('');
    setNotice('');
    try {
      await api.put(`/leaves/applications/${application._id}/status`, { status, remarks: remarks.trim() });
      setNotice(`Leave request ${status.toLowerCase()}.`);
      await Promise.all([loadApplications(), loadBalancesAndHistory()]);
    } catch (updateError) {
      setError(getErrorMessage(updateError, 'Unable to update leave request.'));
    }
  };

  const submitAllocation = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const payload = {
        leaveType: allocationForm.leaveType,
        year: Number(allocationForm.year),
        amount: Number(allocationForm.amount),
        reason: allocationForm.reason.trim(),
        batchKey: allocationForm.batchKey,
        ...(allocationForm.target === 'all' ? { allEmployees: true } : {}),
        ...(allocationForm.target === 'employee' ? { employeeIds: allocationForm.employeeIds } : {}),
        ...(allocationForm.target === 'department' ? { departmentIds: allocationForm.departmentIds } : {}),
      };
      const { data } = await api.post('/leaves/allocations', payload);
      setNotice(data.message || 'Allocation completed.');
      setAllocationForm((current) => ({ ...current, amount: '', reason: '', batchKey: makeBatchKey() }));
      await refresh();
    } catch (submitError) {
      setError(getErrorMessage(submitError, 'Unable to allocate leave.'));
    } finally {
      setSaving(false);
    }
  };

  const adjustBalance = async (balance) => {
    const amount = window.prompt(`Adjustment in days for ${balance.employee?.fullName} (${balance.leaveType?.name}). Use a negative amount to reduce.`, '1');
    if (amount === null) return;
    const reason = window.prompt('Reason for this adjustment:', '');
    if (reason === null) return;
    if (!reason.trim()) {
      setError('A reason is required for a balance adjustment.');
      return;
    }
    setError('');
    try {
      await api.patch(`/leaves/balances/${balance._id}/adjust`, { amount: Number(amount), reason: reason.trim() });
      setNotice('Leave balance adjusted.');
      await loadBalancesAndHistory();
    } catch (adjustError) {
      setError(getErrorMessage(adjustError, 'Unable to adjust leave balance.'));
    }
  };

  const editAllocation = async (allocation) => {
    const amount = window.prompt('Updated allocation amount in days:', String(allocation.amount));
    if (amount === null) return;
    const reason = window.prompt('Reason for this allocation change:', allocation.reason || '');
    if (reason === null) return;
    try {
      await api.put(`/leaves/allocations/${allocation._id}`, { amount: Number(amount), reason });
      setNotice('Allocation updated.');
      await loadBalancesAndHistory();
    } catch (editError) {
      setError(getErrorMessage(editError, 'Unable to update allocation.'));
    }
  };

  const deleteAllocation = async (allocation) => {
    if (!window.confirm(`Remove ${allocation.amount} day(s) allocated to ${allocation.employee?.fullName}?`)) return;
    try {
      await api.delete(`/leaves/allocations/${allocation._id}`);
      setNotice('Allocation removed.');
      await loadBalancesAndHistory();
    } catch (deleteError) {
      setError(getErrorMessage(deleteError, 'Unable to remove allocation.'));
    }
  };

  const runYearlyPolicy = async () => {
    if (!window.confirm(`Allocate the annual policy for ${currentYear} to employees without an existing balance?`)) return;
    setError('');
    try {
      const { data } = await api.post('/leaves/policies/allocate-year', { year: currentYear });
      setNotice(`Annual policy run complete: ${data.data.allocated} allocation(s) created.`);
      await refresh();
    } catch (policyError) {
      setError(getErrorMessage(policyError, 'Unable to run yearly policy allocation.'));
    }
  };

  const availableCount = balances.reduce((total, balance) => total + Number(balance.available || 0), 0);

  if (loading) return <div className="section-panel">Loading leave management...</div>;

  return (
    <div className="section-panel">
      <div className="page-header">
        <div>
          <h3>Leave Management</h3>
          <p className="text-muted mb-0">Manage requests, yearly balances, policies, and allocation history.</p>
        </div>
        <button type="button" className="btn btn-outline-primary" onClick={refresh}>Refresh</button>
      </div>

      {error && <div className="alert alert-danger" role="alert">{error}</div>}
      {notice && <div className="alert alert-success" role="status">{notice}</div>}

      <div className="portal-summary-grid mb-4">
        <article className="portal-summary-card"><div><small>Active leave types</small><strong>{types.filter((type) => type.isActive !== false).length}</strong></div></article>
        <article className="portal-summary-card"><div><small>Pending requests</small><strong>{applications.filter((application) => application.status === 'Pending').length}</strong></div></article>
        <article className="portal-summary-card"><div><small>Balances in this view</small><strong>{balances.length}</strong></div></article>
        <article className="portal-summary-card"><div><small>Available days in this view</small><strong>{availableCount}</strong></div></article>
      </div>

      <div className="d-flex flex-wrap gap-2 mb-4" role="tablist" aria-label="Leave management sections">
        {availableTabs.map(([tab, label]) => (
          <button key={tab} type="button" className={`btn ${activeTab === tab ? 'btn-primary' : 'btn-outline-primary'}`} onClick={() => setActiveTab(tab)}>
            {label}
          </button>
        ))}
      </div>

      {activeTab === 'requests' && (
        <section>
          <div className="row g-2 mb-3">
            <div className="col-md-6"><label className="visually-hidden" htmlFor="leave-search">Search employees</label><input id="leave-search" className="form-control" placeholder="Search employee name or ID" value={search} onChange={(event) => { setSearch(event.target.value); setPagination((current) => ({ ...current, page: 1 })); }} /></div>
            <div className="col-md-3"><label className="visually-hidden" htmlFor="leave-status-filter">Filter by status</label><select id="leave-status-filter" className="form-select" value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setPagination((current) => ({ ...current, page: 1 })); }}><option value="">All statuses</option><option>Pending</option><option>Approved</option><option>Rejected</option><option>Cancelled</option></select></div>
            <div className="col-md-3"><label className="visually-hidden" htmlFor="leave-year-filter">Filter year</label><input id="leave-year-filter" type="number" className="form-control" min="2000" max="9999" value={yearFilter} onChange={(event) => { setYearFilter(event.target.value); setPagination((current) => ({ ...current, page: 1 })); }} /></div>
          </div>
          <div className="table-responsive">
            <ExportExcelButton fileName="leave-requests" sheetName="Requests" visible={canExportRequests} disabled={!applications.length} />
            <table className="table align-middle">
              <thead><tr><th className="table-expand-heading" data-export-ignore><span className="visually-hidden">Details</span></th><th>Employee</th><th>Type</th><th>Dates</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>
                {applications.map((application) => (
                  <ExpandableTableRow
                    key={application._id}
                    label={application.employee?.fullName || 'leave request'}
                    colSpan={6}
                    details={[
                      { label: 'Days', value: application.days },
                      { label: 'Reason', value: application.reason || '—' },
                      { label: 'Remarks', value: application.remarks || '—' },
                      { label: 'Record timestamps', value: <RecordTimestamps record={application} showSubmitted /> },
                    ]}
                  >
                    <td>{application.employee?.fullName || '—'}<small className="d-block text-muted">{application.employee?.employeeCode}</small></td>
                    <td>{application.leaveType?.name || '—'}</td>
                    <td>{formatDateInIST(application.startDate)} – {formatDateInIST(application.endDate)}{application.leaveUnit === 'Half Day' && <small className="d-block text-muted">{application.halfDayPeriod} half day</small>}</td>
                    <td><span className={`status-badge ${application.status === 'Approved' ? 'success' : application.status === 'Pending' ? 'warning' : 'danger'}`}>{application.status}</span></td>
                    <td>
                      {application.status === 'Pending' && <div className="d-flex gap-1">
                        {canApproveRequests && <button type="button" className="btn btn-sm btn-success" onClick={() => updateApplication(application, 'Approved')}>Approve</button>}
                        {canRejectRequests && <button type="button" className="btn btn-sm btn-outline-danger" onClick={() => updateApplication(application, 'Rejected')}>Reject</button>}
                        {canCancelRequests && <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => updateApplication(application, 'Cancelled')}>Cancel</button>}
                      </div>}
                      {application.status === 'Approved' && canCancelRequests && <button type="button" className="btn btn-sm btn-outline-danger" onClick={() => updateApplication(application, 'Cancelled')}>Cancel approved leave</button>}
                    </td>
                  </ExpandableTableRow>
                ))}
                {!applications.length && <tr><td colSpan="6" className="text-center text-muted py-4">No leave requests match these filters.</td></tr>}
              </tbody>
            </table>
          </div>
          <div className="d-flex justify-content-between align-items-center">
            <span className="text-muted">{pagination.total || 0} request(s)</span>
            <div className="d-flex gap-2"><button type="button" className="btn btn-sm btn-outline-secondary" disabled={(pagination.page || 1) <= 1} onClick={() => setPagination((current) => ({ ...current, page: current.page - 1 }))}>Previous</button><span className="align-self-center">{pagination.page || 1} / {pagination.pages || 1}</span><button type="button" className="btn btn-sm btn-outline-secondary" disabled={(pagination.page || 1) >= (pagination.pages || 1)} onClick={() => setPagination((current) => ({ ...current, page: current.page + 1 }))}>Next</button></div>
          </div>
        </section>
      )}

      {activeTab === 'balances' && (
        <section>
          <div className="d-flex flex-wrap justify-content-between align-items-end gap-3 mb-3">
            <div><label htmlFor="balance-search" className="form-label">Search employees</label><input id="balance-search" className="form-control" placeholder="Name or employee ID" value={search} onChange={(event) => { setSearch(event.target.value); setBalancePagination((current) => ({ ...current, page: 1 })); }} /></div>
            {hasPermission(user, 'leave-balances', 'approve') && <button type="button" className="btn btn-primary" onClick={runYearlyPolicy}>Run {currentYear} annual policy</button>}
          </div>
          <div className="table-responsive">
            <ExportExcelButton fileName="leave-balances" sheetName="Balances" visible={canExportBalances} disabled={!balances.length} />
            <table className="table align-middle">
              <thead><tr><th className="table-expand-heading" data-export-ignore><span className="visually-hidden">Details</span></th><th>Employee</th><th>Type</th><th>Available</th><th>Adjust</th></tr></thead>
              <tbody>
                {balances.map((balance) => (
                  <ExpandableTableRow
                    key={balance._id}
                    label={balance.employee?.fullName || 'leave balance'}
                    colSpan={5}
                    details={[
                      { label: 'Year', value: balance.year },
                      { label: 'Allocated', value: balance.allocated + balance.carriedForward },
                      { label: 'Used', value: balance.used },
                      { label: 'Pending', value: balance.pending },
                      { label: 'Record timestamps', value: <RecordTimestamps record={balance} /> },
                    ]}
                  >
                    <td>{balance.employee?.fullName || '—'}<small className="d-block text-muted">{balance.employee?.employeeCode}</small></td>
                    <td>{balance.leaveType?.name || '—'}</td><td><strong>{balance.available}</strong></td>
                    <td>{canEditBalances && <button type="button" className="btn btn-sm btn-outline-primary" onClick={() => adjustBalance(balance)}>Adjust</button>}</td>
                  </ExpandableTableRow>
                ))}
                {!balances.length && <tr><td colSpan="5" className="text-center text-muted py-4">No balances found for this year. Run the annual policy or allocate leave.</td></tr>}
              </tbody>
            </table>
          </div>
          <div className="d-flex justify-content-end align-items-center gap-2 mb-4"><span>{balancePagination.page || 1} / {balancePagination.pages || 1}</span><button type="button" className="btn btn-sm btn-outline-secondary" disabled={(balancePagination.page || 1) <= 1} onClick={() => setBalancePagination((current) => ({ ...current, page: current.page - 1 }))}>Previous</button><button type="button" className="btn btn-sm btn-outline-secondary" disabled={(balancePagination.page || 1) >= (balancePagination.pages || 1)} onClick={() => setBalancePagination((current) => ({ ...current, page: current.page + 1 }))}>Next</button></div>

          {canCreateBalances && canViewTypes && (
            <div className="card p-3 mb-4">
            <h4>Allocate leave</h4>
            <form onSubmit={submitAllocation}>
              <div className="row g-3">
                <div className="col-md-3"><label htmlFor="allocation-type" className="form-label">Leave type</label><select id="allocation-type" className="form-select" value={allocationForm.leaveType} onChange={(event) => setAllocationForm({ ...allocationForm, leaveType: event.target.value })} required><option value="">Select type</option>{types.filter((type) => type.isActive !== false).map((type) => <option key={type._id} value={type._id}>{type.name}</option>)}</select></div>
                <div className="col-md-2"><label htmlFor="allocation-year" className="form-label">Year</label><input id="allocation-year" type="number" className="form-control" min="2000" max="9999" value={allocationForm.year} onChange={(event) => setAllocationForm({ ...allocationForm, year: event.target.value })} required /></div>
                <div className="col-md-2"><label htmlFor="allocation-amount" className="form-label">Days (+/-)</label><input id="allocation-amount" type="number" className="form-control" step="0.5" min="-365" max="365" value={allocationForm.amount} onChange={(event) => setAllocationForm({ ...allocationForm, amount: event.target.value })} required /></div>
                <div className="col-md-5"><label htmlFor="allocation-reason" className="form-label">Reason</label><input id="allocation-reason" className="form-control" maxLength="1000" value={allocationForm.reason} onChange={(event) => setAllocationForm({ ...allocationForm, reason: event.target.value })} required /></div>
                <div className="col-md-4"><label htmlFor="allocation-target" className="form-label">Allocate to</label><select id="allocation-target" className="form-select" value={allocationForm.target} onChange={(event) => setAllocationForm({ ...allocationForm, target: event.target.value, employeeIds: [], departmentIds: [] })}><option value="all">All active employees</option><option value="department">Department</option><option value="employee">Employees</option></select></div>
                {allocationForm.target === 'department' && <div className="col-md-8"><label htmlFor="allocation-departments" className="form-label">Departments (select multiple)</label><select id="allocation-departments" multiple className="form-select" value={allocationForm.departmentIds} onChange={(event) => setAllocationForm({ ...allocationForm, departmentIds: Array.from(event.target.selectedOptions, (option) => option.value) })}>{departments.filter((department) => department.isActive !== false).map((department) => <option key={department._id} value={department._id}>{department.name}</option>)}</select></div>}
                {allocationForm.target === 'employee' && <div className="col-md-8"><label htmlFor="allocation-employees" className="form-label">Employees (select multiple)</label><select id="allocation-employees" multiple className="form-select" value={allocationForm.employeeIds} onChange={(event) => setAllocationForm({ ...allocationForm, employeeIds: Array.from(event.target.selectedOptions, (option) => option.value) })}>{employees.filter((employee) => !employee.isDeleted && employee.employmentStatus !== 'Inactive' && employee.employmentStatus !== 'Terminated').map((employee) => <option key={employee._id} value={employee._id}>{employee.fullName} · {employee.employeeCode}</option>)}</select></div>}
              </div>
              <button type="submit" className="btn btn-primary mt-3" disabled={saving}>{saving ? 'Allocating...' : 'Apply allocation'}</button>
            </form>
            </div>
          )}

          <h4>Allocation history</h4>
          <div className="table-responsive">
            <ExportExcelButton fileName="leave-allocation-history" sheetName="Allocations" visible={canExportBalances} disabled={!allocations.length} />
            <table className="table align-middle">
              <thead><tr><th className="table-expand-heading" data-export-ignore><span className="visually-hidden">Details</span></th><th>Employee</th><th>Type</th><th>Days</th><th>Actions</th></tr></thead>
              <tbody>{allocations.map((allocation) => (
                <ExpandableTableRow
                  key={allocation._id}
                  label={allocation.employee?.fullName || 'leave allocation'}
                  colSpan={5}
                  details={[
                    { label: 'Year', value: allocation.year },
                    { label: 'Reason', value: allocation.reason || allocation.source },
                    { label: 'Record timestamps', value: <RecordTimestamps record={allocation} /> },
                  ]}
                >
                  <td>{allocation.employee?.fullName || '—'}</td>
                  <td>{allocation.leaveType?.name || '—'}</td>
                  <td>{allocation.amount > 0 ? '+' : ''}{allocation.amount}</td>
                  <td><div className="d-flex gap-2">{canEditBalances && <button type="button" className="btn btn-sm btn-outline-primary" onClick={() => editAllocation(allocation)}>Edit</button>}{canDeleteBalances && <button type="button" className="btn btn-sm btn-outline-danger" onClick={() => deleteAllocation(allocation)}>Delete</button>}</div></td>
                </ExpandableTableRow>
              ))}</tbody>
            </table>
            {!allocations.length && <div className="empty-state">No allocation history is available.</div>}
          </div>
        </section>
      )}

      {activeTab === 'types' && (
        <section>
          <div className="d-flex justify-content-between align-items-center mb-3"><h4 className="mb-0">Leave types and yearly policies</h4>{canCreateTypes && <button type="button" className="btn btn-primary" onClick={() => { setEditingTypeId(''); setTypeForm(emptyType); setTypeFormOpen((open) => !open); }}>{typeFormOpen ? 'Close form' : 'Add leave type'}</button>}</div>
          {typeFormOpen && (editingTypeId ? canEditTypes : canCreateTypes) && <form className="card p-3 mb-4" onSubmit={submitType}>
            <h5>{editingTypeId ? 'Edit leave type' : 'Create leave type'}</h5>
            <div className="row g-3">
              <div className="col-md-3"><label htmlFor="type-name" className="form-label">Name</label><input id="type-name" className="form-control" value={typeForm.name} onChange={(event) => setTypeForm({ ...typeForm, name: event.target.value })} required /></div>
              <div className="col-md-2"><label htmlFor="type-code" className="form-label">Code</label><input id="type-code" className="form-control" value={typeForm.code} onChange={(event) => setTypeForm({ ...typeForm, code: event.target.value })} required maxLength="12" /></div>
              <div className="col-md-2"><label htmlFor="type-days" className="form-label">Annual days</label><input id="type-days" type="number" min="0" step="0.5" className="form-control" value={typeForm.duration} onChange={(event) => setTypeForm({ ...typeForm, duration: event.target.value })} required /></div>
              <div className="col-md-5"><label htmlFor="type-description" className="form-label">Description</label><input id="type-description" className="form-control" value={typeForm.description} onChange={(event) => setTypeForm({ ...typeForm, description: event.target.value })} /></div>
              <div className="col-md-3"><label htmlFor="type-carry" className="form-label">Maximum carry-forward days</label><input id="type-carry" type="number" min="0" step="0.5" className="form-control" value={typeForm.maxCarryForward} onChange={(event) => setTypeForm({ ...typeForm, maxCarryForward: event.target.value })} /></div>
              <div className="col-md-3"><label htmlFor="type-expiry" className="form-label">Carry-forward expiry (months)</label><input id="type-expiry" type="number" min="1" max="12" className="form-control" value={typeForm.carryForwardExpiryMonths} onChange={(event) => setTypeForm({ ...typeForm, carryForwardExpiryMonths: event.target.value })} /></div>
              <div className="col-md-3"><label htmlFor="type-limit" className="form-label">Max days per request (0 = unlimited)</label><input id="type-limit" type="number" min="0" step="0.5" className="form-control" value={typeForm.maxDaysPerRequest} onChange={(event) => setTypeForm({ ...typeForm, maxDaysPerRequest: event.target.value })} /></div>
              <div className="col-12 d-flex flex-wrap gap-4">
                <div className="form-check"><input id="type-paid" className="form-check-input" type="checkbox" checked={typeForm.isPaid} onChange={(event) => setTypeForm({ ...typeForm, isPaid: event.target.checked })} /><label htmlFor="type-paid" className="form-check-label">Paid leave</label></div>
                <div className="form-check"><input id="type-carry-enabled" className="form-check-input" type="checkbox" checked={typeForm.carryForward} onChange={(event) => setTypeForm({ ...typeForm, carryForward: event.target.checked })} /><label htmlFor="type-carry-enabled" className="form-check-label">Allow carry-forward</label></div>
                <div className="form-check"><input id="type-active" className="form-check-input" type="checkbox" checked={typeForm.isActive} onChange={(event) => setTypeForm({ ...typeForm, isActive: event.target.checked })} /><label htmlFor="type-active" className="form-check-label">Active</label></div>
              </div>
            </div>
            <div className="d-flex gap-2 mt-3"><button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Saving...' : 'Save leave type'}</button><button type="button" className="btn btn-outline-secondary" onClick={() => { setTypeFormOpen(false); setEditingTypeId(''); setTypeForm(emptyType); }}>Cancel</button></div>
          </form>}
          <div className="table-responsive">
            <ExportExcelButton fileName="leave-types" sheetName="Leave Types" visible={canExportTypes} disabled={!types.length} />
            <table className="table align-middle">
              <thead><tr><th className="table-expand-heading" data-export-ignore><span className="visually-hidden">Details</span></th><th>Name</th><th>Yearly days</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>{types.map((type) => (
                <ExpandableTableRow
                  key={type._id}
                  label={type.name}
                  colSpan={5}
                  details={[
                    { label: 'Code', value: type.code },
                    { label: 'Paid', value: type.isPaid ? 'Yes' : 'No' },
                    { label: 'Carry-forward', value: type.carryForward ? `Up to ${type.maxCarryForward} days` : 'No' },
                    { label: 'Limit per request', value: type.maxDaysPerRequest || 'Unlimited' },
                    { label: 'Record timestamps', value: <RecordTimestamps record={type} /> },
                  ]}
                >
                  <td>{type.name}</td>
                  <td>{type.duration}</td>
                  <td>{type.isActive === false ? 'Inactive' : 'Active'}</td>
                  <td><div className="d-flex gap-2">{canEditTypes && <button type="button" className="btn btn-sm btn-outline-primary" onClick={() => editType(type)}>Edit</button>}{canDeleteTypes && <button type="button" className="btn btn-sm btn-outline-danger" onClick={() => deleteType(type)}>Delete</button>}</div></td>
                </ExpandableTableRow>
              ))}</tbody>
            </table>
            {!types.length && <div className="empty-state">No leave types configured yet.</div>}
          </div>
        </section>
      )}
    </div>
  );
};

export default LeavePage;
