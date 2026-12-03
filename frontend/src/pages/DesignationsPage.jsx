import { useEffect, useState } from 'react';
import ExpandableTableRow from '../components/ExpandableTableRow';
import ExportExcelButton from '../components/ExportExcelButton';
import RecordTimestamps from '../components/RecordTimestamps';
import api from '../services/api';
import { useSelector } from 'react-redux';
import { hasPermission } from '../services/permissions';

const emptyForm = {
  title: '',
  level: '',
  department: '',
  description: '',
  isActive: true,
};

const getErrorMessage = (error, fallback) => (
  error.response?.data?.message || error.message || fallback
);

const DesignationsPage = () => {
  const user = useSelector((state) => state.auth.user);
  const can = (action) => hasPermission(user, 'designations', action);
  const [designations, setDesignations] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [deactivatingId, setDeactivatingId] = useState(null);

  const fetchDesignations = async () => {
    setLoadError('');
    try {
      const { data } = await api.get('/designations?includeInactive=true');
      setDesignations(data.data || []);
      return true;
    } catch (fetchError) {
      console.error('Fetch designations error:', fetchError);
      setLoadError(getErrorMessage(fetchError, 'Unable to load designations.'));
      return false;
    }
  };

  const fetchDepartments = async () => {
    try {
      const { data } = await api.get('/departments?includeInactive=true');
      setDepartments(data.data || []);
    } catch (fetchError) {
      console.error('Fetch departments error:', fetchError);
      setError(getErrorMessage(fetchError, 'Unable to load departments.'));
    }
  };

  useEffect(() => {
    const loadData = async () => {
      setLoading(true);
      await Promise.all([fetchDesignations(), fetchDepartments()]);
      setLoading(false);
    };

    loadData();
  }, []);

  const resetForm = () => {
    setForm(emptyForm);
    setEditingId(null);
    setShowForm(false);
    setError('');
  };

  const handleOpenForm = () => {
    if (showForm) {
      resetForm();
      return;
    }
    setForm(emptyForm);
    setEditingId(null);
    setShowForm(true);
    setError('');
  };

  const handleEdit = (designation) => {
    setForm({
      title: designation.title || '',
      level: designation.level ?? '',
      department: designation.department?._id || designation.department || '',
      description: designation.description || '',
      isActive: designation.isActive !== false,
    });
    setEditingId(designation._id);
    setShowForm(true);
    setError('');
  };

  const handleChange = (event) => {
    const { name, value, checked, type } = event.target;
    setForm((current) => ({
      ...current,
      [name]: type === 'checkbox' ? checked : value,
    }));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSubmitting(true);
    setError('');

    const payload = {
      title: form.title.trim(),
      level: Number(form.level),
      department: form.department,
      description: form.description.trim(),
      isActive: form.isActive,
    };

    if (!payload.title || !payload.department || !Number.isInteger(payload.level) || payload.level < 1) {
      setError('Title, department, and a level of 1 or higher are required.');
      setSubmitting(false);
      return;
    }

    try {
      if (editingId) {
        await api.put(`/designations/${editingId}`, payload);
      } else {
        await api.post('/designations', payload);
      }
      resetForm();
      await fetchDesignations();
    } catch (submitError) {
      setError(getErrorMessage(submitError, `Unable to ${editingId ? 'update' : 'add'} designation.`));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeactivate = async (designation) => {
    if (designation.isActive === false) return;
    if (!window.confirm(`Deactivate ${designation.title}? It will no longer be available on other pages.`)) return;

    setDeactivatingId(designation._id);
    setError('');
    try {
      await api.delete(`/designations/${designation._id}`);
      if (editingId === designation._id) resetForm();
      await fetchDesignations();
    } catch (deactivateError) {
      setError(getErrorMessage(deactivateError, 'Unable to deactivate designation.'));
    } finally {
      setDeactivatingId(null);
    }
  };

  const handleActivate = async (designation) => {
    setError('');
    try {
      await api.put(`/designations/${designation._id}`, { isActive: true });
      await fetchDesignations();
    } catch (activateError) {
      setError(getErrorMessage(activateError, 'Unable to activate designation.'));
    }
  };

  return (
    <div className="section-panel">
      <div className="page-header">
        <h3>Designations</h3>
        {can('create') && <button type="button" className="btn btn-primary" onClick={handleOpenForm}>
          {showForm ? 'Close Form' : 'Add Designation'}
        </button>}
      </div>

      {showForm && (editingId ? can('edit') : can('create')) && (
        <div className="card p-4 mb-4">
          <form onSubmit={handleSubmit}>
            <h5 className="mb-3">{editingId ? 'Edit Designation' : 'Add Designation'}</h5>
            {error && <div className="alert alert-danger">{error}</div>}
            <div className="row g-3">
              <div className="col-md-4">
                <label className="form-label" htmlFor="designation-title">Title</label>
                <input
                  id="designation-title"
                  className="form-control"
                  name="title"
                  value={form.title}
                  onChange={handleChange}
                  required
                />
              </div>
              <div className="col-md-4">
                <label className="form-label" htmlFor="designation-level">Level</label>
                <input
                  id="designation-level"
                  className="form-control"
                  type="number"
                  name="level"
                  min="1"
                  step="1"
                  value={form.level}
                  onChange={handleChange}
                  required
                />
              </div>
              <div className="col-md-4">
                <label className="form-label" htmlFor="designation-department">Department</label>
                <select
                  id="designation-department"
                  className="form-select"
                  name="department"
                  value={form.department}
                  onChange={handleChange}
                  required
                >
                  <option value="">Select department</option>
                  {departments.map((department) => (
                    <option key={department._id} value={department._id}>{department.name}</option>
                  ))}
                </select>
              </div>
              <div className="col-md-8">
                <label className="form-label" htmlFor="designation-description">Description</label>
                <input
                  id="designation-description"
                  className="form-control"
                  name="description"
                  value={form.description}
                  onChange={handleChange}
                />
              </div>
              <div className="col-md-4 d-flex align-items-end">
                <div className="form-check mb-2">
                  <input
                    id="designation-active"
                    className="form-check-input"
                    type="checkbox"
                    name="isActive"
                    checked={form.isActive}
                    onChange={handleChange}
                  />
                  <label className="form-check-label" htmlFor="designation-active">Active</label>
                </div>
              </div>
            </div>
            <div className="mt-4 d-flex gap-2">
              <button type="submit" className="btn btn-primary" disabled={submitting}>
                {submitting ? 'Saving...' : editingId ? 'Update Designation' : 'Save Designation'}
              </button>
              <button type="button" className="btn btn-outline-secondary" onClick={resetForm}>
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      {!showForm && error && <div className="alert alert-danger">{error}</div>}

      {loading ? (
        <div>Loading designations...</div>
      ) : loadError ? (
        <div className="alert alert-danger d-flex justify-content-between align-items-center">
          <span>Unable to load designations: {loadError}</span>
          <button type="button" className="btn btn-sm btn-outline-secondary" onClick={fetchDesignations}>
            Retry
          </button>
        </div>
      ) : designations.length === 0 ? (
        <div className="empty-state">No designations found</div>
      ) : (
        <div className="table-responsive">
          <ExportExcelButton fileName="designations" sheetName="Designations" visible={can('export')} />
          <table className="table align-middle">
            <thead>
              <tr>
                <th className="table-expand-heading" data-export-ignore><span className="visually-hidden">Details</span></th>
                <th>Title</th>
                <th>Department</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {designations.map((designation) => (
                <ExpandableTableRow
                  key={designation._id}
                  label={designation.title}
                  colSpan={5}
                  details={[
                    { label: 'Level', value: designation.level },
                    { label: 'Description', value: designation.description || '—' },
                    { label: 'Record timestamps', value: <RecordTimestamps record={designation} /> },
                  ]}
                >
                  <td>{designation.title}</td>
                  <td>{designation.department?.isActive === false ? '—' : designation.department?.name || '—'}</td>
                  <td>
                    <span className={`status-badge ${designation.isActive === false ? 'danger' : 'success'}`}>
                      {designation.isActive === false ? 'Inactive' : 'Active'}
                    </span>
                  </td>
                  <td>
                    <div className="d-flex gap-2">
                      {can('edit') && <button
                        type="button"
                        className="btn btn-sm btn-outline-primary"
                        onClick={() => handleEdit(designation)}
                      >
                        Edit
                      </button>}
                      {designation.isActive === false && can('edit') ? (
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-success"
                          onClick={() => handleActivate(designation)}
                        >
                          Activate
                        </button>
                      ) : null}
                      {designation.isActive !== false && can('delete') && (
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-danger"
                          onClick={() => handleDeactivate(designation)}
                          disabled={deactivatingId === designation._id}
                        >
                          {deactivatingId === designation._id ? 'Deactivating...' : 'Deactivate'}
                        </button>
                      )}
                    </div>
                  </td>
                </ExpandableTableRow>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export default DesignationsPage;
