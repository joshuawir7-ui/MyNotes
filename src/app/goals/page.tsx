"use client"
import { getLocalImageSrc } from "@/lib/image-utils"
import { LocalImage } from "@/components/ui/local-image"

import { Reveal } from "@/components/ui/reveal"
import { useStore, GoalType, GoalObjective } from "@/lib/store"
import { translations } from "@/lib/translations"
import { useState, useEffect, useMemo } from "react"
import { Plus, Target, X, Camera, TrendingUp, ListChecks, CalendarDays, CalendarCheck2, Clock, Flame, Flag, ShieldAlert, BookOpen, Repeat } from "lucide-react"
import { GoalCard } from "@/components/dashboard/goal-card"
import { motion, AnimatePresence } from "framer-motion"
import { PageDescription } from "@/components/ui/page-description"
import { useTheme } from "next-themes"
import { DatePicker } from "@/components/ui/date-picker"
import { CustomSelect } from "@/components/ui/custom-select"
import { createPortal } from "react-dom"
import { GlassSurface } from "@/components/ui/glass-surface"
import { lt } from "@/lib/i18n-inline"

export default function GoalsPage() {
    const language = useStore(state => state.language)
    const currency = useStore(state => state.currency) || (language === 'zh' ? '¥' : '$')
    const appColor = useStore(state => state.appColor ?? 'black')
    const goals = useStore(state => state.goals)
    const tasks = useStore(state => state.tasks)
    const addGoal = useStore(state => state.addGoal)
    const showToast = useStore(state => state.showToast)
    const t = (translations[language]?.pages?.goals || translations['en'].pages.goals) as any
    const { resolvedTheme } = useTheme()
    const [mounted, setMounted] = useState(false)
    const [aiAffectedGoalIds, setAiAffectedGoalIds] = useState<Set<string>>(new Set())

    useEffect(() => {
        setMounted(true)
    }, [])

    useEffect(() => {
        const triggerGoalChoreo = (detail: any) => {
            const ids = Array.isArray(detail?.affectedGoalIds) ? detail.affectedGoalIds.filter((id: string) => id && id !== '__pending_goal__') : []
            if (ids.length > 0) {
                setAiAffectedGoalIds(new Set(ids))
                setTimeout(() => {
                    const el = document.querySelector(`[data-goal-id="${ids[0]}"]`)
                    if (el) el.scrollIntoView({ behavior: "smooth", block: "center" })
                }, 160)
                setTimeout(() => {
                    setAiAffectedGoalIds(new Set())
                }, 2800)
            }
        }
        const handler = (e: Event) => triggerGoalChoreo((e as CustomEvent)?.detail || {})
        window.addEventListener("mynotes:ai-choreography", handler)
        const pending = (window as any).__mynotesPendingChoreo
        if (pending && Date.now() - pending.ts < 4500 && (pending.meta?.affectedGoalIds?.length || 0) > 0) {
            triggerGoalChoreo(pending.meta)
        }
        return () => window.removeEventListener("mynotes:ai-choreography", handler)
    }, [])

    const [isCreating, setIsCreating] = useState(false)
    const [title, setTitle] = useState("")
    const [description, setDescription] = useState("")
    const [date, setDate] = useState("")
    const [tempPhotos, setTempPhotos] = useState<string[]>([])
    const [type, setType] = useState<GoalType>("checklist")
    const [objectives, setObjectives] = useState<Omit<GoalObjective, 'id'>[]>([])
    const [newObjectiveTitle, setNewObjectiveTitle] = useState("")
    const [tempObjectivePhoto, setTempObjectivePhoto] = useState<string | null>(null)
    const [targetBudget, setTargetBudget] = useState("")
    const [hasBudget, setHasBudget] = useState(false)
    const [syncWithBalance, setSyncWithBalance] = useState(false)
    const [totalDays, setTotalDays] = useState("30")
    const [targetHours, setTargetHours] = useState("20")
    const [limitMax, setLimitMax] = useState("150")
    const [limitUnit, setLimitUnit] = useState("")
    const [habitTarget, setHabitTarget] = useState("30")
    const [selectedHabitIds, setSelectedHabitIds] = useState<string[]>([])
    const [newObjectiveDueDate, setNewObjectiveDueDate] = useState("")
    const [newObjectiveTarget, setNewObjectiveTarget] = useState("")

    const handleAddObjective = () => {
        if (!newObjectiveTitle.trim()) return
        const parsedTarget = type === 'collection' && newObjectiveTarget ? Math.max(1, parseInt(newObjectiveTarget, 10) || 0) : undefined
        setObjectives([
            ...objectives,
            {
                title: newObjectiveTitle.trim(),
                completed: false,
                image: tempObjectivePhoto || undefined,
                dueDate: type === 'milestone' && newObjectiveDueDate ? newObjectiveDueDate : undefined,
                target: parsedTarget || undefined,
                current: parsedTarget ? 0 : undefined,
            },
        ])
        setNewObjectiveTitle("")
        setTempObjectivePhoto(null)
        setNewObjectiveDueDate("")
        setNewObjectiveTarget("")
    }

    const handleRemoveObjective = (index: number) => {
        setObjectives(objectives.filter((_, i) => i !== index))
    }

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault()
        if (!title.trim()) return

        const supportsObjectives = type === 'checklist' || type === 'checklist_calendar' || type === 'milestone' || type === 'collection'
        const goalObjectives = supportsObjectives
            ? objectives.map(obj => ({
                id: Math.random().toString(36).substring(7),
                title: obj.title,
                completed: obj.completed,
                image: obj.image,
                ...(obj.dueDate ? { dueDate: obj.dueDate } : {}),
                ...(obj.target ? { target: obj.target, current: obj.current || 0 } : {}),
            }))
            : []

        const isCalType = type === 'calendar' || type === 'checklist_calendar' || type === 'streak'
        const parsedDays = isCalType ? Math.max(1, Math.min(365, parseInt(totalDays, 10) || (type === 'streak' ? 21 : 30))) : undefined

        let finalTargetValue: number | undefined = undefined
        let finalCurrentValue: number | undefined = undefined
        let finalUnit: string | undefined = undefined
        let finalSyncWithBalance = false

        if (type === 'time') {
            const hrs = Math.max(0.5, parseFloat(targetHours) || 20)
            finalTargetValue = Math.round(hrs * 60)
            finalCurrentValue = 0
            finalUnit = 'min'
        } else if (type === 'limit') {
            finalTargetValue = Math.max(1, parseFloat(limitMax) || 150)
            finalCurrentValue = 0
            finalUnit = (limitUnit || currency).trim()
        } else if (type === 'habit_linked') {
            finalTargetValue = Math.max(1, parseInt(habitTarget, 10) || 30)
            finalCurrentValue = 0
        } else if (!isCalType && hasBudget) {
            finalTargetValue = parseFloat(targetBudget)
            finalCurrentValue = 0
            finalUnit = currency
            finalSyncWithBalance = syncWithBalance
        }

        let finalDate = date
        if (isCalType && !finalDate && parsedDays) {
            const d = new Date()
            d.setDate(d.getDate() + parsedDays - 1)
            finalDate = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
        }

        addGoal({
            title,
            description,
            targetDate: finalDate,
            photos: tempPhotos,
            type,
            objectives: goalObjectives,
            targetValue: finalTargetValue,
            currentValue: finalCurrentValue,
            unit: finalUnit,
            syncWithBalance: finalSyncWithBalance,
            ...(isCalType ? { totalDays: parsedDays, completedDates: [] } : {}),
            ...(type === 'habit_linked' ? { linkedHabitIds: selectedHabitIds } : {}),
        })

        showToast(lt(language, "Meta creada correctamente", "Goal created successfully"), "success")

        // Reset form
        setTitle("")
        setDescription("")
        setDate("")
        setTempPhotos([])
        setType("checklist")
        setObjectives([])
        setNewObjectiveTitle("")
        setNewObjectiveDueDate("")
        setNewObjectiveTarget("")
        setTempObjectivePhoto(null)
        setTargetBudget("")
        setHasBudget(false)
        setTotalDays("30")
        setTargetHours("20")
        setLimitMax("150")
        setLimitUnit("")
        setHabitTarget("30")
        setSelectedHabitIds([])
        setSyncWithBalance(false)
        setIsCreating(false)
    }

    const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0]
        if (file) {
            const reader = new FileReader()
            reader.onloadend = async () => {
                const base64 = reader.result as string;
                const { saveBase64ImageToFile } = await import('@/lib/image-utils');
                const uri = await saveBase64ImageToFile(base64);
                setTempPhotos([...tempPhotos, uri || base64])
            }
            reader.readAsDataURL(file)
        }
    }

    const handleObjectiveFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0]
        if (file) {
            const reader = new FileReader()
            reader.onloadend = async () => {
                const base64 = reader.result as string;
                const { saveBase64ImageToFile } = await import('@/lib/image-utils');
                const uri = await saveBase64ImageToFile(base64);
                setTempObjectivePhoto(uri || base64)
            }
            reader.readAsDataURL(file)
        }
    }

    return (
        <div className="p-8 max-w-6xl mx-auto">
            <Reveal margin="0px" duration={0.8}>
                <div className="flex flex-col md:flex-row justify-between items-center md:items-center gap-8 mb-12 text-center md:text-left">
                    <div className="flex flex-col items-center md:items-start">
                        <h1 className="text-4xl font-semibold tracking-tighter mb-2 bg-gradient-to-r from-foreground to-foreground/50 bg-clip-text text-transparent font-dancing">
                            {t.title}
                        </h1>
                        <p className="text-muted-foreground hidden md:block">{t.description}</p>
                    </div>

                    <button
                        onClick={() => setIsCreating(true)}
                        className={`w-full md:w-auto flex items-center justify-center gap-2 px-8 py-4 bg-primary text-primary-foreground font-bold rounded-2xl hover:scale-105 transition-all ${appColor === 'black' ? 'shadow-none' : 'shadow-xl shadow-primary/20 neon-glow'
                            }`}
                    >
                        <Plus className="w-6 h-6" />
                        {t.newGoalBtn}
                    </button>
                </div>
            </Reveal>

            {mounted && typeof document !== 'undefined' && createPortal(
                <AnimatePresence>
                    {isCreating && (
                        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
                            {/* Scrim: only animates opacity, NO backdrop-filter */}
                            <motion.div
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1 }}
                                exit={{ opacity: 0 }}
                                transition={{ duration: 0.2 }}
                                className="glass-scrim"
                                onClick={() => setIsCreating(false)}
                            />

                            {/* Modal Panel: animates ONLY transform */}
                            <motion.div
                                initial={{ y: 24 }}
                                animate={{ y: 0 }}
                                exit={{ y: 24 }}
                                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                                className="relative z-10 w-full max-w-lg md:max-w-3xl"
                                onClick={(e) => e.stopPropagation()}
                            >
                                <div className="w-full rounded-3xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-white/10 shadow-2xl overflow-hidden">
                                    <div className="p-6 sm:p-8 max-h-[90vh] overflow-y-auto custom-scrollbar relative">
                                        <button
                                            onClick={() => setIsCreating(false)}
                                            className="absolute top-4 right-4 p-2 text-muted-foreground hover:text-foreground transition-colors z-20 cursor-pointer"
                                        >
                                            <X className="w-5 h-5" />
                                        </button>

                                        <div className="flex items-center gap-3 mb-6">
                                            <Target className="w-6 h-6 text-foreground shrink-0" />
                                            <h2 className="text-2xl font-bold">{t.newGoal}</h2>
                                        </div>

                                        <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-2 gap-5 items-start">
                                            <div className="space-y-5">
                                                <div>
                                                    <label className="block text-xs font-black uppercase tracking-widest text-muted-foreground mb-2">{t.goalName}</label>
                                                    <input
                                                        autoFocus
                                                        required
                                                        type="text"
                                                        value={title}
                                                        onChange={(e) => setTitle(e.target.value)}
                                                        placeholder={t.placeholderGeneral}
                                                        className="w-full glass-field rounded-xl px-4 py-3 focus:outline-none focus:border-primary/50 transition-colors"
                                                    />
                                                </div>

                                                <div>
                                                    <label className="block text-xs font-black uppercase tracking-widest text-muted-foreground mb-2">{t.goalType}</label>
                                                    <CustomSelect
                                                        options={[
                                                            {
                                                                label: t.typeManual || (lt(language, "Progreso Manual", "Manual Progress")),
                                                                value: "general",
                                                                icon: <TrendingUp className="w-4 h-4 text-foreground/75" />,
                                                            },
                                                            {
                                                                label: t.typeChecklist || (lt(language, "Cumplimiento de objetivos (Mini tareas)", "By Objectives")),
                                                                value: "checklist",
                                                                icon: <ListChecks className="w-4 h-4 text-foreground/75" />,
                                                            },
                                                            {
                                                                label: lt(language, "Calendario diario (Check por día)", "Daily Calendar (Check per day)"),
                                                                value: "calendar",
                                                                icon: <CalendarDays className="w-4 h-4 text-foreground/75" />,
                                                            },
                                                            {
                                                                label: lt(language, "Objetivos + Calendario diario", "Objectives + Daily Calendar"),
                                                                value: "checklist_calendar",
                                                                icon: <CalendarCheck2 className="w-4 h-4 text-foreground/75" />,
                                                            },
                                                            {
                                                                label: lt(language, "Tiempo / Horas acumuladas", "Time / Accumulated Hours"),
                                                                value: "time",
                                                                icon: <Clock className="w-4 h-4 text-foreground/75" />,
                                                            },
                                                            {
                                                                label: lt(language, "Racha / Días consecutivos", "Streak / Consecutive Days"),
                                                                value: "streak",
                                                                icon: <Flame className="w-4 h-4 text-foreground/75" />,
                                                            },
                                                            {
                                                                label: lt(language, "Etapas / Hitos (Línea de tiempo)", "Milestones / Phases (Timeline)"),
                                                                value: "milestone",
                                                                icon: <Flag className="w-4 h-4 text-foreground/75" />,
                                                            },
                                                            {
                                                                label: lt(language, "Límite / Reducción (No pasar de X)", "Limit / Cap (Stay under X)"),
                                                                value: "limit",
                                                                icon: <ShieldAlert className="w-4 h-4 text-foreground/75" />,
                                                            },
                                                            {
                                                                label: lt(language, "Colección (Libros, cursos, etc.)", "Collection (Books, courses, etc.)"),
                                                                value: "collection",
                                                                icon: <BookOpen className="w-4 h-4 text-foreground/75" />,
                                                            },
                                                            {
                                                                label: lt(language, "Automática por hábitos", "Habit-Linked (Auto)"),
                                                                value: "habit_linked",
                                                                icon: <Repeat className="w-4 h-4 text-foreground/75" />,
                                                            },
                                                        ]}
                                                        value={type}
                                                        onChange={(val) => setType(val as GoalType)}
                                                    />
                                                </div>

                                                {(type === 'calendar' || type === 'checklist_calendar' || type === 'streak') && (
                                                    <div className="space-y-2 glass-card p-4 rounded-2xl">
                                                        <label className="block text-xs font-black uppercase tracking-widest text-muted-foreground/60">
                                                            {type === 'streak'
                                                                ? lt(language, "Días consecutivos objetivo", "Target consecutive days")
                                                                : lt(language, "Duración (Días)", "Duration (Days)")}
                                                        </label>
                                                        <input
                                                            type="number"
                                                            min="1"
                                                            max="365"
                                                            value={totalDays}
                                                            onChange={(e) => setTotalDays(e.target.value)}
                                                            placeholder={type === 'streak' ? "21" : "30"}
                                                            className="w-full px-4 py-3 bg-white/5 border border-white/10 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary/50 text-sm"
                                                        />
                                                    </div>
                                                )}

                                                {type === 'time' && (
                                                    <div className="space-y-2 glass-card p-4 rounded-2xl">
                                                        <label className="block text-xs font-black uppercase tracking-widest text-muted-foreground/60">
                                                            {lt(language, "Horas objetivo", "Target hours")}
                                                        </label>
                                                        <input
                                                            type="number"
                                                            min="0.5"
                                                            step="0.5"
                                                            value={targetHours}
                                                            onChange={(e) => setTargetHours(e.target.value)}
                                                            placeholder="20"
                                                            className="w-full px-4 py-3 bg-white/5 border border-white/10 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary/50 text-sm"
                                                        />
                                                    </div>
                                                )}

                                                {type === 'limit' && (
                                                    <div className="grid grid-cols-2 gap-3 glass-card p-4 rounded-2xl">
                                                        <div className="space-y-1.5">
                                                            <label className="block text-xs font-black uppercase tracking-widest text-muted-foreground/60">
                                                                {lt(language, "Límite máximo", "Maximum cap")}
                                                            </label>
                                                            <input
                                                                type="number"
                                                                min="1"
                                                                step="any"
                                                                value={limitMax}
                                                                onChange={(e) => setLimitMax(e.target.value)}
                                                                placeholder="150"
                                                                className="w-full px-3 py-2.5 bg-white/5 border border-white/10 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary/50 text-sm"
                                                            />
                                                        </div>
                                                        <div className="space-y-1.5">
                                                            <label className="block text-xs font-black uppercase tracking-widest text-muted-foreground/60">
                                                                {lt(language, "Unidad", "Unit")}
                                                            </label>
                                                            <input
                                                                type="text"
                                                                value={limitUnit}
                                                                onChange={(e) => setLimitUnit(e.target.value)}
                                                                placeholder={currency}
                                                                className="w-full px-3 py-2.5 bg-white/5 border border-white/10 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary/50 text-sm"
                                                            />
                                                        </div>
                                                    </div>
                                                )}

                                                {type === 'habit_linked' && (
                                                    <div className="space-y-3 glass-card p-4 rounded-2xl">
                                                        <div>
                                                            <label className="block text-xs font-black uppercase tracking-widest text-muted-foreground/60 mb-1.5">
                                                                {lt(language, "Total de completados objetivo", "Target completions")}
                                                            </label>
                                                            <input
                                                                type="number"
                                                                min="1"
                                                                value={habitTarget}
                                                                onChange={(e) => setHabitTarget(e.target.value)}
                                                                placeholder="30"
                                                                className="w-full px-3 py-2.5 bg-white/5 border border-white/10 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary/50 text-sm"
                                                            />
                                                        </div>
                                                        <div>
                                                            <label className="block text-xs font-black uppercase tracking-widest text-muted-foreground/60 mb-1.5">
                                                                {lt(language, "Vincular hábitos", "Link habits")}
                                                            </label>
                                                            <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
                                                                {(tasks || []).length === 0 ? (
                                                                    <p className="text-xs text-muted-foreground italic">{lt(language, "No tienes hábitos creados todavía.", "No habits created yet.")}</p>
                                                                ) : (tasks || []).map((tk) => {
                                                                    const checked = selectedHabitIds.includes(tk.id)
                                                                    return (
                                                                        <label key={tk.id} className="flex items-center gap-2.5 px-3 py-2 rounded-xl glass-field cursor-pointer text-sm">
                                                                            <input
                                                                                type="checkbox"
                                                                                checked={checked}
                                                                                onChange={() => setSelectedHabitIds(prev => checked ? prev.filter(id => id !== tk.id) : [...prev, tk.id])}
                                                                                className="accent-primary"
                                                                            />
                                                                            <span className="truncate">{tk.title}</span>
                                                                        </label>
                                                                    )
                                                                })}
                                                            </div>
                                                        </div>
                                                    </div>
                                                )}

                                                {!['calendar', 'checklist_calendar', 'streak', 'time', 'limit', 'habit_linked'].includes(type) && (
                                                    <div className="flex items-center gap-3 glass-card p-4 rounded-2xl">
                                                        <input
                                                            type="checkbox"
                                                            id="hasBudget"
                                                            checked={hasBudget}
                                                            onChange={(e) => setHasBudget(e.target.checked)}
                                                            className="w-4 h-4 rounded text-primary focus:ring-primary border-white/10 bg-white/5 cursor-pointer accent-primary"
                                                        />
                                                        <label htmlFor="hasBudget" className="text-sm font-medium text-foreground select-none cursor-pointer">
                                                            {lt(language, "¿Establecer presupuesto / meta de ahorro?", "Set budget / savings goal?")}
                                                        </label>
                                                    </div>
                                                )}

                                                {!['calendar', 'checklist_calendar', 'streak', 'time', 'limit', 'habit_linked'].includes(type) && hasBudget && (
                                                    <div className="space-y-4 glass-card p-4 rounded-2xl motion-list-enter">
                                                        <div>
                                                            <label className="block text-xs font-black uppercase tracking-widest text-muted-foreground/60 mb-2">
                                                                {`${lt(language, "Presupuesto Objetivo ($)", "Target Budget ($)").replace(/\(\$\)/g, `(${currency})`)}`}
                                                            </label>
                                                            <input
                                                                required
                                                                type="number"
                                                                min="1"
                                                                value={targetBudget}
                                                                onChange={(e) => setTargetBudget(e.target.value)}
                                                                placeholder="Ej: 500"
                                                                className="w-full glass-field rounded-xl px-4 py-3 focus:outline-none focus:border-primary/50 transition-colors"
                                                            />
                                                        </div>

                                                        <div className="space-y-2">
                                                            <label className="block text-[10px] font-black uppercase tracking-widest text-muted-foreground/60">
                                                                {lt(language, "Origen del dinero", "Money source")}
                                                            </label>
                                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                                                <button
                                                                    type="button"
                                                                    onClick={() => setSyncWithBalance(false)}
                                                                    className={`p-3 rounded-xl border text-left transition-all ${!syncWithBalance
                                                                        ? 'bg-black text-white dark:bg-white dark:text-black border-transparent font-semibold'
                                                                        : 'glass-field text-foreground/80 border-black/10 dark:border-white/10 hover:bg-black/5 dark:hover:bg-white/5'
                                                                        }`}
                                                                >
                                                                    <div className="text-xs font-bold">
                                                                        {lt(language, "Dinero reservado", "Reserved money")}
                                                                    </div>
                                                                    <div className={`text-[10px] mt-0.5 ${!syncWithBalance ? 'opacity-80' : 'text-muted-foreground'}`}>
                                                                        {lt(language, "Separado del Balance (Añadir / Restar)", "Separate from Balance (Add / Subtract)")}
                                                                    </div>
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => setSyncWithBalance(true)}
                                                                    className={`p-3 rounded-xl border text-left transition-all ${syncWithBalance
                                                                        ? 'bg-black text-white dark:bg-white dark:text-black border-transparent font-semibold'
                                                                        : 'glass-field text-foreground/80 border-black/10 dark:border-white/10 hover:bg-black/5 dark:hover:bg-white/5'
                                                                        }`}
                                                                >
                                                                    <div className="text-xs font-bold">
                                                                        {lt(language, "Sincronizar con Balance", "Sync with Balance")}
                                                                    </div>
                                                                    <div className={`text-[10px] mt-0.5 ${syncWithBalance ? 'opacity-80' : 'text-muted-foreground'}`}>
                                                                        {lt(language, "Usa el Balance General automáticamente", "Automatically reflects General Balance")}
                                                                    </div>
                                                                </button>
                                                            </div>
                                                        </div>
                                                    </div>
                                                )}

                                                {(type === 'checklist' || type === 'checklist_calendar' || type === 'milestone' || type === 'collection') && (
                                                    <div className="space-y-3 glass-card p-4 rounded-2xl">
                                                        <label className="block text-xs font-black uppercase tracking-widest text-muted-foreground/60 text-left">
                                                            {type === 'milestone'
                                                                ? lt(language, "Etapas / Hitos", "Milestones / Phases")
                                                                : type === 'collection'
                                                                    ? lt(language, "Elementos de la colección", "Collection items")
                                                                    : (t.stepsToComplete || "Pasos para completar")}
                                                        </label>

                                                        {/* List of current temp objectives */}
                                                        {objectives.length > 0 && (
                                                            <div className="space-y-2 max-h-40 overflow-y-auto custom-scrollbar pr-1">
                                                                {objectives.map((obj, index) => (
                                                                    <div key={index} className="flex items-center justify-between glass-field px-3 py-2 rounded-xl">
                                                                        <div className="flex items-center gap-3 min-w-0">
                                                                            {obj.image && (
                                                                                <LocalImage src={obj.image} alt="" className="w-8 h-8 rounded object-cover border border-white/10 shrink-0" />
                                                                            )}
                                                                            <div className="min-w-0 text-left">
                                                                                <span className="text-sm opacity-90 block truncate">{obj.title}</span>
                                                                                {(obj.dueDate || obj.target) && (
                                                                                    <span className="text-[11px] text-muted-foreground">
                                                                                        {obj.dueDate ? obj.dueDate : `${obj.target} ${lt(language, "unidades", "units")}`}
                                                                                    </span>
                                                                                )}
                                                                            </div>
                                                                        </div>
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => handleRemoveObjective(index)}
                                                                            className="text-muted-foreground hover:text-red-400 p-1 rounded-full transition-colors shrink-0"
                                                                        >
                                                                            <X className="w-4 h-4" />
                                                                        </button>
                                                                    </div>
                                                                ))}
                                                            </div>
                                                        )}

                                                        {/* Preview of attached photo for the new objective */}
                                                        {tempObjectivePhoto && (
                                                            <div className="relative w-16 h-16 rounded-lg overflow-hidden border border-black/5 dark:border-white/10 flex-shrink-0 mb-2">
                                                                <LocalImage src={tempObjectivePhoto} alt="" className="w-full h-full object-cover" />
                                                                <button
                                                                    type="button"
                                                                    onClick={() => setTempObjectivePhoto(null)}
                                                                    className="absolute top-0.5 right-0.5 p-0.5 bg-black/50 rounded-full text-white hover:bg-red-500 transition-colors"
                                                                >
                                                                    <X className="w-3 h-3" />
                                                                </button>
                                                            </div>
                                                        )}

                                                        {/* Input to add a new objective */}
                                                        <div className="flex flex-wrap items-center gap-2">
                                                            <input
                                                                type="text"
                                                                value={newObjectiveTitle}
                                                                onChange={(e) => setNewObjectiveTitle(e.target.value)}
                                                                onKeyDown={(e) => {
                                                                    if (e.key === 'Enter') {
                                                                        e.preventDefault();
                                                                        handleAddObjective();
                                                                    }
                                                                }}
                                                                placeholder={
                                                                    type === 'milestone'
                                                                        ? lt(language, "Nombre de la etapa...", "Phase name...")
                                                                        : type === 'collection'
                                                                            ? lt(language, "Ej: Libro o curso...", "e.g. Book or course...")
                                                                            : (t.addStepPlaceholder || "Agrega un paso...")
                                                                }
                                                                className="flex-1 min-w-[140px] glass-field rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-primary/50 transition-colors"
                                                            />

                                                            {type === 'milestone' && (
                                                                <input
                                                                    type="date"
                                                                    value={newObjectiveDueDate}
                                                                    onChange={(e) => setNewObjectiveDueDate(e.target.value)}
                                                                    className="glass-field rounded-xl px-2.5 py-2 text-xs focus:outline-none"
                                                                />
                                                            )}

                                                            {type === 'collection' && (
                                                                <input
                                                                    type="number"
                                                                    min="1"
                                                                    value={newObjectiveTarget}
                                                                    onChange={(e) => setNewObjectiveTarget(e.target.value)}
                                                                    placeholder={lt(language, "Págs/Cap", "Pages")}
                                                                    className="w-24 glass-field rounded-xl px-2.5 py-2 text-xs focus:outline-none"
                                                                />
                                                            )}

                                                            {/* Camera upload button */}
                                                            <label className="p-2 bg-primary/10 text-primary rounded-xl hover:bg-primary/20 cursor-pointer transition-all shrink-0">
                                                                <Camera className="w-4.5 h-4.5" />
                                                                <input type="file" className="hidden" accept="image/*" onChange={handleObjectiveFileChange} />
                                                            </label>

                                                            <button
                                                                type="button"
                                                                onClick={handleAddObjective}
                                                                className="px-4 py-2 bg-primary/20 text-primary font-bold text-xs rounded-xl hover:bg-primary/30 transition-all active:scale-[0.98]"
                                                            >
                                                                {lt(language, "Añadir", "Add")}
                                                            </button>
                                                        </div>
                                                    </div>
                                                )}
                                            </div>

                                            <div className="space-y-5">
                                                <div>
                                                    <label className="block text-xs font-black uppercase tracking-widest text-muted-foreground mb-2">{t.descriptionLabel}</label>
                                                    <textarea
                                                        value={description}
                                                        onChange={(e) => setDescription(e.target.value)}
                                                        placeholder={t.descriptionPlaceholder}
                                                        rows={3}
                                                        className="w-full glass-field rounded-xl px-4 py-3 focus:outline-none focus:border-primary/50 transition-colors resize-none"
                                                    />
                                                </div>

                                                <div>
                                                    <DatePicker
                                                        label={t.targetDateLabel}
                                                        value={date}
                                                        onChange={setDate}
                                                    />
                                                </div>

                                                <div className="space-y-3">
                                                    <div className="flex items-center justify-between">
                                                        <label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground/60 text-left">{t.inspirationPhotosLabel}</label>
                                                        <label className="p-1.5 bg-primary/10 text-primary rounded-lg hover:bg-primary/20 cursor-pointer transition-all">
                                                            <Camera className="w-4 h-4" />
                                                            <input type="file" className="hidden" accept="image/*" onChange={handleFileChange} />
                                                        </label>
                                                    </div>
                                                    {tempPhotos.length > 0 && (
                                                        <div className="grid grid-cols-1 gap-3 pt-1">
                                                            {tempPhotos.map((photo, i) => (
                                                                <div key={i} className="relative w-full rounded-2xl overflow-hidden border border-black/10 dark:border-white/10 bg-black/[0.02] dark:bg-white/[0.03] flex items-center justify-center">
                                                                    <LocalImage src={photo} alt="" className="w-full max-h-56 h-auto object-contain" />
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => setTempPhotos(tempPhotos.filter((_, idx) => idx !== i))}
                                                                        className="absolute top-2 right-2 p-1.5 bg-black/65 rounded-full text-white hover:bg-red-500 transition-colors"
                                                                    >
                                                                        <X className="w-3.5 h-3.5" />
                                                                    </button>
                                                                </div>
                                                            ))}
                                                        </div>
                                                    )}
                                                </div>
                                            </div>

                                            <button
                                                type="submit"
                                                className="md:col-span-2 w-full py-4 bg-primary text-primary-foreground font-bold rounded-2xl hover:opacity-90 transition-all shadow-lg shadow-primary/20 active:scale-[0.98] cursor-pointer"
                                            >
                                                {t.saveGoalBtn}
                                            </button>
                                        </form>
                                    </div>
                                </div>
                            </motion.div>
                        </div>
                    )}
                </AnimatePresence>,
                document.body
            )}

            <div className="grid grid-cols-1 gap-6">
                {goals.map((goal) => {
                    const isAiHit = aiAffectedGoalIds.has(goal.id)
                    return (
                        <div
                            key={goal.id}
                            data-goal-id={goal.id}
                            className={`rounded-3xl transition-shadow duration-500 ${isAiHit ? "ring-2 ring-indigo-500/60 shadow-xl" : ""}`}
                        >
                            <GoalCard goal={goal} />
                        </div>
                    )
                })}
            </div>

            {goals.length === 0 && (
                <Reveal delay={0.2}>
                    <div className={`flex flex-col items-center justify-center text-center relative min-h-[400px] w-full mx-auto ${mounted && resolvedTheme === 'dark' ? 'max-w-2xl' : 'max-w-xl'}`}>
                        <div className={`w-full flex justify-center ${mounted && resolvedTheme === 'dark' ? 'mb-6' : 'mb-8'}`}>
                            <motion.img
                                key={mounted ? (resolvedTheme === 'dark' ? 'dark' : 'light') : 'light'}
                                initial={{ scale: 0.8, opacity: 0 }}
                                animate={{ scale: 1, opacity: 1 }}
                                transition={{ duration: 1.5, ease: "easeOut" }}
                                src={mounted && resolvedTheme === 'dark' ? '/goals-empty-dark.png' : '/goals-empty.png'}
                                alt="Goals"
                                className={mounted && resolvedTheme === 'dark'
                                    ? "w-80 sm:w-[440px] md:w-[540px] max-w-full h-auto object-contain"
                                    : "w-64 h-auto object-contain"
                                }
                                onError={(e) => {
                                    e.currentTarget.src = "https://images.unsplash.com/photo-1544620347-c4fd4a3d5957?q=80&w=2000"
                                }}
                            />
                        </div>

                        <div className="relative z-10 px-8 w-full text-center">
                            <PageDescription
                                size="md"
                                duration={1.5}
                                direction="right"
                                className="text-black dark:text-white mb-6 font-bold leading-relaxed font-dancing text-lg md:text-xl"
                            >
                                {t.emptyStateQuote}
                            </PageDescription>

                            <div className="block">
                                <p className="text-muted-foreground/80 max-w-sm mx-auto text-[10px] uppercase font-black tracking-[0.4em]">
                                    {t.emptyStateFooter}
                                </p>
                            </div>
                        </div>
                    </div>
                </Reveal>
            )}
        </div>
    )
}

