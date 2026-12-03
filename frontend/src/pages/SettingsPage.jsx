import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useSelector } from 'react-redux';
import RecordTimestamps from '../components/RecordTimestamps';
import api from '../services/api';
import { hasPermission } from '../services/permissions';

const SettingsPage = () => {
  const user = useSelector((state) => state.auth.user);
  const [settings, setSettings] = useState([]);
  const [company, setCompany] = useState({});
  const canViewClaims = hasPermission(user, 'claim-policies', 'view')
    || hasPermission(user, 'claims', 'view')
    || hasPermission(user, 'claim-reports', 'view');

  useEffect(() => {
    const load = async () => {
      try {
        const [settingsResponse, companyResponse] = await Promise.all([
          api.get('/settings'),
          api.get('/settings/company'),
        ]);
        setSettings(settingsResponse.data.data || []);
        setCompany(companyResponse.data.data || {});
      } catch (error) {
        console.error(error);
      }
    };

    load();
  }, []);

  return (
    <div className="section-panel">
      <div className="page-header">
        <h3>Company Settings</h3>
      </div>

      <div className="row g-3">
        <div className="col-md-6">
          <div className="card p-3 h-100">
            <h5>Company Profile</h5>
            <p className="mb-1"><strong>Name:</strong> {company.name || 'HRMS Portal'}</p>
            <p className="mb-1"><strong>Email:</strong> {company.email || 'info@company.com'}</p>
            <p className="mb-0"><strong>Website:</strong> {company.website || 'https://example.com'}</p>
            <RecordTimestamps record={company} />
          </div>
        </div>

        <div className="col-md-6">
          <div className="card p-3 h-100">
            <h5>System Settings</h5>
            {settings.length === 0 ? <p>No settings configured yet.</p> : settings.map((setting) => (
              <div key={setting._id} className="mb-2">
                <small className="text-muted">{setting.key}</small>
                <div>{typeof setting.value === 'object' ? JSON.stringify(setting.value) : setting.value}</div>
                <RecordTimestamps record={setting} />
              </div>
            ))}
          </div>
        </div>

        {canViewClaims && (
          <div className="col-md-6">
            <div className="card p-3 h-100">
              <h5>Claim Categories &amp; Policies</h5>
              <p className="text-muted">Create and assign expense categories, configure limits and frequencies, and review policy history.</p>
              <div><Link to="/claims" className="btn btn-outline-primary">Manage claim categories</Link></div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default SettingsPage;
