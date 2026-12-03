import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSelector } from 'react-redux';
import api from '../services/api';
import { getInitialPermissions, hasPermission, PERMISSION_ACTIONS } from '../services/permissions';

const UserRightsPage = () => {
  const { user: currentUser } = useSelector((state) => state.auth);
  const [users, setUsers] = useState([]);
  const [catalog, setCatalog] = useState([]);
  const [selectedUserId, setSelectedUserId] = useState('');
  const [selectedPermissions, setSelectedPermissions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const selectedUser = users.find(({ _id }) => _id === selectedUserId);
  const canEdit = hasPermission(currentUser, 'user-rights', 'edit');
  const isSuperAdmin = currentUser?.role === 'Super Admin';
  const isSelf = selectedUserId === String(currentUser?._id || currentUser?.id || '');
  const targetIsSuperAdmin = selectedUser?.role === 'Super Admin';
  const readOnly = !canEdit || (isSelf && !isSuperAdmin) || (targetIsSuperAdmin && !isSuperAdmin);

  const visibleCatalog = useMemo(() => {
    if (!selectedUser) return [];
    const portal = selectedUser.role === 'Employee' ? 'employee' : 'admin';
    return catalog.filter((page) => page.portal === 'both' || page.portal === portal);
  }, [catalog, selectedUser]);

  const modules = useMemo(() => (
    visibleCatalog.reduce((groups, page) => {
      groups[page.module] = [...(groups[page.module] || []), page];
      return groups;
    }, {})
  ), [visibleCatalog]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [catalogResponse, usersResponse] = await Promise.all([
        api.get('/permissions/catalog'),
        api.get('/permissions/users'),
      ]);
      const pages = catalogResponse.data.data || [];
      const nextUsers = usersResponse.data.data || [];
      setCatalog(pages);
      setUsers(nextUsers);
      setSelectedUserId((current) => (
        nextUsers.some(({ _id }) => _id === current) ? current : nextUsers[0]?._id || ''
      ));
    } catch (requestError) {
      console.error('Load user permissions error:', requestError);
      setError(requestError.response?.data?.message || requestError.message || 'Unable to load permissions.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (!selectedUser) {
      setSelectedPermissions([]);
      return;
    }
    setSelectedPermissions(getInitialPermissions(selectedUser, catalog));
  }, [catalog, selectedUser]);

  const isPermissionSelectable = (key, action) => !(
    !isSuperAdmin && key === 'user-rights' && action === 'edit'
  );

  const setPermission = (key, action, enabled) => {
    if (readOnly || !isPermissionSelectable(key, action)) return;
    const permission = `${key}:${action}`;
    setSelectedPermissions((current) => (
      enabled
        ? [...new Set([...current, permission])]
        : current.filter((value) => value !== permission)
    ));
  };

  const selectPages = (pages, enabled) => {
    if (readOnly) return;
    const keys = pages.flatMap(({ key, actions }) => (
      actions
        .filter((action) => isPermissionSelectable(key, action))
        .map((action) => `${key}:${action}`)
    ));
    setSelectedPermissions((current) => {
      if (!enabled) return current.filter((permission) => !keys.includes(permission));
      return [...new Set([...current, ...keys])];
    });
  };

  const savePermissions = async () => {
    if (!selectedUser || readOnly) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const { data } = await api.put(`/permissions/users/${selectedUser._id}`, {
        permissions: selectedPermissions,
      });
      setUsers((current) => current.map((candidate) => (
        candidate._id === selectedUser._id ? data.data.user : candidate
      )));
      setSelectedPermissions(data.data.user.permissions || []);
      setNotice(data.message || 'Permissions updated.');
    } catch (requestError) {
      console.error('Save user permissions error:', requestError);
      setError(requestError.response?.data?.message || requestError.message || 'Unable to save permissions.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="section-panel user-rights-page">
      <div className="page-header">
        <div>
          <h3>User Rights &amp; Permissions</h3>
          <p className="text-muted mb-0">Manage page access and available actions for each user.</p>
        </div>
        <button type="button" className="btn btn-outline-secondary" onClick={loadData} disabled={loading}>
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>

      {error && <div className="alert alert-danger" role="alert">{error}</div>}
      {notice && <div className="alert alert-success" role="status">{notice}</div>}

      {loading ? (
        <p>Loading users and permissions…</p>
      ) : users.length === 0 ? (
        <div className="empty-state">No users are available to configure.</div>
      ) : (
        <>
          <div className="user-rights-toolbar">
            <div className="user-rights-user-select">
              <label className="form-label" htmlFor="permission-user">Select user</label>
              <select
                id="permission-user"
                className="form-select"
                value={selectedUserId}
                onChange={(event) => {
                  setSelectedUserId(event.target.value);
                  setNotice('');
                }}
              >
                {users.map((candidate) => (
                  <option key={candidate._id} value={candidate._id}>
                    {candidate.name} · {candidate.role}{candidate.isActive === false ? ' · Inactive' : ''}
                  </option>
                ))}
              </select>
              <small className="form-text">The matrix shows pages applicable to the selected user’s portal; shared account and notification pages are included.</small>
            </div>
            {!readOnly && <div className="d-flex flex-wrap gap-2">
              <button
                type="button"
                className="btn btn-outline-primary"
                onClick={() => selectPages(visibleCatalog, true)}
              >
                Select all
              </button>
              <button
                type="button"
                className="btn btn-outline-secondary"
                onClick={() => selectPages(visibleCatalog, false)}
              >
                Deselect all
              </button>
              <button type="button" className="btn btn-primary" onClick={savePermissions} disabled={saving}>
                {saving ? 'Saving…' : 'Save permissions'}
              </button>
            </div>}
          </div>
          {readOnly && selectedUser && (
            <div className="alert alert-info" role="status">
              {isSelf && !isSuperAdmin
                ? 'You cannot modify your own permissions.'
                : targetIsSuperAdmin && !isSuperAdmin
                  ? 'Only a Super Admin can modify a Super Admin account.'
                  : 'You have view-only access to this permission matrix.'}
            </div>
          )}

          {Object.entries(modules).map(([moduleName, pages]) => (
            <section className="user-rights-module" key={moduleName}>
              <div className="user-rights-module-heading">
                <h4>{moduleName}</h4>
                {!readOnly && <div className="d-flex gap-2">
                  <button type="button" className="btn btn-sm btn-outline-primary" onClick={() => selectPages(pages, true)}>
                    Select module
                  </button>
                  <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => selectPages(pages, false)}>
                    Clear module
                  </button>
                </div>}
              </div>
              <div className="table-responsive">
                <table className="table align-middle permission-matrix">
                  <thead>
                    <tr>
                      <th scope="col">Page / subpage</th>
                      {PERMISSION_ACTIONS.map((action) => (
                        <th scope="col" key={action}>{action}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {pages.map((page) => (
                      <tr key={page.key}>
                        <th scope="row">
                          <span>{page.page}</span>
                          <small className="d-block text-muted">{page.path}</small>
                        </th>
                        {PERMISSION_ACTIONS.map((action) => {
                          const applicable = page.actions.includes(action);
                          const checked = selectedPermissions.includes(`${page.key}:${action}`);
                          return (
                            <td key={action}>
                              {applicable ? (
                                <input
                                  className="form-check-input"
                                  type="checkbox"
                                  aria-label={`${page.page}: ${action}`}
                                  checked={checked}
                                  disabled={readOnly || !isPermissionSelectable(page.key, action)}
                                  onChange={(event) => setPermission(page.key, action, event.target.checked)}
                                />
                              ) : <span className="text-muted" aria-label="Not applicable">—</span>}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ))}
        </>
      )}
    </section>
  );
};

export default UserRightsPage;
