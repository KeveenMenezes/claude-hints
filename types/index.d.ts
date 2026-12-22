export type HintKind = 'code' | 'block' | 'url'

export type Hint = { label: string; kind: HintKind; text: string }

export type HintsView = {
  /** Empty while the hints are off. */
  hints: Hint[]
  /** The replies the hints were read from. */
  sources: string[]
  /** The first letter of a two-letter label, once typed. */
  typed: string
  /** True after `.`: the next label inserts instead of copying. */
  isInserting: boolean
  /** True after `?`: the hints are listed above the prompt. */
  isListing: boolean
}

declare module 'claude-code' {
  interface PluginState {
    'reply-hints': { view: Shaped<HintsView> }
  }
}
