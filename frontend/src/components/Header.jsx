import { Bell, LogOut, Moon, SunMedium, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import { logout, updateUser } from '../store/authSlice';
import api from '../services/api';
import { applyTheme, getStoredTheme } from '../services/theme';
import { formatDateTimeInIST } from '../services/dateTime';
import { announceNotificationUpdate, subscribeToNotificationUpdates } from '../services/notificationUpdates';
import { subscribeToPermissionUpdates } from '../services/permissionUpdates';
import { hasPermission } from '../services/permissions';

const Header = () => {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { user, token } = useSelector((state) => state.auth);
  const [theme, setTheme] = useState(getStoredTheme);
  const [notifications, setNotifications] = useState([]);
  const [notificationsLoading, setNotificationsLoading] = useState(true);
  const [notificationsError, setNotificationsError] = useState('');
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const notificationsRef = useRef(null);
  const canViewNotifications = !user?.mustChangePassword && hasPermission(user, 'notifications', 'view');
  const canEditNotifications = hasPermission(user, 'notifications', 'edit');
  const unreadCount = notifications.filter((notification) => !notification.isRead).length;

  const refreshNotifications = useCallback(async () => {
    try {
      const { data } = await api.get('/notifications');
      setNotifications(data.data || []);
      setNotificationsError('');
    } catch (error) {
      console.error('Fetch notifications error:', error);
      setNotificationsError(error.response?.data?.message || error.message || 'Unable to load notifications.');
    } finally {
      setNotificationsLoading(false);
    }
  }, []);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    if (!canViewNotifications) return undefined;
    return subscribeToNotificationUpdates((updatedNotification) => {
      setNotifications((current) => {
        const exists = current.some((notification) => notification._id === updatedNotification._id);
        return exists
          ? current.map((notification) => (
            notification._id === updatedNotification._id ? updatedNotification : notification
          ))
          : [updatedNotification, ...current];
      });
    }, token);
  }, [canViewNotifications, token]);

  useEffect(() => subscribeToPermissionUpdates(async () => {
    try {
      const { data } = await api.get('/auth/me');
      dispatch(updateUser(data.data));
    } catch (error) {
      console.error('Refresh permissions error:', error);
    }
  }, token), [dispatch, token]);

  useEffect(() => {
    if (!token) {
      setNotifications([]);
      setNotificationsLoading(false);
      return undefined;
    }
    if (!canViewNotifications) {
      setNotifications([]);
      setNotificationsLoading(false);
      return undefined;
    }
    refreshNotifications();
    const intervalId = window.setInterval(refreshNotifications, 60000);
    return () => window.clearInterval(intervalId);
  }, [canViewNotifications, refreshNotifications, token]);

  useEffect(() => {
    if (!notificationsOpen) return undefined;

    const closeOnOutsideClick = (event) => {
      if (!notificationsRef.current?.contains(event.target)) setNotificationsOpen(false);
    };
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') setNotificationsOpen(false);
    };
    document.addEventListener('pointerdown', closeOnOutsideClick);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [notificationsOpen]);

  const handleLogout = async () => {
    try {
      if (token) {
        await api.post('/auth/logout', {});
      }
    } catch (error) {
      console.error('Logout API:', error);
    } finally {
      dispatch(logout());
      navigate('/login');
    }
  };

  const handleNotificationClick = async (notification) => {
    if (!notification.isRead && canEditNotifications) {
      try {
        const { data } = await api.put(`/notifications/${notification._id}/read`, {});
        announceNotificationUpdate(data.data);
      } catch (error) {
        console.error('Mark notification as read error:', error);
        setNotificationsError(error.response?.data?.message || error.message || 'Unable to update this notification.');
        return;
      }
    }
    setNotificationsOpen(false);
    if (canViewNotifications) navigate('/notifications');
  };

  const toggleNotifications = () => {
    const shouldOpen = !notificationsOpen;
    setNotificationsOpen(shouldOpen);
    if (shouldOpen) refreshNotifications();
  };

  return (
    <header className="topbar">
      <div className="topbar-actions">
        <button
          type="button"
          className="icon-button"
          aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
          title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
          aria-pressed={theme === 'dark'}
          onClick={() => setTheme((current) => (current === 'dark' ? 'light' : 'dark'))}
        >
          {theme === 'dark' ? <SunMedium size={18} /> : <Moon size={18} />}
        </button>
        {canViewNotifications && <div className="notification-container" ref={notificationsRef}>
          <button
            type="button"
            className="icon-button notification-toggle"
            aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ''}`}
            aria-expanded={notificationsOpen}
            aria-controls="header-notifications"
            onClick={toggleNotifications}
          >
            <Bell size={18} />
            {unreadCount > 0 && (
              <span className="notification-count">{unreadCount > 99 ? '99+' : unreadCount}</span>
            )}
          </button>
          {notificationsOpen && (
            <div className="notification-menu" id="header-notifications" role="dialog" aria-label="Recent notifications">
              <div className="notification-menu-header">
                <strong>Notifications</strong>
                <button
                  type="button"
                  className="btn btn-sm btn-outline-secondary"
                  onClick={refreshNotifications}
                  aria-label="Refresh notifications"
                  disabled={notificationsLoading}
                >
                  <RefreshCw size={15} />
                </button>
              </div>
              {notificationsError ? (
                <div className="notification-message text-danger" role="alert">
                  <span>{notificationsError}</span>
                  <button type="button" className="btn btn-sm btn-outline-secondary mt-2" onClick={refreshNotifications}>
                    Retry
                  </button>
                </div>
              ) : notificationsLoading ? (
                <div className="notification-message">Loading notifications...</div>
              ) : notifications.length === 0 ? (
                <div className="notification-message">No notifications yet.</div>
              ) : (
                <div className="notification-list">
                  {notifications.slice(0, 5).map((notification) => (
                    <button
                      type="button"
                      className={`notification-item ${notification.isRead ? '' : 'unread'}`}
                      key={notification._id}
                      onClick={() => handleNotificationClick(notification)}
                    >
                      <strong>{notification.title}</strong>
                      <span>{notification.message}</span>
                      {notification.createdAt && <span className="notification-timestamp">{formatDateTimeInIST(notification.createdAt)}</span>}
                    </button>
                  ))}
                </div>
              )}
              {canViewNotifications && (
                <button
                  type="button"
                  className="notification-view-all"
                  onClick={() => {
                    setNotificationsOpen(false);
                    navigate('/notifications');
                  }}
                >
                  View all notifications
                </button>
              )}
            </div>
          )}
        </div>}
        <div className="profile-pill">
          <div className="avatar">{user?.name?.charAt(0) || 'A'}</div>
          <div>
            <strong>{user?.name || 'Admin'}</strong>
            <small>{user?.role || 'Super Admin'}</small>
          </div>
        </div>
        <button className="btn btn-outline-secondary btn-sm" onClick={handleLogout}><LogOut size={16} /> Logout</button>
      </div>
    </header>
  );
};

export default Header;
