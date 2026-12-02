import { ArrowLeft } from 'lucide-react'

export default function BackButton({ children = 'Back', className = '', ...props }) {
  return (
    <button
      type="button"
      className={`flex shrink-0 items-center gap-2 rounded-full bg-white px-3.5 py-2 text-[11px] font-bold text-slate-700 shadow-sm transition hover:bg-slate-950 hover:text-white disabled:pointer-events-none ${className}`}
      {...props}
    >
      <ArrowLeft size={14} aria-hidden="true" />
      <span>{children}</span>
    </button>
  )
}
