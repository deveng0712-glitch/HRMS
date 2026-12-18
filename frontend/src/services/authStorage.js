const storageKeys = ['hrms_user', 'hrms_token', 'hrms_refresh_token'];

const getStorage = (name) => (
  typeof globalThis[name]?.getItem === 'function' ? globalThis[name] : null
);

const getStoredValue = (key) => {
  const local = getStorage('localStorage');
  const session = getStorage('sessionStorage');
  return local?.getItem(key) || session?.getItem(key) || '';
};

export const parseStoredUser = (value) => {
  if (!value) return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
};

export const getStoredUser = () => {
  const local = getStorage('localStorage');
  const session = getStorage('sessionStorage');
  const localValue = local?.getItem('hrms_user');
  if (localValue) {
    const parsed = parseStoredUser(localValue);
    if (parsed) return parsed;
    local.removeItem('hrms_user');
  }
  return parseStoredUser(session?.getItem('hrms_user'));
};

export const getStoredAuthToken = () => getStoredValue('hrms_token');
export const getStoredRefreshToken = () => getStoredValue('hrms_refresh_token');
export const getStoredRememberMe = () => Boolean(getStorage('localStorage')?.getItem('hrms_user'));

export const storeCredentials = ({ user, accessToken, refreshToken, rememberMe = true }) => {
  const local = getStorage('localStorage');
  const session = getStorage('sessionStorage');
  const active = rememberMe ? local : session;
  const inactive = rememberMe ? session : local;

  storageKeys.forEach((key) => inactive?.removeItem(key));
  active?.setItem('hrms_user', JSON.stringify(user));
  active?.setItem('hrms_token', accessToken);
  if (refreshToken) active?.setItem('hrms_refresh_token', refreshToken);
  else active?.removeItem('hrms_refresh_token');
};

export const storeAccessToken = (accessToken, rememberMe) => {
  const active = rememberMe ? getStorage('localStorage') : getStorage('sessionStorage');
  active?.setItem('hrms_token', accessToken);
};

export const storeUser = (user, rememberMe) => {
  const active = rememberMe ? getStorage('localStorage') : getStorage('sessionStorage');
  active?.setItem('hrms_user', JSON.stringify(user));
};

export const clearStoredCredentials = () => {
  storageKeys.forEach((key) => {
    getStorage('localStorage')?.removeItem(key);
    getStorage('sessionStorage')?.removeItem(key);
  });
};
