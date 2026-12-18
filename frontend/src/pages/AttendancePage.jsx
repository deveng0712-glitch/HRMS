import { useCallback, useEffect, useState } from 'react';
import { useSelector } from 'react-redux';
import ExpandableTableRow from '../components/ExpandableTableRow';
import AttendanceLocationDetails from '../components/AttendanceLocationDetails';
import ExportExcelButton from '../components/ExportExcelButton';
import RecordTimestamps from '../components/RecordTimestamps';
import api from '../services/api';
import { formatDateInIST, formatTimeInIST, formatWorkingHours, getTodayInIST } from '../services/dateTime';
import { hasPermission } from '../services/permissions';

const AttendancePage = () => {
  const user = useSelector((state) => state.auth.user);
  const canViewAttendance = hasPermission(user, 'attendance', 'view');
  const canViewRegularizations = hasPermission(user, 'attendance-regularizations', 'view');
  const canApproveRegularizations = hasPermission(user, 'attendance-regularizations', 'approve');
  const canRejectRegularizations = hasPermission(user, 'attendance-regularizations', 'reject');
  const [records, setRecords] = useState([]);
  const [regularizations, setRegularizations] = useState([]);
  const [selectedDate, setSelectedDate] = useState(getTodayInIST);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [regularizationsLoading, setRegularizationsLoading] = useState(true);
  const [regularizationsError, setRegularizationsError] = useState('');
  const [regularizationAction, setRegularizationAction] = useState('');

  const fetchAttendance = useCallback(async () => {
    if (!canViewAttendance) {
      setRecords([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError('');
    try {
      const dateQuery = selectedDate ? `?date=${encodeURIComponent(selectedDate)}` : '';
      const { data } = await api.get(`/attendance${dateQuery}`);
      setRecords(data.data || []);
    } catch (error) {
      console.error('Fetch attendance error:', error);
      setLoadError(error.response?.data?.message || error.message || 'Unable to load attendance records.');
    } finally {
      setLoading(false);
    }
  }, [canViewAttendance, selectedDate]);

  useEffect(() => {
    fetchAttendance();
  }, [fetchAttendance]);

  const fetchRegularizations = useCallback(async () => {
    if (!canViewRegularizations) {
      setRegularizations([]);
      setRegularizationsLoading(false);
      return;
    }
    setRegularizationsLoading(true);
    setRegularizationsError('');
    try {
      const { data } = await api.get('/attendance/regularizations');
      setRegularizations(data.data || []);
    } catch (error) {
      console.error('Fetch attendance regularization requests error:', error);
      setRegularizationsError(error.response?.data?.message || error.message || 'Unable to load regularization requests.');
    } finally {
      setRegularizationsLoading(false);
    }
  }, [canViewRegularizations]);

  useEffect(() => {
    fetchRegularizations();
  }, [fetchRegularizations]);

  const reviewRegularization = async (request, status) => {
    const employeeName = request.employee?.fullName || 'This employee';
    if (!window.confirm(`${status} ${employeeName}'s ${request.requestedStatus.toLowerCase()} request for ${formatDateInIST(request.date)}?`)) {
      return;
    }
    setRegularizationAction(request._id);
    setRegularizationsError('');
    try {
      await api.put(`/attendance/regularizations/${request._id}/status`, { status });
      await Promise.all([fetchRegularizations(), fetchAttendance()]);
    } catch (error) {
      setRegularizationsError(error.response?.data?.message || error.message || 'Unable to review regularization request.');
    } finally {
      setRegularizationAction('');
    }
  };

  const attendedRecords = records.filter((record) => record.checkIn);
  const attendeeCount = new Set(attendedRecords.map((record) => (
    String(record.employee?._id || record.employee || record._id)
  ))).size;

  return (
    <div className="section-panel">
      <div className="page-header">
        <h3>Attendance</h3>
        <button
          type="button"
          className="btn btn-outline-secondary"
          onClick={() => { fetchAttendance(); fetchRegularizations(); }}
          disabled={loading || regularizationsLoading}
        >
          Refresh
        </button>
      </div>

      {canViewAttendance && <div className="d-flex flex-wrap align-items-end gap-3 mb-4">
        <div>
          <label htmlFor="attendance-date" className="form-label">Attendance date</label>
          <input
            id="attendance-date"
            type="date"
            className="form-control"
            value={selectedDate}
            onChange={(event) => setSelectedDate(event.target.value)}
          />
        </div>
        <button
          type="button"
          className="btn btn-outline-secondary"
          onClick={() => setSelectedDate('')}
          disabled={!selectedDate}
        >
          All dates
        </button>
        <div className="card px-3 py-2">
          <div className="text-muted small">
            {selectedDate ? `Employees attended · ${formatDateInIST(selectedDate)}` : 'Employees attended · All dates'}
          </div>
          <div className="fs-4 fw-semibold">{loading ? '—' : attendeeCount}</div>
        </div>
      </div>}

      {canViewAttendance && (loadError ? (
        <div className="alert alert-danger d-flex justify-content-between align-items-center">
          <span>Unable to load attendance: {loadError}</span>
          <button type="button" className="btn btn-sm btn-outline-secondary" onClick={fetchAttendance}>
            Retry
          </button>
        </div>
      ) : loading ? (
        <div>Loading attendance...</div>
      ) : records.length === 0 ? (
        <div className="empty-state">
          {selectedDate ? `No attendance records for ${formatDateInIST(selectedDate)}` : 'No attendance records are available'}
        </div>
      ) : (
        <div className="table-responsive">
          <ExportExcelButton fileName="attendance-records" sheetName="Attendance" visible={hasPermission(user, 'attendance', 'export')} />
          <table className="table align-middle">
            <thead>
              <tr>
                <th className="table-expand-heading" data-export-ignore><span className="visually-hidden">Details</span></th>
                <th>Date</th>
                <th>Employee</th>
                <th>Check-in time</th>
                <th>Check-in area</th>
                <th>Check-in district</th>
                <th>Check-out time</th>
                <th>Check-out area</th>
                <th>Check-out district</th>
                <th>Working hours</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {records.map((record) => (
                <ExpandableTableRow
                  key={record._id}
                  label={record.employee?.fullName || 'attendance record'}
                  colSpan={11}
                  details={[
                    { label: 'Check-in location', value: <AttendanceLocationDetails location={record.checkInLocation} label="Check In" /> },
                    { label: 'Check-out location', value: <AttendanceLocationDetails location={record.checkOutLocation} label="Check Out" /> },
                    { label: 'Record timestamps', value: <RecordTimestamps record={record} /> },
                  ]}
                >
                  <td>{record.date ? formatDateInIST(record.date) : '—'}</td>
                  <td>{record.employee?.fullName || '—'}</td>
                  <td>{record.checkIn ? formatTimeInIST(record.checkIn) : '—'}</td>
                  <td>{record.checkInLocation?.area || (record.checkInLocation?.addressUnavailable ? 'Address unavailable' : '—')}</td>
                  <td>{record.checkInLocation?.district || '—'}</td>
                  <td>{record.checkOut ? formatTimeInIST(record.checkOut) : '—'}</td>
                  <td>{record.checkOutLocation?.area || (record.checkOutLocation?.addressUnavailable ? 'Address unavailable' : '—')}</td>
                  <td>{record.checkOutLocation?.district || '—'}</td>
                  <td>{formatWorkingHours(record.workingHours)}</td>
                  <td>{record.status || '—'}</td>
                </ExpandableTableRow>
              ))}
            </tbody>
          </table>
        </div>
      ))}
      {canViewRegularizations && <div className="section-panel px-0 pb-0">
        <div className="page-header">
          <div>
            <h4>Attendance regularization requests</h4>
            <p className="text-muted mb-0">Review employee requests to correct an absence or half-day.</p>
          </div>
          <button type="button" className="btn btn-outline-secondary" onClick={fetchRegularizations} disabled={regularizationsLoading}>
            {regularizationsLoading ? 'Refreshing…' : 'Refresh requests'}
          </button>
        </div>
        {regularizationsError && <div className="alert alert-danger">{regularizationsError}</div>}
        {regularizationsLoading ? (
          <div>Loading regularization requests…</div>
        ) : regularizations.length === 0 ? (
          <div className="empty-state">No regularization requests found.</div>
        ) : (
          <div className="table-responsive">
            <ExportExcelButton fileName="attendance-regularizations" sheetName="Regularizations" visible={hasPermission(user, 'attendance-regularizations', 'export')} />
            <table className="table align-middle">
              <thead>
                <tr>
                  <th className="table-expand-heading" data-export-ignore><span className="visually-hidden">Details</span></th>
                  <th>Date</th>
                  <th>Employee</th>
                  <th>Status</th>
                  <th>Review</th>
                </tr>
              </thead>
              <tbody>
                {regularizations.map((request) => (
                  <ExpandableTableRow
                    key={request._id}
                    label={request.employee?.fullName || 'regularization request'}
                    colSpan={5}
                    details={[
                      { label: 'Requested status', value: request.requestedStatus },
                      { label: 'Reason', value: request.reason },
                      { label: 'Review remarks', value: request.reviewRemarks || '—' },
                      { label: 'Record timestamps', value: <RecordTimestamps record={request} showSubmitted /> },
                    ]}
                  >
                    <td>{formatDateInIST(request.date)}</td>
                    <td>{request.employee?.fullName || '—'}<small className="d-block text-muted">{request.employee?.employeeCode || ''}</small></td>
                    <td><span className={`status-badge ${request.status === 'Approved' ? 'success' : request.status === 'Rejected' ? 'danger' : 'warning'}`}>{request.status}</span></td>
                    <td>
                      {request.status === 'Pending' && (canApproveRegularizations || canRejectRegularizations) ? (
                        <div className="d-flex flex-wrap gap-2">
                        {canApproveRegularizations && <button
                            type="button"
                            className="btn btn-sm btn-outline-success"
                            onClick={() => reviewRegularization(request, 'Approved')}
                            disabled={regularizationAction === request._id}
                          >
                            Approve
                          </button>}
                          {canRejectRegularizations && <button
                            type="button"
                            className="btn btn-sm btn-outline-danger"
                            onClick={() => reviewRegularization(request, 'Rejected')}
                            disabled={regularizationAction === request._id}
                          >
                            Reject
                          </button>}
                        </div>
                      ) : request.reviewRemarks || '—'}
                    </td>
                  </ExpandableTableRow>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>}
    </div>
  );
};

export default AttendancePage;
