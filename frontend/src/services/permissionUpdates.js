import { io } from 'socket.io-client';

const location = globalThis.window?.location;
const apiUrl = import.meta.env?.VITE_API_URL
  || (location ? `${location.protocol}//${location.hostname}:5000/api` : 'http://localhost:5000/api');
const socketUrl = apiUrl.replace(/\/api\/?$/, '');

export const subscribeToPermissionUpdates = (callback, token) => {
  if (!token) return () => {};

  const socket = io(socketUrl, { auth: { token } });
  socket.on('connect', callback);
  socket.on('permissions:updated', callback);
  socket.on('connect_error', (error) => {
    console.error('Live permission updates could not connect:', error.message);
  });
  return () => socket.disconnect();
};
