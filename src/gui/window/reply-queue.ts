import { onCleanup } from "solid-js"
import type { Speech } from "./speech"

export interface ReplyQueue {
  /** Reads the reply now, or keeps it in memory until the microphone is free. */
  submit(text: string, id: string): void
}

/** How often a held reply checks whether the microphone released the turn. */
const FLUSH_MS = 200

/**
 * Holds the replies that become ready while the user is recording or taking a turn in a
 * conversation. They wait as text, in memory and in arrival order, and are handed to the
 * speaker once the microphone is free. Nothing is written to disk, and each reply leaves
 * the queue as soon as it starts to be read.
 */
export function createReplyQueue(speech: Speech, busy: () => boolean): ReplyQueue {
  const held: Array<{ text: string; id: string }> = []
  let timer: ReturnType<typeof setInterval> | undefined

  const drain = () => {
    if (busy()) return
    if (timer) {
      clearInterval(timer)
      timer = undefined
    }
    for (const reply of held.splice(0)) void speech.speak(reply.text, reply.id)
  }

  const submit: ReplyQueue["submit"] = (text, id) => {
    if (!busy()) {
      void speech.speak(text, id)
      return
    }
    held.push({ text, id })
    timer ??= setInterval(drain, FLUSH_MS)
  }

  onCleanup(() => {
    if (timer) clearInterval(timer)
  })

  return { submit }
}
