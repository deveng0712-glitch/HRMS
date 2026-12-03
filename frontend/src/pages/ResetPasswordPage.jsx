import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import api from '../services/api';

const formatCountdown = (seconds) => {
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(remainingSeconds).padStart(2, '0')}`;
};

const ResetPasswordPage = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const [form, setForm] = useState({ password: '', confirmPassword: '', otp: '' });
  const [stage, setStage] = useState('password');
  const [resendSeconds, setResendSeconds] = useState(0);
  const [otpSeconds, setOtpSeconds] = useState(0);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [confirmationEmailSent, setConfirmationEmailSent] = useState(true);
  const [showPassword, setShowPassword] = useState(false);

  const token = searchParams.get('token') || '';
  const email = searchParams.get('email') || '';

  useEffect(() => {
    if (stage !== 'otp') return undefined;
    const intervalId = window.setInterval(() => {
      setResendSeconds((seconds) => Math.max(0, seconds - 1));
      setOtpSeconds((seconds) => Math.max(0, seconds - 1));
    }, 1000);
    return () => window.clearInterval(intervalId);
  }, [stage]);

  useEffect(() => {
    if (stage !== 'complete') return undefined;
    const timeoutId = window.setTimeout(() => navigate('/login', { replace: true }), 2500);
    return () => window.clearTimeout(timeoutId);
  }, [navigate, stage]);

  const requestOtp = async (event) => {
    event.preventDefault();
    setLoading(true);
    setError('');
    setMessage('');
    try {
      const { data } = await api.post('/auth/reset-password/request-otp', {
        token,
        email,
        password: form.password,
        confirmPassword: form.confirmPassword,
      });
      setStage('otp');
      setResendSeconds(data.resendAfterSeconds || 60);
      setOtpSeconds(data.otpExpiresInSeconds || 300);
      setMessage(data.message);
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Unable to send a verification code.');
    } finally {
      setLoading(false);
    }
  };

  const resendOtp = async () => {
    setLoading(true);
    setError('');
    setMessage('');
    try {
      const { data } = await api.post('/auth/reset-password/resend-otp', { token, email });
      setResendSeconds(data.resendAfterSeconds || 60);
      setOtpSeconds(data.otpExpiresInSeconds || 300);
      setMessage(data.message);
    } catch (requestError) {
      const retryAfter = requestError.response?.data?.retryAfterSeconds;
      if (retryAfter) setResendSeconds(retryAfter);
      setError(requestError.response?.data?.message || 'Unable to resend the verification code.');
    } finally {
      setLoading(false);
    }
  };

  const verifyOtp = async (event) => {
    event.preventDefault();
    setLoading(true);
    setError('');
    setMessage('');
    try {
      const { data } = await api.post('/auth/reset-password', {
        token,
        email,
        otp: form.otp,
        password: form.password,
        confirmPassword: form.confirmPassword,
      });
      setStage('complete');
      setForm({ password: '', confirmPassword: '', otp: '' });
      setConfirmationEmailSent(data.confirmationEmailSent !== false);
      setMessage(data.message);
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Unable to verify the code.');
    } finally {
      setLoading(false);
    }
  };

  const missingLinkDetails = !token || !email;

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="text-center mb-4">
          <h2 className="fw-bold">Reset Password</h2>
          <p className="text-muted">
            {stage === 'otp'
              ? `Enter the verification code sent to ${email}.`
              : 'Create a new secure password for your account.'}
          </p>
        </div>

        {missingLinkDetails ? (
          <div className="alert alert-danger" role="alert">
            This reset link is incomplete. Request a new link from the forgot password page.
          </div>
        ) : stage === 'complete' ? (
          <div className={`alert ${confirmationEmailSent ? 'alert-success' : 'alert-warning'}`} role="status">
            {message}
          </div>
        ) : (
          <form onSubmit={stage === 'otp' ? verifyOtp : requestOtp}>
            {error && <div className="alert alert-danger" role="alert">{error}</div>}
            {message && <div className="alert alert-success" role="status">{message}</div>}

            <div className="mb-3">
              <label className="form-label" htmlFor="reset-password">New Password</label>
              <div className="input-group">
                <input
                  id="reset-password"
                  className="form-control"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={form.password}
                  onChange={(event) => setForm((current) => ({ ...current, password: event.target.value }))}
                  required
                />
                <button
                  type="button"
                  className="btn btn-outline-secondary"
                  onClick={() => setShowPassword((current) => !current)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? 'Hide' : 'Show'}
                </button>
              </div>
            </div>

            <div className="mb-3">
              <label className="form-label" htmlFor="reset-confirm-password">Confirm Password</label>
              <input
                id="reset-confirm-password"
                className="form-control"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={form.confirmPassword}
                onChange={(event) => setForm((current) => ({ ...current, confirmPassword: event.target.value }))}
                required
              />
            </div>

            {stage === 'otp' && (
              <>
                <div className="mb-3">
                  <label className="form-label" htmlFor="reset-otp">Six-digit email code</label>
                  <input
                    id="reset-otp"
                    className="form-control"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern="[0-9]{6}"
                    maxLength={6}
                    value={form.otp}
                    onChange={(event) => setForm((current) => ({
                      ...current,
                      otp: event.target.value.replace(/\D/g, '').slice(0, 6),
                    }))}
                    required
                  />
                  <small className="form-text" aria-live="polite">
                    {otpSeconds > 0
                      ? `Code expires in ${formatCountdown(otpSeconds)}.`
                      : 'Code expired. Request a new verification code.'}
                  </small>
                </div>
                <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
                  <button
                    type="button"
                    className="btn btn-link p-0"
                    onClick={resendOtp}
                    disabled={loading || resendSeconds > 0}
                  >
                    {resendSeconds > 0 ? `Resend code in ${formatCountdown(resendSeconds)}` : 'Resend code'}
                  </button>
                  <small className="text-muted">Maximum 5 verification attempts.</small>
                </div>
              </>
            )}

            <button className="btn btn-primary w-100" type="submit" disabled={loading}>
              {loading
                ? (stage === 'otp' ? 'Verifying...' : 'Sending code...')
                : (stage === 'otp' ? 'Verify and Reset Password' : 'Send Verification Code')}
            </button>
          </form>
        )}

        <div className="auth-links mt-3 text-center">
          <Link to="/login">Back to login</Link>
        </div>
      </div>
    </div>
  );
};

export default ResetPasswordPage;
