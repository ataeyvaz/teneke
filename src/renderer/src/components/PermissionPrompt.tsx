import { useEffect, useState } from 'react'
import type { Rect } from '@shared/ipc'
import { PERMISSION_ARM_MS, type PermissionPromptView } from '@shared/permissions'
import { run } from '../lib/ipc'
import { PERMISSION_BUTTONS, permissionQuestion } from '../lib/permission-prompt'

/**
 * The site permission question, drawn right above the page that asked. The
 * buttons work only a moment after the bar appeared (a click meant for the
 * page must not answer it) and the bar never takes the keyboard focus (a key
 * typed into the page must not answer it either). Render with `key={prompt.id}`.
 */
export function PermissionPrompt({
  prompt,
  bounds
}: {
  prompt: PermissionPromptView
  bounds: Rect
}): React.JSX.Element {
  const [armed, setArmed] = useState(false)
  const [answered, setAnswered] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => {
      setArmed(true)
    }, PERMISSION_ARM_MS)
    return () => {
      clearTimeout(timer)
    }
  }, [])
  const question = permissionQuestion(prompt.kinds)
  return (
    <div
      role="alert"
      aria-label="Site izni sorusu"
      className="fixed z-20 flex items-center gap-2 border-b border-neutral-700 bg-neutral-800 px-3 text-sm text-neutral-100"
      style={{ left: bounds.x, top: bounds.y, width: bounds.width, height: bounds.height }}
    >
      <p className="min-w-0 flex-1 truncate" title={`${prompt.site} ${question}`}>
        <strong className="font-semibold">{prompt.site}</strong> {question}
      </p>
      {PERMISSION_BUTTONS.map((button) => (
        <button
          key={button.answer}
          type="button"
          aria-label={button.label}
          title={button.title}
          disabled={!armed || answered}
          onClick={() => {
            setAnswered(true)
            run(
              'answerPermission',
              window.teneke.answerPermission(prompt.id, button.answer).then((done) => {
                // Not accepted (too early, or the question changed): ask again.
                if (!done) setAnswered(false)
              })
            )
          }}
          className={`h-8 shrink-0 rounded-md px-3 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-sky-500 disabled:cursor-default disabled:opacity-50 ${
            button.answer === 'deny'
              ? 'bg-neutral-700 hover:bg-neutral-600 disabled:hover:bg-neutral-700'
              : 'bg-sky-600 hover:bg-sky-500 disabled:hover:bg-sky-600'
          }`}
        >
          <span className="lg:hidden">{button.short}</span>
          <span className="hidden lg:inline">{button.label}</span>
        </button>
      ))}
    </div>
  )
}
