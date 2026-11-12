import { useState, useContext, useEffect } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import { AuthContext } from '../context/AuthContext';
import { toast } from 'react-toastify';
import './Login.css';

const IconMail = () => (<svg className="input-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/></svg>);

const IconLock = () => (<svg className="input-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>);

const IconInfo = () => (<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/></svg>);

// eye open — password currently visible
const IconEye = () => (<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8Z"/><circle cx="12" cy="12" r="3"/></svg>);

// eye closed — password currently hidden
const IconEyeOff = () => (<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 11 7 11 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.5 13.5 0 0 0 1 12s4 7 11 7a10.44 10.44 0 0 0 5.39-1.61"/><path d="M1 1l22 22"/></svg>);

// view = 'login' | 'otp' | 'forgot' | 'forgot-otp' | 'reset'
const Login = () => {
  const [view, setView]             = useState('login');
  const [email, setEmail]           = useState('');
  const [password, setPassword]     = useState('');
  const [otp, setOtp]               = useState('');
  const [userId, setUserId]         = useState(null);
  const [loading, setLoading]       = useState(false);
  const [splashDone, setSplashDone] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  // forgot-password state
  const [fpEmail, setFpEmail]           = useState('');
  const [fpOtp, setFpOtp]               = useState('');
  const [fpUserId, setFpUserId]         = useState(null);
  const [newPassword, setNewPassword]   = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword]         = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const { login } = useContext(AuthContext);
  const navigate  = useNavigate();

  useEffect(() => {
    const t = setTimeout(() => setSplashDone(true), 3400);
    return () => clearTimeout(t);
  }, []);

  /* ── helpers ── */
  const navigateToDashboard = (role) => {
    if (role === 'admin')        navigate('/admin/dashboard');
    else if (role === 'manager') navigate('/manager/dashboard');
    else                         navigate('/employee/dashboard');
  };

  // Pulls the specific message the backend sent (e.g. "Invalid email..."
  // or "Invalid password...") and falls back to something generic.
  const getErrorMessage = (err, fallback) =>
    err.response?.data?.error || fallback;

  /* ── LOGIN ── */
  const handleLogin = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await axios.post('http://localhost:5000/api/auth/login', { email, password });
      if (res.data.requires_otp) {
        setUserId(res.data.user_id);
        setView('otp');
        toast.info('OTP sent to your email');
      } else {
        login(res.data.token, res.data.role, res.data.user);
        navigateToDashboard(res.data.role);
      }
    } catch (err) {
      // Backend distinguishes "Invalid email..." vs "Invalid password..."
      // vs deactivated-account errors — show exactly what it says.
      toast.error(getErrorMessage(err, 'Login failed. Please try again.'));
    } finally {
      setLoading(false);
    }
  };

  /* ── LOGIN OTP ── */
  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await axios.post('http://localhost:5000/api/auth/verify-otp', { user_id: userId, otp });
      login(res.data.token, res.data.role, res.data.user);
      navigateToDashboard(res.data.role);
    } catch (err) {
      toast.error(getErrorMessage(err, 'Invalid or expired OTP. Please try again.'));
    } finally {
      setLoading(false);
    }
  };

  /* ── FORGOT PASSWORD — send OTP ── */
  const handleForgotSend = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await axios.post('http://localhost:5000/api/auth/forgot-password', { email: fpEmail });
      setFpUserId(res.data.user_id);
      setView('forgot-otp');
      toast.info('OTP sent to your email');
    } catch (err) {
      toast.error(getErrorMessage(err, 'Could not send OTP. Check the email address.'));
    } finally {
      setLoading(false);
    }
  };

  /* ── FORGOT PASSWORD — verify OTP ── */
  const handleForgotVerifyOtp = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      await axios.post('http://localhost:5000/api/auth/forgot-verify-otp', { user_id: fpUserId, otp: fpOtp });
      setView('reset');
      toast.success('OTP verified. Set your new password.');
    } catch (err) {
      toast.error(getErrorMessage(err, 'Invalid or expired OTP.'));
    } finally {
      setLoading(false);
    }
  };

  /* ── FORGOT PASSWORD — reset ── */
  const handleResetPassword = async (e) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      toast.error('Passwords do not match.');
      return;
    }
    if (newPassword.length < 6) {
      toast.error('Password must be at least 6 characters.');
      return;
    }
    setLoading(true);
    try {
      await axios.post('http://localhost:5000/api/auth/reset-password', {
        user_id: fpUserId,
        otp: fpOtp,
        new_password: newPassword,
      });
      toast.success('Password reset successfully! Please log in.');
      setFpEmail('');
      setFpOtp('');
      setFpUserId(null);
      setNewPassword('');
      setConfirmPassword('');
      setView('login');
    } catch (err) {
      toast.error(getErrorMessage(err, 'Failed to reset password.'));
    } finally {
      setLoading(false);
    }
  };

  /* ── RENDER ── */
  return (
    <>
      {!splashDone && (
        <div className="splash-overlay" aria-hidden="true">
          <img src="/primaria.png" alt="Primaria" className="splash-logo" />
          <span className="splash-tagline">Staff Management System</span>
        </div>
      )}

      <div className="page-bg-dot page-bg-dot--1" aria-hidden="true" />
      <div className="page-bg-dot page-bg-dot--2" aria-hidden="true" />

      <div className="login-page">
        <div className="login-card" role="main">

          <div className="login-card__header">
            <img src="/primaria.png" alt="Primaria Logo" className="login-card__logo" />
            <h1 className="login-card__title">Staff Management</h1>
            <p className="login-card__subtitle">Secure Employee Portal</p>
          </div>

          <div className="login-card__body">

            {/* ── LOGIN FORM ── */}
            {view === 'login' && (
              <form onSubmit={handleLogin} noValidate>
                <div className="form-group">
                  <label className="form-label" htmlFor="email">Email Address</label>
                  <div className="input-wrapper">
                    <IconMail />
                    <input
                      id="email" type="email" placeholder="you@primaria.com"
                      className="form-input" value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      autoComplete="email" required
                    />
                  </div>
                </div>

                <div className="form-group">
                  <label className="form-label" htmlFor="password">Password</label>
                  <div className="input-wrapper">
                    <IconLock />
                    <input
                      id="password" type={showPassword ? 'text' : 'password'} placeholder="Enter your password"
                      className="form-input form-input--with-toggle" value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      autoComplete="current-password" required
                    />
                    <button
                      type="button"
                      className="password-toggle"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      tabIndex={-1}
                    >
                      {showPassword ? <IconEyeOff /> : <IconEye />}
                    </button>
                  </div>
                </div>

                <div className="forgot-link-row">
                  <button
                    type="button"
                    className="btn--link"
                    onClick={() => { setView('forgot'); setFpEmail(''); }}
                  >
                    Forgot password?
                  </button>
                </div>

                <button type="submit" className="btn btn--primary" disabled={loading}>
                  {loading ? <span className="btn__spinner" /> : null}
                  {loading ? 'Signing in…' : 'Sign In'}
                </button>
              </form>
            )}

            {/* ── LOGIN OTP FORM ── */}
            {view === 'otp' && (
              <form onSubmit={handleVerifyOtp} noValidate>
                <div className="otp-info">
                  <IconInfo />
                  <span>A 6-digit OTP has been sent to your registered email address.</span>
                </div>

                <div className="form-group">
                  <label className="form-label" htmlFor="otp">One-Time Password</label>
                  <input
                    id="otp" type="text" inputMode="numeric" pattern="[0-9]*"
                    placeholder="— — — — — —" className="form-input form-input--otp"
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    maxLength={6} autoComplete="one-time-code" required
                  />
                  <p className="field-hint">Check your inbox — OTP expires in 10 minutes.</p>
                </div>

                <button type="submit" className="btn btn--success" disabled={loading || otp.length < 6}>
                  {loading ? <span className="btn__spinner" /> : null}
                  {loading ? 'Verifying…' : 'Verify & Continue'}
                </button>

                <button type="button" className="btn btn--ghost"
                  onClick={() => { setView('login'); setOtp(''); }}>
                  ← Back to Login
                </button>
              </form>
            )}

            {/* ── FORGOT PASSWORD — enter email ── */}
            {view === 'forgot' && (
              <form onSubmit={handleForgotSend} noValidate>
                <div className="otp-info">
                  <IconInfo />
                  <span>Enter your registered email. We'll send a reset OTP.</span>
                </div>

                <div className="form-group">
                  <label className="form-label" htmlFor="fp-email">Email Address</label>
                  <div className="input-wrapper">
                    <IconMail />
                    <input
                      id="fp-email" type="email" placeholder="you@primaria.com"
                      className="form-input" value={fpEmail}
                      onChange={(e) => setFpEmail(e.target.value)}
                      autoComplete="email" required
                    />
                  </div>
                </div>

                <button type="submit" className="btn btn--primary" disabled={loading || !fpEmail}>
                  {loading ? <span className="btn__spinner" /> : null}
                  {loading ? 'Sending OTP…' : 'Send OTP'}
                </button>

                <button type="button" className="btn btn--ghost"
                  onClick={() => setView('login')}>
                  ← Back to Login
                </button>
              </form>
            )}

            {/* ── FORGOT PASSWORD — verify OTP ── */}
            {view === 'forgot-otp' && (
              <form onSubmit={handleForgotVerifyOtp} noValidate>
                <div className="otp-info">
                  <IconInfo />
                  <span>Enter the 6-digit OTP sent to <strong>{fpEmail}</strong>.</span>
                </div>

                <div className="form-group">
                  <label className="form-label" htmlFor="fp-otp">One-Time Password</label>
                  <input
                    id="fp-otp" type="text" inputMode="numeric" pattern="[0-9]*"
                    placeholder="— — — — — —" className="form-input form-input--otp"
                    value={fpOtp}
                    onChange={(e) => setFpOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    maxLength={6} autoComplete="one-time-code" required
                  />
                  <p className="field-hint">Check your inbox — OTP expires in 10 minutes.</p>
                </div>

                <button type="submit" className="btn btn--success" disabled={loading || fpOtp.length < 6}>
                  {loading ? <span className="btn__spinner" /> : null}
                  {loading ? 'Verifying…' : 'Verify OTP'}
                </button>

                <button type="button" className="btn btn--ghost"
                  onClick={() => { setView('forgot'); setFpOtp(''); }}>
                  ← Back
                </button>
              </form>
            )}

            {/* ── FORGOT PASSWORD — set new password ── */}
            {view === 'reset' && (
              <form onSubmit={handleResetPassword} noValidate>
                <div className="otp-info">
                  <IconInfo />
                  <span>OTP verified. Choose a new password for your account.</span>
                </div>

                <div className="form-group">
                  <label className="form-label" htmlFor="new-password">New Password</label>
                  <div className="input-wrapper">
                    <IconLock />
                    <input
                      id="new-password" type={showNewPassword ? 'text' : 'password'} placeholder="Min. 6 characters"
                      className="form-input form-input--with-toggle" value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      autoComplete="new-password" required
                    />
                    <button
                      type="button"
                      className="password-toggle"
                      onClick={() => setShowNewPassword((prev) => !prev)}
                      aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                      tabIndex={-1}
                    >
                      {showNewPassword ? <IconEyeOff /> : <IconEye />}
                    </button>
                  </div>
                </div>

                <div className="form-group">
                  <label className="form-label" htmlFor="confirm-password">Confirm Password</label>
                  <div className="input-wrapper">
                    <IconLock />
                    <input
                      id="confirm-password" type={showConfirmPassword ? 'text' : 'password'} placeholder="Re-enter password"
                      className="form-input form-input--with-toggle" value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      autoComplete="new-password" required
                    />
                    <button
                      type="button"
                      className="password-toggle"
                      onClick={() => setShowConfirmPassword((prev) => !prev)}
                      aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
                      tabIndex={-1}
                    >
                      {showConfirmPassword ? <IconEyeOff /> : <IconEye />}
                    </button>
                  </div>
                </div>

                <button type="submit" className="btn btn--primary"
                  disabled={loading || !newPassword || !confirmPassword}>
                  {loading ? <span className="btn__spinner" /> : null}
                  {loading ? 'Resetting…' : 'Reset Password'}
                </button>
              </form>
            )}

          </div>

          <div className="login-card__footer">
            Need help? <a href="mailto:support@primaria.com">Contact IT Support</a>
          </div>  
        </div>
      </div>
    </>
  );
};

export default Login;