"use client"

import React, { useEffect, useRef, useState } from "react"
import { useTheme } from "next-themes"
import { motion, AnimatePresence } from "framer-motion"
import { Mic, Square, Play, Pause, Trash2, Loader2 } from "lucide-react"
import { getLocalImageSrc, saveBase64File } from "@/lib/image-utils"
import { getBlobFromIndexedDB } from "@/lib/blob-storage"
import { lt } from "@/lib/i18n-inline"

export interface AudioBlockContent {
    url: string
    name?: string
    type?: string
    duration?: number
}

export function formatAudioDuration(seconds: number): string {
    if (!Number.isFinite(seconds) || seconds < 0) return "0:00"
    const s = Math.floor(seconds)
    const m = Math.floor(s / 60)
    const rem = s % 60
    return `${m}:${rem < 10 ? "0" : ""}${rem}`
}

export function getSpeechRecognitionLang(language: string): string {
    const map: Record<string, string> = {
        es: "es-ES",
        en: "en-US",
        fr: "fr-FR",
        de: "de-DE",
        it: "it-IT",
        pt: "pt-BR",
        zh: "zh-CN",
        ja: "ja-JP",
        ko: "ko-KR",
    }
    return map[language] || "es-ES"
}

export function pickSupportedAudioMimeType(): { mimeType: string; ext: string } {
    if (typeof MediaRecorder === "undefined") {
        return { mimeType: "audio/webm", ext: "webm" }
    }
    const candidates: Array<{ mimeType: string; ext: string }> = [
        { mimeType: "audio/webm;codecs=opus", ext: "webm" },
        { mimeType: "audio/webm", ext: "webm" },
        { mimeType: "audio/mp4", ext: "m4a" },
        { mimeType: "audio/ogg;codecs=opus", ext: "ogg" },
    ]
    for (const c of candidates) {
        try {
            if (MediaRecorder.isTypeSupported(c.mimeType)) return c
        } catch {}
    }
    return { mimeType: "", ext: "webm" }
}

export async function saveRecordedAudioBlob(blob: Blob, ext: string): Promise<string> {
    const base64: string = await new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onloadend = () => resolve(String(reader.result || ""))
        reader.onerror = () => reject(new Error("FileReader failed"))
        reader.readAsDataURL(blob)
    })
    const filename = `voice-note-${Date.now()}.${ext || "webm"}`
    const localUri = await saveBase64File(base64, filename)
    return localUri || base64
}

