import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSelector } from 'react-redux';
import ExpandableTableRow from '../components/ExpandableTableRow';
import ExportExcelButton from '../components/ExportExcelButton';
import RecordTimestamps from '../components/RecordTimestamps';
import api from '../services/api';
import { formatDateInIST, formatDateTimeInIST } from '../services/dateTime';
import { hasPermission } from '../services/permissions';

const money = (value) => `₹${Number(value || 0).toLocaleString('en-IN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})}`;
const errorMessage = (error, fallback) => error.response?.data?.message || error.message || fallback;
const emptyPolicy = {
  categoryName: '', description: '', maxAmount: '', frequency: 'Monthly', assignmentType: 'All', assignedTo: '', isActive: true,
};
const statuses = ['Pending', 'Approved', 'Partially Approved', 'Rejected', 'Cancelled', 'Paid'];

const ClaimsPage = () => {
  const user = useSelector((state) => state.auth.user);
  const can = (key, action) => hasPermission(user, key, action);
  const canViewClaims = can('claims', 'view');
  const canViewPolicies = can('claim-policies', 'view');
  const canViewReports = can('claim-reports', 'view');
  const availableTabs = useMemo(() => [
    ...(canViewClaims ? [['claims', 'Claims']] : []),
    ...(canViewPolicies ? [['policies', 'Categories & policies']] : []),
    ...(canViewReports ? [['reports', 'Employee reports']] : []),
  ], [canViewClaims, canViewPolicies, canViewReports]);
  const [claims, setClaims] = useState([]);
  const [policies, setPolicies] = useState([]);
  const [options, setOptions] = useState({ employees: [], departments: [], designations: [] });
  const [summary, setSummary] = useState({ total: 0, pending: 0, approved: 0, paidAmount: 0, pendingAmount: 0 });
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0 });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [tab, setTab] = useState('claims');
  const [search, setSearch] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [selected, setSelected] = useState([]);
  const [policyForm, setPolicyForm] = useState(emptyPolicy);
  const [editingPolicy, setEditingPolicy] = useState('');
  const [policyFormOpen, setPolicyFormOpen] = useState(false);
  const [payForm, setPayForm] = useState(null);
  const [payrollOptions, setPayrollOptions] = useState([]);
  const [employeeReport, setEmployeeReport] = useState([]);
  const [reportPagination, setReportPagination] = useState({ page: 1, pages: 1, total: 0 });

  const query = useMemo(() => {
    const params = new URLSearchParams({ page: String(pagination.page), limit: '20' });
    if (search) params.set('search', search);
    if (statusFilter) params.set('status', statusFilter);
    if (categoryFilter) params.set('category', categoryFilter);
    return params.toString();
  }, [pagination.page, search, statusFilter, categoryFilter]);

  const refresh = useCallback(async () => {
    setError('');
    setLoading(true);
    try {
      const [claimsResult, summaryResult, policyResult, optionsResult] = await Promise.all([
        canViewClaims ? api.get(`/claims?${query}`) : Promise.resolve(null),
        canViewClaims ? api.get('/claims/summary') : Promise.resolve(null),
        canViewPolicies ? api.get('/claims/policies') : Promise.resolve(null),
        canViewPolicies ? api.get('/claims/policies/options') : Promise.resolve(null),
      ]);
      setClaims(claimsResult?.data.data || []);
      if (claimsResult) setPagination((current) => ({ ...current, ...(claimsResult.data.pagination || {}) }));
      setSummary(summaryResult?.data.data || {});
      setPolicies(policyResult?.data.data || []);
      setOptions(optionsResult?.data.data || { employees: [], departments: [], designations: [] });
      setSelected([]);
    } catch (loadError) {
      setError(errorMessage(loadError, 'Unable to load claims.'));
    } finally {
      setLoading(false);
    }
  }, [canViewClaims, canViewPolicies, query]);

  useEffect(() => { refresh(); }, [refresh]);

  const loadEmployeeReport = useCallback(async () => {
    if (!canViewReports) {
      setEmployeeReport([]);
      return;
    }
    try {
      const { data } = await api.get(`/claims/employee-summary?page=${reportPagination.page}&limit=20`);
      setEmployeeReport(data.data || []);
      setReportPagination((current) => ({ ...current, ...(data.pagination || {}) }));
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to load employee claim reports.'));
    }
  }, [canViewReports, reportPagination.page]);

  useEffect(() => {
    if (tab === 'reports') loadEmployeeReport();
  }, [tab, loadEmployeeReport]);

  useEffect(() => {
    if (!availableTabs.some(([key]) => key === tab) && availableTabs[0]) {
      setTab(availableTabs[0][0]);
    }
  }, [availableTabs, tab]);

  const submitPolicy = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const payload = {
        ...policyForm,
        maxAmount: Number(policyForm.maxAmount),
        assignedTo: policyForm.assignmentType === 'All' ? null : policyForm.assignedTo,
      };
      if (editingPolicy) await api.put(`/claims/policies/${editingPolicy}`, payload);
      else await api.post('/claims/policies', payload);
      setPolicyForm(emptyPolicy);
      setEditingPolicy('');
      setPolicyFormOpen(false);
      setNotice(`Claim policy ${editingPolicy ? 'updated' : 'created'}.`);
      await refresh();
    } catch (saveError) {
      setError(errorMessage(saveError, 'Unable to save the claim policy.'));
    } finally {
      setSaving(false);
    }
  };

  const editPolicy = (policy) => {
    setEditingPolicy(policy._id);
    setPolicyForm({
      ...emptyPolicy,
      ...policy,
      maxAmount: String(policy.maxAmount),
      assignedTo: policy.assignedTo || '',
    });
    setPolicyFormOpen(true);
    setError('');
  };

  const deactivatePolicy = async (policy) => {
    if (!window.confirm(`Deactivate ${policy.categoryName}? Its policy history and previous claims will be kept.`)) return;
    try {
      await api.delete(`/claims/policies/${policy._id}`);
      setNotice(`${policy.categoryName} deactivated.`);
      await refresh();
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to deactivate this policy.'));
    }
  };

  const review = async (claim, status) => {
    const remarks = window.prompt(`Remarks for ${status.toLowerCase()} this claim:`, '');
    if (remarks === null) return;
    if (!remarks.trim()) {
      setError('Review remarks are required.');
      return;
    }
    let approvedAmount = Number(claim.amount);
    if (status === 'Partially Approved') {
      const response = window.prompt(`Approved amount (up to ${money(claim.amount)}):`, String(claim.amount));
      if (response === null) return;
      approvedAmount = Number(response);
    }
    setError('');
    try {
      await api.put(`/claims/${claim._id}/review`, { status, approvedAmount, remarks: remarks.trim() });
      setNotice(`Claim ${status.toLowerCase()}.`);
      await refresh();
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to review this claim.'));
    }
  };

  const bulkReview = async (status) => {
    const remarks = window.prompt(`Remarks for the ${selected.length} selected claims:`, '');
    if (remarks === null) return;
    if (!remarks.trim()) {
      setError('Review remarks are required.');
      return;
    }
    setError('');
    try {
      await api.post('/claims/bulk-review', { claimIds: selected, status, remarks: remarks.trim() });
      setNotice(`${selected.length} claims ${status.toLowerCase()}.`);
      await refresh();
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to review the selected claims.'));
    }
  };

  const payClaim = async (event) => {
    event.preventDefault();
    if (!payForm) return;
    setSaving(true);
    setError('');
    try {
      await api.put(`/claims/${payForm.claim._id}/pay`, {
        paymentDate: payForm.paymentDate,
        paymentMode: payForm.paymentMode,
        paymentReference: payForm.paymentReference,
      });
      setPayForm(null);
      setNotice('Claim marked as paid.');
      await refresh();
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to mark this claim as paid.'));
    } finally {
      setSaving(false);
    }
  };

  const loadPayrollOptions = async (claim) => {
    setError('');
    try {
      const { data } = await api.get('/claims/payroll-options');
      setPayrollOptions((data.data || []).filter((payroll) => (
        String(payroll.employee?._id) === String(claim.employee?._id || claim.employee)
      )));
      setPayForm({ claim, payrollId: '' });
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to load payroll runs.'));
    }
  };

  const linkToPayroll = async (event) => {
    event.preventDefault();
    if (!payForm?.payrollId) {
      setError('Select a payroll run.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await api.put(`/claims/${payForm.claim._id}/payroll`, { payrollId: payForm.payrollId });
      setPayForm(null);
      setNotice('Claim linked to payroll; it will be marked paid when that payroll is paid.');
      await refresh();
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to link this claim to payroll.'));
    } finally {
      setSaving(false);
    }
  };

  const downloadPdf = async () => {
    setError('');
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.set('status', statusFilter);
      if (categoryFilter) params.set('category', categoryFilter);
      const { data } = await api.get(`/claims/export.pdf?${params}`, { responseType: 'blob' });
      const url = URL.createObjectURL(data);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'claim-report.pdf';
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (downloadError) {
      setError(errorMessage(downloadError, 'Unable to export the claim report.'));
    }
  };

  const downloadReceipt = async (claim) => {
    try {
      const { data } = await api.get(`/claims/${claim._id}/receipt`, { responseType: 'blob' });
      const url = URL.createObjectURL(data);
      const link = document.createElement('a');
      link.href = url;
      link.download = claim.receipt?.fileName || 'claim-receipt';
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (downloadError) {
      setError(errorMessage(downloadError, 'Unable to download the receipt.'));
    }
  };

  const viewReceipt = async (claim) => {
    try {
      const { data } = await api.get(`/claims/${claim._id}/receipt?inline=true`, { responseType: 'blob' });
      const url = URL.createObjectURL(data);
      const link = document.createElement('a');
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (downloadError) {
      setError(errorMessage(downloadError, 'Unable to view the receipt.'));
    }
  };

  const removeReceipt = async (claim) => {
    if (!window.confirm('Permanently delete this receipt?')) return;
    setError('');
    setNotice('');
    try {
      const { data } = await api.delete(`/claims/${claim._id}/receipt`);
      setNotice(data.message || 'Receipt deleted.');
      await refresh();
    } catch (deleteError) {
      setError(errorMessage(deleteError, 'Unable to delete the receipt.'));
    }
  };

  const targetOptions = policyForm.assignmentType === 'Employee'
    ? options.employees.map((item) => ({ id: item._id, label: `${item.fullName} (${item.employeeCode})` }))
    : policyForm.assignmentType === 'Department'
      ? options.departments.map((item) => ({ id: item._id, label: item.name }))
      : options.designations.map((item) => ({ id: item._id, label: item.title || item.name }));
  const getAssignmentLabel = (policy) => {
    if (policy.assignmentType === 'All') return 'All employees';
    const records = {
      Employee: options.employees,
      Department: options.departments,
      Designation: options.designations,
    }[policy.assignmentType] || [];
    const target = records.find((item) => String(item._id) === String(policy.assignedTo));
    const name = policy.assignmentType === 'Employee'
      ? `${target?.fullName || ''} (${target?.employeeCode || ''})`
      : target?.name || target?.title || '';
    return `${policy.assignmentType}: ${name || String(policy.assignedTo)}`;
  };

  return (
    <div className="section-panel">
      <div className="page-header">
        <div><h3>Claim Management</h3><p className="text-muted mb-0">Manage claim policies, reviews, and reimbursements.</p></div>
        <div className="d-flex gap-2">
          {tab === 'policies' && can('claim-policies', 'create') && (
            <button type="button" className="btn btn-primary" onClick={() => {
              setEditingPolicy('');
              setPolicyForm(emptyPolicy);
              setPolicyFormOpen((open) => !open);
            }}>{policyFormOpen ? 'Close form' : 'Add policy'}</button>
          )}
          {tab !== 'policies' && canViewReports && can('claim-reports', 'export') && <button type="button" className="btn btn-outline-danger" onClick={downloadPdf}>Export PDF</button>}
        </div>
      </div>
      {error && <div className="alert alert-danger">{error}</div>}
      {notice && <div className="alert alert-success">{notice}</div>}

      {canViewClaims && <div className="row g-3 mb-4">
        <div className="col-md-3"><div className="card p-3 h-100"><small className="text-muted">Total claims</small><strong className="fs-4">{summary.total || 0}</strong></div></div>
        <div className="col-md-3"><div className="card p-3 h-100"><small className="text-muted">Awaiting review</small><strong className="fs-4">{summary.pending || 0}</strong></div></div>
        <div className="col-md-3"><div className="card p-3 h-100"><small className="text-muted">Pending claim amount</small><strong className="fs-4">{money(summary.pendingAmount)}</strong></div></div>
        <div className="col-md-3"><div className="card p-3 h-100"><small className="text-muted">Paid reimbursements</small><strong className="fs-4">{money(summary.paidAmount)}</strong></div></div>
      </div>}

      <div className="btn-group mb-3" role="group" aria-label="Claim management sections">
        {availableTabs.map(([key, label]) => (
          <button key={key} type="button" className={`btn ${tab === key ? 'btn-primary' : 'btn-outline-primary'}`} onClick={() => setTab(key)}>{label}</button>
        ))}
      </div>

      {tab === 'policies' && <>
        {policyFormOpen && <form className="card p-3 mb-4" onSubmit={submitPolicy}>
          <h5>{editingPolicy ? 'Edit claim policy' : 'Create claim policy'}</h5>
          <div className="row g-3">
            <div className="col-md-4"><label className="form-label" htmlFor="claim-category-name">Category</label><input id="claim-category-name" className="form-control" maxLength="100" value={policyForm.categoryName} onChange={(event) => setPolicyForm({ ...policyForm, categoryName: event.target.value })} required /></div>
            <div className="col-md-3"><label className="form-label" htmlFor="claim-limit">Maximum amount (₹)</label><input id="claim-limit" className="form-control" type="number" min="0.01" step="0.01" value={policyForm.maxAmount} onChange={(event) => setPolicyForm({ ...policyForm, maxAmount: event.target.value })} required /></div>
            <div className="col-md-2"><label className="form-label" htmlFor="claim-frequency">Frequency</label><select id="claim-frequency" className="form-select" value={policyForm.frequency} onChange={(event) => setPolicyForm({ ...policyForm, frequency: event.target.value })}>{['Per Claim', 'Monthly', 'Quarterly', 'Yearly'].map((frequency) => <option key={frequency}>{frequency}</option>)}</select></div>
            <div className="col-md-3"><label className="form-label" htmlFor="claim-assignment">Assign to</label><select id="claim-assignment" className="form-select" value={policyForm.assignmentType} onChange={(event) => setPolicyForm({ ...policyForm, assignmentType: event.target.value, assignedTo: '' })}>{['All', 'Employee', 'Department', 'Designation'].map((target) => <option key={target} value={target}>{target === 'All' ? 'All employees' : target}</option>)}</select></div>
            {policyForm.assignmentType !== 'All' && <div className="col-md-4"><label className="form-label" htmlFor="claim-assigned-to">{policyForm.assignmentType}</label><select id="claim-assigned-to" className="form-select" value={policyForm.assignedTo} onChange={(event) => setPolicyForm({ ...policyForm, assignedTo: event.target.value })} required><option value="">Select {policyForm.assignmentType.toLowerCase()}</option>{targetOptions.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}</select></div>}
            <div className="col-12"><label className="form-label" htmlFor="claim-policy-description">Description / policy notes</label><textarea id="claim-policy-description" className="form-control" rows="2" maxLength="1000" value={policyForm.description} onChange={(event) => setPolicyForm({ ...policyForm, description: event.target.value })} /></div>
            {editingPolicy && <div className="col-md-3 form-check ms-2"><input id="claim-policy-active" className="form-check-input" type="checkbox" checked={Boolean(policyForm.isActive)} onChange={(event) => setPolicyForm({ ...policyForm, isActive: event.target.checked })} /><label className="form-check-label" htmlFor="claim-policy-active">Policy active</label></div>}
          </div>
          <div className="mt-3 d-flex gap-2"><button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save policy'}</button><button type="button" className="btn btn-outline-secondary" onClick={() => { setPolicyFormOpen(false); setEditingPolicy(''); }}>Cancel</button></div>
        </form>}
        {!policies.length ? <div className="empty-state">No claim policies configured. Add a category to make it available to assigned employees.</div> : (
          <div className="table-responsive">
            <table className="table align-middle"><thead><tr><th className="table-expand-heading" data-export-ignore><span className="visually-hidden">Details</span></th><th>Category</th><th>Limit</th><th>Frequency</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>{policies.map((policy) => (
                <ExpandableTableRow
                  key={policy._id}
                  label={policy.categoryName}
                  colSpan={6}
                  details={[
                    { label: 'Description', value: policy.description || '—' },
                    { label: 'Assignment', value: getAssignmentLabel(policy) },
                    { label: 'Record timestamps', value: <RecordTimestamps record={policy} /> },
                    { label: 'Policy history', value: <details><summary>{policy.history?.length || 0} changes</summary><ul className="mb-0 mt-1 ps-3">{(policy.history || []).slice().reverse().map((entry, index) => <li key={`${entry.changedAt}-${index}`}><strong>{entry.action}</strong> · {entry.changedAt ? formatDateTimeInIST(entry.changedAt) : '—'} · {entry.changedBy?.name || 'Admin'}{entry.snapshot?.maxAmount !== undefined ? ` · Limit ₹${Number(entry.snapshot.maxAmount).toLocaleString('en-IN')}` : ''}</li>)}</ul></details> },
                  ]}
                >
                  <td><strong>{policy.categoryName}</strong></td>
                  <td className="table-currency">{money(policy.maxAmount)}</td>
                  <td>{policy.frequency}</td>
                  <td><span className={`status-badge ${policy.isActive ? 'success' : 'danger'}`}>{policy.isActive ? 'Active' : 'Inactive'}</span></td>
                  <td><div className="d-flex gap-2">{can('claim-policies', 'edit') && <button type="button" className="btn btn-sm btn-outline-primary" onClick={() => editPolicy(policy)}>Edit</button>}{policy.isActive && can('claim-policies', 'delete') && <button type="button" className="btn btn-sm btn-outline-danger" onClick={() => deactivatePolicy(policy)}>Deactivate</button>}</div></td>
                </ExpandableTableRow>
              ))}</tbody>
            </table>
          </div>
        )}
      </>}

      {tab === 'claims' && <>
        <div className="row g-2 mb-3">
          <div className="col-md-4"><form className="d-flex gap-2" onSubmit={(event) => { event.preventDefault(); setPagination((current) => ({ ...current, page: 1 })); setSearch(searchInput.trim()); }}><input type="search" className="form-control" placeholder="Search employee or employee code" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} /><button className="btn btn-outline-primary" type="submit">Search</button></form></div>
          <div className="col-md-3"><select className="form-select" aria-label="Filter by status" value={statusFilter} onChange={(event) => { setPagination((current) => ({ ...current, page: 1 })); setStatusFilter(event.target.value); }}><option value="">All statuses</option>{statuses.map((status) => <option key={status}>{status}</option>)}</select></div>
          <div className="col-md-3"><select className="form-select" aria-label="Filter by category" value={categoryFilter} onChange={(event) => { setPagination((current) => ({ ...current, page: 1 })); setCategoryFilter(event.target.value); }}><option value="">All categories</option>{policies.map((policy) => <option key={policy._id} value={policy._id}>{policy.categoryName}</option>)}</select></div>
          <div className="col-md-2"><button type="button" className="btn btn-outline-secondary w-100" onClick={refresh} disabled={loading}>Refresh</button></div>
        </div>
        {selected.length > 0 && <div className="alert alert-info d-flex align-items-center gap-2"><strong>{selected.length} pending claim(s) selected</strong>{can('claims', 'approve') && <button type="button" className="btn btn-sm btn-success" onClick={() => bulkReview('Approved')}>Approve selected</button>}{can('claims', 'reject') && <button type="button" className="btn btn-sm btn-outline-danger" onClick={() => bulkReview('Rejected')}>Reject selected</button>}</div>}
        {loading ? <div>Loading claims…</div> : claims.length === 0 ? <div className="empty-state">No claims match these filters.</div> : (
          <div className="table-responsive">
            <ExportExcelButton fileName="claim-report" sheetName="Claims" visible={can('claims', 'export')} />
            <table className="table align-middle"><thead><tr><th className="table-expand-heading" data-export-ignore><span className="visually-hidden">Details</span></th><th data-export-ignore>{(can('claims', 'approve') || can('claims', 'reject')) && <input type="checkbox" aria-label="Select pending claims on this page" checked={claims.filter((item) => item.status === 'Pending').length > 0 && claims.filter((item) => item.status === 'Pending').every((item) => selected.includes(item._id))} onChange={(event) => setSelected(event.target.checked ? claims.filter((item) => item.status === 'Pending').map((item) => item._id) : [])} />}</th><th>Employee</th><th>Category</th><th>Expense date</th><th>Claimed</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>{claims.map((claim) => (
                <ExpandableTableRow
                  key={claim._id}
                  label={claim.employee?.fullName || 'claim'}
                  colSpan={8}
                  details={[
                    { label: 'Approved amount', value: money(claim.approvedAmount) },
                    { label: 'Remarks', value: claim.remarks || '—' },
                    { label: 'Payment details', value: claim.status === 'Paid' ? `${claim.paymentMode || 'Paid'} · ${claim.paymentDate ? formatDateTimeInIST(claim.paymentDate) : '—'} · ${claim.paymentReference || '—'}` : claim.payroll ? 'Payroll linked' : '—' },
                    { label: 'Record timestamps', value: <RecordTimestamps record={claim} showSubmitted /> },
                    { label: 'Receipt', value: claim.receipt?.fileName && (can('claims', 'download') || can('claims', 'delete')) ? <div className="d-flex gap-1">{can('claims', 'download') && <><button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => viewReceipt(claim)}>View</button><button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => downloadReceipt(claim)}>Download</button></>}{can('claims', 'delete') && <button type="button" className="btn btn-sm btn-outline-danger" onClick={() => removeReceipt(claim)}>Delete</button>}</div> : '—' },
                    { label: 'Audit history', value: <details><summary>{claim.history?.length || 0} events</summary><ul className="mb-0 mt-1 ps-3">{(claim.history || []).slice().reverse().map((entry, index) => <li key={`${entry.changedAt}-${index}`}><strong>{entry.status}</strong> · {entry.changedAt ? formatDateTimeInIST(entry.changedAt) : '—'} · {entry.changedBy?.name || 'User'}{entry.remarks ? ` · ${entry.remarks}` : ''}</li>)}</ul></details> },
                  ]}
                >
                <td>{claim.status === 'Pending' && (can('claims', 'approve') || can('claims', 'reject')) && <input type="checkbox" aria-label={`Select claim for ${claim.employee?.fullName}`} checked={selected.includes(claim._id)} onChange={(event) => setSelected((current) => event.target.checked ? [...current, claim._id] : current.filter((id) => id !== claim._id))} />}</td>
                <td>{claim.employee?.fullName || '—'}<div className="small text-muted">{claim.employee?.employeeCode}</div></td>
                <td>{claim.categoryName}</td><td>{formatDateInIST(claim.expenseDate)}</td>
                <td className="table-currency">{money(claim.amount)}</td>
                <td><span className={`status-badge ${['Approved', 'Paid'].includes(claim.status) ? 'success' : claim.status === 'Pending' ? 'warning' : 'danger'}`}>{claim.status}</span></td>
                <td><div className="d-flex flex-wrap gap-1">
                  {claim.status === 'Pending' && <>{can('claims', 'approve') && <><button type="button" className="btn btn-sm btn-outline-success" onClick={() => review(claim, 'Approved')}>Approve</button><button type="button" className="btn btn-sm btn-outline-primary" onClick={() => review(claim, 'Partially Approved')}>Partial</button></>}{can('claims', 'reject') && <button type="button" className="btn btn-sm btn-outline-danger" onClick={() => review(claim, 'Rejected')}>Reject</button>}</>}
                  {['Approved', 'Partially Approved'].includes(claim.status) && !claim.payroll && can('claims', 'approve') && <><button type="button" className="btn btn-sm btn-outline-success" onClick={() => setPayForm({ claim, paymentDate: new Date().toISOString().slice(0, 10), paymentMode: 'Bank Transfer', paymentReference: '' })}>Mark paid</button><button type="button" className="btn btn-sm btn-outline-primary" onClick={() => loadPayrollOptions(claim)}>Add to payroll</button></>}
                </div></td>
                </ExpandableTableRow>
              ))}</tbody>
            </table>
            <div className="d-flex justify-content-between align-items-center"><span className="small text-muted">{pagination.total} claims</span><div className="d-flex gap-2"><button type="button" className="btn btn-sm btn-outline-secondary" disabled={pagination.page <= 1} onClick={() => setPagination((current) => ({ ...current, page: current.page - 1 }))}>Previous</button><span className="align-self-center">Page {pagination.page} of {pagination.pages || 1}</span><button type="button" className="btn btn-sm btn-outline-secondary" disabled={pagination.page >= pagination.pages} onClick={() => setPagination((current) => ({ ...current, page: current.page + 1 }))}>Next</button></div></div>
          </div>
        )}
      </>}

      {tab === 'reports' && <section>
        <div className="d-flex justify-content-between align-items-center mb-2"><h5 className="mb-0">Employee-wise claim summary</h5><button type="button" className="btn btn-outline-secondary btn-sm" onClick={loadEmployeeReport}>Refresh report</button></div>
        {employeeReport.length ? <div className="table-responsive">
          <ExportExcelButton fileName="claim-employee-summary" sheetName="Employee Summary" visible={canViewReports && can('claim-reports', 'export')} />
          <table className="table align-middle"><thead><tr><th className="table-expand-heading" data-export-ignore><span className="visually-hidden">Details</span></th><th>Employee</th><th>Total claims</th><th>Claimed amount</th><th>Paid amount</th></tr></thead><tbody>
            {employeeReport.map((row) => (
              <ExpandableTableRow
                key={String(row._id)}
                label={row.employee?.fullName || 'employee claim summary'}
                colSpan={5}
                details={[
                  { label: 'Department', value: row.employee?.department?.name || '—' },
                  { label: 'Pending claims', value: row.pendingClaims },
                  { label: 'Approved amount', value: money(row.approvedAmount) },
                ]}
              >
                <td>{row.employee?.fullName || 'Employee unavailable'}<div className="small text-muted">{row.employee?.employeeCode || '—'}</div></td>
                <td>{row.totalClaims}</td>
                <td className="table-currency">{money(row.claimedAmount)}</td>
                <td className="table-currency"><strong>{money(row.paidAmount)}</strong></td>
              </ExpandableTableRow>
            ))}
          </tbody></table>
          <div className="d-flex justify-content-between align-items-center"><span className="small text-muted">{reportPagination.total} employees</span><div className="d-flex gap-2"><button type="button" className="btn btn-sm btn-outline-secondary" disabled={reportPagination.page <= 1} onClick={() => setReportPagination((current) => ({ ...current, page: current.page - 1 }))}>Previous</button><span className="align-self-center">Page {reportPagination.page} of {reportPagination.pages || 1}</span><button type="button" className="btn btn-sm btn-outline-secondary" disabled={reportPagination.page >= reportPagination.pages} onClick={() => setReportPagination((current) => ({ ...current, page: current.page + 1 }))}>Next</button></div></div>
        </div> : <div className="empty-state">No employee claim data is available yet.</div>}
      </section>}

      {payForm && <div className="modal d-block" role="dialog" aria-modal="true" aria-labelledby="claim-payment-title" style={{ background: 'rgba(0,0,0,.45)' }}><div className="modal-dialog modal-dialog-centered"><div className="modal-content"><form onSubmit={payForm.payrollId !== undefined ? linkToPayroll : payClaim}><div className="modal-header"><h5 className="modal-title" id="claim-payment-title">{payForm.payrollId !== undefined ? 'Reimburse through payroll' : 'Payment details'}</h5><button type="button" className="btn-close" aria-label="Close" onClick={() => setPayForm(null)} /></div><div className="modal-body">
        <p>{payForm.claim.categoryName} · {payForm.claim.employee?.fullName} · {money(payForm.claim.approvedAmount)}</p>
        {payForm.payrollId !== undefined ? <><label className="form-label" htmlFor="claim-payroll-select">Payroll run</label><select id="claim-payroll-select" className="form-select" value={payForm.payrollId} onChange={(event) => setPayForm({ ...payForm, payrollId: event.target.value })} required><option value="">Select payroll</option>{payrollOptions.map((payroll) => <option key={payroll._id} value={payroll._id}>{payroll.month} {payroll.year} · {payroll.employee?.fullName} ({payroll.status})</option>)}</select>{payrollOptions.length === 0 && <p className="text-muted mt-2">No open payroll runs found for this employee.</p>}</> : <div className="row g-3"><div className="col-md-6"><label className="form-label" htmlFor="claim-payment-date">Payment date</label><input id="claim-payment-date" type="date" className="form-control" value={payForm.paymentDate} onChange={(event) => setPayForm({ ...payForm, paymentDate: event.target.value })} required /></div><div className="col-md-6"><label className="form-label" htmlFor="claim-payment-mode">Payment mode</label><input id="claim-payment-mode" className="form-control" value={payForm.paymentMode} onChange={(event) => setPayForm({ ...payForm, paymentMode: event.target.value })} maxLength="100" required /></div><div className="col-12"><label className="form-label" htmlFor="claim-payment-reference">Reference number</label><input id="claim-payment-reference" className="form-control" value={payForm.paymentReference} onChange={(event) => setPayForm({ ...payForm, paymentReference: event.target.value })} maxLength="150" /></div></div>}
      </div><div className="modal-footer"><button type="button" className="btn btn-outline-secondary" onClick={() => setPayForm(null)}>Cancel</button><button type="submit" className="btn btn-primary" disabled={saving || (payForm.payrollId !== undefined && payrollOptions.length === 0)}>{saving ? 'Saving…' : payForm.payrollId !== undefined ? 'Add to payroll' : 'Mark paid'}</button></div></form></div></div></div>}
    </div>
  );
};

export default ClaimsPage;
