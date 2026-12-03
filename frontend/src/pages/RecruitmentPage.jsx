import { useEffect, useState } from 'react';
import ExpandableTableRow from '../components/ExpandableTableRow';
import ExportExcelButton from '../components/ExportExcelButton';
import RecordTimestamps from '../components/RecordTimestamps';
import api from '../services/api';
import { useSelector } from 'react-redux';
import { hasPermission } from '../services/permissions';

const RecruitmentPage = () => {
  const user = useSelector((state) => state.auth.user);
  const can = (action) => hasPermission(user, 'recruitment', action);
  const [jobs, setJobs] = useState([]);

  useEffect(() => {
    const load = async () => {
      try {
        const { data } = await api.get('/recruitment/jobs');
        setJobs(data.data || []);
      } catch (error) {
        console.error(error);
      }
    };

    load();
  }, []);

  return (
    <div className="section-panel">
      <div className="page-header">
        <h3>Recruitment</h3>
        {can('create') && <button className="btn btn-primary">Post Job</button>}
      </div>

      <div className="table-responsive">
        <ExportExcelButton fileName="recruitment-jobs" sheetName="Jobs" visible={can('export')} disabled={!jobs.length} />
        <table className="table">
          <thead>
            <tr>
              <th className="table-expand-heading" data-export-ignore><span className="visually-hidden">Details</span></th>
              <th>Title</th>
              <th>Location</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {jobs.map((job) => (
              <ExpandableTableRow
                key={job._id}
                label={job.title || 'recruitment job'}
                colSpan={4}
                details={[
                  { label: 'Openings', value: job.openingCount },
                  { label: 'Record timestamps', value: <RecordTimestamps record={job} /> },
                ]}
              >
                <td>{job.title}</td>
                <td>{job.location}</td>
                <td><span className="status-badge success">{job.status}</span></td>
              </ExpandableTableRow>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default RecruitmentPage;
