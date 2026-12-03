import { io } from 'socket.io-client';

const apiUrl = import.meta.env.VITE_API_URL || `${window.location.protocol}//${window.location.hostname}:5000/api`;
const socketUrl = apiUrl.replace(/\/api\/?$/, '');

export const subscribeToLeaveUpdates = (onUpdate) => {
  if (!localStorage.getItem('hrms_token')) return () => {};

  const socket = io(socketUrl, {
    auth: (callback) => callback({ token: localStorage.getItem('hrms_token') }),
  });
  socket.on('leaves:changed', onUpdate);
  socket.on('connect_error', (error) => {
    console.error('Live leave updates could not connect:', error.message);
  });
  return () => socket.disconnect();
};
