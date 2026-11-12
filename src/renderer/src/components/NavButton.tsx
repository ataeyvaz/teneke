interface NavButtonProps {
  label: string
  /** Tooltip, when it should say more than the label (e.g. the state). */
  title?: string
  disabled?: boolean
  /** On/off buttons (e.g. split view): shown highlighted while on. */
  pressed?: boolean
  onClick: () => void
  children: React.ReactNode
}

/** Round icon button used in the toolbar. Icons are inline SVG (CSP-safe). */
export function NavButton({
  label,
  title,
  disabled = false,
  pressed,
  onClick,
  children
}: NavButtonProps): React.JSX.Element {
  return (
    <button
      type="button"
      title={title ?? label}
      aria-label={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
      className={`flex size-8 shrink-0 items-center justify-center rounded-full hover:bg-neutral-700 focus-visible:outline-2 focus-visible:outline-sky-500 disabled:text-neutral-600 disabled:hover:bg-transparent ${
        pressed ? 'bg-sky-500/20 text-sky-300' : 'text-neutral-200'
      }`}
    >
      <svg
        viewBox="0 0 24 24"
        className="size-5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {children}
      </svg>
    </button>
  )
}
