import { createSignal, onCleanup } from "solid-js"
import { Voice } from "../contract"
import type { Ctx } from "../context"
import { readFlags } from "../flags"
import type { VoiceStatus } from "../status"
import type { Dictation } from "./dictation"
import type { Speech } from "./speech"

export type ConversationPhase = "idle" | "listening" | "speaking" | "transcribing" | "suspended"

export interface Conversation {
  /** The chat is in conversation mode: the pill shows the conversation icon and waits to be pressed. */
  readonly armed: () => boolean
  /** The loop is running: listening, thinking or speaking. */
  readonly running: () => boolean
  /** The user is talking: a reply that becomes ready waits for them to stop. */
  readonly talking: () => boolean
  readonly phase: () => ConversationPhase
  /** Starts the loop for the routed chat. */
  start(): void
  /** Stops the loop for the routed chat and goes back to the armed state, without leaving the mode. */
  stop(): void
}

/** How often the driver reads the microphone level. */
const TICK_MS = 40
/** Level that counts as voice while nothing is playing. */
const VOICE_LEVEL = 0.22
/**
 * A reply is not interrupted by any sound: the voice has to add up to this much, and a
 * quiet spell longer than the threshold is what ends the sound instead of a syllable gap.
 */
const BARGE_MS = 600
const BARGE_QUIET_MS = 1500
/** Silence after which the reply gets its volume back. */
const BARGE_RESTORE_MS = 700
/** Voiced time that makes a sound the user's own: less than this is a cough or an echo. */
const TURN_VOICE_MS = 600

/**
 * Runs a hands-free conversation in the routed chat: listens, closes the turn after a
 * silence, sends it, keeps listening while the agent works and lets the user talk over
 * a reply. Enabling the mode only arms it; the loop starts when the user presses the
 * composer pill, which is also how the mode stays out of the way until then. Leaving a
 * chat pauses its loop, and coming back resumes it until the user stops it.
 */
