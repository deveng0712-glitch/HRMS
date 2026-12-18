import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getStoredRememberMe,
  getStoredUser,
  parseStoredUser,
  storeCredentials,
} from './authStorage.js';

const createStorage = (initial = {}) => {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  };
};

test('parseStoredUser rejects malformed local-storage data', () => {
  assert.equal(parseStoredUser('{bad-json'), null);
  assert.deepEqual(parseStoredUser('{\"name\":\"Employee\"}'), { name: 'Employee' });
});

test('getStoredUser removes malformed local data and falls back to session storage', () => {
  globalThis.localStorage = createStorage({ hrms_user: '{bad-json' });
  globalThis.sessionStorage = createStorage({ hrms_user: '{\"name\":\"Session User\"}' });

  assert.deepEqual(getStoredUser(), { name: 'Session User' });
  assert.equal(globalThis.localStorage.getItem('hrms_user'), null);
});

test('remember-me stores credentials only in the selected storage', () => {
  globalThis.localStorage = createStorage();
  globalThis.sessionStorage = createStorage();
  storeCredentials({
    user: { name: 'Employee' },
    accessToken: 'access',
    refreshToken: 'refresh',
    rememberMe: false,
  });

  assert.equal(globalThis.localStorage.getItem('hrms_token'), null);
  assert.equal(globalThis.sessionStorage.getItem('hrms_token'), 'access');
  assert.equal(getStoredRememberMe(), false);
});
