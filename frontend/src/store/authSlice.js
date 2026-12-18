import { createSlice } from '@reduxjs/toolkit';
import {
  clearStoredCredentials,
  getStoredAuthToken,
  getStoredRefreshToken,
  getStoredRememberMe,
  getStoredUser,
  storeAccessToken,
  storeCredentials,
  storeUser,
} from '../services/authStorage';

const storedUser = getStoredUser();
const storedToken = getStoredAuthToken();
const storedRefreshToken = getStoredRefreshToken();

const authSlice = createSlice({
  name: 'auth',
  initialState: {
    user: storedUser || null,
    token: storedToken || '',
    refreshToken: storedRefreshToken || '',
    rememberMe: getStoredRememberMe(),
  },
  reducers: {
    setCredentials: (state, action) => {
      state.user = action.payload.user;
      state.token = action.payload.accessToken;
      state.refreshToken = action.payload.refreshToken || '';
      state.rememberMe = action.payload.rememberMe !== false;
      storeCredentials(action.payload);
    },
    updateAccessToken: (state, action) => {
      state.token = action.payload;
      storeAccessToken(action.payload, state.rememberMe);
    },
    updateUser: (state, action) => {
      state.user = action.payload;
      storeUser(action.payload, state.rememberMe);
    },
    logout: (state) => {
      state.user = null;
      state.token = '';
      state.refreshToken = '';
      state.rememberMe = true;
      clearStoredCredentials();
    },
  },
});

export const { setCredentials, updateAccessToken, updateUser, logout } = authSlice.actions;
export default authSlice.reducer;
