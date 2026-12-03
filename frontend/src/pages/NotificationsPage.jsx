import { useCallback, useEffect, useState } from 'react';
import { useSelector } from 'react-redux';
import ExportExcelButton from '../components/ExportExcelButton';
import RecordTimestamps from '../components/RecordTimestamps';
import api from '../services/api';
import { announceNotificationUpdate, subscribeToNotificationUpdates } from '../services/notificationUpdates';
import { hasPermission } from '../services/permissions';

const NotificationsPage = () => {
  const user = useSelector((state) => state.auth.user);
  const canEdit = hasPermission(user, 'notifications', 'edit');
  const canExport = hasPermission(user, 'notifications', 'export');
  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionId, setActionId] = useState('');

  const loadNotifications = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { data } = await api.get('/notifications');
      setNotifications(data.data || []);
    } catch (requestError) {
      console.error('Fetch notifications error:', requestError);
      setError(requestError.response?.data?.message || requestError.message || 'Unable to load notifications.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadNotifications();
  }, [loadNotifications]);

  useEffect(() => subscribeToNotificationUpdates((updatedNotification) => {
    setNotifications((current) => {
      const exists = current.some((notification) => notification._id === updatedNotification._id);
      return exists
        ? current.map((notification) => (
          notification._id === updatedNotification._id ? updatedNotification : notification
        ))
        : [updatedNotification, ...current];
    });
  }), []);

  const markAsRead = async (notification) => {
    setActionId(notification._id);
    setError('');
    try {
      const { data } = await api.put(`/notifications/${notification._id}/read`, {});
      announceNotificationUpdate(data.data);
    } catch (requestError) {
      console.error('Mark notification as read error:', requestError);
      setError(requestError.response?.data?.message || requestError.message || 'Unable to update this notification.');
    } finally {
      setActionId('');
    }
  };

  return (
    <div className="section-panel">
      <div className="page-header">
        <h3>Notifications</h3>
        <ExportExcelButton
          fileName="notifications"
          sheetName="Notifications"
          visible={canExport}
          disabled={loading || !notifications.length}
          sheets={[{
            name: 'Notifications',
            data: [
              ['Title', 'Message', 'Status'],
              ...notifications.map((notification) => [
                notification.title,
                notification.message,
                notification.isRead ? 'Read' : 'New',
              ]),
            ],
          }]}
        />
      </div>

      {error && (
        <div className="alert alert-danger d-flex justify-content-between align-items-center" role="alert">
          <span>{error}</span>
          <button type="button" className="btn btn-sm btn-outline-secondary" onClick={loadNotifications}>
            Retry
          </button>
        </div>
      )}
      {loading ? (
        <div>Loading notifications...</div>
      ) : notifications.length === 0 ? (
        <div className="empty-state">No notifications yet</div>
      ) : (
        <div className="list-group">
          {notifications.map((n) => (
            <div key={n._id} className="list-group-item">
              <div className="d-flex justify-content-between align-items-center">
                <strong>{n.title}</strong>
                <span className={`status-badge ${n.isRead ? 'success' : 'warning'}`}>{n.isRead ? 'Read' : 'New'}</span>
              </div>
              <p className="mb-0 mt-2">{n.message}</p>
              <RecordTimestamps record={n} />
              {!n.isRead && canEdit && (
                <button
                  type="button"
                  className="btn btn-sm btn-outline-secondary mt-2"
                  onClick={() => markAsRead(n)}
                  disabled={actionId === n._id}
                >
                  {actionId === n._id ? 'Marking as read...' : 'Mark as read'}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default NotificationsPage;
