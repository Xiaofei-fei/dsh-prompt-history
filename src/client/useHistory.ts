/**
 * The composer's prompt history: the append-only list built from the session's
 * own user messages, the cross-session ring when that setting is on, and the
 * per-session resets.
 *
 * The refs themselves stay with the composer (the key handlers and the
 * completion ghost read them at event time); this hook owns the effects that
 * fill and reset them.
 *
 * @module dsh-prompt-history/client/useHistory
 */
import { useEffect } from 'react'
import { promptMessage } from './nodes.ts'
import type { BrowseState, SearchState } from './browse.ts'
import { RESET_BROWSE } from './browse.ts'
import { foldHistory, loadRing, saveRing } from './historyRing.ts'
import { hideSearchOverlay } from './feedback.ts'
import { getPrefs } from './prefs.ts'

/** What the composer hands the hook. */
export interface HistoryInput {
  /** Durable session identity: switching it resets the transient state. */
  readonly sessionId: string
  /**
   * The ordered conversation nodes (unmapped): only the unseen tail is
   * normalized, never the whole window on every update.
   */
  readonly rawNodes: readonly unknown[]
  /** The history list (oldest → newest); the composer owns the ref. */
  readonly historyRef: { current: string[] }
  /** User-node seqs already folded (append-once dedup). */
  readonly seenRef: { current: Set<number> }
  /** Browse position, reset on a session switch. */
  readonly browseRef: { current: BrowseState }
  /** Reverse-search session, cleared on a session switch. */
  readonly searchRef: { current: SearchState | null }
}

/**
 * Keep the history list fed and session-scoped.
 * @param input - session identity, the message batch, and the owned refs.
 */
export function useHistory(input: HistoryInput): void {
  const { sessionId, rawNodes, historyRef, seenRef, browseRef, searchRef } = input

  // Seed the ring once on mount when the option is on.
  useEffect(() => {
    if (getPrefs().globalHistory && historyRef.current.length === 0) {
      historyRef.current = loadRing()
    }
  }, [historyRef])

  // Session switch: with global history the ring persists (only the transient
  // browse/search state resets); otherwise a fresh per-session history.
  useEffect(() => {
    if (!getPrefs().globalHistory) historyRef.current = []
    seenRef.current = new Set()
    browseRef.current = RESET_BROWSE
    searchRef.current = null
    hideSearchOverlay()
  }, [sessionId, historyRef, seenRef, browseRef, searchRef])

  // Fold newly arrived user messages into the history (the window slides; the
  // append-only list survives it). With global history, dedup against the whole
  // ring and persist it after every append.
  //
  // Only the never-seen tail is normalized: a long conversation carries
  // thousands of nodes and this effect runs on every node update (every streamed
  // chunk), so mapping the whole window there was work proportional to the
  // session, on every render. A node with no text yet is left unmarked and is
  // picked up again on the next update.
  useEffect(() => {
    const seen = seenRef.current
    let first = rawNodes.length
    while (first > 0) {
      const seq = promptMessage(rawNodes[first - 1])?.seq
      if (seq !== undefined && seen.has(seq)) break
      first -= 1
    }
    if (first === rawNodes.length) return
    const fresh = rawNodes.slice(first).map((node) => {
      const message = promptMessage(node)
      return message !== null && seen.has(message.seq) ? null : message
    })
    const globalOn = getPrefs().globalHistory
    foldHistory({ messages: fresh, seen, history: historyRef.current, globalOn })
    if (globalOn) saveRing(historyRef.current)
  }, [rawNodes, historyRef, seenRef])
}
