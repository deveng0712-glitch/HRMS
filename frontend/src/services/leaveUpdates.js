import { io } from 'socket.io-client';
import { getStoredAuthToken } from './authStorage';

const apiUrl = import.meta.env.VITE_API_URL || `${window.location.protocol}//${window.location.hostname}:5000/api`;
const socketUrl = apiUrl.replace(/\/api\/?$/, '');

export const subscribeToLeaveUpdates = (onUpdate) => {
  if (!getStoredAuthToken()) return () => {};

  const socket = io(socketUrl, {
    auth: (callback) => callback({ token: getStoredAuthToken() }),
  });
  socket.on('leaves:changed', onUpdate);
  socket.on('connect_error', (error) => {
    console.error('Live leave updates could not connect:', error.message);
  });
  return () => socket.disconnect();
};
