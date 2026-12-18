import { recordSystemLog, sanitizeApiEndpoint } from '../services/systemLogger.js';

const errorHandler = (err, req, res, next) => {
  void next;
  const statusCode = err.code === 11000
    ? 409
    : err.name === 'ValidationError'
      ? 400
      : err.statusCode || err.status || (res.statusCode === 200 ? 500 : res.statusCode);
  const isServerError = statusCode >= 500;
  const endpoint = sanitizeApiEndpoint(req.originalUrl || req.path);
  const endpointSegments = endpoint.split('/').filter(Boolean).slice(1);
  const resource = endpointSegments[0] === ':id' ? 'API' : endpointSegments[0] || 'API';
  recordSystemLog({
    level: isServerError ? 'error' : 'warn',
    severity: isServerError ? 'ERROR' : 'WARNING',
    module: resource,
    operation: `${req.method} request`,
    message: isServerError ? 'Unhandled server error' : 'Request rejected',
    requestId: req.requestId,
    userId: req.user?._id ? String(req.user._id) : undefined,
    userRole: req.user?.role,
    tenantId: req.user?.tenantId || undefined,
    endpoint,
    method: req.method,
    statusCode,
    errorName: err.name,
    errorCode: err.code,
    errorMessage: err.message,
    stack: err.stack,
  });

  res.status(statusCode).json({
    success: false,
    message: isServerError && process.env.NODE_ENV === 'production'
      ? 'An unexpected server error occurred.'
      : err.code === 11000 ? 'A record with the same unique value already exists.' : err.message || 'Server Error',
    stack: process.env.NODE_ENV === 'production' ? undefined : err.stack,
  });
};

export default errorHandler;
