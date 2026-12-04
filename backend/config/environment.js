export const mongoUriEnablesTls = (mongoUri) => {
  const explicitlyDisablesTls = /[?&](tls|ssl)=false(?:&|$)/i.test(mongoUri || '');
  return !explicitlyDisablesTls && (
    String(mongoUri || '').startsWith('mongodb+srv://')
    || /[?&](tls|ssl)=true(?:&|$)/i.test(mongoUri || '')
  );
};

export const validateMongoDatabaseName = (mongoUri, expectedDatabaseName) => {
  if (!mongoUri || !expectedDatabaseName) {
    throw new Error('MONGO_URI and MONGO_DB_NAME must be explicitly configured.');
  }

  let uri;
  try {
    uri = new URL(mongoUri);
  } catch {
    throw new Error('MONGO_URI must be a valid MongoDB URI with an explicit database name.');
  }

  if (!['mongodb:', 'mongodb+srv:'].includes(uri.protocol)) {
    throw new Error('MONGO_URI must use the mongodb or mongodb+srv protocol.');
  }

  let databaseName;
  try {
    databaseName = decodeURIComponent(uri.pathname.replace(/^\/+|\/+$/g, ''));
  } catch {
    throw new Error('MONGO_URI must contain a valid database name.');
  }

  if (!databaseName) {
    throw new Error('MONGO_URI must include an explicit database name.');
  }
  if (databaseName !== expectedDatabaseName) {
    throw new Error('MONGO_DB_NAME must exactly match the database name in MONGO_URI.');
  }

  return databaseName;
};

export const validateEnvironment = () => {
  const issues = [];
  const nodeEnvironment = process.env.NODE_ENV;
  const isProduction = nodeEnvironment !== 'development' && nodeEnvironment !== 'test';
  if (!['development', 'test', 'production'].includes(nodeEnvironment)) {
    issues.push('NODE_ENV must be explicitly set to development, test, or production.');
  }
  const accessSecret = process.env.JWT_SECRET;
  const refreshSecret = process.env.JWT_REFRESH_SECRET;
  const cloudinarySettings = [
    process.env.CLOUDINARY_CLOUD_NAME,
    process.env.CLOUDINARY_API_KEY,
    process.env.CLOUDINARY_API_SECRET,
  ];
  const configuredCloudinarySettings = cloudinarySettings.filter(Boolean).length;
  if (configuredCloudinarySettings > 0 && configuredCloudinarySettings < cloudinarySettings.length) {
    issues.push('CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET must be configured together.');
  }

  if (!accessSecret || accessSecret === 'devsecret') {
    issues.push('JWT_SECRET must be configured and must not use a development default.');
  }
  if (!refreshSecret || refreshSecret === 'refreshsecret') {
    issues.push('JWT_REFRESH_SECRET must be configured and must not use a development default.');
  }
  if (accessSecret && refreshSecret && accessSecret === refreshSecret) {
    issues.push('JWT_SECRET and JWT_REFRESH_SECRET must be different values.');
  }

  if (isProduction) {
    if (configuredCloudinarySettings !== cloudinarySettings.length) {
      issues.push('CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET must be configured in production.');
    }
    if (accessSecret && accessSecret.length < 32) {
      issues.push('JWT_SECRET must contain at least 32 characters in production.');
    }
    if (refreshSecret && refreshSecret.length < 32) {
      issues.push('JWT_REFRESH_SECRET must contain at least 32 characters in production.');
    }
    if (!process.env.MONGO_URI) {
      issues.push('MONGO_URI must be explicitly configured in production.');
    } else if (!mongoUriEnablesTls(process.env.MONGO_URI)) {
      issues.push('MONGO_URI must enable TLS in production.');
    }
    if (!process.env.MONGO_DB_NAME) {
      issues.push('MONGO_DB_NAME must match the database name configured in MONGO_URI.');
    }
    if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS) {
      issues.push('SMTP_HOST, SMTP_USER, and SMTP_PASS must be configured in production.');
    }
    const smtpPort = Number(process.env.SMTP_PORT || 587);
    if (!Number.isInteger(smtpPort) || smtpPort < 1 || smtpPort > 65535) {
      issues.push('SMTP_PORT must be a valid TCP port.');
    }
    const clientUrls = (process.env.CLIENT_URL || '').split(',').map((url) => url.trim()).filter(Boolean);
    if (!clientUrls.length || clientUrls.some((url) => {
      try {
        return new URL(url).protocol !== 'https:';
      } catch {
        return true;
      }
    })) {
      issues.push('CLIENT_URL must contain one or more valid HTTPS URLs in production.');
    }
  }

  const retentionDays = Number(process.env.LOG_RETENTION_DAYS || 30);
  if (!Number.isInteger(retentionDays) || retentionDays < 1 || retentionDays > 3650) {
    issues.push('LOG_RETENTION_DAYS must be an integer between 1 and 3650.');
  }

  if (issues.length) {
    throw new Error(`Invalid application configuration: ${issues.join(' ')}`);
  }
};