export function createConversation(
  ctx: Ctx,
  dictation: Dictation,
  speech: Speech,
  status: VoiceStatus,
): Conversation {
  const [phase, setPhase] = createSignal<ConversationPhase>("idle")
  const [running, setRunning] = createSignal(false)

  /** Chats whose loop the user started; only the routed one drives the microphone. */
  const engaged = new Set<string>()
  /** Chat the loop is driving, or was paused in; the recording is tracked separately. */
  let runOwner: string | undefined
  /** Chat the current recording belongs to, when the driver started it. */
  let owner: string | undefined
  let heard = false
  let lastVoice = 0
  let suspended = false
  let wasPlaying = false
  /** Voiced time accumulated during this playback, across the pauses between words. */
  let voiceMs = 0
  /** Voiced time accumulated in the turn being recorded, across pauses and playback. */
  let turnVoiceMs = 0
  /** The reply is quietened while the user talks over it. */
  let ducked = false
  /** Earliest retry after a failed start, so a denied microphone is not retried in a loop. */
  let nextListenAt = 0

  const routed = () => ctx.sessions.current()
  const modeOn = () => {
    const session = routed()
    return !!session && readFlags(ctx, session).conversation
  }
  const ready = () => status.inputReady() && status.outputReady()

  const armed = () => modeOn() && ready() && !running()

  const talking = () => heard && turnVoiceMs >= TURN_VOICE_MS

  const silence = () => {
    const value = ctx.stores.settings.value.conversation.silenceMs
    return Math.max(400, Math.min(5000, value))
  }

  const listen = () => {
    const session = routed()
    if (!session) return
    if (dictation.recording() || dictation.working()) return
    if (Date.now() < nextListenAt) return

    void dictation.listen().then((started) => {
      if (started) owner = session.key
      else nextListenAt = Date.now() + 3000
    })
  }

  const finishTurn = () => {
    heard = false
    turnVoiceMs = 0

    // Typed text belongs to the user: drop this turn and keep the loop alive, because a
    // stray word or a cough must never end the conversation.
    if (ctx.screen.current()?.composer.text().trim()) {
      ctx.toast.show({ title: ctx.t("status.conversationBlocked") })
      dictation.reset()
      return
    }

    setPhase("transcribing")
    void dictation.toggle()
  }

  /** Forgets the turn in progress without touching the loop's intent. */
  const clearTurn = () => {
    if (ducked) speech.restore()
    owner = undefined
    heard = false
    voiceMs = 0
    turnVoiceMs = 0
    ducked = false
    wasPlaying = false
  }

  /**
   * Releases the microphone of the chat that owned it, without touching the playback:
   * reading belongs to every chat, so a reply that started elsewhere keeps playing.
   */
  const pause = () => {
    if (running()) {
      dictation.cancel()
      setRunning(false)
    }

    clearTurn()
    setPhase("idle")
  }

  /** Drops the loop together with the playback it was driving. */
  const halt = () => {
    if (running()) {
      dictation.cancel()
      speech.cancel()
      void ctx.main(Voice).stop().catch(() => {})
      setRunning(false)
    }

    clearTurn()
    setPhase("idle")
  }

  const start = () => {
    const session = routed()
    if (!session || !modeOn() || !ready() || running()) return

    // Pressing the pill is the user's turn: stop whatever was being read.
    speech.cancel()
    void ctx.main(Voice).stop().catch(() => {})

    engaged.add(session.key)
    runOwner = session.key
    clearTurn()
    nextListenAt = 0
    setRunning(true)
    setPhase("listening")
  }

  const stop = () => {
    const key = routed()?.key ?? runOwner
    if (key) engaged.delete(key)
    if (runOwner === key) runOwner = undefined
    halt()
  }

  const tick = () => {
    const session = routed()

    if (!session) {
      pause()
      return
    }

    const key = session.key

    if (!ctx.stores.voice(session).ready()) {
      // The chat's switches are still loading: keep its loop paused until they arrive.
      pause()
      return
    }

    if (!readFlags(ctx, session).conversation) {
      // Leaving the mode also drops its loop, so it does not come back listening.
      engaged.delete(key)
      if (runOwner === key) {
        runOwner = undefined
        halt()
      } else {
        pause()
      }
      return
    }

    if (!engaged.has(key)) {
      // The chat is armed, or its loop was stopped: nothing drives the microphone.
      if (runOwner === key) {
        runOwner = undefined
        halt()
      } else if (running()) {
        pause()
      } else {
        clearTurn()
        setPhase("idle")
      }
      return
    }

    if (runOwner !== key) {
      // Another chat owned the loop: release its microphone first, then drive the chat
      // that is routed now. The playback is left alone, because it belongs to its chat.
      pause()
      runOwner = key
      nextListenAt = 0
      setRunning(true)
      setPhase("listening")
    } else if (!running()) {
      // Coming back to the chat the loop belongs to resumes it, also after a pause.
      nextListenAt = 0
      setRunning(true)
      setPhase("listening")
    }

    if (!ready()) {
      // The engine lost what it needs (a key, a model): drop the loop instead of
      // retrying a microphone it can no longer transcribe.
      engaged.delete(key)
      if (runOwner === key) {
        runOwner = undefined
        halt()
      } else {
        pause()
      }
      return
    }

    if (suspended) {
      setPhase("suspended")
      return
    }

    if (dictation.working()) {
      setPhase("transcribing")
      return
    }

    if (!dictation.recording()) {
      listen()
      setPhase("listening")
      return
    }

    if (owner === undefined) {
      // A manual recording owns the microphone; the driver waits for it to end.
      setPhase("idle")
      return
    }

    const now = Date.now()
    const playing = speech.speaking()

    if (wasPlaying && !playing) {
      // The reply ended on its own: only its echo is dropped. A turn that already holds
      // the user's voice is theirs, so a reply ending never wipes it; a turn that only
      // picked up noise or the reply itself goes back to the pre-roll.
      if (!heard || turnVoiceMs < TURN_VOICE_MS) {
        dictation.reset()
        heard = false
        turnVoiceMs = 0
      }
      if (ducked) {
        ducked = false
        speech.restore()
      }
      voiceMs = 0
    }
    if (playing && !wasPlaying) voiceMs = 0
    wasPlaying = playing

    const level = dictation.levels().at(-1) ?? 0
    // The same detector in both cases: the same level starts a turn, playing or not.
    const voiced = level >= VOICE_LEVEL

    if (voiced) {
      if (!heard) {
        heard = true
        turnVoiceMs = 0
        dictation.begin()
      }
      turnVoiceMs += TICK_MS
      lastVoice = now
    }

    if (playing && voiced) {
      voiceMs += TICK_MS
      // The reply quiets down at the first sound, so it never covers the first word; a
      // burst like a cough brings the volume back as soon as the sound stops.
      if (!ducked) {
        ducked = true
        speech.duck()
      }
    } else if (ducked && now - lastVoice > BARGE_RESTORE_MS) {
      ducked = false
      speech.restore()
    }

    if (!playing || now - lastVoice > BARGE_QUIET_MS) voiceMs = 0

    if (playing && voiceMs >= BARGE_MS) {
      // The voice has lasted over the reply: stop it here and keep recording the turn.
      speech.cancel()
      void ctx.main(Voice).stop().catch(() => {})
      ducked = false
      voiceMs = 0
      // The utterance just started must not be dropped as leftover reply audio.
      wasPlaying = false
    }

    if (!playing && heard && now - lastVoice >= silence()) {
      finishTurn()
      return
    }

    setPhase(playing ? "speaking" : "listening")
  }

  const onBlur = () => {
    if (!running() || !modeOn()) return
    if (!ctx.stores.settings.value.conversation.suspendOnBlur) return

    suspended = true
    clearTurn()
    dictation.cancel()
    setPhase("suspended")
  }

  const onFocus = () => {
    suspended = false
  }

  const timer = setInterval(tick, TICK_MS)
  window.addEventListener("blur", onBlur)
  window.addEventListener("focus", onFocus)

  onCleanup(() => {
    clearInterval(timer)
    window.removeEventListener("blur", onBlur)
    window.removeEventListener("focus", onFocus)
  })

  return { armed, running, talking, phase, start, stop }
}
