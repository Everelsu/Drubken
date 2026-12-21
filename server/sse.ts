import type { PartySnapshot } from './types.ts'

export type PartySseMessage =
  | { event: 'snapshot'; data: PartySnapshot }
  | { event: 'slap'; data: Record<string, unknown> }

type Listener = (msg: PartySseMessage) => void

const rooms = new Map<string, Set<Listener>>()

export function subscribeParty(code: string, listener: Listener): () => void {
  let set = rooms.get(code)
  if (!set) {
    set = new Set()
    rooms.set(code, set)
  }
  set.add(listener)

  return () => {
    set?.delete(listener)
    if (set && set.size === 0) {
      rooms.delete(code)
    }
  }
}

export function broadcastParty(code: string, snapshot: PartySnapshot): void {
  broadcastPartyEvent(code, { event: 'snapshot', data: snapshot })
}

export function broadcastPartyEvent(code: string, message: PartySseMessage): void {
  const set = rooms.get(code)
  if (!set) return
  for (const listener of set) {
    try {
      listener(message)
    } catch {
      // ignore broken stream listeners
    }
  }
}
