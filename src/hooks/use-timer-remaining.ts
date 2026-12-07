"use client"

import { useState, useEffect } from "react"
import { useTimerStore, timerEngine, TimerStatus, CHECKIN_GRACE_MS } from "@/lib/timer-engine"

export interface TimerRemainingInfo {
    status: TimerStatus
    durationMs: number
    remainingMs: number
    seconds: number
    formatted: string
    progress: number // 0 to 1
    isActive: boolean
    preset: number
    activeHabitId: string | null
    activeHabitTitle: string | null
    activeHabitMode: 'measured' | 'discipline' | null
    totalHabitDurationMs: number | null
    checkInPending: boolean
    checkInRemainingSec: number
}

function formatTime(totalSeconds: number): string {
    const mins = Math.floor(totalSeconds / 60)
    const secs = totalSeconds % 60
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`
}

export function useTimerRemaining(): TimerRemainingInfo {
    const status = useTimerStore(s => s.status)
    const endAt = useTimerStore(s => s.endAt)
    const remainingMsState = useTimerStore(s => s.remainingMs)
    const durationMs = useTimerStore(s => s.durationMs)
    const preset = useTimerStore(s => s.preset)
    const activeHabitId = useTimerStore(s => s.activeHabitId)
    const activeHabitTitle = useTimerStore(s => s.activeHabitTitle)
    const activeHabitMode = useTimerStore(s => s.activeHabitMode)
    const totalHabitDurationMs = useTimerStore(s => s.totalHabitDurationMs)
    const checkInPendingSince = useTimerStore(s => s.checkInPendingSince)

    // LOCAL component state: updates only in component memory, ZERO Zustand writes
    const [localRemainingMs, setLocalRemainingMs] = useState(() => {
        if (status === 'running' && endAt) {
            return Math.max(0, endAt - Date.now())
        }
        return remainingMsState
    })

    const [checkInRemainingSec, setCheckInRemainingSec] = useState(() => {
        if (checkInPendingSince) {
            return Math.max(0, Math.ceil((CHECKIN_GRACE_MS - (Date.now() - checkInPendingSince)) / 1000))
        }
        return 0
    })

    useEffect(() => {
        if (status !== 'running' || !endAt) {
            setLocalRemainingMs(remainingMsState)
            setCheckInRemainingSec(0)
            return
        }

        // Immediately update on status/endAt change
        const initialRem = Math.max(0, endAt - Date.now())
        setLocalRemainingMs(initialRem)
        if (checkInPendingSince) {
            setCheckInRemainingSec(Math.max(0, Math.ceil((CHECKIN_GRACE_MS - (Date.now() - checkInPendingSince)) / 1000)))
        } else {
            setCheckInRemainingSec(0)
        }
        if (initialRem === 0) {
            timerEngine.handleTimeExpired()
            return
        }

        // Ticking loop running in local state every 250ms (only while running and document visible)
        const intervalId = setInterval(() => {
            if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
                return
            }
            const now = Date.now()
            const rem = Math.max(0, endAt - now)
            setLocalRemainingMs(rem)

            if (checkInPendingSince) {
                setCheckInRemainingSec(Math.max(0, Math.ceil((CHECKIN_GRACE_MS - (now - checkInPendingSince)) / 1000)))
            } else {
                setCheckInRemainingSec(0)
            }

            if (rem === 0) {
                timerEngine.handleTimeExpired()
            }
        }, 250)

        return () => clearInterval(intervalId)
    }, [status, endAt, remainingMsState, checkInPendingSince])

    const totalSeconds = Math.ceil(localRemainingMs / 1000)
    const baseTotal = totalHabitDurationMs ?? durationMs
    const progress = baseTotal > 0 ? Math.min(1, Math.max(0, 1 - (localRemainingMs / baseTotal))) : 0

    return {
        status,
        durationMs,
        remainingMs: localRemainingMs,
        seconds: totalSeconds,
        formatted: formatTime(totalSeconds),
        progress,
        isActive: status === 'running',
        preset,
        activeHabitId,
        activeHabitTitle,
        activeHabitMode,
        totalHabitDurationMs,
        checkInPending: Boolean(checkInPendingSince && status === 'running'),
        checkInRemainingSec
    }
}
