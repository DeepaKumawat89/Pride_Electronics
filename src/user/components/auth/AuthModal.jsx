import { ArrowLeft, ArrowRight, CheckCircle2, Eye, EyeOff, LockKeyhole, Mail, Phone, UserRound, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import Brand from '../common/Brand'
import {
  clearPendingGoogleLink,
  requestUserPasswordReset,
  signInUser,
  signInUserWithGoogle,
  signUpUser,
} from '../../../firebase/userAuth'
 
// ---- Constants ----
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const INDIAN_MOBILE_PATTERN = /^[6-9]\d{9}$/
 
const FIELD_ICON_CLASS = 'absolute left-4 top-1/2 -translate-y-1/2 text-slate-400'
const INPUT_BASE_CLASS = 'h-12 w-full rounded-2xl border border-slate-200 bg-white pl-11 text-sm outline-none transition'
const INPUT_CLASS = `${INPUT_BASE_CLASS} pr-4`
const PASSWORD_INPUT_CLASS = `${INPUT_BASE_CLASS} pr-11`
const TAB_BASE_CLASS = 'rounded-full px-4 py-2.5 text-xs font-extrabold transition disabled:cursor-wait'
const TAB_ACTIVE_CLASS = 'bg-slate-950 text-white shadow-sm'
const TAB_INACTIVE_CLASS = 'text-slate-500 hover:text-slate-900'
 
// All mode-specific copy and layout in one place.
const MODE_CONFIG = {
  login: {
    title: 'Welcome back.',
    description: 'Sign in securely with your email and password.',
    eyebrow: 'Account details',
    heading: 'Enter your credentials',
    submitLabel: 'Login to account',
    widthClass: 'md:max-w-4xl',
  },
  signup: {
    title: 'Create your account.',
    description: 'Create your secure Pride Circuit account.',
    eyebrow: 'Personal details',
    heading: 'Set up your profile',
    submitLabel: 'Create account',
    widthClass: 'md:max-w-5xl',
  },
  forgot: {
    title: 'Reset your password.',
    description: 'Enter your account email and Firebase will send a secure reset link.',
    eyebrow: 'Reset access',
    heading: 'Where should we send the link?',
    submitLabel: 'Send reset link',
    widthClass: 'md:max-w-3xl',
  },
}
 
const sanitizePhone = (value) => value.replace(/\D/g, '').slice(0, 10)
 
// ---- Small presentational pieces ----
function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5 shrink-0">
      <path fill="#4285F4" d="M21.6 12.2c0-.7-.1-1.4-.2-2H12v3.9h5.4a4.6 4.6 0 0 1-2 3v2.5h3.2c1.9-1.7 3-4.3 3-7.4Z" />
      <path fill="#34A853" d="M12 22c2.7 0 5-.9 6.6-2.4l-3.2-2.5c-.9.6-2 1-3.4 1a5.8 5.8 0 0 1-5.5-4H3.2v2.6A10 10 0 0 0 12 22Z" />
      <path fill="#FBBC05" d="M6.5 14.1a6 6 0 0 1 0-4.2V7.3H3.2a10 10 0 0 0 0 9.4l3.3-2.6Z" />
      <path fill="#EA4335" d="M12 5.9c1.5 0 2.9.5 3.9 1.5l2.8-2.8A9.5 9.5 0 0 0 12 2a10 10 0 0 0-8.8 5.3l3.3 2.6a5.8 5.8 0 0 1 5.5-4Z" />
    </svg>
  )
}
 
// Label wrapper with a screen-reader label and a leading icon.
function IconField({ label, icon: Icon, className, children }) {
  return (
    <label className={className ? `relative block ${className}` : 'relative block'}>
      <span className="sr-only">{label}</span>
      <Icon size={16} className={FIELD_ICON_CLASS} />
      {children}
    </label>
  )
}
 
