"use client"

import React, { useEffect, useRef, useState } from "react"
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
