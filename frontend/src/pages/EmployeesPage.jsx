import { useEffect, useState } from 'react';
import { useSelector } from 'react-redux';
import ExpandableTableRow from '../components/ExpandableTableRow';
import ExportExcelButton from '../components/ExportExcelButton';
import RecordTimestamps from '../components/RecordTimestamps';
import api from '../services/api';
import { getTodayInIST } from '../services/dateTime';
import { hasPermission } from '../services/permissions';

const emptyForm = {
  employeeCode: '',
  fullName: '',
  email: '',
  phone: '',
  department: '',
  designation: '',
  joiningDate: '',
  employmentType: 'Full-time',
  employmentStatus: 'Active',
  gender: 'Male',
  address: '',
  emergencyContact: '',
};

const EmployeesPage = () => {
  const [employees, setEmployees] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [designations, setDesignations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [employeeLoadError, setEmployeeLoadError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [lookupsLoading, setLookupsLoading] = useState(false);
  const [lookupError, setLookupError] = useState('');
  const [error, setError] = useState('');
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState(null);
  const [accountEmployee, setAccountEmployee] = useState(null);
  const [temporaryPassword, setTemporaryPassword] = useState('');
  const [accountSubmitting, setAccountSubmitting] = useState(false);
  const [accountMessage, setAccountMessage] = useState('');
  const [employeeFileActivity, setEmployeeFileActivity] = useState('');
  const user = useSelector((state) => state.auth.user);
  const can = (action) => hasPermission(user, 'employees', action);
  const canProvisionAccounts = can('create') && ['Super Admin', 'HR Admin', 'HR Executive'].includes(user?.role);

  const activeDepartments = departments.filter((department) => department.isActive !== false);

  const fetchEmployees = async () => {
    setEmployeeLoadError('');
    try {
      const { data } = await api.get('/employees');
      setEmployees(data.data || []);
    } catch (err) {
      console.error('Fetch employees error:', err);
      setEmployeeLoadError(err.response?.data?.message || err.message || 'Unable to load employees.');
    }
  };

  const fetchLookups = async () => {
    setLookupsLoading(true);
    setLookupError('');

    const [departmentsResult, designationsResult] = await Promise.allSettled([
      api.get('/departments'),
      api.get('/designations'),
    ]);

    const failures = [];

    if (departmentsResult.status === 'fulfilled') {
      setDepartments((departmentsResult.value.data.data || []).filter((department) => department.isActive !== false));
    } else {
      setDepartments([]);
      failures.push(getLookupError('Departments', departmentsResult.reason));
      console.error('Fetch departments error:', departmentsResult.reason);
    }

    if (designationsResult.status === 'fulfilled') {
      setDesignations((designationsResult.value.data.data || []).filter((designation) => designation.isActive !== false));
    } else {
      failures.push(getLookupError('designations', designationsResult.reason));
      console.error('Fetch designations error:', designationsResult.reason);
    }

    if (failures.length) {
      setLookupError(`Unable to load lookup values. ${failures.join(' ')}`);
    }

    setLookupsLoading(false);
  };

  const getLookupError = (name, err) => {
    const status = err?.response?.status;
    if (status === 401) {
      return `${name}: your session expired. Please sign in again.`;
    }
    if (status === 403) {
      return `${name}: your account is not permitted to load this lookup.`;
    }
    return `${name}: ${err?.response?.data?.message || (err?.request ? 'API is unreachable; check that the backend is running.' : err?.message || 'request failed.')}`;
  };

  useEffect(() => {
    const loadData = async () => {
      setLoading(true);
      try {
        await Promise.all([fetchEmployees(), fetchLookups()]);
      } finally {
        setLoading(false);
      }
    };

    loadData();
  }, []);

  const handleChange = (event) => {
    const { name, value } = event.target;
    setForm((prev) => ({
      ...prev,
      [name]: value,
      ...(name === 'department' ? { designation: '' } : {}),
    }));
  };

  const handleOpenForm = async () => {
    const opening = !showForm;
    if (opening) {
      setEditingId(null);
      setForm(emptyForm);
    }
    setShowForm(opening);
    setError('');

    if (opening) {
      await fetchLookups();
    }
  };

  const handleEdit = async (employee) => {
    setEditingId(employee._id);
    setError('');
    setShowForm(true);
    setForm({
      employeeCode: employee.employeeCode || '',
      fullName: employee.fullName || '',
      email: employee.email || '',
      phone: employee.phone || '',
      department: employee.department?._id || employee.department || '',
      designation: employee.designation?._id || employee.designation || '',
      joiningDate: employee.joiningDate ? String(employee.joiningDate).slice(0, 10) : '',
      employmentType: employee.employmentType || 'Full-time',
      employmentStatus: employee.isDeleted ? 'Inactive' : employee.employmentStatus || 'Active',
      gender: employee.gender || 'Male',
      address: employee.address || '',
      emergencyContact: employee.emergencyContact || '',
    });
    await fetchLookups();
  };

  const handleCancel = () => {
    setEditingId(null);
    setForm(emptyForm);
    setError('');
    setShowForm(false);
  };

  const handleStatusChange = async (employee, employmentStatus) => {
    const action = employmentStatus === 'Inactive' ? 'Deactivate' : 'Activate';
    if (!window.confirm(`${action} ${employee.fullName}?`)) return;

    try {
      await api.put(`/employees/${employee._id}`, {
        employmentStatus,
        isDeleted: false,
      });
      if (editingId === employee._id) handleCancel();
      await fetchEmployees();
    } catch (err) {
      setError(err.response?.data?.message || err.message || `Unable to ${action.toLowerCase()} employee.`);
    }
  };

  const handleDelete = async (employee) => {
    if (!window.confirm(`Permanently delete ${employee.fullName}? This cannot be undone. Related records will remain.`)) return;

    try {
      await api.delete(`/employees/${employee._id}`);
      if (editingId === employee._id) handleCancel();
      await fetchEmployees();
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Unable to delete employee.');
    }
  };

  const uploadEmployeeFile = async (employee, file, kind) => {
    if (!file) return;
    const activity = `${employee._id}-${kind}`;
    setEmployeeFileActivity(activity);
    setError('');
    const payload = new FormData();
    payload.append(kind === 'photo' ? 'photo' : 'document', file);
    try {
      await api.post(`/employees/${employee._id}/${kind === 'photo' ? 'photo' : 'documents'}`, payload);
      await fetchEmployees();
    } catch (requestError) {
      setError(requestError.response?.data?.message || requestError.message || `Unable to upload the employee ${kind}.`);
    } finally {
      setEmployeeFileActivity('');
    }
  };

  const accessEmployeeFile = async (employee, file, inline = false) => {
    setError('');
    try {
      const { data } = await api.get(
        `/employees/${employee._id}/files/${file._id}${inline ? '?inline=true' : ''}`,
        { responseType: 'blob' }
      );
      const url = URL.createObjectURL(data);
      const link = document.createElement('a');
      link.href = url;
      if (inline) {
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
      } else {
        link.download = file.fileName;
      }
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (requestError) {
      setError(requestError.response?.data?.message || requestError.message || 'Unable to access the employee file.');
    }
  };

  const deleteEmployeeFile = async (employee, file, kind) => {
    if (!window.confirm(`Permanently delete ${file.fileName}?`)) return;
    setEmployeeFileActivity(`${employee._id}-${file._id}`);
    setError('');
    try {
      await api.delete(`/employees/${employee._id}/${kind === 'photo' ? 'photo' : `documents/${file._id}`}`);
      await fetchEmployees();
    } catch (requestError) {
      setError(requestError.response?.data?.message || requestError.message || 'Unable to delete the employee file.');
    } finally {
      setEmployeeFileActivity('');
    }
  };

  const handleCreateAccount = async (event) => {
    event.preventDefault();
    if (!accountEmployee) return;

    setAccountSubmitting(true);
    setError('');
    setAccountMessage('');
    try {
      const { data } = await api.post(`/employees/${accountEmployee._id}/account`, { temporaryPassword });
      setAccountMessage(data.message);
      setAccountEmployee(null);
      setTemporaryPassword('');
      await fetchEmployees();
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Unable to create employee login.');
    } finally {
      setAccountSubmitting(false);
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSubmitting(true);
    setError('');

    try {
      const payload = {
        ...form,
        department: form.department || null,
        designation: form.designation || null,
        joiningDate: form.joiningDate || getTodayInIST(),
      };

      if (!payload.fullName || !payload.email || !payload.phone || !payload.department || !payload.designation) {
        throw new Error('Please complete all required employee fields.');
      }

      if (editingId) {
        await api.put(`/employees/${editingId}`, payload);
      } else {
        await api.post('/employees', payload);
      }
      setForm(emptyForm);
      setEditingId(null);
      setShowForm(false);
      await fetchEmployees();
    } catch (err) {
      setError(err.response?.data?.message || err.message || `Unable to ${editingId ? 'update' : 'add'} employee.`);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="section-panel">
      <div className="page-header">
        <h3>Employees</h3>
        {can('create') && <button className="btn btn-primary" onClick={handleOpenForm}>
          {showForm ? 'Close Form' : 'Add Employee'}
        </button>}
      </div>

      {showForm && (editingId ? can('edit') : can('create')) && (
        <div className="card p-4 mb-4">
          <form onSubmit={handleSubmit}>
            <h5 className="mb-3">{editingId ? 'Edit Employee' : 'Add Employee'}</h5>
            {error && <div className="alert alert-danger">{error}</div>}
            {lookupError && (
              <div className="alert alert-warning d-flex justify-content-between align-items-center">
                <span>{lookupError}</span>
                <button type="button" className="btn btn-sm btn-outline-secondary" onClick={fetchLookups} disabled={lookupsLoading}>
                  {lookupsLoading ? 'Loading...' : 'Retry'}
                </button>
              </div>
            )}

            <div className="row g-3">
              <div className="col-md-4">
                <label className="form-label">Employee Code</label>
                <input className="form-control" name="employeeCode" value={form.employeeCode} onChange={handleChange} required />
              </div>
              <div className="col-md-4">
                <label className="form-label">Full Name</label>
                <input className="form-control" name="fullName" value={form.fullName} onChange={handleChange} required />
              </div>
              <div className="col-md-4">
                <label className="form-label">Email</label>
                <input type="email" className="form-control" name="email" value={form.email} onChange={handleChange} required />
              </div>
              <div className="col-md-4">
                <label className="form-label">Phone</label>
                <input className="form-control" name="phone" value={form.phone} onChange={handleChange} required />
              </div>
              <div className="col-md-4">
                {lookupsLoading || activeDepartments.length > 0 ? (
                  <>
                    <label className="form-label">Department</label>
                    <select className="form-select" name="department" value={form.department} onChange={handleChange} required disabled={lookupsLoading || activeDepartments.length === 0}>
                      <option value="">{lookupsLoading ? 'Loading departments...' : 'Select department'}</option>
                      {activeDepartments.map((department) => (
                        <option key={department._id} value={department._id}>{department.name}</option>
                      ))}
                    </select>
                  </>
                ) : (
                  <div className="alert alert-warning mb-0">
                    No active departments are available. Activate a department before adding employees.
                  </div>
                )}
              </div>
              <div className="col-md-4">
                <label className="form-label">Designation</label>
                <select className="form-select" name="designation" value={form.designation} onChange={handleChange} required disabled={lookupsLoading || !form.department || designations.length === 0}>
                  <option value="">
                    {lookupsLoading ? 'Loading designations...' : !form.department ? 'Select a department first' : designations.length ? 'Select designation' : 'No designations available'}
                  </option>
                  {designations
                    .filter((designation) => {
                      const departmentId = designation.department?._id || designation.department;
                      return departmentId === form.department;
                    })
                    .map((designation) => (
                    <option key={designation._id} value={designation._id}>{designation.title}</option>
                    ))}
                </select>
              </div>
              <div className="col-md-4">
                <label className="form-label">Joining Date</label>
                <input type="date" className="form-control" name="joiningDate" value={form.joiningDate} onChange={handleChange} required />
              </div>
              <div className="col-md-4">
                <label className="form-label">Employment Type</label>
                <select className="form-select" name="employmentType" value={form.employmentType} onChange={handleChange}>
                  <option value="Full-time">Full-time</option>
                  <option value="Part-time">Part-time</option>
                  <option value="Contract">Contract</option>
                  <option value="Intern">Intern</option>
                </select>
              </div>
              <div className="col-md-4">
                <label className="form-label">Status</label>
                <select className="form-select" name="employmentStatus" value={form.employmentStatus} onChange={handleChange}>
                  <option value="Active">Active</option>
                  <option value="Inactive">Inactive</option>
                  <option value="On Leave">On Leave</option>
                  <option value="Terminated">Terminated</option>
                </select>
              </div>
              <div className="col-md-4">
                <label className="form-label">Gender</label>
                <select className="form-select" name="gender" value={form.gender} onChange={handleChange}>
                  <option value="Male">Male</option>
                  <option value="Female">Female</option>
                  <option value="Other">Other</option>
                </select>
              </div>
              <div className="col-md-8">
                <label className="form-label">Address</label>
                <input className="form-control" name="address" value={form.address} onChange={handleChange} />
              </div>
              <div className="col-md-12">
                <label className="form-label">Emergency Contact</label>
                <input className="form-control" name="emergencyContact" value={form.emergencyContact} onChange={handleChange} />
              </div>
            </div>

            <div className="mt-4 d-flex gap-2">
              <button className="btn btn-primary" type="submit" disabled={submitting || activeDepartments.length === 0}>
                {submitting ? 'Saving...' : editingId ? 'Update Employee' : 'Save Employee'}
              </button>
              <button type="button" className="btn btn-outline-secondary" onClick={handleCancel}>
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      {!showForm && !accountEmployee && error && <div className="alert alert-danger">{error}</div>}
      {accountMessage && <div className="alert alert-success">{accountMessage}</div>}

      {accountEmployee && canProvisionAccounts && (
        <form className="card p-4 mb-4" onSubmit={handleCreateAccount}>
          <h5>Create Employee Login</h5>
          <p className="text-muted">
            This login will be linked to {accountEmployee.fullName} ({accountEmployee.email}).
            If no login exists for this email, the employee must change this temporary password after signing in.
          </p>
          {error && <div className="alert alert-danger">{error}</div>}
          <label className="form-label" htmlFor="temporary-password">Temporary password (used only for a new account)</label>
          <input
            id="temporary-password"
            className="form-control mb-3"
            type="password"
            value={temporaryPassword}
            onChange={(event) => setTemporaryPassword(event.target.value)}
            minLength={8}
            autoComplete="new-password"
            placeholder="8+ characters with uppercase, lowercase, number, and symbol"
            required
          />
          <div className="d-flex gap-2">
            <button type="submit" className="btn btn-primary" disabled={accountSubmitting}>
              {accountSubmitting ? 'Creating...' : 'Create Login'}
            </button>
            <button
              type="button"
              className="btn btn-outline-secondary"
              onClick={() => {
                setAccountEmployee(null);
                setTemporaryPassword('');
                setError('');
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div>Loading employees...</div>
      ) : employeeLoadError ? (
        <div className="alert alert-danger d-flex justify-content-between align-items-center">
          <span>Unable to load employees: {employeeLoadError}</span>
          <button type="button" className="btn btn-sm btn-outline-secondary" onClick={fetchEmployees}>Retry</button>
        </div>
      ) : employees.length === 0 ? (
        <div className="empty-state">No employees found</div>
      ) : (
        <div className="table-responsive">
          <ExportExcelButton fileName="employees" sheetName="Employees" visible={can('export')} />
          <table className="table align-middle">
            <thead>
              <tr>
                <th className="table-expand-heading" data-export-ignore><span className="visually-hidden">Details</span></th>
                <th>Employee</th>
                <th>Department</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {employees.map((employee) => {
                const status = employee.isDeleted ? 'Inactive' : employee.employmentStatus || 'Active';
                const canToggleActive = status === 'Active' || status === 'Inactive';
                return (
                  <ExpandableTableRow
                    key={employee._id}
                    label={employee.fullName}
                    colSpan={5}
                    details={[
                      { label: 'Employee code', value: employee.employeeCode },
                      { label: 'Email', value: employee.email },
                      { label: 'Phone', value: employee.phone },
                      { label: 'Designation', value: employee.designation?.title || '—' },
                      { label: 'Employment type', value: employee.employmentType },
                      { label: 'Portal login', value: employee.user ? 'Linked' : 'Not set up' },
                      {
                        label: 'Profile photo',
                        value: <div className="d-flex flex-wrap align-items-center gap-2">
                          {employee.profilePhoto && <>
                            <span>{employee.profilePhoto.fileName}</span>
                            {can('view') && <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => accessEmployeeFile(employee, employee.profilePhoto, true)}>View</button>}
                            {can('delete') && <button type="button" className="btn btn-sm btn-outline-danger" onClick={() => deleteEmployeeFile(employee, employee.profilePhoto, 'photo')} disabled={employeeFileActivity === `${employee._id}-${employee.profilePhoto._id}`}>Delete</button>}
                          </>}
                          {can('edit') && <label className="btn btn-sm btn-outline-primary mb-0">
                            {employeeFileActivity === `${employee._id}-photo` ? 'Uploading…' : employee.profilePhoto ? 'Replace photo' : 'Upload photo'}
                            <input type="file" accept=".jpg,.jpeg,.png,image/jpeg,image/png" hidden disabled={employeeFileActivity === `${employee._id}-photo`} onChange={(event) => { const [file] = event.target.files || []; event.target.value = ''; uploadEmployeeFile(employee, file, 'photo'); }} />
                          </label>}
                        </div>,
                      },
                      {
                        label: 'Employee documents',
                        value: <div className="d-flex flex-column align-items-start gap-2">
                          {(employee.fileDocuments || []).map((file) => <div className="d-flex flex-wrap align-items-center gap-2" key={file._id}>
                            <span>{file.fileName}</span>
                            {can('view') && <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => accessEmployeeFile(employee, file, true)}>View</button>}
                            {can('view') && <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => accessEmployeeFile(employee, file)}>Download</button>}
                            {can('delete') && <button type="button" className="btn btn-sm btn-outline-danger" onClick={() => deleteEmployeeFile(employee, file, 'document')} disabled={employeeFileActivity === `${employee._id}-${file._id}`}>Delete</button>}
                          </div>)}
                          {can('edit') && <label className="btn btn-sm btn-outline-primary mb-0">
                            {employeeFileActivity === `${employee._id}-document` ? 'Uploading…' : 'Upload document'}
                            <input type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" hidden disabled={employeeFileActivity === `${employee._id}-document`} onChange={(event) => { const [file] = event.target.files || []; event.target.value = ''; uploadEmployeeFile(employee, file, 'document'); }} />
                          </label>}
                        </div>,
                      },
                      { label: 'Record timestamps', value: <RecordTimestamps record={employee} /> },
                    ]}
                  >
                    <td>{employee.fullName}</td>
                    <td>{employee.department?.isActive === false ? '—' : employee.department?.name || '—'}</td>
                    <td>
                      <span className={`status-badge ${status === 'Active' ? 'success' : status === 'Terminated' ? 'danger' : 'warning'}`}>
                        {status}
                      </span>
                    </td>
                    <td>
                      <div className="d-flex gap-2">
                        {can('edit') && <button type="button" className="btn btn-sm btn-outline-primary" onClick={() => handleEdit(employee)}>Edit</button>}
                        {canProvisionAccounts && !employee.user && status === 'Active' && (
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-primary"
                            onClick={() => {
                              setAccountMessage('');
                              setError('');
                              setAccountEmployee(employee);
                              setTemporaryPassword('');
                            }}
                          >
                            Create Login
                          </button>
                        )}
                        {canToggleActive && can('edit') && (
                          <button
                            type="button"
                            className={`btn btn-sm ${status === 'Active' ? 'btn-outline-danger' : 'btn-outline-success'}`}
                            onClick={() => handleStatusChange(employee, status === 'Active' ? 'Inactive' : 'Active')}
                          >
                            {status === 'Active' ? 'Deactivate' : 'Activate'}
                          </button>
                        )}
                        {can('delete') && <button type="button" className="btn btn-sm btn-outline-danger" onClick={() => handleDelete(employee)}>
                          Delete
                        </button>}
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

export default EmployeesPage;
