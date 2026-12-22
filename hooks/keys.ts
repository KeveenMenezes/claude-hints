import type { Hint, HintsView } from '../types'

export type Action = 'copy' | 'open' | 'insert'

export type Key = { key: string; ctrl?: true; shift?: true; meta?: true }

export type Step =
  | { do: 'cancel' }
  | { do: 'pass' }
  | { do: 'show'; view: HintsView }
  | { do: Action; hint: Hint }

/** What a key means while the hints are up. */
export function stepOf(view: HintsView, e: Key): Step {
  if (e.key === 'escape') return { do: 'cancel' }

  if (e.key === 'backspace' && (view.typed || view.isInserting)) {
    return { do: 'show', view: { ...view, typed: '', isInserting: false } }
  }

  // Arrows, Tab and Enter are the prompt's; chords are the engine's.
  if (e.ctrl || e.meta || [...e.key].length !== 1) return { do: 'pass' }

  if (e.key === '.' && !view.typed) {
    return { do: 'show', view: { ...view, isInserting: !view.isInserting } }
  }

  if (e.key === '?') {
    return { do: 'show', view: { ...view, isListing: !view.isListing } }
  }

  const letter = e.key.toLowerCase()
  const typed = view.typed + letter
  const isUpper = Boolean(e.shift) || letter !== e.key
  const hint = view.hints.find(one => one.label === typed)
  if (hint) {
    return { do: view.isInserting ? 'insert' : isUpper ? 'open' : 'copy', hint }
  }

  const isStart = view.hints.some(one => one.label.startsWith(typed))

  // A letter that is no label is swallowed: it must not land in the draft.
  return { do: 'show', view: isStart ? { ...view, typed } : view }
}

/** A key as the shortcut option spells it: `ctrl+x j`. */
export function spelled(e: Key): string {
  return [e.ctrl && 'ctrl', e.meta && 'meta', e.shift && 'shift', e.key]
    .filter(Boolean)
    .join('+')
}
