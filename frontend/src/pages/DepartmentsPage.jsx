import { useEffect, useState } from 'react';
import ExpandableTableRow from '../components/ExpandableTableRow';
import ExportExcelButton from '../components/ExportExcelButton';
import RecordTimestamps from '../components/RecordTimestamps';
import api from '../services/api';
import { useSelector } from 'react-redux';
import { hasPermission } from '../services/permissions';

const emptyForm = {
  name: '',
  code: '',
  description: '',
  isActive: true,
};

const getErrorMessage = (error, fallback) => (
  error.response?.data?.message || error.message || fallback
);

const DepartmentsPage = () => {
  const user = useSelector((state) => state.auth.user);
  const can = (action) => hasPermission(user, 'departments', action);
  const [departments, setDepartments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState(null);

  const fetchDepartments = async () => {
    setLoadError('');
    try {
      const { data } = await api.get('/departments?includeInactive=true');
      setDepartments(data.data || []);
      return true;
    } catch (fetchError) {
      console.error('Fetch departments error:', fetchError);
      setLoadError(getErrorMessage(fetchError, 'Unable to load departments.'));
      return false;
    }
  };

  useEffect(() => {
    const loadDepartments = async () => {
      setLoading(true);
      await fetchDepartments();
      setLoading(false);
    };

    loadDepartments();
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

  const handleEdit = (department) => {
    setForm({
      name: department.name || '',
      code: department.code || '',
      description: department.description || '',
      isActive: department.isActive !== false,
    });
    setEditingId(department._id);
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
      name: form.name.trim(),
      code: form.code.trim().toUpperCase(),
      description: form.description.trim(),
      isActive: form.isActive,
    };

    if (!payload.name || !payload.code) {
      setError('Department name and code are required.');
      setSubmitting(false);
      return;
    }

    try {
      if (editingId) {
        await api.put(`/departments/${editingId}`, payload);
      } else {
        await api.post('/departments', payload);
      }
      resetForm();
      await fetchDepartments();
    } catch (submitError) {
      setError(getErrorMessage(submitError, `Unable to ${editingId ? 'update' : 'add'} department.`));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (department) => {
    if (!window.confirm(`Permanently delete ${department.name}? This cannot be undone.`)) return;

    setDeletingId(department._id);
    setError('');
    try {
      await api.delete(`/departments/${department._id}`);
      if (editingId === department._id) resetForm();
      await fetchDepartments();
    } catch (deleteError) {
      setError(getErrorMessage(deleteError, 'Unable to delete department.'));
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="section-panel">
      <div className="page-header">
        <h3>Departments</h3>
        {can('create') && <button type="button" className="btn btn-primary" onClick={handleOpenForm}>
          {showForm ? 'Close Form' : 'Add Department'}
        </button>}
      </div>

      {showForm && (editingId ? can('edit') : can('create')) && (
        <div className="card p-4 mb-4">
          <form onSubmit={handleSubmit}>
            <h5 className="mb-3">{editingId ? 'Edit Department' : 'Add Department'}</h5>
            {error && <div className="alert alert-danger">{error}</div>}
            <div className="row g-3">
              <div className="col-md-4">
                <label className="form-label" htmlFor="department-name">Name</label>
                <input
                  id="department-name"
                  className="form-control"
                  name="name"
                  value={form.name}
                  onChange={handleChange}
                  required
                />
              </div>
              <div className="col-md-4">
                <label className="form-label" htmlFor="department-code">Code</label>
                <input
                  id="department-code"
                  className="form-control"
                  name="code"
                  value={form.code}
                  onChange={handleChange}
                  required
                />
              </div>
              <div className="col-md-4">
                <label className="form-label" htmlFor="department-description">Description</label>
                <input
                  id="department-description"
                  className="form-control"
                  name="description"
                  value={form.description}
                  onChange={handleChange}
                />
              </div>
              <div className="col-12">
                <div className="form-check">
                  <input
                    id="department-active"
                    className="form-check-input"
                    type="checkbox"
                    name="isActive"
                    checked={form.isActive}
                    onChange={handleChange}
                  />
                  <label className="form-check-label" htmlFor="department-active">Active</label>
                </div>
              </div>
            </div>
            <div className="mt-4 d-flex gap-2">
              <button type="submit" className="btn btn-primary" disabled={submitting}>
                {submitting ? 'Saving...' : editingId ? 'Update Department' : 'Save Department'}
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
        <div>Loading departments...</div>
      ) : loadError ? (
        <div className="alert alert-danger d-flex justify-content-between align-items-center">
          <span>Unable to load departments: {loadError}</span>
          <button type="button" className="btn btn-sm btn-outline-secondary" onClick={fetchDepartments}>
            Retry
          </button>
        </div>
      ) : departments.length === 0 ? (
        <div className="empty-state">No departments found</div>
      ) : (
        <div className="table-responsive">
          <ExportExcelButton fileName="departments" sheetName="Departments" visible={can('export')} />
          <table className="table align-middle">
            <thead>
              <tr>
                <th className="table-expand-heading" data-export-ignore><span className="visually-hidden">Details</span></th>
                <th>Name</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {departments.map((department) => (
                <ExpandableTableRow
                  key={department._id}
                  label={department.name}
                  colSpan={4}
                  details={[
                    { label: 'Code', value: department.code },
                    { label: 'Description', value: department.description || '—' },
                    { label: 'Record timestamps', value: <RecordTimestamps record={department} /> },
                  ]}
                >
                  <td>{department.name}</td>
                  <td>
                    <span className={`status-badge ${department.isActive === false ? 'danger' : 'success'}`}>
                      {department.isActive === false ? 'Inactive' : 'Active'}
                    </span>
                  </td>
                  <td>
                    <div className="d-flex gap-2">
                      {can('edit') && <button
                        type="button"
                        className="btn btn-sm btn-outline-primary"
                        onClick={() => handleEdit(department)}
                      >
                        Edit
                      </button>}
                      {can('delete') && <button
                        type="button"
                        className="btn btn-sm btn-outline-danger"
                        onClick={() => handleDelete(department)}
                        disabled={deletingId === department._id}
                      >
                        {deletingId === department._id ? 'Deleting...' : 'Delete'}
                      </button>}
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

export default DepartmentsPage;