export function VoiceNotePlayer({
    content,
    language,
    onDelete,
}: {
    content: AudioBlockContent
    language: string
    onDelete?: () => void
}) {
    const audioRef = useRef<HTMLAudioElement | null>(null)
    const [resolvedSrc, setResolvedSrc] = useState<string>("")
    const [isPlaying, setIsPlaying] = useState(false)
    const [currentTime, setCurrentTime] = useState(0)
    const [duration, setDuration] = useState<number>(content.duration || 0)

    useEffect(() => {
        let cancelled = false
        let objectUrlToRevoke: string | null = null
        const raw = content.url || ""
        setIsPlaying(false)
        setCurrentTime(0)
        setDuration(content.duration || 0)

        const resolve = async () => {
            if (!raw) {
                if (!cancelled) setResolvedSrc("")
                return
            }
            if (raw.startsWith("indexeddb://")) {
                try {
                    const key = raw.slice("indexeddb://".length)
                    const blob = await getBlobFromIndexedDB(key)
                    if (!cancelled && blob) {
                        if (typeof blob === "string") {
                            setResolvedSrc(blob)
                        } else {
                            objectUrlToRevoke = URL.createObjectURL(blob)
                            setResolvedSrc(objectUrlToRevoke)
                        }
                        return
                    }
                } catch (e) {
                    console.error("Failed to load audio from IndexedDB:", e)
                }
            }
            if (!cancelled) {
                setResolvedSrc(getLocalImageSrc(raw))
            }
        }
        resolve()

        return () => {
            cancelled = true
            if (objectUrlToRevoke) {
                URL.revokeObjectURL(objectUrlToRevoke)
            }
        }
    }, [content.url, content.duration])

    // Smoothly poll currentTime while playing (some WebM blobs don't fire frequent timeupdate)
    useEffect(() => {
        if (!isPlaying) return
        const id = setInterval(() => {
            const a = audioRef.current
            if (a && !a.paused) {
                setCurrentTime(a.currentTime || 0)
            }
        }, 120)
        return () => clearInterval(id)
    }, [isPlaying])

    const togglePlay = async () => {
        const audio = audioRef.current
        if (!audio || !resolvedSrc) return
        if (isPlaying || !audio.paused) {
            audio.pause()
            setIsPlaying(false)
        } else {
            try {
                await audio.play()
                setIsPlaying(true)
            } catch (err) {
                console.error("Audio playback failed:", err)
                setIsPlaying(false)
            }
        }
    }

    const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
        const val = Number(e.target.value)
        const audio = audioRef.current
        if (audio && Number.isFinite(val)) {
            audio.currentTime = val
            setCurrentTime(val)
        }
    }

    const maxDur = duration > 0 ? duration : Math.max(currentTime, 1)

    return (
        <div className="w-full flex items-center gap-3 px-4 py-3 rounded-2xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-white/[0.04] shadow-sm select-none">
            <audio
                ref={audioRef}
                src={resolvedSrc || undefined}
                preload="metadata"
                onLoadedMetadata={(e) => {
                    const d = e.currentTarget.duration
                    if (Number.isFinite(d) && d > 0) setDuration(d)
                }}
                onTimeUpdate={(e) => {
                    setCurrentTime(e.currentTarget.currentTime || 0)
                }}
                onEnded={() => {
                    setIsPlaying(false)
                    setCurrentTime(0)
                }}
                onPause={() => setIsPlaying(false)}
                onPlay={() => setIsPlaying(true)}
            />

            <button
                type="button"
                onClick={togglePlay}
                className="w-10 h-10 rounded-full bg-black dark:bg-white text-white dark:text-black flex items-center justify-center shrink-0 hover:scale-105 active:scale-95 transition-transform cursor-pointer"
                title={isPlaying ? lt(language, "Pausar", "Pause") : lt(language, "Reproducir", "Play")}
            >
                {isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
            </button>

            <div className="flex-1 min-w-0 flex flex-col gap-1">
                <div className="flex items-center justify-between text-[11px] font-semibold text-zinc-600 dark:text-zinc-300">
                    <span className="truncate flex items-center gap-1.5">
                        <Mic className="w-3 h-3 opacity-70 shrink-0" />
                        {lt(language, "Nota de voz", "Voice note")}
                    </span>
                    <span className="tabular-nums shrink-0">
                        {formatAudioDuration(isPlaying || currentTime > 0 ? currentTime : duration)}
                    </span>
                </div>
                <input
                    type="range"
                    min={0}
                    max={maxDur}
                    step={0.1}
                    value={Math.min(currentTime, maxDur)}
                    onChange={handleSeek}
                    className="w-full h-1.5 accent-black dark:accent-white cursor-pointer"
                />
            </div>

            {onDelete && (
                <button
                    type="button"
                    onClick={onDelete}
                    className="p-2 rounded-lg text-zinc-400 hover:text-red-500 hover:bg-red-500/10 transition-colors cursor-pointer shrink-0"
                    title={lt(language, "Eliminar nota de voz", "Delete voice note")}
                >
                    <Trash2 className="w-4 h-4" />
                </button>
            )}
        </div>
    )
}

