import { formatDateTimeInIST } from '../services/dateTime';

const RecordTimestamps = ({ record, showSubmitted = false }) => {
  if (!record) return '—';

  const approvalEvent = record.approvedAt || (
    ['Approved', 'Partially Approved'].includes(record.status)
      ? record.reviewedAt || record.statusUpdatedAt || record.updatedAt
      : null
  );
  const rejectionEvent = record.rejectedAt || (
    record.status === 'Rejected' ? record.reviewedAt || record.statusUpdatedAt || record.updatedAt : null
  );
  const cancellationEvent = record.cancelledAt || (
    record.status === 'Cancelled' ? record.statusUpdatedAt || record.updatedAt : null
  );
  const paymentEvent = record.paidAt || (
    record.status === 'Paid' ? record.paymentDate || record.statusUpdatedAt || record.updatedAt : null
  );
  const entries = [
    ['Created', record.createdAt],
    ['Updated', record.updatedAt],
    ...(showSubmitted ? [['Submitted', record.submittedAt || record.createdAt]] : []),
    ...(approvalEvent ? [['Approved', approvalEvent]] : []),
    ...(rejectionEvent ? [['Rejected', rejectionEvent]] : []),
    ...(cancellationEvent ? [['Cancelled', cancellationEvent]] : []),
    ...(paymentEvent ? [['Paid', paymentEvent]] : []),
  ].filter(([, value]) => value);

  return entries.length
    ? <div className="record-timestamps">{entries.map(([label, value]) => <span key={label}><strong>{label}:</strong> {formatDateTimeInIST(value)}</span>)}</div>
    : '—';
};

export default RecordTimestamps;
