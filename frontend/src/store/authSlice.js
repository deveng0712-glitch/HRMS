import { createSlice } from '@reduxjs/toolkit';

const storedUser = localStorage.getItem('hrms_user');
const storedToken = localStorage.getItem('hrms_token');
const storedRefreshToken = localStorage.getItem('hrms_refresh_token');

const authSlice = createSlice({
  name: 'auth',
  initialState: {
    user: storedUser ? JSON.parse(storedUser) : null,
    token: storedToken || '',
    refreshToken: storedRefreshToken || '',
  },
  reducers: {
    setCredentials: (state, action) => {
      state.user = action.payload.user;
      state.token = action.payload.accessToken;
      state.refreshToken = action.payload.refreshToken || '';
      localStorage.setItem('hrms_user', JSON.stringify(action.payload.user));
      localStorage.setItem('hrms_token', action.payload.accessToken);
      if (action.payload.refreshToken) {
        localStorage.setItem('hrms_refresh_token', action.payload.refreshToken);
      } else {
        localStorage.removeItem('hrms_refresh_token');
      }
    },
    updateAccessToken: (state, action) => {
      state.token = action.payload;
      localStorage.setItem('hrms_token', action.payload);
    },
    updateUser: (state, action) => {
      state.user = action.payload;
      localStorage.setItem('hrms_user', JSON.stringify(action.payload));
    },
    logout: (state) => {
      state.user = null;
      state.token = '';
      state.refreshToken = '';
      localStorage.removeItem('hrms_user');
      localStorage.removeItem('hrms_token');
      localStorage.removeItem('hrms_refresh_token');
    },
  },
});

export const { setCredentials, updateAccessToken, updateUser, logout } = authSlice.actions;
export default authSlice.reducer;