export function VoiceRecorderBlockCard({
    language,
    onSaved,
    onCancel,
}: {
    language: string
    onSaved: (content: AudioBlockContent) => void
    onCancel: () => void
}) {
    const [isRecording, setIsRecording] = useState(false)
    const [isSaving, setIsSaving] = useState(false)
    const [elapsed, setElapsed] = useState(0)
    const [errorMsg, setErrorMsg] = useState<string | null>(null)
    const recorderRef = useRef<MediaRecorder | null>(null)
    const streamRef = useRef<MediaStream | null>(null)
    const chunksRef = useRef<Blob[]>([])
    const startTimeRef = useRef<number>(0)
    const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)

    useEffect(() => {
        return () => {
            if (timerRef.current) clearInterval(timerRef.current)
            try { recorderRef.current?.stop() } catch {}
            streamRef.current?.getTracks().forEach((t) => t.stop())
        }
    }, [])

    const startRecording = async () => {
        setErrorMsg(null)
        if (!navigator.mediaDevices?.getUserMedia) {
            setErrorMsg(lt(language, "Tu dispositivo no soporta grabación de audio.", "Audio recording is not supported."))
            return
        }
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
            streamRef.current = stream
            const { mimeType, ext } = pickSupportedAudioMimeType()
            const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream)
            chunksRef.current = []
            startTimeRef.current = Date.now()
            setElapsed(0)

            recorder.ondataavailable = (ev) => {
                if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data)
            }
            recorder.onstop = async () => {
                if (timerRef.current) {
                    clearInterval(timerRef.current)
                    timerRef.current = null
                }
                stream.getTracks().forEach((t) => t.stop())
                const durationSec = Math.max(1, Math.round((Date.now() - startTimeRef.current) / 1000))
                const blobType = recorder.mimeType || mimeType || "audio/webm"
                const blob = new Blob(chunksRef.current, { type: blobType })
                if (blob.size === 0) {
                    setIsRecording(false)
                    return
                }
                setIsSaving(true)
                try {
                    const url = await saveRecordedAudioBlob(blob, ext)
                    onSaved({
                        url,
                        name: `voice-note.${ext}`,
                        type: blobType,
                        duration: durationSec,
                    })
                } catch {
                    setErrorMsg(lt(language, "No se pudo guardar el audio.", "Could not save audio."))
                } finally {
                    setIsSaving(false)
                    setIsRecording(false)
                }
            }

            recorderRef.current = recorder
            recorder.start(250)
            setIsRecording(true)
            timerRef.current = setInterval(() => {
                setElapsed(Math.floor((Date.now() - startTimeRef.current) / 1000))
            }, 250)
        } catch {
            setErrorMsg(lt(language, "Permiso de micrófono denegado.", "Microphone permission denied."))
        }
    }

    const stopRecording = () => {
        try {
            if (recorderRef.current && recorderRef.current.state !== "inactive") {
                recorderRef.current.stop()
            }
        } catch {}
    }

    return (
        <div className="w-full flex flex-col gap-2 px-4 py-3 rounded-2xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-white/[0.04]">
            <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                    {isRecording ? (
                        <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse shrink-0" />
                    ) : (
                        <Mic className="w-4 h-4 text-zinc-600 dark:text-zinc-300 shrink-0" />
                    )}
                    <span className="text-sm font-semibold text-zinc-800 dark:text-zinc-100">
                        {isSaving
                            ? lt(language, "Guardando nota de voz...", "Saving voice note...")
                            : isRecording
                              ? lt(language, `Grabando... ${formatAudioDuration(elapsed)}`, `Recording... ${formatAudioDuration(elapsed)}`)
                              : lt(language, "Nueva nota de voz", "New voice note")}
                    </span>
                </div>

                <div className="flex items-center gap-2">
                    {isSaving ? (
                        <Loader2 className="w-4 h-4 animate-spin text-zinc-500" />
                    ) : isRecording ? (
                        <button
                            type="button"
                            onClick={stopRecording}
                            className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-red-500 text-white text-xs font-bold hover:bg-red-600 active:scale-95 transition-all cursor-pointer"
                        >
                            <Square className="w-3 h-3 fill-current" />
                            {lt(language, "Detener", "Stop")}
                        </button>
                    ) : (
                        <>
                            <button
                                type="button"
                                onClick={startRecording}
                                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-black dark:bg-white text-white dark:text-black text-xs font-bold hover:opacity-90 active:scale-95 transition-all cursor-pointer"
                            >
                                <Mic className="w-3.5 h-3.5" />
                                {lt(language, "Grabar", "Record")}
                            </button>
                            <button
                                type="button"
                                onClick={onCancel}
                                className="px-2.5 py-1.5 rounded-full text-xs font-medium text-zinc-500 hover:bg-zinc-200/70 dark:hover:bg-white/10 transition-colors cursor-pointer"
                            >
                                {lt(language, "Cancelar", "Cancel")}
                            </button>
                        </>
                    )}
                </div>
            </div>
            {errorMsg && <p className="text-xs text-red-500">{errorMsg}</p>}
        </div>
    )
}

const WAVE_BAR_BASE = [0.35, 0.72, 0.52, 0.42, 0.96, 0.62, 0.55, 0.4, 0.68, 0.94, 0.62, 0.38, 0.34]

