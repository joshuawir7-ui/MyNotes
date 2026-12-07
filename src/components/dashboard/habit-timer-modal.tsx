"use client"

import { useEffect, useMemo } from "react"
import { createPortal } from "react-dom"
import { motion, AnimatePresence } from "framer-motion"
import { Play, Pause, X, RotateCcw, ShieldCheck, CheckCircle2, Hand } from "lucide-react"
import { useStore, getLocalDateString } from "@/lib/store"
import { timerEngine } from "@/lib/timer-engine"
import { useTimerRemaining } from "@/hooks/use-timer-remaining"
import { lt } from "@/lib/i18n-inline"

function formatSecondsMMSS(totalSeconds: number): string {
    const safe = Math.max(0, Math.ceil(totalSeconds))
    const mins = Math.floor(safe / 60)
    const secs = safe % 60
    return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`
}

export function HabitTimerModal() {
    const activeHabitTimerModalId = useStore(s => s.activeHabitTimerModalId)
    const closeHabitTimerModal = useStore(s => s.closeHabitTimerModal)
    const tasks = useStore(s => s.tasks)
    const language = useStore(s => s.language)

    const timer = useTimerRemaining()

    const habit = useMemo(
        () => tasks.find(t => t.id === activeHabitTimerModalId) || null,
        [tasks, activeHabitTimerModalId]
    )

    const today = getLocalDateString()
    const isBoundToThisHabit = Boolean(habit && timer.activeHabitId === habit.id)
    const durationMinutes = habit?.timerDurationMinutes || 30
    const totalSeconds = durationMinutes * 60
    const savedElapsedSeconds = habit?.timerProgressByDate?.[today] || 0
    const isCompletedToday = habit
        ? (habit.recurrence !== 'None' ? (habit.completedDates || []).includes(today) : habit.completed)
        : false
    const isPartialToday = Boolean(
        habit && !isCompletedToday && Array.isArray(habit.partialCompletedDates) && habit.partialCompletedDates.includes(today)
    )

    // Remaining seconds to display for this habit
    const displaySeconds = isBoundToThisHabit
        ? timer.seconds
        : Math.max(0, totalSeconds - savedElapsedSeconds)

    const displayFormatted = formatSecondsMMSS(displaySeconds)
    const progressRatio = totalSeconds > 0
        ? Math.min(1, Math.max(0, 1 - displaySeconds / totalSeconds))
        : 0
    const isRunningThisHabit = isBoundToThisHabit && timer.isActive

    // Auto-close slightly after completion if bound habit just finished
    useEffect(() => {
        if (!habit) return
        if (isCompletedToday && isBoundToThisHabit && timer.status === 'finished') {
            const id = setTimeout(() => {
                closeHabitTimerModal()
            }, 1400)
            return () => clearTimeout(id)
        }
    }, [habit, isCompletedToday, isBoundToThisHabit, timer.status, closeHabitTimerModal])

    if (typeof document === "undefined") return null

    const handlePlayPause = async () => {
        if (!habit) return
        if (isRunningThisHabit) {
            await timerEngine.pause()
            return
        }
        if (isBoundToThisHabit && timer.status === 'paused') {
            await timerEngine.resume()
            return
        }
        await timerEngine.startHabitTimer({
            habitId: habit.id,
            title: habit.title,
            durationMinutes,
            elapsedSeconds: savedElapsedSeconds,
            mode: habit.timerMode === 'discipline' ? 'discipline' : 'measured',
            checkInMinutes: habit.disciplineCheckInMinutes ?? null,
            autoStart: true
        })
    }

    const handleReset = async () => {
        if (!habit) return
        useStore.getState().recordHabitTimerProgress(habit.id, 0, false)
        await timerEngine.startHabitTimer({
            habitId: habit.id,
            title: habit.title,
            durationMinutes,
            elapsedSeconds: 0,
            mode: habit.timerMode === 'discipline' ? 'discipline' : 'measured',
            checkInMinutes: habit.disciplineCheckInMinutes ?? null,
            autoStart: false
        })
    }

    // Classic 10:12 starting pose that sweeps smoothly as timer progresses
    const minuteHandAngle = 74 + progressRatio * 360
    const hourHandAngle = -52 + progressRatio * 30

    const titleDisplay = habit
        ? (habit.title.toLowerCase().includes(String(durationMinutes))
            ? habit.title
            : `${habit.title} ${durationMinutes} minutos`)
        : ""

    return createPortal(
        <AnimatePresence>
            {habit && (
                <div
                    className="fixed inset-0 z-[140] flex items-center justify-center p-4 bg-black/35 dark:bg-black/60 backdrop-blur-[2px]"
                    onClick={closeHabitTimerModal}
                >
                    <motion.div
                        initial={{ opacity: 0, scale: 0.94, y: 12 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.94, y: 12 }}
                        transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                        onClick={(e) => e.stopPropagation()}
                        className="w-full max-w-[430px]"
                    >
                        <div className="w-full rounded-[34px] bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-white/10 shadow-[0_14px_38px_rgba(0,0,0,0.14)] dark:shadow-[0_18px_45px_rgba(0,0,0,0.55)] px-7 pt-5 pb-5 flex flex-col items-center text-center relative">
                            {/* Minimalist thin X close button */}
                            <button
                                type="button"
                                onClick={closeHabitTimerModal}
                                className="absolute top-5 right-6 p-1 rounded-full text-zinc-800 dark:text-zinc-200 hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
                                aria-label="Cerrar"
                            >
                                <X className="w-7 h-7" strokeWidth={1.25} />
                            </button>

                            {/* Cursive habit title */}
                            <h2
                                className="text-[32px] sm:text-[36px] text-zinc-950 dark:text-white font-normal tracking-tight mb-3 px-8 leading-tight"
                                style={{ fontFamily: "'Dancing Script', cursive" }}
                            >
                                {titleDisplay}
                            </h2>

                            {/* Realistic Minimalist Wall Clock */}
                            <div className="relative w-36 h-36 sm:w-40 sm:h-40 mb-2.5 flex items-center justify-center">
                                <svg
                                    viewBox="0 0 180 180"
                                    className="w-full h-full overflow-visible"
                                >
                                    <defs>
                                        {/* Realistic two-layer wall cast shadow */}
                                        <filter id="clockOuterShadow" x="-30%" y="-30%" width="170%" height="170%">
                                            <feDropShadow dx="2" dy="4" stdDeviation="3" floodColor="#000000" floodOpacity="0.24" />
                                            <feDropShadow dx="8" dy="12" stdDeviation="8" floodColor="#000000" floodOpacity="0.16" />
                                        </filter>
                                        {/* Soft shadow cast by hands onto the white dial */}
                                        <filter id="handsShadow" x="-25%" y="-25%" width="150%" height="150%">
                                            <feDropShadow dx="1.5" dy="2.5" stdDeviation="1.6" floodColor="#000000" floodOpacity="0.24" />
                                        </filter>
                                        {/* Bezel 3D lighting */}
                                        <linearGradient id="bezelGrad" x1="15%" y1="10%" x2="85%" y2="90%">
                                            <stop offset="0%" stopColor="#2F2F2F" />
                                            <stop offset="45%" stopColor="#161616" />
                                            <stop offset="100%" stopColor="#0C0C0C" />
                                        </linearGradient>
                                        {/* Recessed dial lighting */}
                                        <radialGradient id="clockDialGrad" cx="56%" cy="58%" r="65%">
                                            <stop offset="0%" stopColor="#FFFFFF" />
                                            <stop offset="68%" stopColor="#F7F7F7" />
                                            <stop offset="100%" stopColor="#E6E6E6" />
                                        </radialGradient>
                                        {/* Deep inner bezel shadow (top-left light source) */}
                                        <radialGradient id="clockInnerShadow" cx="54%" cy="56%" r="54%">
                                            <stop offset="76%" stopColor="rgba(0,0,0,0)" />
                                            <stop offset="92%" stopColor="rgba(0,0,0,0.09)" />
                                            <stop offset="100%" stopColor="rgba(0,0,0,0.28)" />
                                        </radialGradient>
                                        <path id="clockBottomArc" d="M 52 145 A 58 58 0 0 0 128 145" />
                                    </defs>

                                    {/* Outer black bezel with realistic wall shadow */}
                                    <g filter="url(#clockOuterShadow)">
                                        <circle cx="90" cy="90" r="76" fill="url(#bezelGrad)" />
                                    </g>

                                    {/* Recessed white dial */}
                                    <circle cx="90" cy="90" r="70.5" fill="url(#clockDialGrad)" />
                                    {/* Inner depth shadow cast by bezel */}
                                    <circle cx="90" cy="90" r="70.5" fill="url(#clockInnerShadow)" />
                                    {/* Crisp inner rim edge */}
                                    <circle cx="90" cy="90" r="70.5" fill="none" stroke="rgba(0,0,0,0.18)" strokeWidth="1" />

                                    {/* 12 crisp hour tick marks */}
                                    {Array.from({ length: 12 }).map((_, i) => {
                                        const angle = (i * 30 * Math.PI) / 180
                                        const x1 = 90 + Math.sin(angle) * 49.5
                                        const y1 = 90 - Math.cos(angle) * 49.5
                                        const x2 = 90 + Math.sin(angle) * 60.5
                                        const y2 = 90 - Math.cos(angle) * 60.5
                                        return (
                                            <line
                                                key={i}
                                                x1={x1}
                                                y1={y1}
                                                x2={x2}
                                                y2={y2}
                                                stroke="#171717"
                                                strokeWidth="2.8"
                                                strokeLinecap="round"
                                            />
                                        )
                                    })}

                                    {/* Subtle curved micro-inscription at 6 o'clock */}
                                    <text fill="#8A8A8A" fontSize="3.4" fontWeight="600" letterSpacing="0.8">
                                        <textPath href="#clockBottomArc" startOffset="50%" textAnchor="middle">
                                            MYNOTES · FOCUS
                                        </textPath>
                                    </text>

                                    {/* Hands casting realistic soft shadow onto the dial */}
                                    <g filter="url(#handsShadow)">
                                        {/* Hour hand */}
                                        <line
                                            x1="90"
                                            y1="90"
                                            x2="90"
                                            y2="49"
                                            stroke="#171717"
                                            strokeWidth="3.3"
                                            strokeLinecap="round"
                                            transform={`rotate(${hourHandAngle} 90 90)`}
                                        />
                                        {/* Minute hand */}
                                        <line
                                            x1="90"
                                            y1="90"
                                            x2="90"
                                            y2="34"
                                            stroke="#171717"
                                            strokeWidth="2.3"
                                            strokeLinecap="round"
                                            transform={`rotate(${minuteHandAngle} 90 90)`}
                                        />
                                        {/* Center pivot */}
                                        <circle cx="90" cy="90" r="4.2" fill="#171717" />
                                        <circle cx="89.2" cy="89.2" r="1.2" fill="#3A3A3A" />
                                    </g>
                                </svg>
                            </div>

                            {/* Digital readout */}
                            <div className="text-[42px] sm:text-[46px] font-black font-mono tracking-tight leading-none text-zinc-950 dark:text-white mb-4">
                                {displayFormatted}
                            </div>

                            {/* Active presence check-in alert (30s grace) */}
                            {isBoundToThisHabit && timer.checkInPending && (
                                <button
                                    type="button"
                                    onClick={() => timerEngine.confirmCheckIn()}
                                    className="w-full mb-3 py-2.5 px-4 rounded-2xl bg-amber-400 hover:bg-amber-500 text-black font-black text-sm flex items-center justify-center gap-2 shadow-lg shadow-amber-500/30 animate-pulse transition-all"
                                >
                                    <Hand className="w-4 h-4" />
                                    <span>
                                        {lt(
                                            language,
                                            `Tocar para seguir (${timer.checkInRemainingSec}s)`,
                                            `Tap to keep going (${timer.checkInRemainingSec}s)`
                                        )}
                                    </span>
                                </button>
                            )}

                            {/* Partial >=50% status */}
                            {!isCompletedToday && (isPartialToday || (habit.timerMode === 'discipline' && progressRatio >= 0.5 && !isRunningThisHabit)) && (
                                <div className="mb-3 px-3 py-1 rounded-full bg-amber-400/20 border border-amber-400/40 text-amber-700 dark:text-amber-300 text-[11px] font-bold">
                                    {lt(language, "50% completado · Continúa para llegar al 100%", "50% completed · Continue to reach 100%")}
                                </div>
                            )}

                            {/* Completed celebration state or compact Play/Pause button */}
                            {isCompletedToday ? (
                                <div className="flex items-center gap-2 text-green-600 dark:text-green-400 font-bold text-base mb-3">
                                    <CheckCircle2 className="w-5 h-5" />
                                    <span>{lt(language, "¡Hábito completado!", "Habit completed!")}</span>
                                </div>
                            ) : (
                                <div className="flex items-center justify-center gap-3 mb-3.5">
                                    <button
                                        type="button"
                                        onClick={handlePlayPause}
                                        className={`w-11 h-11 rounded-full flex items-center justify-center transition-all active:scale-95 ${
                                            isRunningThisHabit
                                                ? 'bg-zinc-900 dark:bg-white text-white dark:text-black shadow-md'
                                                : 'bg-zinc-300/90 dark:bg-zinc-700 text-zinc-950 dark:text-white hover:bg-zinc-300 dark:hover:bg-zinc-600'
                                        }`}
                                        aria-label={isRunningThisHabit ? "Pausar" : "Iniciar"}
                                    >
                                        {isRunningThisHabit ? (
                                            <Pause className="w-4 h-4 fill-current" />
                                        ) : (
                                            <Play className="w-4 h-4 fill-current ml-0.5" />
                                        )}
                                    </button>
                                    {(savedElapsedSeconds > 0 || (isBoundToThisHabit && timer.status === 'paused')) && (
                                        <button
                                            type="button"
                                            onClick={handleReset}
                                            className="w-9 h-9 rounded-full bg-zinc-100 dark:bg-white/10 text-zinc-500 dark:text-zinc-300 hover:text-foreground flex items-center justify-center transition-colors"
                                            title={lt(language, "Reiniciar tiempo", "Reset timer")}
                                        >
                                            <RotateCcw className="w-3.5 h-3.5" />
                                        </button>
                                    )}
                                </div>
                            )}

                            {/* Footer note */}
                            <p className="text-[13px] text-zinc-500 dark:text-zinc-400 font-normal leading-snug">
                                {lt(
                                    language,
                                    "Al terminar, tu hábito se marcará como completado",
                                    "When finished, your habit will be marked as completed"
                                )}
                            </p>

                            {habit.timerMode === 'discipline' && (
                                <div className="mt-2 inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400/90">
                                    <ShieldCheck className="w-3 h-3" />
                                    <span>
                                        {lt(language, "Modo Disciplina", "Discipline Mode")}
                                        {habit.disciplineCheckInMinutes ? ` · toque cada ${habit.disciplineCheckInMinutes}m` : ""}
                                    </span>
                                </div>
                            )}
                        </div>
                    </motion.div>
                </div>
            )}
        </AnimatePresence>,
        document.body
    )
}
