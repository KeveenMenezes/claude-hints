import { expect, test } from 'claude-code/testing'

import { spelled, stepOf } from '../hooks/keys'
import type { Hint, HintsView } from '../types'

const hint = (label: string): Hint => ({ label, kind: 'code', text: `t-${label}` })
const view = (...names: string[]): HintsView => ({
  hints: names.map(hint),
  sources: [],
  typed: '',
  isInserting: false, isListing: false,
})

test('the letter picks the hint and its case the action', () => {
  const v = view('a', 's')
  expect(stepOf(v, { key: 's' })).toEqual({ do: 'copy', hint: hint('s') })
  // A terminal may send either spelling of a capital.
  expect(stepOf(v, { key: 'S' })).toEqual({ do: 'open', hint: hint('s') })
  expect(stepOf(v, { key: 's', shift: true })).toEqual({ do: 'open', hint: hint('s') })
})

test('a dot arms the insert and backspace disarms it', () => {
  const armed = stepOf(view('a'), { key: '.' })
  if (armed.do !== 'show') throw new Error('expected show')
  expect(armed.view.isInserting).toBe(true)
  expect(stepOf(armed.view, { key: 'a' })).toEqual({ do: 'insert', hint: hint('a') })
  expect(stepOf(armed.view, { key: 'backspace' })).toEqual({ do: 'show', view: view('a') })
})

test('two letters: the first filters, the case of the second decides', () => {
  const v = view('as', 'ad', 'sa')
  const first = stepOf(v, { key: 'a' })
  expect(first).toEqual({ do: 'show', view: { ...v, typed: 'a' } })
  if (first.do !== 'show') throw new Error('expected show')
  expect(stepOf(first.view, { key: 'D' })).toEqual({ do: 'open', hint: hint('ad') })
})

test('escape cancels, other letters are swallowed, chords and arrows pass', () => {
  const v = view('a')
  expect(stepOf(v, { key: 'escape' })).toEqual({ do: 'cancel' })
  expect(stepOf(v, { key: 'z' })).toEqual({ do: 'show', view: v })
  expect(stepOf(v, { key: 'a', ctrl: true })).toEqual({ do: 'pass' })
  expect(stepOf(v, { key: 'down' })).toEqual({ do: 'pass' })
})

test('spells a chord as the option does', () => {
  expect(spelled({ key: 'ctrl+x j' })).toBe('ctrl+x j')
  expect(spelled({ key: 'g', ctrl: true })).toBe('ctrl+g')
})
