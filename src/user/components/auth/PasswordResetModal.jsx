import { CheckCircle2, Eye, EyeOff, KeyRound, LockKeyhole } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import {
  completeUserPasswordReset,
  verifyUserPasswordResetCode,
} from '../../../firebase/userAuth'
import Brand from '../common/Brand'

// ---- Constants ----
const STATUS = {
  CHECKING: 'checking',
  READY: 'ready',
  COMPLETE: 'complete',
  ERROR: 'error',
}

const FIELD_ICON_CLASS = 'absolute left-4 top-1/2 -translate-y-1/2 text-slate-400'
const INPUT_BASE_CLASS = 'h-12 w-full rounded-2xl border border-slate-200 bg-white pl-11 text-sm outline-none transition'
const PRIMARY_BUTTON_CLASS = 'h-12 w-full rounded-full bg-slate-950 text-sm font-extrabold text-white transition hover:bg-[#ff5c35]'

// ---- Presentational pieces ----
function VerifyingState() {
  return (
    <div className="grid min-h-72 place-items-center text-center">
      <div>
        <span className="mx-auto block size-9 animate-spin rounded-full border-4 border-[#75916f]/25 border-t-[#536a50]" />
        <p className="mt-4 text-sm font-bold text-[#425443]">Verifying your reset link…</p>
      </div>
    </div>
  )
}

// Shared layout for the "success" and "invalid link" end states.
function ResultState({ icon, iconClass, title, children, actionLabel, onAction }) {
  return (
    <div className="py-10 text-center">
      <span className={`mx-auto grid size-14 place-items-center rounded-full ${iconClass}`}>{icon}</span>
      <h1 className="mt-5 text-2xl font-extrabold text-slate-950">{title}</h1>
      {children}
      <button type="button" onClick={onAction} className={`mt-6 ${PRIMARY_BUTTON_CLASS}`}>
        {actionLabel}
      </button>
    </div>
  )
}

// Label wrapper with a screen-reader label and a leading lock icon.
function PasswordField({ label, children }) {
  return (
    <label className="relative block">
      <span className="sr-only">{label}</span>
      <LockKeyhole size={16} className={FIELD_ICON_CLASS} />
      {children}
    </label>
  )
}

// ---- Main component ----
export default function PasswordResetModal({ actionCode, onComplete, onRequestNewLink }) {
  const [status, setStatus] = useState(STATUS.CHECKING)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  // Synchronous lock so a fast double submit can't send two requests.
  const submittingRef = useRef(false)

  // Verify the reset code from the email link; ignore results after unmount or code change.
  useEffect(() => {
    let active = true
    verifyUserPasswordResetCode(actionCode)
      .then((accountEmail) => {
        if (!active) return
        setEmail(accountEmail)
        setStatus(STATUS.READY)
      })
      .catch((verificationError) => {
        if (!active) return
        setError(verificationError?.message || 'This password reset link is invalid or has expired.')
        setStatus(STATUS.ERROR)
      })
    return () => {
      active = false
    }
  }, [actionCode])

  const handleSubmit = async (event) => {
    event.preventDefault()
    if (submittingRef.current || status !== STATUS.READY) return
    setError('')
    if (password !== confirmPassword) {
      setError('The passwords do not match.')
      return
    }

    submittingRef.current = true
    setSubmitting(true)
    try {
      await completeUserPasswordReset(actionCode, password)
      setPassword('')
      setConfirmPassword('')
      setStatus(STATUS.COMPLETE)
    } catch (resetError) {
      setError(resetError?.message || 'Unable to reset your password.')
    } finally {
      submittingRef.current = false
      setSubmitting(false)
    }
  }

  const passwordInputType = showPassword ? 'text' : 'password'

  const renderContent = () => {
    switch (status) {
      case STATUS.CHECKING:
        return <VerifyingState />

      case STATUS.COMPLETE:
        return (
          <ResultState
            icon={<CheckCircle2 size={26} />}
            iconClass="bg-emerald-100 text-emerald-700"
            title="Password updated."
            actionLabel="Continue to login"
            onAction={onComplete}
          >
            <p className="mt-2 text-sm leading-6 text-slate-500">
              Your old password no longer works. Sign in with your new password.
            </p>
          </ResultState>
        )

      case STATUS.ERROR:
        return (
          <ResultState
            icon={<KeyRound size={25} />}
            iconClass="bg-red-100 text-red-600"
            title="Reset link unavailable."
            actionLabel="Request a new link"
            onAction={onRequestNewLink}
          >
            <p role="alert" className="mt-2 text-sm leading-6 text-red-600">{error}</p>
          </ResultState>
        )

      default:
        return (
          <>
            <h1 className="mt-7 text-3xl font-extrabold tracking-[-0.04em] text-slate-950">Choose a new password.</h1>
            <p className="mt-2 text-sm leading-6 text-slate-500">
              Resetting the password for <strong>{email}</strong>.
            </p>

            {error && (
              <div role="alert" className="mt-5 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-600">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-6 space-y-3">
              <PasswordField label="New password">
                <input
                  required
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  type={passwordInputType}
                  autoComplete="new-password"
                  placeholder="New password"
                  className={`${INPUT_BASE_CLASS} pr-11`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((current) => !current)}
                  className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </PasswordField>

              <PasswordField label="Confirm new password">
                <input
                  required
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  type={passwordInputType}
                  autoComplete="new-password"
                  placeholder="Confirm new password"
                  className={`${INPUT_BASE_CLASS} pr-4`}
                />
              </PasswordField>

              <button disabled={submitting} className={`${PRIMARY_BUTTON_CLASS} disabled:cursor-wait disabled:opacity-60`}>
                {submitting ? 'Updating password…' : 'Update password'}
              </button>
            </form>
          </>
        )
    }
  }

  return (
    <div className="fixed inset-0 z-[70] grid place-items-end bg-slate-950/60 p-0 backdrop-blur-sm sm:place-items-center sm:p-4">
      <section
        role="dialog"
        aria-modal="true"
        aria-label="Reset password"
        aria-busy={status === STATUS.CHECKING || submitting}
        className="storefront-modal-surface max-h-[100dvh] w-full overflow-y-auto overscroll-contain rounded-t-[30px] bg-[#f7f8f5] p-6 shadow-2xl sm:max-w-md sm:rounded-[30px] sm:p-8"
      >
        <Brand />
        {renderContent()}
      </section>
    </div>
  )
}