import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateEnvironment, validateMongoDatabaseName } from '../config/environment.js';

const configKeys = [
  'NODE_ENV',
  'JWT_SECRET',
  'JWT_REFRESH_SECRET',
  'MONGO_URI',
  'MONGO_DB_NAME',
  'SMTP_HOST',
  'SMTP_USER',
  'SMTP_PASS',
  'SMTP_PORT',
  'CLIENT_URL',
  'LOG_RETENTION_DAYS',
  'CLOUDINARY_CLOUD_NAME',
  'CLOUDINARY_API_KEY',
  'CLOUDINARY_API_SECRET',
];

const withEnvironment = (overrides, action) => {
  const previous = Object.fromEntries(configKeys.map((key) => [key, process.env[key]]));
  for (const key of configKeys) delete process.env[key];
  Object.assign(process.env, overrides);
  try {
    action();
  } finally {
    for (const key of configKeys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
};

const validProductionEnvironment = {
  NODE_ENV: 'production',
  JWT_SECRET: 'test-access-secret-with-at-least-32-characters',
  JWT_REFRESH_SECRET: 'test-refresh-secret-with-at-least-32-characters',
  MONGO_URI: 'mongodb+srv://database.example.test/hrms?retryWrites=true',
  MONGO_DB_NAME: 'hrms',
  SMTP_HOST: 'smtp.example.test',
  SMTP_USER: 'mailer@example.test',
  SMTP_PASS: 'not-a-real-password',
  CLIENT_URL: 'https://hrms.example.test',
  LOG_RETENTION_DAYS: '30',
  CLOUDINARY_CLOUD_NAME: 'test-cloud',
  CLOUDINARY_API_KEY: 'test-key',
  CLOUDINARY_API_SECRET: 'test-secret',
};

test('production validation requires an explicit runtime environment', () => {
  const productionConfig = { ...validProductionEnvironment };
  delete productionConfig.NODE_ENV;
  withEnvironment(productionConfig, () => {
    assert.throws(validateEnvironment, /NODE_ENV must be explicitly set/);
  });
});

test('production validation rejects MongoDB URIs that explicitly disable TLS', () => {
  withEnvironment({
    ...validProductionEnvironment,
    MONGO_URI: 'mongodb+srv://database.example.test/hrms?tls=false',
  }, () => {
    assert.throws(validateEnvironment, /MONGO_URI must enable TLS/);
  });
});

test('production validation requires an expected MongoDB database name', () => {
  const productionConfig = { ...validProductionEnvironment };
  delete productionConfig.MONGO_DB_NAME;
  withEnvironment(productionConfig, () => {
    assert.throws(validateEnvironment, /MONGO_DB_NAME must match/);
  });
});

test('production validation accepts complete secure settings', () => {
  withEnvironment(validProductionEnvironment, () => {
    assert.doesNotThrow(validateEnvironment);
  });
});

test('MongoDB target validation accepts the explicit database path', () => {
  assert.equal(
    validateMongoDatabaseName('mongodb+srv://cluster.example.test/test?retryWrites=true', 'test'),
    'test'
  );
});

test('MongoDB target validation rejects a mismatched or missing URI database', () => {
  assert.throws(
    () => validateMongoDatabaseName('mongodb+srv://cluster.example.test/hrms_portal', 'test'),
    /must exactly match/
  );
  assert.throws(
    () => validateMongoDatabaseName('mongodb+srv://cluster.example.test', 'test'),
    /explicit database name/
  );
});
