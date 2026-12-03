import assert from 'node:assert/strict';
import { test } from 'node:test';
import { announceNotificationUpdate, subscribeToNotificationUpdates } from './notificationUpdates.js';

test('notification read updates are broadcast to subscribers and can be unsubscribed', () => {
  const previousWindow = globalThis.window;
  const previousCustomEvent = globalThis.CustomEvent;
  const listeners = new Map();
  globalThis.window = {
    addEventListener: (type, listener) => {
      listeners.set(type, [...(listeners.get(type) || []), listener]);
    },
    removeEventListener: (type, listener) => {
      listeners.set(type, (listeners.get(type) || []).filter((item) => item !== listener));
    },
    dispatchEvent: (event) => {
      (listeners.get(event.type) || []).forEach((listener) => listener(event));
    },
  };
  globalThis.CustomEvent = class {
    constructor(type, { detail }) {
      this.type = type;
      this.detail = detail;
    }
  };

  try {
    const updates = [];
    const unsubscribe = subscribeToNotificationUpdates((notification) => updates.push(notification));
    const notification = { _id: 'notification-1', isRead: true };

    announceNotificationUpdate(notification);
    unsubscribe();
    announceNotificationUpdate({ _id: 'notification-2', isRead: true });

    assert.deepEqual(updates, [notification]);
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
    if (previousCustomEvent === undefined) delete globalThis.CustomEvent;
    else globalThis.CustomEvent = previousCustomEvent;
  }
});