// ---- Main component ----
export default function AuthModal({ initialMode = 'login', open, onClose, onSuccess }) {
  const [mode, setMode] = useState(initialMode)
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [submissionMethod, setSubmissionMethod] = useState('')
  // Ref gives a synchronous lock so double clicks can't fire two requests.
  const submittingRef = useRef(false)
 
  const closeModal = useCallback(() => {
    if (submittingRef.current) return
    clearPendingGoogleLink()
    setMode('login')
    setError('')
    setMessage('')
    onClose()
  }, [onClose])
 
  useEffect(() => {
    if (!open) return undefined
    const handleEscape = (event) => {
      if (event.key === 'Escape') closeModal()
    }
    window.addEventListener('keydown', handleEscape)
    return () => window.removeEventListener('keydown', handleEscape)
  }, [open, closeModal])
 
  if (!open) return null
 
  const isLogin = mode === 'login'
  const isSignup = mode === 'signup'
  const isForgotPassword = mode === 'forgot'
  const config = MODE_CONFIG[mode] ?? MODE_CONFIG.login
  const isPasswordSubmitting = submissionMethod === 'password' || submissionMethod === 'password-reset'
 
  const resetFormFields = () => {
    setName('')
    setPhone('')
    setEmail('')
    setPassword('')
    setConfirmPassword('')
    setError('')
  }
 
  // Runs an async auth action with the shared loading lock and error handling.
  const runSubmission = async (method, action, fallbackError, onFailure) => {
    submittingRef.current = true
    setSubmitting(true)
    setSubmissionMethod(method)
    try {
      await action()
    } catch (authenticationError) {
      onFailure?.(authenticationError)
      setError(authenticationError?.message || fallbackError)
    } finally {
      submittingRef.current = false
      setSubmitting(false)
      setSubmissionMethod('')
    }
  }
 
  const switchMode = (nextMode) => {
    if (submittingRef.current) return
    if (nextMode === 'signup') clearPendingGoogleLink()
    setMode(nextMode)
    setError('')
    setMessage('')
    setPassword('')
    setConfirmPassword('')
  }
 
  // Returns the first validation error for the current mode, or '' if valid.
  const getValidationError = () => {
    const trimmedEmail = email.trim()
    if (!trimmedEmail) return 'Enter your email address.'
    if (!EMAIL_PATTERN.test(trimmedEmail)) return 'Enter a valid email address.'
    if (isForgotPassword) return ''
    if (!password) return 'Enter your password.'
    if (isSignup) {
      if (name.trim().length < 2) return 'Please enter your full name.'
      if (!INDIAN_MOBILE_PATTERN.test(phone)) return 'Enter a valid 10-digit Indian mobile number.'
      if (password !== confirmPassword) return 'The passwords do not match.'
    }
    return ''
  }
 
  const handleSubmit = async (event) => {
    event.preventDefault()
    if (submittingRef.current) return
    setError('')
    setMessage('')
 
    const validationError = getValidationError()
    if (validationError) {
      setError(validationError)
      return
    }
 
    if (isForgotPassword) {
      await runSubmission(
        'password-reset',
        async () => {
          const result = await requestUserPasswordReset(email.trim())
          setMessage(result.message)
        },
        'Unable to send the password reset email. Please try again.',
      )
      return
    }
 
    await runSubmission(
      'password',
      async () => {
        const user = isSignup
          ? await signUpUser({ name, phone, email, password })
          : await signInUser(email, password)
        onSuccess(user, mode)
        resetFormFields()
        clearPendingGoogleLink()
        onClose()
      },
      'Authentication failed. Please try again.',
    )
  }
 
  const handleGoogleAuthentication = async () => {
    if (submittingRef.current) return
    setError('')
    await runSubmission(
      'google',
      async () => {
        const user = await signInUserWithGoogle()
        onSuccess(user, user.isNewUser ? 'signup' : 'login')
        resetFormFields()
        onClose()
      },
      'Google authentication failed. Please try again.',
      (authenticationError) => {
        // Email already exists with a password: move user to login to link accounts.
        if (authenticationError?.code === 'account-linking-required') {
          setMode('login')
          setEmail(authenticationError.email || '')
          setPassword('')
          setConfirmPassword('')
        }
      },
    )
  }
 
  return (
    <div
      className="fixed inset-0 z-50 overflow-hidden bg-[#f7f8f5] sm:grid sm:place-items-end sm:bg-slate-950/60 sm:backdrop-blur-sm md:place-items-center md:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={config.title}
      onMouseDown={(event) => event.target === event.currentTarget && closeModal()}
    >
      <div
        aria-busy={submitting}
        className={`storefront-modal-surface storefront-auth-page relative h-[100dvh] w-full overflow-y-auto overscroll-contain bg-[#f7f8f5] shadow-none transition-[max-width] duration-300 sm:h-auto sm:max-h-[96dvh] sm:rounded-t-[30px] sm:shadow-2xl md:rounded-[32px] ${config.widthClass}`}
      >
        <button
          type="button"
          disabled={submitting}
          onClick={closeModal}
          className="absolute right-4 top-[max(1rem,env(safe-area-inset-top))] z-20 grid size-9 place-items-center rounded-full bg-white text-slate-500 shadow-sm transition hover:bg-slate-950 hover:text-white disabled:cursor-wait disabled:opacity-50 sm:top-4 md:right-5 md:top-5"
          aria-label="Close authentication"
        >
          <X size={17} />
        </button>
 
        <div className={`grid md:grid-cols-[minmax(0,0.82fr)_minmax(360px,1.18fr)] ${isSignup ? 'lg:grid-cols-[minmax(300px,0.78fr)_minmax(0,1.22fr)]' : ''}`}>
          {/* Left: brand panel */}
          <section className="relative isolate overflow-hidden bg-[#17211d] px-6 py-8 text-white md:flex md:min-h-full md:flex-col md:justify-between md:px-8 md:py-10 lg:px-10">
            <div className="absolute -left-20 -top-24 -z-10 size-64 rounded-full bg-[#397a4a]/25 blur-2xl" />
            <div className="absolute -bottom-28 -right-20 -z-10 size-64 rounded-full bg-[#ff5c35]/20 blur-2xl" />
            <Brand inverse />
 
            <div className="mt-8 max-w-sm md:mt-16">
              <p className="text-[10px] font-extrabold uppercase tracking-[0.2em] text-[#ffb000]">
                {isForgotPassword ? 'Account recovery' : 'Your Pride account'}
              </p>
              <h2 className="mt-3 text-3xl font-extrabold tracking-[-0.045em] sm:text-4xl">{config.title}</h2>
              <p className="mt-3 text-sm leading-6 text-white/60">{config.description}</p>
            </div>
 
            {!isForgotPassword && (
              <div className="mt-7 hidden gap-3 text-xs font-semibold text-white/65 md:grid">
                <p className="flex items-center gap-2"><CheckCircle2 size={15} className="text-[#ffb000]" /> Faster, secure checkout</p>
                <p className="flex items-center gap-2"><CheckCircle2 size={15} className="text-[#ffb000]" /> Orders and wishlist in one place</p>
              </div>
            )}
          </section>
 
          {/* Right: form panel */}
          <section className="px-5 pb-6 pt-5 sm:px-8 sm:pb-8 md:px-9 md:py-10 lg:px-12">
            {!isForgotPassword && (
              <div className="mr-12 grid grid-cols-2 rounded-full bg-white p-1 shadow-sm ring-1 ring-slate-200/70">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => switchMode('login')}
                  className={`${TAB_BASE_CLASS} ${isLogin ? TAB_ACTIVE_CLASS : TAB_INACTIVE_CLASS}`}
                >
                  Login
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => switchMode('signup')}
                  className={`${TAB_BASE_CLASS} ${isSignup ? TAB_ACTIVE_CLASS : TAB_INACTIVE_CLASS}`}
                >
                  Sign up
                </button>
              </div>
            )}
 
            <div className={isForgotPassword ? 'mr-12' : 'mt-7'}>
              <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-slate-400">{config.eyebrow}</p>
              <h3 className="mt-2 text-xl font-extrabold tracking-[-0.03em] text-slate-950">{config.heading}</h3>
            </div>
 
            {error && (
              <div role="alert" className="mt-5 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-600">
                {error}
              </div>
            )}
            {message && (
              <div role="status" className="mt-5 flex items-start gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-700">
                <CheckCircle2 size={16} className="mt-0.5 shrink-0" />
                {message}
              </div>
            )}
 
            <form onSubmit={handleSubmit} className={`mt-5 grid gap-3 ${isSignup ? 'sm:grid-cols-2' : ''}`}>
              {isSignup && (
                <>
                  <IconField label="Full name" icon={UserRound}>
                    <input
                      required
                      minLength={2}
                      maxLength={80}
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                      autoComplete="name"
                      placeholder="Full name"
                      className={INPUT_CLASS}
                    />
                  </IconField>
                  <IconField label="Mobile number" icon={Phone}>
                    <input
                      required
                      value={phone}
                      onChange={(event) => setPhone(sanitizePhone(event.target.value))}
                      type="tel"
                      inputMode="numeric"
                      autoComplete="tel"
                      pattern="[6-9][0-9]{9}"
                      maxLength={10}
                      placeholder="Mobile number"
                      className={INPUT_CLASS}
                    />
                  </IconField>
                </>
              )}
 
              <IconField label="Email address" icon={Mail} className={isSignup ? 'sm:col-span-2' : ''}>
                <input
                  required
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  placeholder="Email address"
                  className={INPUT_CLASS}
                />
              </IconField>
 
              {!isForgotPassword && (
                <IconField label="Password" icon={LockKeyhole}>
                  <input
                    required
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={isLogin ? 'current-password' : 'new-password'}
                    placeholder="Password"
                    className={PASSWORD_INPUT_CLASS}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((current) => !current)}
                    className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 transition hover:text-slate-700"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </IconField>
              )}
 
              {isLogin && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => switchMode('forgot')}
                    className="text-xs font-extrabold text-[#ff5c35] disabled:cursor-wait disabled:opacity-50"
                  >
                    Forgot password?
                  </button>
                </div>
              )}
 
              {isSignup && (
                <IconField label="Confirm password" icon={LockKeyhole} className="sm:col-start-2">
                  <input
                    required
                    value={confirmPassword}
                    onChange={(event) => setConfirmPassword(event.target.value)}
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    placeholder="Confirm password"
                    className={INPUT_CLASS}
                  />
                </IconField>
              )}
 
              <button
                disabled={submitting}
                className={`flex h-12 w-full items-center justify-center gap-2 rounded-full bg-slate-950 text-sm font-extrabold text-white transition hover:bg-[#ff5c35] disabled:cursor-wait disabled:opacity-60 ${isSignup ? 'sm:col-span-2' : ''}`}
              >
                {isPasswordSubmitting ? 'Please wait…' : config.submitLabel} <ArrowRight size={16} />
              </button>
            </form>
 
            {isForgotPassword ? (
              <button
                type="button"
                disabled={submitting}
                onClick={() => switchMode('login')}
                className="mx-auto mt-6 flex items-center gap-2 text-xs font-extrabold text-[#397a4a] disabled:cursor-wait disabled:opacity-50"
              >
                <ArrowLeft size={14} /> Back to login
              </button>
            ) : (
              <>
                <p className="mt-5 text-center text-xs text-slate-500">
                  {isLogin ? 'New to Pride?' : 'Already have an account?'}{' '}
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => switchMode(isLogin ? 'signup' : 'login')}
                    className="font-extrabold text-[#ff5c35] disabled:cursor-wait disabled:opacity-50"
                  >
                    {isLogin ? 'Sign up' : 'Login'}
                  </button>
                </p>
 
                <div className="my-4 flex items-center gap-3 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">
                  <span className="h-px flex-1 bg-slate-200" />
                  <span>or</span>
                  <span className="h-px flex-1 bg-slate-200" />
                </div>
 
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleGoogleAuthentication}
                  className="flex h-12 w-full items-center justify-center gap-3 rounded-full border border-slate-200 bg-white px-4 text-sm font-extrabold text-slate-700 shadow-sm transition hover:border-slate-300 hover:bg-slate-50 disabled:cursor-wait disabled:opacity-60"
                >
                  <GoogleIcon />
                  {submissionMethod === 'google' ? 'Connecting to Google…' : 'Continue with Google'}
                </button>
              </>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}