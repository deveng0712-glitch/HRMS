import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, FileText, LogIn, LogOut } from 'lucide-react';
import { useSelector } from 'react-redux';
import AttendanceCalendar from '../components/AttendanceCalendar';
import AttendanceLocationDetails, { formatLocationSummary } from '../components/AttendanceLocationDetails';
import ExpandableTableRow from '../components/ExpandableTableRow';
import ExportExcelButton from '../components/ExportExcelButton';
import RecordTimestamps from '../components/RecordTimestamps';
import api from '../services/api';
import { formatDateInIST, formatTimeInIST, formatWorkingHours, getTodayInIST } from '../services/dateTime';
import { subscribeToLeaveUpdates } from '../services/leaveUpdates';
import { captureCurrentLocation } from '../services/location';
import { hasPermission } from '../services/permissions';

const formatRupees = (value) => `₹${Number(value || 0).toLocaleString('en-IN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})}`;

const formatDate = (value) => (value ? formatDateInIST(value) : '—');
const formatTime = (value) => (value ? formatTimeInIST(value) : '—');

const statusClass = (status) => ({
  Paid: 'success',
  Approved: 'success',
  Present: 'success',
  Pending: 'warning',
  Processed: 'info',
  Rejected: 'danger',
  Cancelled: 'danger',
}[status] || 'info');