export function FloatingLiveDictationButton({
    language,
    onInterimText,
    onFinalText,
    onError,
    externalListening,
    onListeningChange,
    hideIdleButton = false,
    wrapperClassName,
}: {
    language: string
    onInterimText?: (text: string) => void
    onFinalText: (text: string) => void
    onError?: (msg: string) => void
    externalListening?: boolean
    onListeningChange?: (listening: boolean) => void
    hideIdleButton?: boolean
    wrapperClassName?: string
}) {
    const { resolvedTheme } = useTheme()
    const isDarkTheme = resolvedTheme === "dark"
    const [phase, setPhase] = useState<"idle" | "listening" | "done" | "sucking">("idle")
    const [sessionText, setSessionText] = useState("")
    const [livePreview, setLivePreview] = useState("")
    const [showStopTip, setShowStopTip] = useState(false)
    const [showMicIntro, setShowMicIntro] = useState(!hideIdleButton)
    const [shrinkMicIntro, setShrinkMicIntro] = useState(false)
    const [swapToStaticMic, setSwapToStaticMic] = useState(false)
    const [introAnimKey, setIntroAnimKey] = useState(1)
    const [barLevels, setBarLevels] = useState<number[]>(WAVE_BAR_BASE)

    // Preload both mic intro GIFs so they start on frame 0 with zero delay
    useEffect(() => {
        if (hideIdleButton || typeof window === "undefined") return
        const imgDark = new Image()
        imgDark.src = "/images/ai-gifs/mic-intro-dark.gif"
        const imgLight = new Image()
        imgLight.src = "/images/ai-gifs/mic-intro-light.gif"
    }, [hideIdleButton])
    const recognitionRef = useRef<any>(null)
    const keepListeningRef = useRef(false)
    const animRef = useRef<ReturnType<typeof setInterval> | null>(null)
    const tipTimersRef = useRef<Array<ReturnType<typeof setTimeout>>>([])

    const clearAllTimers = () => {
        if (animRef.current) {
            clearInterval(animRef.current)
            animRef.current = null
        }
        tipTimersRef.current.forEach((t) => clearTimeout(t))
        tipTimersRef.current = []
    }

    useEffect(() => {
        if (hideIdleButton || !showMicIntro) return
        setShrinkMicIntro(false)
        setSwapToStaticMic(false)
        const tShrink = setTimeout(() => {
            setShrinkMicIntro(true)
        }, 2350)
        const tSwap = setTimeout(() => {
            setSwapToStaticMic(true)
        }, 2780)
        const tEnd = setTimeout(() => {
            setShowMicIntro(false)
            setShrinkMicIntro(false)
            setSwapToStaticMic(false)
        }, 2940)
        return () => {
            clearTimeout(tShrink)
            clearTimeout(tSwap)
            clearTimeout(tEnd)
        }
    }, [hideIdleButton, showMicIntro, introAnimKey])

    const triggerMicIntro = () => {
        if (hideIdleButton) return
        setShrinkMicIntro(false)
        setSwapToStaticMic(false)
        setIntroAnimKey((k) => k + 1)
        setShowMicIntro(true)
    }

    const stopListening = (withDoneAnim = true) => {
        keepListeningRef.current = false
        clearAllTimers()
        setShowStopTip(false)
        setLivePreview("")
        onInterimText?.("")
        onListeningChange?.(false)
        try { recognitionRef.current?.stop() } catch {}
        recognitionRef.current = null

        if (withDoneAnim) {
            setPhase("done")
            const t1 = setTimeout(() => {
                setPhase("sucking")
                const t2 = setTimeout(() => {
                    setPhase("idle")
                    setSessionText("")
                    triggerMicIntro()
                }, 280)
                tipTimersRef.current.push(t2)
            }, 680)
            tipTimersRef.current.push(t1)
        } else {
            setPhase("idle")
            setSessionText("")
            triggerMicIntro()
        }
    }

    useEffect(() => {
        return () => {
            keepListeningRef.current = false
            clearAllTimers()
            try { recognitionRef.current?.stop() } catch {}
        }
    }, [])

    useEffect(() => {
        if (externalListening === true && phase === "idle") {
            startListening()
        } else if (externalListening === false && phase === "listening") {
            stopListening(true)
        }
    }, [externalListening])

    const startListening = () => {
        const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
        if (!SpeechRec) {
            onError?.(lt(language, "El dictado en vivo del sistema no está disponible en este navegador.", "Live system dictation is not available in this browser."))
            onListeningChange?.(false)
            return
        }

        clearAllTimers()
        setSessionText("")
        setLivePreview("")
        setShowStopTip(false)

        try {
            const recognition = new SpeechRec()
            recognition.lang = getSpeechRecognitionLang(language)
            recognition.continuous = true
            recognition.interimResults = true

            recognition.onresult = (event: any) => {
                let finalChunk = ""
                let interimChunk = ""
                for (let i = event.resultIndex; i < event.results.length; i++) {
                    const res = event.results[i]
                    const t = res[0]?.transcript || ""
                    if (res.isFinal) {
                        finalChunk += t
                    } else {
                        interimChunk += t
                    }
                }
                const cleanFinal = finalChunk.trim()
                if (cleanFinal) {
                    setSessionText((prev) => (prev ? `${prev} ${cleanFinal}` : cleanFinal))
                    onInterimText?.("")
                    onFinalText(cleanFinal)
                }
                const cleanInterim = interimChunk.trim()
                setLivePreview(cleanInterim)
                onInterimText?.(cleanInterim)
            }

            recognition.onerror = (ev: any) => {
                if (ev?.error === "not-allowed" || ev?.error === "service-not-allowed") {
                    onError?.(lt(language, "Permiso de micrófono denegado.", "Microphone permission denied."))
                    stopListening(false)
                } else if (ev?.error !== "no-speech" && ev?.error !== "aborted") {
                    stopListening(false)
                }
            }

            recognition.onend = () => {
                if (keepListeningRef.current) {
                    try { recognition.start() } catch { stopListening(true) }
                }
            }

            recognitionRef.current = recognition
            keepListeningRef.current = true
            recognition.start()
            setPhase("listening")
            onListeningChange?.(true)

            animRef.current = setInterval(() => {
                setBarLevels(
                    WAVE_BAR_BASE.map((base) => {
                        const jitter = 0.55 + Math.random() * 0.75
                        return Math.max(0.22, Math.min(1, base * jitter))
                    })
                )
            }, 130)

            // 2.5s first-time tip (only once), PLUS 15s reminder if still recording
            try {
                if (localStorage.getItem("mynotes_dictate_stop_tip_seen") !== "1") {
                    const tShow1 = setTimeout(() => {
                        if (!keepListeningRef.current) return
                        setShowStopTip(true)
                        try { localStorage.setItem("mynotes_dictate_stop_tip_seen", "1") } catch {}
                        const tHide1 = setTimeout(() => setShowStopTip(false), 4500)
                        tipTimersRef.current.push(tHide1)
                    }, 2500)
                    tipTimersRef.current.push(tShow1)
                }
            } catch {}

            const tLong = setTimeout(() => {
                if (!keepListeningRef.current) return
                setShowStopTip(true)
                const tHideLong = setTimeout(() => setShowStopTip(false), 5000)
                tipTimersRef.current.push(tHideLong)
            }, 15000)
            tipTimersRef.current.push(tLong)
        } catch {
            onError?.(lt(language, "No se pudo iniciar el dictado.", "Could not start dictation."))
            stopListening(false)
        }
    }

    const combinedMessage = [sessionText, livePreview].filter(Boolean).join(" ").trim()
    const checkGifSrc = isDarkTheme ? "/images/ai-gifs/check-light.gif" : "/images/ai-gifs/check-dark.gif"

    if (phase !== "idle") {
        return (
            <div className={wrapperClassName || "absolute bottom-11 sm:bottom-6 left-1/2 -translate-x-1/2 z-[65] flex flex-col items-center gap-2.5 w-[84%] sm:w-auto max-w-[92%]"}>
                {/* Growing water-droplet live dictation bubble */}
                <AnimatePresence>
                    {phase === "listening" && combinedMessage && (
                        <motion.div
                            key="dictate-droplet"
                            layout
                            initial={{ opacity: 0, scale: 0.65, y: 12, borderRadius: 28 }}
                            animate={{ opacity: 1, scale: 1, y: 0, borderRadius: 22 }}
                            exit={{ opacity: 0, scale: 0.35, y: 14 }}
                            transition={{
                                layout: { type: "spring", stiffness: 280, damping: 24 },
                                duration: 0.25,
                            }}
                            style={{ transformOrigin: "bottom center" }}
                            className="w-full sm:min-w-[240px] sm:max-w-[420px] max-h-36 overflow-y-auto px-4 py-2.5 bg-white/95 dark:bg-zinc-900/95 text-zinc-900 dark:text-zinc-100 text-xs sm:text-sm font-medium leading-relaxed shadow-xl border border-zinc-200/80 dark:border-white/15"
                        >
                            <span>{sessionText}</span>
                            {livePreview && (
                                <span className="opacity-55">{sessionText ? ` ${livePreview}` : livePreview}</span>
                            )}
                        </motion.div>
                    )}
                </AnimatePresence>

                {/* 2.5s / 15s Stop Reminder Tooltip */}
                <AnimatePresence>
                    {phase === "listening" && showStopTip && (
                        <motion.div
                            initial={{ opacity: 0, y: 6, scale: 0.94 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            exit={{ opacity: 0, y: 4, scale: 0.94 }}
                            transition={{ duration: 0.22 }}
                            className="relative px-4 py-2 rounded-xl bg-white dark:bg-zinc-900 text-zinc-800 dark:text-zinc-100 text-xs font-medium shadow-xl border border-zinc-200 dark:border-white/15 text-center"
                        >
                            {lt(
                                language,
                                "Cuando acabe de dictar, toque aquí para detener la grabación",
                                "When finished dictating, tap here to stop recording"
                            )}
                            <span
                                aria-hidden="true"
                                className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 w-3 h-3 rotate-45 bg-white dark:bg-zinc-900 border-r border-b border-zinc-200 dark:border-white/15"
                            />
                        </motion.div>
                    )}
                </AnimatePresence>

                {/* Sound-wave / Checkmark Pill with fluid droplet entrance & suction exit */}
                <motion.button
                    type="button"
                    onClick={() => {
                        if (phase === "listening") stopListening(true)
                    }}
                    title={lt(language, "Toca para detener el dictado", "Tap to stop dictation")}
                    initial={{ opacity: 0, scale: 0.5, scaleX: 0.38, y: 20 }}
                    animate={
                        phase === "sucking"
                            ? { opacity: 0, scale: 0.05, scaleX: 0.2, y: 18 }
                            : { opacity: 1, scale: 1, scaleX: 1, y: 0 }
                    }
                    whileTap={phase === "listening" ? { scale: 0.96 } : undefined}
                    transition={
                        phase === "sucking"
                            ? { duration: 0.28, ease: [0.32, 0, 0.67, 0] }
                            : { type: "spring", stiffness: 280, damping: 24, mass: 0.8 }
                    }
                    className="relative w-full sm:w-auto sm:min-w-[230px] flex items-center justify-center gap-[7px] sm:gap-[5px] h-14 px-8 rounded-full bg-black dark:bg-white shadow-2xl border border-black/15 dark:border-white/20 cursor-pointer overflow-hidden will-change-transform"
                >
                    {phase === "done" || phase === "sucking" ? (
                        <motion.img
                            src={checkGifSrc}
                            alt="Completado"
                            initial={{ opacity: 0, scale: 0.6 }}
                            animate={{ opacity: 1, scale: 1 }}
                            transition={{ duration: 0.2, ease: "easeOut" }}
                            className="w-11 h-11 object-contain"
                        />
                    ) : (
                        barLevels.map((lvl, idx) => (
                            <span
                                key={idx}
                                className="relative z-10 w-[3.5px] rounded-full bg-white dark:bg-black transition-[height] duration-150 ease-out"
                                style={{ height: `${Math.round(8 + lvl * 26)}px` }}
                            />
                        ))
                    )}
                </motion.button>
            </div>
        )
    }

    if (hideIdleButton) return null

    const micIntroSrc = isDarkTheme ? "/images/ai-gifs/mic-intro-light.gif" : "/images/ai-gifs/mic-intro-dark.gif"

    return (
        <button
            type="button"
            onClick={() => {
                setShowMicIntro(false)
                setShrinkMicIntro(false)
                setSwapToStaticMic(false)
                startListening()
            }}
            title={lt(language, "Dictar nota en vivo", "Live voice dictation")}
            className="absolute bottom-5 right-5 z-[65] w-14 h-14 rounded-full bg-black dark:bg-white text-white dark:text-black shadow-2xl flex items-center justify-center hover:scale-105 active:scale-95 transition-transform cursor-pointer border border-black/10 dark:border-white/15 overflow-hidden p-0"
        >
            {(!showMicIntro || swapToStaticMic) && (
                <Mic className="w-6 h-6 relative z-10" />
            )}
            {showMicIntro && (
                <motion.img
                    key={`mic-intro-${introAnimKey}-${isDarkTheme ? "dark" : "light"}`}
                    src={micIntroSrc}
                    alt="Dictar nota en vivo"
                    initial={{ scale: 1, opacity: 1 }}
                    animate={{
                        scale: shrinkMicIntro ? 0.6 : 1,
                        opacity: swapToStaticMic ? 0 : 1,
                    }}
                    transition={{
                        scale: { duration: 0.43, ease: [0.22, 1, 0.36, 1] },
                        opacity: { duration: 0.14, ease: "easeOut" },
                    }}
                    className="absolute inset-0 w-full h-full object-cover z-20 pointer-events-none"
                />
            )}
        </button>
    )
}
