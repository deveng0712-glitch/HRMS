import { io } from 'socket.io-client';

const NOTIFICATION_UPDATED_EVENT = 'hrms:notification-updated';
const location = globalThis.window?.location;
const apiUrl = import.meta.env?.VITE_API_URL
  || (location ? `${location.protocol}//${location.hostname}:5000/api` : 'http://localhost:5000/api');
const socketUrl = apiUrl.replace(/\/api\/?$/, '');

export const announceNotificationUpdate = (notification) => {
  window.dispatchEvent(new CustomEvent(NOTIFICATION_UPDATED_EVENT, { detail: notification }));
};

export const subscribeToNotificationUpdates = (callback, token) => {
  const authToken = token === undefined
    ? (typeof globalThis.localStorage?.getItem === 'function' ? globalThis.localStorage.getItem('hrms_token') : null)
    : token;
  const socket = authToken ? io(socketUrl, { auth: { token: authToken } }) : null;
  const handleUpdate = (event) => callback(event.detail);
  const handleNotification = (notification) => callback(notification);
  window.addEventListener(NOTIFICATION_UPDATED_EVENT, handleUpdate);
  socket?.on('notifications:new', handleNotification);
  socket?.on('notifications:updated', handleNotification);
  socket?.on('connect_error', (error) => {
    console.error('Live notifications could not connect:', error.message);
  });
  return () => {
    window.removeEventListener(NOTIFICATION_UPDATED_EVENT, handleUpdate);
    socket?.disconnect();
  };
};
