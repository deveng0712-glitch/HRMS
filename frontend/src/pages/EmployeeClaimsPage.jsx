import { useCallback, useEffect, useState } from 'react';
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
const emptyForm = { policyId: '', expenseDate: '', amount: '', description: '' };
const statusClass = (status) => ({
  Pending: 'warning',
  Approved: 'success',
  'Partially Approved': 'info',
  Paid: 'success',
  Rejected: 'danger',
  Cancelled: 'danger',
}[status] || 'info');

const EmployeeClaimsPage = () => {
  const user = useSelector((state) => state.auth.user);
  const can = (action) => hasPermission(user, 'employee-claims', action);
  const [data, setData] = useState({ policies: [], claims: [] });
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState('');
  const [receipt, setReceipt] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const refresh = useCallback(async (expenseDate = '') => {
    setError('');
    try {
      const params = expenseDate ? `?expenseDate=${encodeURIComponent(expenseDate)}` : '';
      const { data: response } = await api.get(`/claims/employee${params}`);
      setData(response.data || { policies: [], claims: [] });
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to load claims.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  const submit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    const payload = new FormData();
    payload.append('policyId', form.policyId);
    payload.append('expenseDate', form.expenseDate);
    payload.append('amount', form.amount);
    payload.append('description', form.description.trim());
    if (receipt) payload.append('receipt', receipt);
    try {
      if (editingId) await api.put(`/claims/employee/${editingId}`, payload);
      else await api.post('/claims/employee', payload);
      setForm(emptyForm);
      setEditingId('');
      setReceipt(null);
      setNotice(`Claim ${editingId ? 'updated' : 'submitted'} successfully.`);
      await refresh();
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to submit your claim.'));
    } finally {
      setSaving(false);
    }
  };

  const edit = (claim) => {
    setEditingId(claim._id);
    setForm({
      policyId: claim.policy?._id || '',
      expenseDate: new Date(claim.expenseDate).toISOString().slice(0, 10),
      amount: String(claim.amount),
      description: claim.description,
    });
    setReceipt(null);
    setError('');
    setNotice('');
    refresh(new Date(claim.expenseDate).toISOString().slice(0, 10));
  };

  const cancel = async (claim) => {
    if (!window.confirm('Cancel this pending claim? Its reserved claim limit will be restored.')) return;
    setError('');
    try {
      await api.patch(`/claims/employee/${claim._id}/cancel`);
      setNotice('Claim cancelled; the available limit has been restored.');
      await refresh();
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to cancel this claim.'));
    }
  };

  const downloadReceipt = async (claim) => {
    setError('');
    try {
      const { data: file } = await api.get(`/claims/employee/${claim._id}/receipt`, { responseType: 'blob' });
      const url = URL.createObjectURL(file);
      const link = document.createElement('a');
      link.href = url;
      link.download = claim.receipt?.fileName || 'claim-receipt';
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to download the receipt.'));
    }
  };

  const viewReceipt = async (claim) => {
    setError('');
    try {
      const { data: file } = await api.get(`/claims/employee/${claim._id}/receipt?inline=true`, { responseType: 'blob' });
      const url = URL.createObjectURL(file);
      const link = document.createElement('a');
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to view the receipt.'));
    }
  };

  const removeReceipt = async (claim) => {
    if (!window.confirm('Permanently delete this receipt?')) return;
    setError('');
    setNotice('');
    try {
      const { data: response } = await api.delete(`/claims/employee/${claim._id}/receipt`);
      setNotice(response.message || 'Receipt deleted.');
      await refresh();
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to delete the receipt.'));
    }
  };

  const selectedPolicy = data.policies.find((item) => item.policy._id === form.policyId);
  if (loading) return <div className="section-panel">Loading claims…</div>;

  return (
    <div className="employee-portal">
      <section className="section-panel portal-section">
        <div className="page-header"><div><h3>My Expense Claims</h3><p className="text-muted mb-0">Submit an expense, check your remaining limits, and track reimbursements.</p></div><button type="button" className="btn btn-outline-secondary" onClick={refresh}>Refresh</button></div>
        {error && <div className="alert alert-danger">{error}</div>}
        {notice && <div className="alert alert-success">{notice}</div>}

        <div className="portal-balance-grid mb-4">
          {data.policies.map(({ policy, utilized, remaining }) => <article className="portal-balance-card" key={policy._id}>
            <div><strong>{policy.categoryName}</strong><small>{policy.frequency} · Limit {money(policy.maxAmount)} · Utilized {money(utilized)}</small></div>
            <strong className="portal-balance-value">{money(remaining)}<small> available</small></strong>
          </article>)}
          {!data.policies.length && <div className="empty-state">No active claim categories have been assigned to you.</div>}
        </div>

        {(editingId ? can('edit') : can('create')) && <form className="portal-leave-form" onSubmit={submit}>
          <h4>{editingId ? 'Edit pending claim' : 'Submit expense claim'}</h4>
          <div className="row g-3">
            <div className="col-md-3"><label className="form-label" htmlFor="employee-claim-category">Claim category</label><select id="employee-claim-category" className="form-select" value={form.policyId} onChange={(event) => setForm({ ...form, policyId: event.target.value })} required><option value="">Choose category</option>{data.policies.map(({ policy, remaining }) => <option key={policy._id} value={policy._id}>{policy.categoryName} · {policy.frequency} · {money(remaining)} remaining</option>)}</select></div>
            <div className="col-md-3"><label className="form-label" htmlFor="employee-claim-date">Expense date</label><input id="employee-claim-date" type="date" className="form-control" value={form.expenseDate} onChange={(event) => { setForm({ ...form, expenseDate: event.target.value }); refresh(event.target.value); }} required /></div>
            <div className="col-md-3"><label className="form-label" htmlFor="employee-claim-amount">Amount (₹)</label><input id="employee-claim-amount" type="number" className="form-control" min="0.01" step="0.01" max={selectedPolicy?.remaining} value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value })} aria-describedby="employee-claim-limit" required /><small id="employee-claim-limit" className="form-text">{selectedPolicy ? `Available for this period: ${money(selectedPolicy.remaining)} · ${selectedPolicy.policy.frequency} limit ${money(selectedPolicy.policy.maxAmount)}` : 'Select a category to view its limit.'}</small></div>
            <div className="col-md-3"><label className="form-label" htmlFor="employee-claim-receipt">Receipt (PDF, JPG, PNG)</label><input id="employee-claim-receipt" type="file" className="form-control" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" onChange={(event) => setReceipt(event.target.files?.[0] || null)} required={!editingId} /><small className="form-text">Maximum file size: 5 MB.</small></div>
            <div className="col-12"><label className="form-label" htmlFor="employee-claim-description">Description</label><textarea id="employee-claim-description" className="form-control" maxLength="2000" rows="2" value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} required /></div>
          </div>
          {form.amount && selectedPolicy && Number(form.amount) > selectedPolicy.remaining && <div className="alert alert-warning mt-3 mb-0" role="alert">This amount exceeds your remaining {selectedPolicy.policy.frequency.toLowerCase()} limit of {money(selectedPolicy.remaining)}.</div>}
          <div className="d-flex gap-2 mt-3"><button type="submit" className="btn btn-primary" disabled={saving || !data.policies.length || Boolean(selectedPolicy && Number(form.amount) > selectedPolicy.remaining)}>{saving ? 'Saving…' : editingId ? 'Update claim' : 'Submit claim'}</button>{editingId && <button type="button" className="btn btn-outline-secondary" onClick={() => { setEditingId(''); setForm(emptyForm); setReceipt(null); }}>Stop editing</button>}</div>
        </form>}

        <h4 className="portal-subheading">Claim history</h4>
        {data.claims.length ? <div className="table-responsive"><ExportExcelButton fileName="my-claims" sheetName="Claims" visible={can('export')} /><table className="table align-middle portal-table"><thead><tr><th className="table-expand-heading" data-export-ignore><span className="visually-hidden">Details</span></th><th>Category</th><th>Expense date</th><th>Claimed</th><th>Status</th><th>Actions</th></tr></thead><tbody>
        {data.claims.map((claim) => (
          <ExpandableTableRow
            key={claim._id}
            label={claim.categoryName || 'claim'}
            colSpan={6}
            details={[
              { label: 'Description', value: claim.description },
              { label: 'Approved amount', value: money(claim.approvedAmount) },
              { label: 'Review / payment details', value: claim.remarks || (claim.status === 'Paid' ? `${claim.paymentMode || 'Paid'} · ${claim.paymentDate ? formatDateTimeInIST(claim.paymentDate) : ''} ${claim.paymentReference || ''}` : '—') },
              { label: 'Record timestamps', value: <RecordTimestamps record={claim} showSubmitted /> },
              { label: 'Receipt', value: claim.receipt?.fileName && (can('download') || (claim.status === 'Pending' && can('delete'))) ? <div className="d-flex gap-1">{can('download') && <><button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => viewReceipt(claim)}>View</button><button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => downloadReceipt(claim)}>Download</button></>}{claim.status === 'Pending' && can('delete') && <button type="button" className="btn btn-sm btn-outline-danger" onClick={() => removeReceipt(claim)}>Delete</button>}</div> : '—' },
            ]}
          >
            <td>{claim.categoryName}</td>
            <td>{formatDateInIST(claim.expenseDate)}</td>
            <td className="table-currency">{money(claim.amount)}</td>
            <td><span className={`status-badge ${statusClass(claim.status)}`}>{claim.status}</span></td>
            <td>{claim.status === 'Pending' && <div className="d-flex gap-1">{can('edit') && <button type="button" className="btn btn-sm btn-outline-primary" onClick={() => edit(claim)}>Edit</button>}{can('delete') && <button type="button" className="btn btn-sm btn-outline-danger" onClick={() => cancel(claim)}>Cancel</button>}</div>}</td>
          </ExpandableTableRow>
        ))}
        </tbody></table></div> : <div className="empty-state">You have not submitted any expense claims.</div>}
        <p className="portal-account-note">Signed in as {user?.email}. Pending claims reserve your limit; rejected and cancelled claims release it.</p>
      </section>
    </div>
  );
};

export default EmployeeClaimsPage;
