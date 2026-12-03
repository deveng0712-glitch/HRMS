import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyTheme, getStoredTheme } from './theme.js';

const withBrowserGlobals = (run) => {
  const previousStorage = globalThis.localStorage;
  const previousDocument = globalThis.document;
  const values = new Map();
  globalThis.localStorage = {
    getItem: (key) => values.get(key) || null,
    setItem: (key, value) => values.set(key, value),
  };
  globalThis.document = { documentElement: { dataset: {} } };

  try {
    run({ values, document: globalThis.document });
  } finally {
    if (previousStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = previousStorage;
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
};

test('theme preference defaults to light and restores dark mode', () => {
  withBrowserGlobals(({ values }) => {
    assert.equal(getStoredTheme(), 'light');
    values.set('hrms_theme', 'dark');
    assert.equal(getStoredTheme(), 'dark');
    values.set('hrms_theme', 'invalid');
    assert.equal(getStoredTheme(), 'light');
  });
});

test('applying a theme updates the document and persists the selection', () => {
  withBrowserGlobals(({ values, document }) => {
    assert.equal(applyTheme('dark'), 'dark');
    assert.equal(document.documentElement.dataset.theme, 'dark');
    assert.equal(values.get('hrms_theme'), 'dark');
    assert.equal(applyTheme('light'), 'light');
    assert.equal(document.documentElement.dataset.theme, 'light');
    assert.equal(values.get('hrms_theme'), 'light');
  });
});