const EmployeePortalPage = ({ section = 'profile' }) => {
  const user = useSelector((state) => state.auth.user);
  const can = (key, action) => hasPermission(user, key, action);
  const [portal, setPortal] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [todayAttendance, setTodayAttendance] = useState(null);
  const [approvedLeaveToday, setApprovedLeaveToday] = useState(null);
  const [attendanceLoading, setAttendanceLoading] = useState(false);
  const [attendanceLoadFailed, setAttendanceLoadFailed] = useState(false);
  const [attendanceAction, setAttendanceAction] = useState('');
  const [locationStatus, setLocationStatus] = useState('idle');
  const [locationMessage, setLocationMessage] = useState('');
  const [regularizationSubmitting, setRegularizationSubmitting] = useState(false);
  const [regularizationForm, setRegularizationForm] = useState({
    date: '',
    requestedStatus: 'Full Day Present',
    reason: '',
  });
  const [form, setForm] = useState({
    leaveType: '', startDate: '', endDate: '', reason: '', leaveUnit: 'Full Day', halfDayPeriod: '',
  });

  const loadPortal = useCallback(async () => {
    setError('');
    try {
      const { data } = await api.get('/employee-portal');
      setPortal(data.data);
    } catch (requestError) {
      setError(requestError.response?.data?.message || requestError.message || 'Unable to load your employee portal.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPortal();
  }, [loadPortal]);

  const loadPortalRef = useRef(loadPortal);
  useEffect(() => { loadPortalRef.current = loadPortal; }, [loadPortal]);
  useEffect(() => subscribeToLeaveUpdates(() => loadPortalRef.current()), []);

  const loadTodayAttendance = useCallback(async () => {
    setAttendanceLoading(true);
    setAttendanceLoadFailed(false);
    setTodayAttendance(null);
    setApprovedLeaveToday(null);
    setError('');
    try {
      const { data } = await api.get('/attendance/mine');
      setTodayAttendance(data.data?.attendance || null);
      setApprovedLeaveToday(data.data?.approvedLeave || null);
    } catch (requestError) {
      setAttendanceLoadFailed(true);
      setError(requestError.response?.data?.message || requestError.message || 'Unable to load today’s attendance.');
    } finally {
      setAttendanceLoading(false);
    }
  }, []);

  useEffect(() => {
    setError('');
    if (section === 'attendance') loadTodayAttendance();
  }, [section, loadTodayAttendance]);

  const recordAttendance = async (action) => {
    setAttendanceAction(action);
    setLocationStatus('acquiring');
    setLocationMessage('Reading your fresh current location…');
    setError('');
    try {
      const location = await captureCurrentLocation();
      setLocationStatus('ready');
      setLocationMessage(location.addressUnavailable
        ? 'Location captured. Address unavailable.'
        : 'Location captured successfully.');
      await api.post(`/attendance/${action}`, { location });
      await Promise.all([loadTodayAttendance(), loadPortal()]);
    } catch (requestError) {
      const message = requestError.response?.data?.message || requestError.message || 'Unable to record attendance.';
      setLocationStatus(requestError.response ? 'ready' : 'error');
      if (!requestError.response) setLocationMessage(message);
      setError(message);
    } finally {
      setAttendanceAction('');
    }
  };

  const enableLocation = async () => {
    setLocationStatus('acquiring');
    setLocationMessage('Reading your current location…');
    setError('');
    try {
      const location = await captureCurrentLocation();
      setLocationStatus('ready');
      setLocationMessage(location.addressUnavailable
        ? 'Location is enabled. Address unavailable; coordinates are still valid.'
        : 'Location is enabled and ready for attendance.');
    } catch (requestError) {
      setLocationStatus('error');
      setLocationMessage(requestError.message || 'Unable to enable location.');
      setError(requestError.message || 'Unable to enable location.');
    }
  };

  const submitAttendanceRegularization = async (event) => {
    event.preventDefault();
    setRegularizationSubmitting(true);
    setError('');
    try {
      await api.post('/employee-portal/attendance/regularizations', regularizationForm);
      setRegularizationForm({ date: '', requestedStatus: 'Full Day Present', reason: '' });
      await loadPortal();
    } catch (requestError) {
      setError(requestError.response?.data?.message || requestError.message || 'Unable to submit attendance regularization.');
    } finally {
      setRegularizationSubmitting(false);
    }
  };

  const submitLeave = async (event) => {
    event.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      await api.post('/employee-portal/leaves', form);
      setForm({ leaveType: '', startDate: '', endDate: '', reason: '', leaveUnit: 'Full Day', halfDayPeriod: '' });
      await loadPortal();
    } catch (requestError) {
      setError(requestError.response?.data?.message || requestError.message || 'Unable to submit your leave request.');
    } finally {
      setSubmitting(false);
    }
  };

  const cancelLeave = async (application) => {
    if (!window.confirm('Cancel this pending leave request?')) return;
    setError('');
    try {
      await api.patch(`/employee-portal/leaves/${application._id}/cancel`);
      await loadPortal();
    } catch (requestError) {
      setError(requestError.response?.data?.message || requestError.message || 'Unable to cancel this leave request.');
    }
  };

  const downloadPayslip = async (payroll) => {
    setError('');
    try {
      const { data } = await api.get(`/employee-portal/payroll/${payroll._id}/payslip`, {
        responseType: 'blob',
      });
      const url = URL.createObjectURL(data);
      const link = document.createElement('a');
      link.href = url;
      link.download = `payslip-${payroll.month}-${payroll.year}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (requestError) {
      let message = requestError.message || 'Unable to download your payslip.';
      if (requestError.response?.data instanceof Blob) {
        try {
          const responseData = JSON.parse(await requestError.response.data.text());
          message = responseData.message || message;
        } catch {
          // Keep the HTTP error message when the response is not a JSON error.
        }
      } else {
        message = requestError.response?.data?.message || message;
      }
      setError(message);
    }
  };

  const accessEmployeeFile = async (file, inline = false) => {
    setError('');
    try {
      const { data } = await api.get(
        `/employee-portal/files/${file._id}${inline ? '?inline=true' : ''}`,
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
      setError(requestError.response?.data?.message || requestError.message || 'Unable to access your employee file.');
    }
  };

  if (loading) return <div className="section-panel">Loading your employee portal...</div>;
  if (!portal) {
    return (
      <div className="section-panel">
        <h3>Employee Self-Service</h3>
        <div className="alert alert-danger">{error || 'Your employee profile is not available.'}</div>
        <button type="button" className="btn btn-outline-primary" onClick={loadPortal}>Retry</button>
      </div>
    );
  }

  const {
    employee,
    attendance,
    attendanceRegularizations = [],
    leaveTypes,
    leaveApplications,
    leaveBalances,
    payroll,
  } = portal;

  return (
    <div className="employee-portal">
      <section className="portal-welcome">
        <div>
          <span className="portal-eyebrow">EMPLOYEE SELF-SERVICE</span>
          <h2>Welcome, {employee.fullName}</h2>
          <p>{employee.employeeCode} <span aria-hidden="true">·</span> {employee.department?.name || 'Department not set'}</p>
        </div>
        <div className="portal-role">{employee.designation?.title || 'Employee'}</div>
      </section>

      {error && (
        <div className="alert alert-danger">
          <div>{error}</div>
        </div>
      )}
      {section === 'profile' && <section className="section-panel portal-section">
        <div className="page-header">
          <div><h3>My Profile</h3><p className="text-muted mb-0">Your current employee details</p></div>
        </div>
        <div className="portal-profile-grid">
          <div><small>Full name</small><strong>{employee.fullName}</strong></div>
          <div><small>Employee ID</small><strong>{employee.employeeCode}</strong></div>
          <div><small>Email</small><strong>{employee.email}</strong></div>
          <div><small>Phone</small><strong>{employee.phone}</strong></div>
          <div><small>Department</small><strong>{employee.department?.name || '—'}</strong></div>
          <div><small>Designation</small><strong>{employee.designation?.title || '—'}</strong></div>
          <div><small>Joining date</small><strong>{formatDate(employee.joiningDate)}</strong></div>
          <div><small>Employment status</small><strong>{employee.employmentStatus || '—'}</strong></div>
          {can('employee-profile', 'view') && employee.profilePhoto && <div>
            <small>Profile photo</small>
            <span className="d-flex gap-1 mt-1">
              <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => accessEmployeeFile(employee.profilePhoto, true)}>View</button>
              <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => accessEmployeeFile(employee.profilePhoto)}>Download</button>
            </span>
          </div>}
        </div>
        {can('employee-profile', 'view') && employee.fileDocuments?.length > 0 && <div className="mt-4">
          <h4 className="portal-subheading">My documents</h4>
          <ul className="list-unstyled d-flex flex-column gap-2 mb-0">
            {employee.fileDocuments.map((file) => <li className="d-flex flex-wrap align-items-center gap-2" key={file._id}>
              <span>{file.fileName}</span>
              <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => accessEmployeeFile(file, true)}>View</button>
              <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => accessEmployeeFile(file)}>Download</button>
            </li>)}
          </ul>
        </div>}
        <div className="portal-record-timestamps"><RecordTimestamps record={employee} /></div>
      </section>}

      {section === 'attendance' && <section className="section-panel portal-section">
        <div className="page-header">
          <div><h3>Attendance</h3><p className="text-muted mb-0">Check in and out, and review your attendance history.</p></div>
          <button type="button" className="btn btn-outline-secondary" onClick={loadTodayAttendance} disabled={attendanceLoading || Boolean(attendanceAction)}>
            {attendanceLoading ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
        <div className="card p-3 mb-4">
          <h4 className="mb-2">Location permission</h4>
          <p className="text-muted">
            Location is captured only when you enable it or press Check in/Check out. It is not continuously tracked.
            When prompted, choose Allow. If denied, enable location permission for this site in your browser settings,
            then retry.
          </p>
          <div className="d-flex flex-wrap align-items-center gap-2">
            <button
              type="button"
              className="btn btn-outline-primary"
              onClick={enableLocation}
              disabled={locationStatus === 'acquiring'}
            >
              {locationStatus === 'acquiring'
                ? 'Reading location…'
                : locationStatus === 'ready'
                  ? 'Refresh Location'
                  : 'Enable Location'}
            </button>
            {locationStatus === 'error' && (
              <button type="button" className="btn btn-outline-secondary" onClick={enableLocation}>
                Retry Location
              </button>
            )}
            {locationMessage && (
              <span className={locationStatus === 'error' ? 'text-danger' : 'text-muted'} role="status">
                {locationMessage}
              </span>
            )}
          </div>
          <small className="text-muted mt-2 d-block">
            Your coordinates and address are saved with your attendance for HR review. Reverse geocoding uses
            BigDataCloud&apos;s free browser API and is subject to its fair-use policy.
          </small>
        </div>
        <div className="card p-3 mb-4">
          {approvedLeaveToday && (
            <div className="alert alert-info mb-3" role="status">You are on approved leave today.</div>
          )}
          <div className="d-flex flex-wrap justify-content-between align-items-center gap-3">
            <div>
              <h4 className="mb-1">Today · {formatDate(new Date())}</h4>
              {attendanceLoading ? <span className="text-muted">Loading attendance…</span> : (
                <>
                  <div>Check in: {formatTime(todayAttendance?.checkIn)}</div>
                  <div>Check out: {formatTime(todayAttendance?.checkOut)}</div>
                  {todayAttendance?.checkInLocation && (
                    <div>Check-in location: {formatLocationSummary(todayAttendance.checkInLocation)}</div>
                  )}
                  {todayAttendance?.checkOutLocation && (
                    <div>Check-out location: {formatLocationSummary(todayAttendance.checkOutLocation)}</div>
                  )}
                  {todayAttendance?.workingHours > 0 && <div>Hours worked: {formatWorkingHours(todayAttendance.workingHours)}</div>}
                </>
              )}
            </div>
            {!attendanceLoading && !attendanceLoadFailed && !approvedLeaveToday && !todayAttendance?.checkIn && can('employee-attendance', 'create') && (
              <button type="button" className="btn btn-primary" onClick={() => recordAttendance('check-in')} disabled={Boolean(attendanceAction) || locationStatus === 'acquiring'}>
                <LogIn size={17} className="me-1" />{attendanceAction === 'check-in' ? 'Checking in…' : 'Check in'}
              </button>
            )}
            {!attendanceLoading && !attendanceLoadFailed && !approvedLeaveToday && todayAttendance?.checkIn && !todayAttendance.checkOut && can('employee-attendance', 'create') && (
              <button type="button" className="btn btn-primary" onClick={() => recordAttendance('check-out')} disabled={Boolean(attendanceAction) || locationStatus === 'acquiring'}>
                <LogOut size={17} className="me-1" />{attendanceAction === 'check-out' ? 'Checking out…' : 'Check out'}
              </button>
            )}
            {!attendanceLoading && !attendanceLoadFailed && todayAttendance?.checkIn && todayAttendance.checkOut && (
              <span className="status-badge success">Attendance complete</span>
            )}
          </div>
        </div>
        {attendance.length ? (
          <>
          <div className="table-responsive">
            <ExportExcelButton fileName="my-attendance" sheetName="Attendance" visible={can('employee-attendance', 'export')} />
            <table className="table align-middle portal-table">
              <thead><tr><th className="table-expand-heading" data-export-ignore><span className="visually-hidden">Details</span></th><th>Date</th><th>Status</th><th>Check in</th><th>Check-in area</th><th>Check-in district</th><th>Check-out</th><th>Check-out area</th><th>Check-out district</th></tr></thead>
              <tbody>
                {attendance.slice(0, 30).map((record) => (
                  <ExpandableTableRow
                    key={record._id}
                    label="attendance record"
                    colSpan={9}
                    details={[
                      { label: 'Hours worked', value: formatWorkingHours(record.workingHours) },
                      { label: 'Check-in location', value: <AttendanceLocationDetails location={record.checkInLocation} label="Check In" /> },
                      { label: 'Check-out location', value: <AttendanceLocationDetails location={record.checkOutLocation} label="Check Out" /> },
                      { label: 'Record timestamps', value: <RecordTimestamps record={record} /> },
                    ]}
                  >
                    <td>{formatDate(record.date)}</td>
                    <td><span className={`status-badge ${statusClass(record.status)}`}>{record.status}</span></td>
                    <td>{formatTime(record.checkIn)}</td>
                    <td>{record.checkInLocation?.area || '—'}</td>
                    <td>{record.checkInLocation?.district || '—'}</td>
                    <td>{formatTime(record.checkOut)}</td>
                    <td>{record.checkOutLocation?.area || '—'}</td>
                    <td>{record.checkOutLocation?.district || '—'}</td>
                  </ExpandableTableRow>
                ))}
              </tbody>
            </table>
          </div>
          </>
        ) : <div className="empty-state">No attendance records yet.</div>}
        {can('employee-attendance', 'create') && <form className="portal-leave-form" onSubmit={submitAttendanceRegularization}>
          <h4>Request attendance regularization</h4>
          <p className="text-muted">Your request will be reviewed by an administrator. Approved requests update attendance and open payroll calculations.</p>
          <div className="row g-3">
            <div className="col-md-4">
              <label htmlFor="regularization-date" className="form-label">Attendance date</label>
              <input
                id="regularization-date"
                className="form-control"
                type="date"
                max={getTodayInIST()}
                value={regularizationForm.date}
                onChange={(event) => setRegularizationForm({ ...regularizationForm, date: event.target.value })}
                required
              />
            </div>
            <div className="col-md-4">
              <label htmlFor="regularization-status" className="form-label">Requested attendance</label>
              <select
                id="regularization-status"
                className="form-select"
                value={regularizationForm.requestedStatus}
                onChange={(event) => setRegularizationForm({ ...regularizationForm, requestedStatus: event.target.value })}
                required
              >
                <option>Full Day Present</option>
                <option>First Half Present</option>
                <option>Second Half Present</option>
              </select>
            </div>
            <div className="col-md-4">
              <label htmlFor="regularization-reason" className="form-label">Reason</label>
              <textarea
                id="regularization-reason"
                className="form-control"
                rows="2"
                maxLength="1000"
                value={regularizationForm.reason}
                onChange={(event) => setRegularizationForm({ ...regularizationForm, reason: event.target.value })}
                required
              />
            </div>
          </div>
          <button type="submit" className="btn btn-primary mt-3" disabled={regularizationSubmitting}>
            {regularizationSubmitting ? 'Submitting…' : 'Submit regularization request'}
          </button>
        </form>}
        <h4 className="portal-subheading">My regularization requests</h4>
        {attendanceRegularizations.length ? (
          <div className="table-responsive">
            <ExportExcelButton fileName="my-attendance-regularizations" sheetName="Regularizations" visible={can('employee-attendance', 'export')} />
            <table className="table align-middle portal-table">
              <thead><tr><th className="table-expand-heading" data-export-ignore><span className="visually-hidden">Details</span></th><th>Date</th><th>Requested status</th><th>Status</th></tr></thead>
              <tbody>
                {attendanceRegularizations.map((request) => (
                  <ExpandableTableRow
                    key={request._id}
                    label="attendance regularization"
                    colSpan={4}
                    details={[
                      { label: 'Reason', value: request.reason },
                      { label: 'Review remarks', value: request.reviewRemarks || '—' },
                      { label: 'Record timestamps', value: <RecordTimestamps record={request} showSubmitted /> },
                    ]}
                  >
                    <td>{formatDate(request.date)}</td>
                    <td>{request.requestedStatus}</td>
                    <td><span className={`status-badge ${statusClass(request.status)}`}>{request.status}</span></td>
                  </ExpandableTableRow>
                ))}
              </tbody>
            </table>
          </div>
        ) : <div className="empty-state">No regularization requests yet.</div>}
        <AttendanceCalendar
          attendance={attendance}
          leaveApplications={leaveApplications}
          joiningDate={employee.joiningDate}
        />
      </section>}

      {section === 'leave' && <section className="section-panel portal-section">
        <div className="page-header">
          <div><h3>Leave</h3><p className="text-muted mb-0">Pending requests reserve availability; leave is deducted from used balance only after approval.</p></div>
        </div>
        <div className="portal-balance-grid">
          {leaveBalances.map((balance) => (
            <article className="portal-balance-card" key={balance.leaveType._id}>
              <div><strong>{balance.leaveType.name}</strong><small>{balance.year} · {balance.allocated ?? balance.entitlement} allocated · {balance.used} used</small></div>
              <strong className="portal-balance-value">{balance.available ?? balance.remaining}<small> days available</small></strong>
            </article>
          ))}
          {!leaveBalances.length && <div className="empty-state">No leave types have been configured.</div>}
        </div>

        {can('employee-leave', 'create') && <form className="portal-leave-form" onSubmit={submitLeave}>
          <h4>Apply for leave</h4>
          <div className="row g-3">
            <div className="col-md-4">
              <label htmlFor="leave-type" className="form-label">Leave type</label>
              <select id="leave-type" className="form-select" value={form.leaveType} onChange={(event) => setForm({ ...form, leaveType: event.target.value })} required>
                <option value="">Select leave type</option>
                {leaveTypes.map((type) => <option key={type._id} value={type._id}>{type.name}</option>)}
              </select>
            </div>
            <div className="col-md-4">
              <label htmlFor="leave-start" className="form-label">From</label>
              <input id="leave-start" type="date" className="form-control" value={form.startDate} onChange={(event) => setForm({
                ...form,
                startDate: event.target.value,
                endDate: form.leaveUnit === 'Half Day' ? event.target.value : form.endDate,
              })} required />
            </div>
            <div className="col-md-4">
              <label htmlFor="leave-end" className="form-label">To</label>
              <input id="leave-end" type="date" className="form-control" min={form.startDate || undefined} value={form.endDate} onChange={(event) => setForm({ ...form, endDate: event.target.value })} disabled={form.leaveUnit === 'Half Day'} required />
            </div>
            <div className="col-md-4">
              <label htmlFor="leave-unit" className="form-label">Duration</label>
              <select id="leave-unit" className="form-select" value={form.leaveUnit} onChange={(event) => setForm({
                ...form,
                leaveUnit: event.target.value,
                endDate: event.target.value === 'Half Day' ? form.startDate : form.endDate,
                halfDayPeriod: event.target.value === 'Half Day' ? form.halfDayPeriod : '',
              })}>
                <option>Full Day</option>
                <option>Half Day</option>
              </select>
            </div>
            {form.leaveUnit === 'Half Day' && (
              <div className="col-md-4">
                <label htmlFor="leave-period" className="form-label">Half-day period</label>
                <select id="leave-period" className="form-select" value={form.halfDayPeriod} onChange={(event) => setForm({ ...form, halfDayPeriod: event.target.value })} required>
                  <option value="">Select period</option>
                  <option>Morning</option>
                  <option>Afternoon</option>
                </select>
              </div>
            )}
            <div className="col-12">
              <label htmlFor="leave-reason" className="form-label">Reason</label>
              <textarea id="leave-reason" className="form-control" rows="2" maxLength="1000" value={form.reason} onChange={(event) => setForm({ ...form, reason: event.target.value })} required />
            </div>
          </div>
          <button type="submit" className="btn btn-primary mt-3" disabled={submitting || !leaveTypes.length}>
            {submitting ? 'Submitting...' : 'Submit request'}
          </button>
        </form>}

        <h4 className="portal-subheading">My leave requests</h4>
        {leaveApplications.length ? (
          <div className="table-responsive">
            <ExportExcelButton fileName="my-leave-requests" sheetName="Leave Requests" visible={can('employee-leave', 'export')} />
            <table className="table align-middle portal-table">
              <thead><tr><th className="table-expand-heading" data-export-ignore><span className="visually-hidden">Details</span></th><th>Type</th><th>Dates</th><th>Status</th><th>Action</th></tr></thead>
              <tbody>
                {leaveApplications.map((application) => (
                  <ExpandableTableRow
                    key={application._id}
                    label="leave request"
                    colSpan={5}
                    details={[
                      { label: 'Days', value: application.days },
                      { label: 'Reason', value: application.reason || '—' },
                      { label: 'Record timestamps', value: <RecordTimestamps record={application} showSubmitted /> },
                    ]}
                  >
                    <td>{application.leaveType?.name || '—'}</td>
                    <td>{formatDate(application.startDate)} – {formatDate(application.endDate)}</td>
                    <td><span className={`status-badge ${statusClass(application.status)}`}>{application.status}</span></td>
                    <td>
                      {application.status === 'Pending' && can('employee-leave', 'delete') && (
                        <button type="button" className="btn btn-sm btn-outline-danger" onClick={() => cancelLeave(application)}>
                          Cancel
                        </button>
                      )}
                    </td>
                  </ExpandableTableRow>
                ))}
              </tbody>
            </table>
          </div>
        ) : <div className="empty-state">You have not submitted any leave requests.</div>}
      </section>}

      {section === 'payroll' && <section className="section-panel portal-section">
        <div className="page-header">
          <div><h3>My Payroll</h3><p className="text-muted mb-0">Your salary records and paid monthly payslips</p></div>
        </div>
        {payroll.length ? (
          <div className="table-responsive">
            <ExportExcelButton fileName="my-payroll" sheetName="Payroll" visible={can('employee-payroll', 'export')} />
            <table className="table align-middle portal-table">
              <thead><tr><th className="table-expand-heading" data-export-ignore><span className="visually-hidden">Details</span></th><th>Salary month</th><th>Net salary</th><th>Status</th><th>Payslip</th></tr></thead>
              <tbody>
                {payroll.map((record) => (
                  <ExpandableTableRow
                    key={record._id}
                    label="payroll record"
                    colSpan={5}
                    details={[
                      { label: 'Basic salary', value: formatRupees(record.basicSalary) },
                      { label: 'HRA', value: formatRupees(record.hra) },
                      { label: 'Allowances', value: formatRupees(record.allowances) },
                      { label: 'Bonuses', value: formatRupees(record.bonuses) },
                      { label: 'Deductions', value: formatRupees(record.deductions) },
                      { label: 'Tax', value: formatRupees(record.tax) },
                      { label: 'Reimbursements', value: formatRupees(record.reimbursements) },
                      { label: 'Record timestamps', value: <RecordTimestamps record={record} /> },
                    ]}
                  >
                    <td>{record.month} {record.year}</td>
                    <td className="table-currency"><strong>{formatRupees(record.netSalary)}</strong></td>
                    <td><span className={`status-badge ${statusClass(record.status)}`}>{record.status}</span></td>
                    <td>
                      {record.status === 'Paid' && can('employee-payroll', 'download') ? (
                        <button type="button" className="btn btn-sm btn-outline-primary" onClick={() => downloadPayslip(record)}>
                          <Download size={15} className="me-1" /> Download
                        </button>
                      ) : <span className="text-muted">Available after payment</span>}
                    </td>
                  </ExpandableTableRow>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty-state"><FileText size={20} className="me-2" />No payroll records are available.</div>
        )}
      </section>}

      <p className="portal-account-note">Signed in as {user?.email}. This portal is restricted to your linked employee account.</p>
    </div>
  );
};

export default EmployeePortalPage;
