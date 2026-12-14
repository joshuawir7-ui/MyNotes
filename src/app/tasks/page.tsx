/* eslint-disable */
"use client"
import { getLocalImageSrc } from "@/lib/image-utils"
import { LocalImage } from "@/components/ui/local-image"

import { motion, AnimatePresence, LayoutGroup } from "framer-motion"
import { TypewriterText } from "@/components/ui/typewriter-text"
import { useShallow } from "zustand/react/shallow"
import { useStore, RecurrenceType, Task, SubHabit, getLocalDateString } from "@/lib/store"
import { useState, useRef, useEffect, useMemo, useCallback, memo } from "react"
import { createPortal } from "react-dom"
import { GlassSurface } from "@/components/ui/glass-surface"
import { Plus, Check, Trash2, Camera, X as XIcon, Edit2, Layers, ChevronRight, ChevronDown, History, Pin, Sparkles, RotateCcw, Activity, CircleHelp, Clock, ShieldCheck } from "lucide-react"
import { WeeklyProgressChart } from "@/components/dashboard/weekly-progress-chart"
import { Reveal } from "@/components/ui/reveal"
import { Virtuoso } from "react-virtuoso"

import { translations } from "@/lib/translations"
import { CustomSelect } from "@/components/ui/custom-select"
import { ConfirmationDialog } from "@/components/ui/confirmation-dialog"
import { MobileContextMenu } from "@/components/ui/mobile-context-menu"
import { IconPicker, ICON_MAP } from "@/components/ui/icon-picker"
import { Trophy, Star, PartyPopper, Flame } from "lucide-react"
import { useRouter } from "next/navigation"
import { useProgressiveCount } from "@/hooks/use-progressive-count"
import { DeferredSection } from "@/components/ui/deferred-section"
import { useDeferredBlur } from "@/hooks/use-deferred-blur"
import { lt, pick } from "@/lib/i18n-inline"

const TourTooltip = ({
    children,
    arrowDirection = 'up',
    className = ''
}: {
    children: React.ReactNode,
    arrowDirection?: 'up' | 'down' | 'left' | 'right',
    className?: string
}) => {
    return (
        <motion.div
            initial={{ opacity: 0, scale: 0.95, y: arrowDirection === 'up' ? 10 : -10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95 }}
            transition={{ duration: 1.0, ease: [0.16, 1, 0.3, 1] }}
            className={`absolute z-[110] glass-panel p-5 rounded-3xl border border-zinc-200 dark:border-white/10 bg-white dark:bg-zinc-950 shadow-2xl flex flex-col gap-3 text-left w-full max-w-sm will-change-[transform,opacity] ${className}`}
        >
            {children}
        </motion.div>
    );
};

export default function TasksPage() {
    const tasks = useStore(useShallow(state => state.tasks))
    const addTask = useStore(state => state.addTask)
    const toggleTask = useStore(state => state.toggleTask)
    const deleteTask = useStore(state => state.deleteTask)
    const updateTask = useStore(state => state.updateTask)
    const language = useStore(state => state.language)
    const tourStep = useStore(state => state.tourStep)
    const nextTourStep = useStore(state => state.nextTourStep)
    const endTour = useStore(state => state.endTour)
    const startTour = useStore(state => state.startTour)
    const tourCompleted = useStore(state => state.tourCompleted)
    const router = useRouter()
    const taskGroups = useStore(useShallow(state => state.taskGroups))
    const addTaskGroup = useStore(state => state.addTaskGroup)
    const addTaskToGroup = useStore(state => state.addTaskToGroup)
    const toggleTaskInGroup = useStore(state => state.toggleTaskInGroup)
    const deleteTaskGroup = useStore(state => state.deleteTaskGroup)
    const deleteTaskFromGroup = useStore(state => state.deleteTaskFromGroup)
    const loadAllTasks = useStore(state => state.loadAllTasks)
    const unloadTasks = useStore(state => state.unloadTasks)
    const celebration = useStore(state => state.celebration)
    const clearCelebration = useStore(state => state.clearCelebration)
    const noteTaskKey = useStore(state => {
        const parts: string[] = [];
        for (const note of state.notes) {
            if (!note.blocks) continue;
            for (const block of note.blocks) {
                if (block.type === 'task-list') {
                    const items = Array.isArray(block.content?.items) ? block.content.items : (Array.isArray(block.content) ? block.content : []);
                    for (const item of items) {
                        parts.push(`${note.id}\x00${note.title || ''}\x00${block.id}\x00${item.id}\x00${item.checked ? 1 : 0}\x00${item.text || ''}`);
                    }
                }
            }
        }
        return parts.join('\x01');
    })
    const updateNote = useStore(state => state.updateNote)
    const focusEffectEnabled = useStore(state => state.focusEffectEnabled)
    const completedOnceHabits = useStore(useShallow(state => state.completedOnceHabits))
    const toggleTaskGroupPin = useStore(state => state.toggleTaskGroupPin)
    const showToast = useStore(state => state.showToast)
    const decrementLostDays = useStore(state => state.decrementLostDays)
    const resetLostDays = useStore(state => state.resetLostDays)
    const t = (translations[language]?.pages?.habits || translations['en'].pages.habits) as any
    const common = (translations[language]?.common || translations['en'].common) as any
    const [showCreator, setShowCreator] = useState(false)
    const [showGroupCreator, setShowGroupCreator] = useState(false)
    const [showHistoryModal, setShowHistoryModal] = useState(false)
    const [showNoteTasks, setShowNoteTasks] = useState(false)
    const [lostDaysHabit, setLostDaysHabit] = useState<Task | null>(null)
    const activeLostDaysHabit = useMemo(
        () => (lostDaysHabit ? tasks.find(t => t.id === lostDaysHabit.id) || lostDaysHabit : null),
        [tasks, lostDaysHabit]
    )
    const groupCreatorBlur = useDeferredBlur(showGroupCreator)
    const historyModalBlur = useDeferredBlur(showHistoryModal)
    const lostDaysModalBlur = useDeferredBlur(!!activeLostDaysHabit)
    const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({})

    useEffect(() => {
        const saved = localStorage.getItem('collapsed_task_groups');
        if (saved) {
            try {
                setCollapsedGroups(JSON.parse(saved));
            } catch (e) {
                console.error("Failed to parse collapsed groups", e);
            }
        }
        // Restore note tasks collapsed/expanded state (default: collapsed/false)
        const savedNoteTasksState = localStorage.getItem('note_tasks_expanded');
        if (savedNoteTasksState !== null) {
            setShowNoteTasks(savedNoteTasksState === 'true');
        }
    }, [])

    const toggleGroupCollapse = (groupId: string) => {
        setCollapsedGroups(prev => {
            const next = {
                ...prev,
                [groupId]: !prev[groupId]
            };
            localStorage.setItem('collapsed_task_groups', JSON.stringify(next));
            return next;
        });
    }
    const [isDeleting, setIsDeleting] = useState<string | null>(null)

    const [editingHabit, setEditingHabit] = useState<Task | null>(null)
    const [isMounted, setIsMounted] = useState(false)

    // Focus Effect State
    const [isFocusEffectActive, setIsFocusEffectActive] = useState(false)
    const [isHighPriorityHighlighted, setIsHighPriorityHighlighted] = useState(false)
    const [aiMovedTaskIds, setAiMovedTaskIds] = useState<Set<string>>(new Set())
    const [aiTypewriteTaskIds, setAiTypewriteTaskIds] = useState<Set<string>>(new Set())

    useEffect(() => {
        const triggerTaskChoreo = (detail: any) => {
            const moved = Array.isArray(detail?.movedTaskIds)
                ? detail.movedTaskIds.filter((id: string) => id && id !== '__pending_task__')
                : []
            const typed = Array.isArray(detail?.typewriteTaskIds)
                ? detail.typewriteTaskIds.filter((id: string) => id && id !== '__pending_task__')
                : []
            if (moved.length > 0) setAiMovedTaskIds(new Set(moved))
            if (typed.length > 0) setAiTypewriteTaskIds(new Set(typed))
            const focusId = typed[0] || moved[0]
            if (focusId) {
                const scrollToHabit = () => {
                    const el = document.querySelector(`[data-task-id="${focusId}"]`)
                    if (el) el.scrollIntoView({ behavior: "smooth", block: "center" })
                }
                setTimeout(scrollToHabit, 160)
                setTimeout(scrollToHabit, 420)
            }
            if (moved.length > 0 || typed.length > 0) {
                setTimeout(() => {
                    setAiMovedTaskIds(new Set())
                    setAiTypewriteTaskIds(new Set())
                }, 2600)
            }
        }
        const handler = (e: Event) => {
            triggerTaskChoreo((e as CustomEvent)?.detail || {})
        }
        window.addEventListener("mynotes:ai-choreography", handler)
        const pending = (window as any).__mynotesPendingChoreo
        if (pending && Date.now() - pending.ts < 4500 && ((pending.meta?.movedTaskIds?.length || 0) > 0 || (pending.meta?.typewriteTaskIds?.length || 0) > 0)) {
            triggerTaskChoreo(pending.meta)
        }
        return () => window.removeEventListener("mynotes:ai-choreography", handler)
    }, [])
    const highPrioritySectionRef = useRef<HTMLDivElement>(null)
    const creatorScrollContainerRef = useRef<HTMLDivElement>(null)
    const tourTargetRefs = useRef<Record<string, HTMLDivElement | null>>({})
    const activeDaysTooltipRef = useRef<HTMLDivElement>(null)

    // Group Creator State
    const [groupTitle, setGroupTitle] = useState("")
    const [groupColor, setGroupColor] = useState("#8b5cf6")
    const [newTaskTitle, setNewTaskTitle] = useState<Record<string, string>>({})

    const [renderLimit, setRenderLimit] = useState(4)

    useEffect(() => {
        loadAllTasks()
        setIsMounted(true)
        const timer = setTimeout(() => {
            setRenderLimit(9999)
        }, 300)
        return () => {
            clearTimeout(timer)
            unloadTasks()
        }
    }, [loadAllTasks, unloadTasks])

    // Form State
    const [title, setTitle] = useState("")
    const [icon, setIcon] = useState("Activity")
    const [recurrence, setRecurrence] = useState<RecurrenceType>("Daily")
    const [frequency, setFrequency] = useState(1)
    const [tempPhotos, setTempPhotos] = useState<string[]>([])
    const [activeDays, setActiveDays] = useState<number[]>([1, 2, 3, 4, 5, 6, 0]) // Mon-Sun
    const [energyLevel, setEnergyLevel] = useState<'High' | 'Medium' | 'Low'>('Medium')
    const [habitType, setHabitType] = useState<'good' | 'bad'>('good')
    const [countLostDays, setCountLostDays] = useState(false)
    const [timerMode, setTimerMode] = useState<'none' | 'measured' | 'discipline'>('none')
    const [timerDurationMinutes, setTimerDurationMinutes] = useState<number>(30)
    const [timerDurationInput, setTimerDurationInput] = useState<string>("")
    const [disciplineCheckInMinutes, setDisciplineCheckInMinutes] = useState<number | null>(null)
    const [customCheckInMode, setCustomCheckInMode] = useState(false)
    const [subHabits, setSubHabits] = useState<SubHabit[]>([])
    const [newSubHabitTitle, setNewSubHabitTitle] = useState("")
    const [isIconPickerOpen, setIsIconPickerOpen] = useState(false)
    const [isFrequencySelectOpen, setIsFrequencySelectOpen] = useState(false)

    // Onboarding Guided Tour States
    const placeholderExamples = useMemo(() => {
        if (language === 'es') {
            return [
                "Leer 30m al día",
                "Entrenar",
                "Tomar agua",
                "Reflexionar",
                "Orar con Dios",
                "Saludar a la Familia"
            ]
        } else if (language === 'zh') {
            return [
                "每天阅读 30 分钟",
                "锻炼身体",
                "多喝水",
                "自我反思",
                "冥想静心",
                "问候家人"
            ]
        } else {
            return [
                "Read 30m a day",
                "Work out",
                "Drink water",
                "Reflect",
                "Pray to God",
                "Greet the family"
            ]
        }
    }, [language])

    const [placeholderIndex, setPlaceholderIndex] = useState(0)

    useEffect(() => {
        const interval = setInterval(() => {
            if (document.visibilityState === 'visible') {
                setPlaceholderIndex((prev) => (prev + 1) % placeholderExamples.length)
            }
        }, 2000)
        return () => clearInterval(interval)
    }, [placeholderExamples])

    const [showActiveDaysTooltip, setShowActiveDaysTooltip] = useState(false)

    useEffect(() => {
        if (tourStep === 4) {
            setShowActiveDaysTooltip(false)
            const timer = setTimeout(() => {
                setShowActiveDaysTooltip(true)
            }, 7000)
            return () => clearTimeout(timer)
        } else {
            setShowActiveDaysTooltip(false)
        }
    }, [tourStep])

    useEffect(() => {
        if (tourStep !== null && tourStep >= 8 && tourStep <= 10) {
            const timer = setTimeout(() => {
                if (tourStep === 10) {
                    endTour();
                } else {
                    nextTourStep();
                }
            }, 3500);
            return () => clearTimeout(timer);
        }
    }, [tourStep, nextTourStep, endTour]);

    useEffect(() => {
        if (tourStep !== null && [2, 3, 4, 5, 6].includes(tourStep)) {
            if (tourStep === 4 && showActiveDaysTooltip) return;
            const scrollToStep = () => {
                const container = creatorScrollContainerRef.current;
                const target = tourTargetRefs.current[String(tourStep)];
                if (container && target) {
                    const containerRect = container.getBoundingClientRect();
                    const targetRect = target.getBoundingClientRect();
                    const desiredTop = container.scrollTop + (targetRect.top - containerRect.top) - 24;
                    container.scrollTo({
                        top: Math.max(0, desiredTop),
                        behavior: 'smooth'
                    });
                }
            };
            const t1 = setTimeout(scrollToStep, 120);
            const t2 = setTimeout(scrollToStep, 320);
            return () => {
                clearTimeout(t1);
                clearTimeout(t2);
            };
        } else if (tourStep === 7) {
            const scrollBottom = () => {
                const container = creatorScrollContainerRef.current;
                if (container) {
                    container.scrollTo({
                        top: Math.max(0, container.scrollHeight - container.clientHeight),
                        behavior: 'smooth'
                    });
                }
            };
            const t1 = setTimeout(scrollBottom, 80);
            const t2 = setTimeout(scrollBottom, 260);
            return () => {
                clearTimeout(t1);
                clearTimeout(t2);
            };
        }
    }, [tourStep, showActiveDaysTooltip]);

    useEffect(() => {
        if (tourStep === 4 && showActiveDaysTooltip) {
            const scrollToActiveDays = () => {
                const container = creatorScrollContainerRef.current;
                const target = tourTargetRefs.current['activeDays'] || activeDaysTooltipRef.current;
                if (container && target) {
                    const containerRect = container.getBoundingClientRect();
                    const targetRect = target.getBoundingClientRect();
                    const desiredTop = container.scrollTop + (targetRect.top - containerRect.top) - 24;
                    container.scrollTo({
                        top: Math.max(0, desiredTop),
                        behavior: 'smooth'
                    });
                }
            };
            const t1 = setTimeout(scrollToActiveDays, 80);
            const t2 = setTimeout(scrollToActiveDays, 260);
            return () => {
                clearTimeout(t1);
                clearTimeout(t2);
            };
        }
    }, [tourStep, showActiveDaysTooltip]);

    useEffect(() => {
        if (recurrence === 'Monthly') {
            setActiveDays([1])
        } else if (recurrence === 'Once') {
            setActiveDays([1, 2, 3, 4, 5, 6, 0])
        } else {
            setActiveDays([1, 2, 3, 4, 5, 6, 0])
        }
    }, [recurrence])

    const startEditHabit = (habit: Task) => {
        setEditingHabit(habit)
        setTitle(habit.title)
        setIcon(habit.icon || "Activity")
        setRecurrence(habit.recurrence || "Daily")
        setFrequency(habit.frequency || 1)
        setTempPhotos(habit.photos || [])
        setActiveDays(habit.activeDays || [1, 2, 3, 4, 5, 6, 0])
        setEnergyLevel(habit.energyLevel || "Medium")
        setHabitType(habit.habitType || 'good')
        setCountLostDays(habit.countLostDays || false)
        setTimerMode(habit.timerMode || 'none')
        setTimerDurationMinutes(habit.timerDurationMinutes || 30)
        setTimerDurationInput(habit.timerDurationMinutes ? `${habit.timerDurationMinutes}:00` : "")
        const existingCheckIn = habit.disciplineCheckInMinutes ?? null
        setDisciplineCheckInMinutes(existingCheckIn)
        setCustomCheckInMode(Boolean(existingCheckIn && existingCheckIn !== 5 && existingCheckIn !== 10))
        setSubHabits(Array.isArray(habit.subHabits) ? habit.subHabits : [])
        setNewSubHabitTitle("")
        setShowCreator(true)
    }

    const habits = useMemo(() => {
        const todayStr = getLocalDateString()
        return tasks.filter(t => t.isHabit && (!t.dueDate || t.dueDate <= todayStr))
    }, [tasks])

    const habitsByPriority = useMemo(() => {
        const priorityGroups = { High: [] as Task[], Medium: [] as Task[], Low: [] as Task[] }
        habits.forEach((h: Task) => {
            const level = h.energyLevel || 'Medium'
            if (level === 'High') priorityGroups.High.push(h)
            else if (level === 'Low') priorityGroups.Low.push(h)
            else priorityGroups.Medium.push(h)
        })
        return priorityGroups
    }, [habits])
    const habitsByPriorityRef = useRef(habitsByPriority)
    habitsByPriorityRef.current = habitsByPriority

    const progressiveLimitHigh = useProgressiveCount(habitsByPriority.High.length, 'High', 8, 6)
    const progressiveLimitMed = useProgressiveCount(habitsByPriority.Medium.length, 'Medium', 8, 6)
    const progressiveLimitLow = useProgressiveCount(habitsByPriority.Low.length, 'Low', 8, 6)

    const activeHabitsMemo = useMemo(() => tasks.filter(t => t.isHabit), [tasks])

    const habitHistory = useMemo(() => {
        const now = new Date()
        const todayStr = getLocalDateString(now)
        const yesterdayDate = new Date(now.getTime() - 24 * 60 * 60 * 1000)
        const yesterdayStr = getLocalDateString(yesterdayDate)

        // 1. Gather check dates for the last 7 days and precompile labels
        const checkDates = new Set<string>()
        const dateLabels: Record<string, string> = {}
        const itemsByDate: Record<string, { habitTitle: string, time: string, timestamp: number }[]> = {}

        for (let i = 0; i < 7; i++) {
            const d = new Date()
            d.setDate(now.getDate() - i)
            const dateStr = getLocalDateString(d)
            checkDates.add(dateStr)
            itemsByDate[dateStr] = []

            if (dateStr === todayStr) {
                dateLabels[dateStr] = lt(language, 'Hoy', 'Today')
            } else if (dateStr === yesterdayStr) {
                dateLabels[dateStr] = lt(language, 'Ayer', 'Yesterday')
            } else {
                const options: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'short' }
                let label = d.toLocaleDateString(lt(language, 'es-ES', 'en-US'), options)
                label = label.charAt(0).toUpperCase() + label.slice(1)
                dateLabels[dateStr] = label
            }
        }

        // 2. Scan tasks and their completions in ONE pass
        tasks.forEach((task) => {
            if ((task.isHabit || task.recurrence !== 'None') && task.completionTimes) {
                task.completionTimes.forEach((ct) => {
                    if (typeof ct === 'string' && ct.length >= 10) {
                        const ctDate = new Date(ct)
                        const ctDateStr = isNaN(ctDate.getTime()) ? ct.substring(0, 10) : getLocalDateString(ctDate)

                        if (checkDates.has(ctDateStr)) {
                            let timeStr = "00:00"
                            if (!isNaN(ctDate.getTime())) {
                                timeStr = ctDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })
                            } else if (ct.length >= 16) {
                                timeStr = ct.substring(11, 16)
                            }

                            let ts = !isNaN(ctDate.getTime()) ? ctDate.getTime() : 0

                            itemsByDate[ctDateStr].push({
                                habitTitle: task.title,
                                time: timeStr,
                                timestamp: ts
                            })
                        }
                    }
                })
            }
        })

        // Also add completed Once habits
        if (Array.isArray(completedOnceHabits)) {
            completedOnceHabits.forEach((coh) => {
                if (coh.completedAt && typeof coh.completedAt === 'string' && coh.completedAt.length >= 10) {
                    const cohDate = new Date(coh.completedAt)
                    const ctDateStr = isNaN(cohDate.getTime()) ? coh.completedAt.substring(0, 10) : getLocalDateString(cohDate)
                    if (checkDates.has(ctDateStr)) {
                        let timeStr = "00:00"
                        if (!isNaN(cohDate.getTime())) {
                            timeStr = cohDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })
                        } else if (coh.completedAt.length >= 16) {
                            timeStr = coh.completedAt.substring(11, 16)
                        }
                        let ts = !isNaN(cohDate.getTime()) ? cohDate.getTime() : 0

                        itemsByDate[ctDateStr].push({
                            habitTitle: coh.title,
                            time: timeStr,
                            timestamp: ts
                        })
                    }
                }
            })
        }

        // 3. Assemble and sort the history list in chronological order of last 7 days (today first)
        const history: { dateStr: string, label: string, items: { habitTitle: string, time: string, timestamp: number }[] }[] = []

        for (let i = 0; i < 7; i++) {
            const d = new Date()
            d.setDate(now.getDate() - i)
            const dateStr = getLocalDateString(d)
            const items = itemsByDate[dateStr]

            if (items.length > 0) {
                items.sort((a, b) => b.timestamp - a.timestamp)
                history.push({
                    dateStr,
                    label: dateLabels[dateStr],
                    items
                })
            }
        }

        return history
    }, [tasks, language, completedOnceHabits])

    const handleToggleTask = useCallback((habit: Task) => {
        const today = getLocalDateString()
        const isCompleted = habit.completedDates && Array.isArray(habit.completedDates) ? habit.completedDates.includes(today) : habit.completed

        const isUnlockedToday = Array.isArray(habit.disciplineUnlockedDates) && habit.disciplineUnlockedDates.includes(today)
        if (!isCompleted && habit.timerMode === 'discipline' && !isUnlockedToday) {
            useStore.getState().openHabitTimerModal(habit.id)
            return
        }

        if (!isCompleted && focusEffectEnabled && (habit.energyLevel === 'Medium' || habit.energyLevel === 'Low')) {
            const isTaskCompleted = (h: Task) => h.completedDates && Array.isArray(h.completedDates) ? h.completedDates.includes(today) : h.completed
            const currentByPriority = habitsByPriorityRef.current

            const medLowTasks = [...currentByPriority.Medium, ...currentByPriority.Low]
            const totalMedLow = medLowTasks.length

            // Calculate how many med/low are completed (including this one being checked right now)
            const completedMedLow = medLowTasks.filter(isTaskCompleted).length + 1

            const threshold = Math.max(1, Math.ceil(totalMedLow / 2))

            // Calculate how many high are completed
            const completedHigh = currentByPriority.High.filter(isTaskCompleted).length

            if (completedMedLow >= threshold && completedHigh === 0 && currentByPriority.High.length > 0) {
                if (typeof navigator !== 'undefined' && navigator.vibrate) {
                    try {
                        navigator.vibrate([100, 50, 100, 50, 100]);
                    } catch (e) {
                        // Ignore haptic feedback errors
                    }
                }

                setIsFocusEffectActive(true)
                setIsHighPriorityHighlighted(true)

                setTimeout(() => {
                    if (highPrioritySectionRef.current) {
                        highPrioritySectionRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' })
                    }
                }, 100)

                setTimeout(() => setIsFocusEffectActive(false), 1000)
                setTimeout(() => setIsHighPriorityHighlighted(false), 3000)
            }
        }

        toggleTask(habit.id)
        const toastMsg = isCompleted
            ? (lt(language, "Hábito/Tarea pendiente", "Habit/Task pending"))
            : habit.habitType === 'bad'
                ? (() => {
                    const badHabitMessagesEs = ["Bien hecho", "Mal hábito evitado", "¡Así se hace!"]
                    const badHabitMessagesEn = ["Well done!", "Bad habit avoided!", "That's the way!"]
                    const badHabitMessagesZh = ["干得好！", "成功克制坏习惯！", "继续保持！"]
                    const randomIndex = Math.floor(Math.random() * badHabitMessagesEs.length)
                    return language === 'es' ? badHabitMessagesEs[randomIndex] : language === 'zh' ? badHabitMessagesZh[randomIndex] : badHabitMessagesEn[randomIndex]
                })()
                : (lt(language, "Hábito/Tarea completado", "Habit/Task completed"))
        const toastType = isCompleted ? "info" : "success"
        if (typeof window !== 'undefined' && 'requestAnimationFrame' in window) {
            requestAnimationFrame(() => showToast(toastMsg, toastType))
        } else {
            showToast(toastMsg, toastType)
        }
        if (!isCompleted && tourStep === 8) {
            nextTourStep()
        }
    }, [focusEffectEnabled, toggleTask, showToast, language, tourStep, nextTourStep])

    const noteTasksGroup = useMemo(() => {
        if (!noteTaskKey) return [];
        const allTasks: { noteId: string, blockId: string, taskId: string, title: string, completed: boolean, noteTitle: string }[] = [];
        for (const row of noteTaskKey.split('\x01')) {
            const [noteId, rawNoteTitle, blockId, taskId, checkedStr, rawText] = row.split('\x00');
            let text = rawText || '';
            if (typeof text === 'string') {
                text = text.replace(/<[^>]*>?/gm, '');
                text = text.replace(/&nbsp;/g, ' ').replace(/&nbsp/g, ' ').replace(/\u00A0/g, ' ');
            }
            if (text.trim() === '') text = 'Tarea sin nombre';
            allTasks.push({
                noteId,
                blockId,
                taskId,
                title: text,
                completed: checkedStr === '1',
                noteTitle: rawNoteTitle || t.untitled || 'Nota sin título'
            });
        }
        return allTasks;
    }, [noteTaskKey, t.untitled]);

    const handleCreateHabit = (e: React.FormEvent) => {
        e.preventDefault()
        if (!title) return

        const normalizedDuration = Math.max(1, Number(timerDurationMinutes) || 30)
        const normalizedCheckIn = timerMode === 'discipline' && disciplineCheckInMinutes && disciplineCheckInMinutes > 0
            ? Math.max(1, Math.min(normalizedDuration, Number(disciplineCheckInMinutes)))
            : null

        if (editingHabit) {
            updateTask(editingHabit.id, {
                title,
                icon,
                energyLevel,
                recurrence,
                frequency,
                photos: tempPhotos,
                activeDays,
                habitType,
                countLostDays,
                timerMode,
                timerDurationMinutes: timerMode !== 'none' ? normalizedDuration : undefined,
                disciplineCheckInMinutes: timerMode === 'discipline' ? normalizedCheckIn : null,
                subHabits
            })
            setEditingHabit(null)
            showToast(lt(language, "Hábito/Tarea actualizado", "Habit/Task updated"), "success")
        } else {
            addTask({
                title,
                icon,
                energyLevel,
                projectId: 'p2', // Default to Habits project
                recurrence,
                isHabit: true,
                frequency,
                photos: tempPhotos,
                activeDays,
                habitType,
                countLostDays,
                timerMode,
                timerDurationMinutes: timerMode !== 'none' ? normalizedDuration : undefined,
                disciplineCheckInMinutes: timerMode === 'discipline' ? normalizedCheckIn : null,
                subHabits
            } as any)
            showToast(lt(language, "Hábito/Tarea creado", "Habit/Task created"), "success")
        }
        setTitle("")
        setIcon("Activity")
        setTempPhotos([])
        setActiveDays([1, 2, 3, 4, 5, 6, 0])
        setHabitType('good')
        setCountLostDays(false)
        setTimerMode('none')
        setTimerDurationMinutes(30)
        setTimerDurationInput("")
        setDisciplineCheckInMinutes(null)
        setCustomCheckInMode(false)
        setSubHabits([])
        setNewSubHabitTitle("")
        setShowCreator(false)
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

    const recurrenceOptions = [
        { label: common.recurrence.daily, value: "Daily" },
        { label: common.recurrence.weekly, value: "Weekly" },
        { label: common.recurrence.monthly, value: "Monthly" },
        { label: common.recurrence.once, value: "Once" }
    ]

    // In a real app, this would be calculated from 'completedDates' for all habits combined or similar metrics.
    const getMissedDays = (task: any) => {
        return task.missed || 0
    }

    return (
        <div className="p-6 h-full container mx-auto max-w-5xl flex flex-col gap-8 pb-20 relative min-h-screen">
            {/* Ambient Background Gradients */}
            <div className="fixed top-0 left-0 w-full h-full overflow-hidden pointer-events-none z-0" />

            <style>{`
                @keyframes screenShake {
                    0% { transform: translate3d(1px, 1px, 0) rotate(0deg); }
                    10% { transform: translate3d(-2px, -2px, 0) rotate(-1deg); }
                    20% { transform: translate3d(-3px, 0px, 0) rotate(1deg); }
                    30% { transform: translate3d(3px, 2px, 0) rotate(0deg); }
                    40% { transform: translate3d(1px, -1px, 0) rotate(1deg); }
                    50% { transform: translate3d(-1px, 2px, 0) rotate(-1deg); }
                    60% { transform: translate3d(-3px, 1px, 0) rotate(0deg); }
                    70% { transform: translate3d(3px, 1px, 0) rotate(-1deg); }
                    80% { transform: translate3d(-1px, -1px, 0) rotate(1deg); }
                    90% { transform: translate3d(1px, 2px, 0) rotate(0deg); }
                    100% { transform: translate3d(1px, -2px, 0) rotate(-1deg); }
                }
                .shake-effect {
                    animation: screenShake 0.5s cubic-bezier(.36,.07,.19,.97) both;
                    backface-visibility: hidden;
                    perspective: 1000px;
                    will-change: transform;
                }
                .focus-priority-transition {
                    transition: transform 0.5s cubic-bezier(0.16, 1, 0.3, 1), 
                                filter 0.5s cubic-bezier(0.16, 1, 0.3, 1), 
                                opacity 0.5s cubic-bezier(0.16, 1, 0.3, 1);
                    will-change: transform, opacity;
                    transform: translate3d(0, 0, 0);
                    backface-visibility: hidden;
                }
                .gpu-accelerated {
                    transform: translate3d(0, 0, 0);
                    backface-visibility: hidden;
                    perspective: 1000px;
                }
                @keyframes pulsePurpleGreen {
                    0%, 100% {
                        background-color: var(--primary);
                        box-shadow: 0 0 10px color-mix(in srgb, var(--primary) 45%, transparent);
                    }
                    50% {
                        background-color: #22c55e; /* Green */
                        box-shadow: 0 0 20px rgba(34, 197, 94, 0.7);
                    }
                }
                .animate-pulse-purple-green {
                    animation: pulsePurpleGreen 2s infinite ease-in-out !important;
                }
                @keyframes pulseGreenPurpleBorder {
                    0%, 100% {
                        border-color: #ffffff;
                        box-shadow: 0 0 14px rgba(255, 255, 255, 0.85), 0 0 4px rgba(0, 0, 0, 0.25);
                    }
                    50% {
                        border-color: rgba(255, 255, 255, 0.45);
                        box-shadow: 0 0 10px rgba(255, 255, 255, 0.35);
                    }
                }
                .animate-pulse-green-purple-border {
                    animation: pulseGreenPurpleBorder 1.5s infinite ease-in-out !important;
                }
                .neon-glow {
                    box-shadow: 0 0 15px color-mix(in srgb, var(--primary) 35%, transparent), inset 0 0 15px color-mix(in srgb, var(--primary) 18%, transparent);
                }
                .neon-glow-red {
                    box-shadow: 0 0 15px rgba(239, 68, 68, 0.4), inset 0 0 15px rgba(239, 68, 68, 0.2);
                }
                @keyframes habitCheckPop {
                    0% { transform: scale(0.86); }
                    55% { transform: scale(1.12); }
                    100% { transform: scale(1); }
                }
                @keyframes habitIconIn {
                    0% { transform: scale(0.35) rotate(-35deg); opacity: 0; }
                    100% { transform: scale(1) rotate(0deg); opacity: 1; }
                }
                @keyframes habitRipple {
                    0% { transform: scale(0.85); opacity: 0.45; }
                    100% { transform: scale(2.15); opacity: 0; }
                }
                .habit-check-pop {
                    animation: habitCheckPop 240ms cubic-bezier(0.34, 1.56, 0.64, 1);
                }
                .habit-icon-in {
                    animation: habitIconIn 220ms cubic-bezier(0.34, 1.56, 0.64, 1);
                }
                .habit-ripple-anim {
                    animation: habitRipple 480ms ease-out forwards;
                }
            `}</style>

            <div className={`relative z-10 w-full flex flex-col gap-8 gpu-accelerated ${isFocusEffectActive ? 'shake-effect' : ''}`}>
                <Reveal margin="0px" duration={0.4} className={`relative transition-all duration-300 ${tourStep === 1 ? 'z-50' : 'z-10'}`}>
                    <header className="flex flex-col md:flex-row items-center justify-between gap-6 text-center md:text-left">
                        <div className="flex flex-col items-center md:items-start">
                            <h1 className="text-3xl font-black tracking-tighter font-dancing-mobile">
                                {t.title}
                            </h1>
                            <p className="text-muted-foreground hidden md:block">{t.description}</p>
                        </div>
                        <div className="flex flex-col md:flex-row gap-3 w-full md:w-auto relative z-40">
                            <button
                                onClick={() => setShowGroupCreator(true)}
                                className="w-full md:w-auto px-6 py-3 bg-indigo-600 text-white rounded-2xl font-bold hover:scale-105 transition-all flex items-center justify-center gap-2 shadow-xl shadow-indigo-600/20"
                            >
                                <Layers className="w-5 h-5" /> {t.addTaskGroup}
                            </button>
                            <button
                                id="btn-new-habit"
                                onClick={() => {
                                    setEditingHabit(null)
                                    setTitle("")
                                    setIcon("Activity")
                                    setRecurrence("Daily")
                                    setFrequency(1)
                                    setTempPhotos([])
                                    setActiveDays([1, 2, 3, 4, 5, 6, 0])
                                    setEnergyLevel("Medium")
                                    setHabitType('good')
                                    setShowCreator(true)
                                    if (tourStep === 1) {
                                        nextTourStep()
                                    }
                                }}
                                className={`w-full md:w-auto px-6 py-3 bg-primary text-primary-foreground rounded-2xl font-bold hover:scale-105 transition-all flex items-center justify-center gap-2 shadow-xl shadow-primary/20 ${tourStep === 1 ? 'animate-pulse-green-purple-border border-2 border-dashed' : ''
                                    }`}
                            >
                                <Plus className="w-5 h-5" /> {t.newHabit}
                            </button>

                            {isMounted && tourStep === 1 && (
                                <motion.div
                                    initial={{ opacity: 0, scale: 0.95, y: 10 }}
                                    animate={{ opacity: 1, scale: 1, y: 0 }}
                                    exit={{ opacity: 0, scale: 0.95, y: 10 }}
                                    transition={{ duration: 1.0, ease: [0.16, 1, 0.3, 1] }}
                                    className="absolute top-full right-0 mt-3 z-[100] w-full max-w-sm glass-panel p-5 rounded-3xl border border-zinc-200 dark:border-white/10 bg-white dark:bg-zinc-950 shadow-2xl flex flex-col gap-3 text-center will-change-[transform,opacity,filter]"
                                >
                                    <p className="text-zinc-800 dark:text-zinc-200 text-sm font-semibold leading-relaxed">
                                        {lt(language, "Empecemos creando un hábito o tarea diaria, puede ser algo que hagas todos los días y no quieras que se olvide, y sepas cuando ya lo has hecho", "Let's start by creating a habit or daily task, it can be something you do every day and don't want to forget, so you know when you've done it")}
                                    </p>
                                    <p className="text-sm font-extrabold text-primary">
                                        {lt(language, "Verás que te gustará", "You will love it!")}
                                    </p>
                                    <button
                                        onClick={() => {
                                            setEditingHabit(null)
                                            setTitle("")
                                            setIcon("Activity")
                                            setRecurrence("Daily")
                                            setFrequency(1)
                                            setTempPhotos([])
                                            setActiveDays([1, 2, 3, 4, 5, 6, 0])
                                            setEnergyLevel("Medium")
                                            setHabitType('good')
                                            setShowCreator(true)
                                            nextTourStep()
                                        }}
                                        className="w-full py-2.5 bg-primary text-primary-foreground text-xs font-black uppercase tracking-widest rounded-xl hover:scale-105 active:scale-95 transition-all shadow-md shadow-primary/20 cursor-pointer"
                                    >
                                        {lt(language, "Comenzar", "Start")}
                                    </button>
                                </motion.div>
                            )}
                        </div>
                    </header>
                </Reveal>




                {/* Task Groups Section */}




                {/* Task Groups Section */}
                <AnimatePresence>
                    {((taskGroups || []).length > 0 || noteTasksGroup.length > 0) && (
                        <Reveal delay={0.05} margin="0px" duration={0.4}>
                            <div className="space-y-4">
                                <h2 className="text-xl font-bold flex items-center gap-2">
                                    {t.taskGroups}
                                    <span className="text-xs font-normal text-muted-foreground bg-white/5 px-2 py-0.5 rounded-full">{(taskGroups || []).length + (noteTasksGroup.length > 0 ? 1 : 0)}</span>
                                </h2>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    {(taskGroups || []).map((group, index) => {
                                        const completed = group.tasks.filter(t => t.completed).length;
                                        const total = group.tasks.length;
                                        const progress = total === 0 ? 0 : Math.round((completed / total) * 100);
                                        const isCollapsed = collapsedGroups[group.id] || false;
                                        const isSingleLast = (taskGroups || []).length % 2 !== 0 && index === (taskGroups || []).length - 1;

                                        return (
                                            <motion.div
                                                key={group.id}
                                                initial={{ opacity: 0, y: 10 }}
                                                animate={{ opacity: 1, y: 0 }}
                                                className={`glass-panel p-6 rounded-2xl border border-white/5 space-y-4 relative overflow-hidden ${isSingleLast ? "md:col-span-2 md:justify-self-center w-full md:max-w-[calc(50%-8px)]" : ""
                                                    }`}
                                            >
                                                <div className="absolute top-0 left-0 w-full h-1" style={{ backgroundColor: group.color }} />

                                                <div
                                                    className="flex justify-between items-center cursor-pointer select-none"
                                                    onClick={() => toggleGroupCollapse(group.id)}
                                                >
                                                    <div className="flex-1 min-w-0">
                                                        <div className="flex items-center gap-2 flex-wrap">
                                                            <h3 className="font-bold text-lg flex items-center gap-2 truncate">
                                                                {group.title}
                                                                <ChevronDown className={`w-4 h-4 shrink-0 transition-transform duration-300 ease-out ${isCollapsed ? '-rotate-90' : ''}`} />
                                                            </h3>
                                                            <button
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    toggleTaskGroupPin(group.id);
                                                                }}
                                                                className={`p-1.5 rounded-lg transition-all shrink-0 ${group.isPinned ? 'text-indigo-400 bg-indigo-500/10 scale-105' : 'text-muted-foreground/60 hover:text-indigo-400 hover:bg-white/5 hover:scale-105 active:scale-95'}`}
                                                                title={group.isPinned ? "Desfijar grupo" : "Fijar grupo"}
                                                            >
                                                                <Pin className={`w-4 h-4 transition-all ${group.isPinned ? 'fill-indigo-400 rotate-45' : 'rotate-0'}`} />
                                                            </button>
                                                        </div>
                                                        <p className="text-xs text-muted-foreground">{t.tasksCompletedCount.replace('{completed}', completed.toString()).replace('{total}', total.toString())}</p>
                                                    </div>
                                                    <div className="relative w-12 h-12 shrink-0">
                                                        <svg className="w-full h-full transform -rotate-90">
                                                            <circle cx="24" cy="24" r="20" stroke="currentColor" strokeWidth="4" fill="transparent" className="text-white/5" />
                                                            <motion.circle
                                                                cx="24" cy="24" r="20"
                                                                stroke={group.color}
                                                                strokeWidth="4"
                                                                fill="transparent"
                                                                strokeDasharray={125.6}
                                                                initial={{ strokeDashoffset: 125.6 }}
                                                                animate={{ strokeDashoffset: 125.6 - (progress / 100) * 125.6 }}
                                                                transition={{ duration: 1, ease: "easeOut" }}
                                                            />
                                                        </svg>
                                                        <div className="absolute inset-0 flex items-center justify-center text-[10px] font-bold">
                                                            {progress}%
                                                        </div>
                                                    </div>
                                                </div>

                                                <AnimatePresence initial={false}>
                                                    {!isCollapsed && (
                                                        <motion.div
                                                            initial={{ height: 0, opacity: 0 }}
                                                            animate={{ height: "auto", opacity: 1 }}
                                                            exit={{ height: 0, opacity: 0 }}
                                                            transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                                                            className="overflow-hidden"
                                                        >
                                                            <div className="space-y-4 pt-2">
                                                                <div className="space-y-2">
                                                                    {group.tasks.map(task => (
                                                                        <MobileContextMenu
                                                                            key={task.id}
                                                                            title={task.title}
                                                                            onDelete={() => {
                                                                                deleteTaskFromGroup(group.id, task.id);
                                                                                showToast(lt(language, "Tarea eliminada", "Task deleted"), "info");
                                                                            }}
                                                                        >
                                                                            <div
                                                                                className="flex items-center justify-between group/task cursor-pointer p-1 rounded-lg hover:bg-white/5 transition-all"
                                                                                onClick={() => {
                                                                                    toggleTaskInGroup(group.id, task.id);
                                                                                    const nextVal = !task.completed;
                                                                                    showToast(pick(language, {
                                                                                        es: nextVal ? "Tarea completada" : "Tarea pendiente",
                                                                                        en: nextVal ? "Task completed" : "Task pending",
                                                                                        zh: nextVal ? "任务已完成" : "任务待办"
                                                                                    }), nextVal ? "success" : "info");
                                                                                }}
                                                                            >
                                                                                <div className="flex items-center gap-3">
                                                                                    <div
                                                                                        className={`w-6 h-6 rounded-lg border-2 transition-all flex items-center justify-center shadow-sm ${task.completed ? 'bg-indigo-500 border-indigo-500 text-white' : 'bg-white/5 border-white/20 group-hover/task:border-indigo-500 group-hover/task:scale-110'}`}
                                                                                    >
                                                                                        {task.completed && <Check className="w-3.5 h-3.5" />}
                                                                                    </div>
                                                                                    <span className={`text-base font-semibold tracking-tight transition-all ${task.completed ? 'text-muted-foreground line-through opacity-50' : 'text-foreground'}`}>{task.title}</span>
                                                                                </div>
                                                                                <button
                                                                                    onClick={(e) => {
                                                                                        e.stopPropagation();
                                                                                        deleteTaskFromGroup(group.id, task.id);
                                                                                        showToast(lt(language, "Tarea eliminada", "Task deleted"), "info");
                                                                                    }}
                                                                                    className="opacity-0 group-hover/task:opacity-100 p-1 text-red-400 hover:bg-red-400/10 rounded transition-all"
                                                                                >
                                                                                    <Trash2 className="w-3.5 h-3.5" />
                                                                                </button>
                                                                            </div>
                                                                        </MobileContextMenu>
                                                                    ))}
                                                                </div>

                                                                <div className="flex gap-2">
                                                                    <input
                                                                        type="text"
                                                                        placeholder={t.newTaskPlaceholder}
                                                                        value={newTaskTitle[group.id] || ""}
                                                                        onChange={(e) => setNewTaskTitle({ ...newTaskTitle, [group.id]: e.target.value })}
                                                                        onKeyDown={(e) => {
                                                                            if (e.key === 'Enter' && newTaskTitle[group.id]) {
                                                                                addTaskToGroup(group.id, newTaskTitle[group.id]);
                                                                                setNewTaskTitle({ ...newTaskTitle, [group.id]: "" });
                                                                            }
                                                                        }}
                                                                        className="flex-1 bg-white/5 border border-white/10 rounded-xl px-4 py-2 text-sm outline-none focus:border-indigo-500/50 transition-all"
                                                                    />
                                                                    <button
                                                                        onClick={() => {
                                                                            deleteTaskGroup(group.id);
                                                                            showToast(lt(language, "Grupo de tareas eliminado", "Task group deleted"), "info");
                                                                        }}
                                                                        className="p-2 text-muted-foreground hover:text-red-400 transition-colors"
                                                                        title={t.deleteGroup}
                                                                    >
                                                                        <Trash2 className="w-5 h-5" />
                                                                    </button>
                                                                </div>
                                                            </div>
                                                        </motion.div>
                                                    )}
                                                </AnimatePresence>
                                            </motion.div>
                                        );
                                    })}
                                </div>
                            </div>
                        </Reveal>
                    )}
                </AnimatePresence>

                <Reveal delay={0.1} margin="0px" duration={0.4}>
                    <div className="space-y-4">
                        <div className="flex items-center justify-between">
                            <h2 className="text-xl font-bold flex items-center gap-2">
                                {t.myRoutines}
                                <span className="text-xs font-normal text-muted-foreground bg-white/5 px-2 py-0.5 rounded-full">{habits.length} {t.active}</span>
                            </h2>
                            <div className="flex gap-2">
                                {!tourCompleted && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            router.push('/')
                                            startTour()
                                        }}
                                        className="px-3 py-1.5 bg-primary/10 hover:bg-primary/20 border border-primary/20 rounded-xl text-xs font-bold flex items-center gap-1.5 text-primary hover:text-primary transition-all active:scale-95 shadow-sm cursor-pointer"
                                    >
                                        <CircleHelp className="w-3.5 h-3.5" />
                                        {lt(language, 'Guía', 'Guide')}
                                    </button>
                                )}
                                <button
                                    onClick={() => setShowHistoryModal(true)}
                                    className="px-3 py-1.5 bg-white/5 hover:bg-white/10 border border-white/10 rounded-xl text-xs font-bold flex items-center gap-1.5 text-muted-foreground hover:text-foreground transition-all active:scale-95 shadow-sm"
                                >
                                    <History className="w-3.5 h-3.5" />
                                    {lt(language, 'Historial', 'History')}
                                </button>
                            </div>
                        </div>

                        {habits.length === 0 && isMounted && <p className="text-muted-foreground italic">{t.noHabits}</p>}

                        <div className="flex flex-col gap-8">
                            {!isMounted ? (
                                <div className="space-y-4">
                                    <div className="flex items-center gap-2 px-1">
                                        <div className="w-1.5 h-6 rounded-full bg-zinc-300 dark:bg-zinc-800" />
                                        <div className="h-4 bg-zinc-300 dark:bg-zinc-800 rounded w-24" />
                                    </div>
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                        <HabitCardSkeleton />
                                        <HabitCardSkeleton />
                                    </div>
                                </div>
                            ) : (
                                <LayoutGroup id="ai-habits-priority">
                                    {(['High', 'Medium', 'Low'] as const).map(priority => {
                                        const groupedHabits = habitsByPriority[priority]
                                        if (groupedHabits.length === 0) return null

                                        const priorityInfo = {
                                            High: { label: lt(language, 'Prioridad Alta', 'High Priority'), color: 'text-red-400', icon: 'AlertCircle' },
                                            Medium: { label: lt(language, 'Prioridad Media', 'Medium Priority'), color: 'text-orange-400', icon: 'Activity' },
                                            Low: { label: lt(language, 'Prioridad Baja', 'Low Priority'), color: 'text-blue-400', icon: 'ArrowDown' }
                                        }[priority]

                                        return (
                                            <div
                                                key={priority}
                                                ref={priority === 'High' ? highPrioritySectionRef : null}
                                                className={`space-y-4 focus-priority-transition ${isFocusEffectActive && priority !== 'High' ? 'blur-[2px] grayscale opacity-40 scale-[0.98]' : ''}`}
                                            >
                                                <div className="flex items-center gap-2 px-1">
                                                    <div className={`w-1.5 h-6 rounded-full ${priorityInfo.color.replace('text-', 'bg-')}`} />
                                                    <h3 className={`text-xs font-black uppercase tracking-widest ${priorityInfo.color}`}>
                                                        {priorityInfo.label}
                                                    </h3>
                                                    <span className="text-[10px] text-muted-foreground/50">({groupedHabits.length})</span>
                                                </div>

                                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                                    {(() => {
                                                        const priorityLimit = priority === 'High' ? progressiveLimitHigh : priority === 'Medium' ? progressiveLimitMed : progressiveLimitLow;
                                                        return groupedHabits.slice(0, priorityLimit).map((habit: Task, index) => {
                                                            const today = getLocalDateString();
                                                            const isCompleted = habit.completedDates && Array.isArray(habit.completedDates) ? habit.completedDates.includes(today) : habit.completed;
                                                            const missed = getMissedDays(habit);
                                                            const isSingleLast = groupedHabits.length % 2 !== 0 && index === groupedHabits.length - 1;
                                                            const isAiHit = aiMovedTaskIds.has(habit.id) || aiTypewriteTaskIds.has(habit.id);
                                                            const isAiMoving = aiMovedTaskIds.size > 0;

                                                            return (
                                                                <motion.div
                                                                    key={habit.id}
                                                                    data-task-id={habit.id}
                                                                    layout={isAiMoving ? "position" : false}
                                                                    layoutId={isAiMoving ? `habit-card-${habit.id}` : undefined}
                                                                    initial={isAiHit ? { opacity: 0, y: 16, scale: 0.94 } : false}
                                                                    animate={{ opacity: 1, y: 0, scale: 1 }}
                                                                    transition={{
                                                                        layout: { duration: 0.44, ease: [0.22, 1, 0.36, 1] },
                                                                        duration: 0.38,
                                                                        delay: isAiHit ? Math.min(index, 6) * 0.045 : 0,
                                                                        ease: [0.22, 1, 0.36, 1],
                                                                    }}
                                                                    className={`${isSingleLast ? "md:col-span-2 md:justify-self-center w-full md:max-w-[calc(50%-8px)]" : "w-full"} rounded-xl transition-shadow duration-500 ${aiMovedTaskIds.has(habit.id) ? "ring-2 ring-indigo-500/60 shadow-lg" : ""}`}
                                                                >
                                                                    <HabitCard
                                                                        habit={habit}
                                                                        isCompleted={isCompleted}
                                                                        missed={missed}
                                                                        onEditHabit={startEditHabit}
                                                                        onOpenLostDaysModal={setLostDaysHabit}
                                                                        updateTask={updateTask}
                                                                        setIsDeleting={setIsDeleting}
                                                                        handleToggleTask={handleToggleTask}
                                                                        isHighPriorityHighlighted={isHighPriorityHighlighted}
                                                                        isFocusEffectActive={isFocusEffectActive}
                                                                        isAiTypewriting={aiTypewriteTaskIds.has(habit.id)}
                                                                        priority={priority}
                                                                        language={language}
                                                                        t={t}
                                                                        common={common}
                                                                    />
                                                                </motion.div>
                                                            );
                                                        });
                                                    })()}
                                                </div>
                                            </div>
                                        )
                                    })}
                                </LayoutGroup>
                            )}
                        </div>
                    </div>
                </Reveal>

                {/* Note Tasks Virtual Group */}
                <AnimatePresence>
                    {noteTasksGroup.length > 0 && (
                        <Reveal delay={0.2} margin="0px" duration={0.4}>
                            <motion.div
                                initial={{ opacity: 0, y: 10 }}
                                animate={{ opacity: 1, y: 0 }}
                                className="glass-panel p-6 rounded-2xl border border-white/5 space-y-4 relative overflow-hidden mt-4"
                            >
                                <div className="absolute top-0 left-0 w-full h-1 bg-yellow-500" />

                                <div className="flex justify-between items-center cursor-pointer" onClick={() => {
                                    const next = !showNoteTasks;
                                    setShowNoteTasks(next);
                                    localStorage.setItem('note_tasks_expanded', String(next));
                                }}>
                                    <div>
                                        <h3 className="font-bold text-lg flex items-center gap-2">
                                            {lt(language, 'Tareas de Notas', 'Note Tasks')}
                                            <ChevronDown className={`w-4 h-4 transition-transform ${showNoteTasks ? '' : '-rotate-90'}`} />
                                        </h3>
                                        <p className="text-xs text-muted-foreground">
                                            {t.tasksCompletedCount.replace('{completed}', noteTasksGroup.filter(t => t.completed).length.toString()).replace('{total}', noteTasksGroup.length.toString())}
                                        </p>
                                    </div>
                                    <div className="relative w-12 h-12 shrink-0">
                                        <svg className="w-full h-full transform -rotate-90">
                                            <circle cx="24" cy="24" r="20" stroke="currentColor" strokeWidth="4" fill="transparent" className="text-white/5" />
                                            <motion.circle
                                                cx="24" cy="24" r="20"
                                                stroke="#eab308"
                                                strokeWidth="4"
                                                fill="transparent"
                                                strokeDasharray={125.6}
                                                initial={{ strokeDashoffset: 125.6 }}
                                                animate={{ strokeDashoffset: 125.6 - ((noteTasksGroup.length === 0 ? 0 : Math.round((noteTasksGroup.filter(t => t.completed).length / noteTasksGroup.length) * 100)) / 100) * 125.6 }}
                                                transition={{ duration: 1, ease: "easeOut" }}
                                            />
                                        </svg>
                                        <div className="absolute inset-0 flex items-center justify-center text-[10px] font-bold">
                                            {noteTasksGroup.length === 0 ? 0 : Math.round((noteTasksGroup.filter(t => t.completed).length / noteTasksGroup.length) * 100)}%
                                        </div>
                                    </div>
                                </div>

                                {showNoteTasks && (
                                    <div className="space-y-2 pt-2">
                                        {noteTasksGroup.map(task => (
                                            <div key={`${task.noteId}-${task.taskId}`} className="flex items-center justify-between group/task cursor-pointer p-1 rounded-lg hover:bg-white/5 transition-all" onClick={() => {
                                                const note = useStore.getState().notes.find(n => n.id === task.noteId);
                                                if (note) {
                                                    const newBlocks = note.blocks.map(block => {
                                                        if (block.id === task.blockId) {
                                                            const items = Array.isArray(block.content?.items) ? block.content.items : (Array.isArray(block.content) ? block.content : []);
                                                            const newItems = items.map((item: any) => item.id === task.taskId ? { ...item, checked: !item.checked } : item);
                                                            return { ...block, content: Array.isArray(block.content) ? newItems : { ...block.content, items: newItems } };
                                                        }
                                                        return block;
                                                    });
                                                    updateNote(note.id, note.title, newBlocks);
                                                    showToast(lt(language, "Tarea de nota actualizada", "Note task updated"), "success");
                                                }
                                            }}>
                                                <div className="flex items-center gap-3">
                                                    <div
                                                        className={`w-6 h-6 rounded-lg border-2 transition-all flex items-center justify-center shadow-sm shrink-0 ${task.completed ? 'bg-yellow-500 border-yellow-500 text-white' : 'bg-white/5 border-white/20 group-hover/task:border-yellow-500 group-hover/task:scale-110'}`}
                                                    >
                                                        {task.completed && <Check className="w-3.5 h-3.5" />}
                                                    </div>
                                                    <div className="flex flex-col">
                                                        <span className={`text-sm font-semibold tracking-tight transition-all line-clamp-1 ${task.completed ? 'text-muted-foreground line-through opacity-50' : 'text-foreground'}`}>{task.title}</span>
                                                        <span className="text-[9px] text-muted-foreground uppercase tracking-widest">{task.noteTitle}</span>
                                                    </div>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </motion.div>
                        </Reveal>
                    )}
                </AnimatePresence>

                {/* Stats Chart (Bottom, Full Width, Line Chart) */}
                <Reveal delay={0.3} margin="0px" duration={0.8}>
                    <motion.div
                        initial={{ opacity: 0, y: 40 }}
                        whileInView={{ opacity: 1, y: 0 }}
                        viewport={{ once: true }}
                        transition={{ duration: 1, ease: [0.16, 1, 0.3, 1] }}
                    >
                        <WeeklyProgressChart />
                    </motion.div>
                </Reveal>

                <ConfirmationDialog
                    isOpen={!!isDeleting}
                    onClose={() => setIsDeleting(null)}
                    onConfirm={() => {
                        if (isDeleting) {
                            deleteTask(isDeleting);
                            showToast(lt(language, "Hábito/Tarea eliminado", "Habit/Task deleted"), "info");
                        }
                    }}
                    title={common.confirmDelete || "¿Eliminar esta rutina?"}
                    message={lt(language, "Esta acción no se puede deshacer y perderás tu progreso.", "This action cannot be undone and you will lose your progress.")}
                />

                {/* Lost Days Interactive Popup Modal — portaled to document.body so .gpu-accelerated transform doesn't shift fixed positioning */}
                {isMounted && createPortal(
                    <AnimatePresence>
                        {activeLostDaysHabit && (
                            <div
                                role="dialog"
                                aria-modal="true"
                                aria-labelledby="lost-days-modal-title"
                                className="fixed inset-0 z-[200000] flex items-center justify-center p-4 sm:p-6"
                            >
                                <motion.div
                                    initial={{ opacity: 0 }}
                                    animate={{ opacity: 1 }}
                                    exit={{ opacity: 0 }}
                                    onClick={() => setLostDaysHabit(null)}
                                    className={`absolute inset-0 bg-black/55 ${lostDaysModalBlur ? "backdrop-blur-sm" : ""}`}
                                />
                                <motion.div
                                    initial={{ opacity: 0, y: 12, scale: 0.96 }}
                                    animate={{ opacity: 1, y: 0, scale: 1 }}
                                    exit={{ opacity: 0, y: 10, scale: 0.96 }}
                                    transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                                    className="relative z-10 my-auto w-full max-w-md max-h-[90dvh] overflow-y-auto p-6 rounded-3xl border border-zinc-200 dark:border-white/10 bg-white dark:bg-[#121215] shadow-2xl text-center flex flex-col items-center gap-4 text-foreground dark:text-white"
                                >
                                    <button
                                        type="button"
                                        aria-label={common.close || "Cerrar"}
                                        onClick={() => setLostDaysHabit(null)}
                                        className="absolute top-4 right-4 p-2 text-muted-foreground hover:text-foreground rounded-full hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
                                    >
                                        <XIcon className="w-4 h-4" />
                                    </button>

                                    {/* Top circular icon - smaller size */}
                                    <div className="w-11 h-11 rounded-full border border-zinc-200 dark:border-white/10 flex items-center justify-center bg-zinc-100 dark:bg-zinc-800/80 text-foreground shadow-sm mt-1">
                                        {(() => {
                                            const IconComponent = activeLostDaysHabit.icon && ICON_MAP[activeLostDaysHabit.icon] ? ICON_MAP[activeLostDaysHabit.icon] : Activity;
                                            return <IconComponent className="w-5 h-5 text-zinc-800 dark:text-zinc-100" />;
                                        })()}
                                    </div>

                                    {/* Habit Title */}
                                    <h3 id="lost-days-modal-title" className="text-lg font-bold tracking-tight text-zinc-900 dark:text-white">
                                        {activeLostDaysHabit.title}
                                    </h3>

                                    {/* Subtitle */}
                                    <p className="text-sm font-semibold text-zinc-800 dark:text-zinc-200 leading-snug">
                                        {language === 'es' ? (
                                            <>Perdiste <span className="text-red-500 font-extrabold text-base">{activeLostDaysHabit.missed || 0}</span> veces este hábito, póngase al día</>
                                        ) : language === 'zh' ? (
                                            <>你已错过该习惯 <span className="text-red-500 font-extrabold text-base">{activeLostDaysHabit.missed || 0}</span> 次，快补上吧</>
                                        ) : (
                                            <>You missed <span className="text-red-500 font-extrabold text-base">{activeLostDaysHabit.missed || 0}</span> times this habit, catch up</>
                                        )}
                                    </p>

                                    {/* Action Buttons Row */}
                                    <div className="flex items-center justify-center gap-2 w-full mt-2">
                                        {/* Button 1: Cumplir hoy */}
                                        {(() => {
                                            const nowObj = new Date();
                                            const todayStr = getLocalDateString(nowObj);
                                            const isTodayActiveForModal =
                                                activeLostDaysHabit.recurrence === 'None' ||
                                                activeLostDaysHabit.recurrence === 'Once' ||
                                                !activeLostDaysHabit.activeDays ||
                                                (activeLostDaysHabit.recurrence === 'Monthly'
                                                    ? activeLostDaysHabit.activeDays.includes(nowObj.getDate())
                                                    : activeLostDaysHabit.activeDays.includes(nowObj.getDay()));
                                            const isCompletedToday = activeLostDaysHabit.completedDates && Array.isArray(activeLostDaysHabit.completedDates)
                                                ? activeLostDaysHabit.completedDates.includes(todayStr)
                                                : activeLostDaysHabit.completed;

                                            return (
                                                <button
                                                    type="button"
                                                    disabled={isCompletedToday || !isTodayActiveForModal}
                                                    onClick={() => {
                                                        handleToggleTask(activeLostDaysHabit);
                                                    }}
                                                    className={`flex-1 h-11 px-3 rounded-xl font-extrabold text-xs transition-all shadow-sm flex items-center justify-center gap-1.5 whitespace-nowrap ${isCompletedToday
                                                        ? 'bg-green-500 text-white cursor-default shadow-green-500/20 border border-green-500'
                                                        : !isTodayActiveForModal
                                                            ? 'bg-zinc-100 text-zinc-400 border border-zinc-200 dark:bg-zinc-800/60 dark:text-zinc-600 dark:border-zinc-700/50 cursor-not-allowed'
                                                            : 'bg-white text-zinc-900 border border-zinc-200 hover:bg-zinc-50 dark:bg-zinc-800 dark:text-white dark:border-zinc-700 dark:hover:bg-zinc-700 cursor-pointer'
                                                        }`}
                                                >
                                                    {isCompletedToday ? <Check className="w-4 h-4" /> : null}
                                                    {!isTodayActiveForModal && !isCompletedToday
                                                        ? (lt(language, 'Inactivo hoy', 'Inactive today'))
                                                        : (lt(language, 'Cumplir hoy', 'Complete today'))}
                                                </button>
                                            );
                                        })()}

                                        {/* Button 2: Cumplir día pasado */}
                                        <button
                                            type="button"
                                            disabled={(activeLostDaysHabit.missed || 0) <= 0}
                                            onClick={() => {
                                                decrementLostDays(activeLostDaysHabit.id);
                                                showToast(lt(language, "Día pasado cumplido (-1 día)", "Past day completed (-1 day)"), "success");
                                            }}
                                            className={`flex-1 h-11 px-3 rounded-xl font-extrabold text-xs transition-all shadow-sm flex items-center justify-center whitespace-nowrap ${(activeLostDaysHabit.missed || 0) > 0
                                                ? 'bg-black text-white dark:bg-white dark:text-black hover:scale-105 active:scale-95 cursor-pointer'
                                                : 'bg-zinc-100 text-zinc-400 border border-zinc-200 dark:bg-zinc-800/60 dark:text-zinc-600 dark:border-zinc-700/50 cursor-not-allowed'
                                                }`}
                                        >
                                            {lt(language, 'Cumplir día pasado', 'Complete past day')}
                                        </button>

                                        {/* Button 3: Reset count */}
                                        <button
                                            type="button"
                                            onClick={() => {
                                                resetLostDays(activeLostDaysHabit.id);
                                                showToast(lt(language, "Conteo de días perdidos reiniciado a 0", "Lost days count reset to 0"), "info");
                                            }}
                                            className="w-11 h-11 bg-zinc-100 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-200 dark:hover:bg-zinc-700 rounded-xl transition-all shadow-sm flex items-center justify-center shrink-0 active:scale-95"
                                            title={lt(language, "Reiniciar a 0", "Reset to 0")}
                                        >
                                            <RotateCcw className="w-4 h-4" />
                                        </button>
                                    </div>

                                    {/* Subtext */}
                                    <p className="text-[10px] text-zinc-500 dark:text-zinc-400 leading-tight mt-1 font-medium">
                                        {lt(language, "También tiene la posibilidad de reiniciar el conteo de días perdidos a 0", "You also have the option to reset the lost days count to 0")}
                                    </p>
                                </motion.div>
                            </div>
                        )}
                    </AnimatePresence>,
                    document.body
                )}
            </div>

            {/* Task Group Creator Modal */}
            {isMounted && createPortal(
                <AnimatePresence>
                    {showGroupCreator && (
                        <div className="fixed inset-0 z-[200000] flex items-center justify-center p-4 sm:p-6">
                            <motion.div
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1 }}
                                exit={{ opacity: 0 }}
                                onClick={() => setShowGroupCreator(false)}
                                className={`absolute inset-0 bg-black/60 ${groupCreatorBlur ? "backdrop-blur-md" : ""}`}
                            />
                            <motion.div
                                initial={{ opacity: 0, y: 20, scale: 0.9 }}
                                animate={{ opacity: 1, y: 0, scale: 1 }}
                                exit={{ opacity: 0, y: 20, scale: 0.9 }}
                                className="relative z-10 my-auto w-full max-w-md glass-panel p-8 rounded-3xl border border-zinc-200 dark:border-white/10 bg-card shadow-[0_20px_50px_rgba(0,0,0,0.15)]"
                            >
                                <h3 className="text-2xl font-black mb-6">{t.newTaskGroup}</h3>
                                <div className="space-y-4">
                                    <div className="space-y-2">
                                        <label className="text-xs font-bold uppercase tracking-widest text-muted-foreground">{t.groupName}</label>
                                        <input
                                            type="text"
                                            placeholder="Ej: Tareas Escolares"
                                            value={groupTitle}
                                            onChange={(e) => setGroupTitle(e.target.value)}
                                            className="w-full bg-background/50 border border-white/10 rounded-xl px-5 py-3 outline-none focus:border-indigo-500 transition-all"
                                            autoFocus
                                        />
                                    </div>
                                    <div className="space-y-2">
                                        <label className="text-xs font-bold uppercase tracking-widest text-muted-foreground">{t.groupColor}</label>
                                        <div className="flex gap-3">
                                            {["#8b5cf6", "#3b82f6", "#ef4444", "#10b981", "#f59e0b"].map(c => (
                                                <button
                                                    key={c}
                                                    onClick={() => setGroupColor(c)}
                                                    className={`w-10 h-10 rounded-full border-2 transition-all ${groupColor === c ? 'border-white scale-110' : 'border-transparent opacity-50'}`}
                                                    style={{ backgroundColor: c }}
                                                />
                                            ))}
                                        </div>
                                    </div>
                                    <button
                                        onClick={() => {
                                            if (groupTitle) {
                                                addTaskGroup(groupTitle, groupColor);
                                                showToast(lt(language, "Grupo creado", "Group created"), "success");
                                                setGroupTitle("");
                                                setShowGroupCreator(false);
                                            }
                                        }}
                                        className="w-full py-4 bg-indigo-600 text-white rounded-2xl font-bold mt-4 shadow-lg shadow-indigo-600/20"
                                    >
                                        {t.createGroup}
                                    </button>
                                </div>
                            </motion.div>
                        </div>
                    )}
                </AnimatePresence>,
                document.body
            )}

            {/* Creator Modal */}
            {isMounted && createPortal(
                <AnimatePresence>
                    {showCreator && (
                        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 sm:p-6">
                            <motion.div
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1 }}
                                exit={{ opacity: 0 }}
                                onClick={() => {
                                    setShowCreator(false)
                                    if (tourStep !== null) {
                                        endTour()
                                    }
                                }}
                                className="glass-scrim--light"
                            />
                            <GlassSurface
                                as={motion.div}
                                variant="sheet"
                                initial={{ y: 24 }}
                                animate={{ y: 0 }}
                                exit={{ y: 24 }}
                                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                                className="relative w-full max-w-lg md:max-w-3xl rounded-3xl"
                            >
                                <div
                                    ref={creatorScrollContainerRef}
                                    className={`p-6 sm:p-8 flex flex-col max-h-[90vh] overflow-y-auto scrollbar-hide transition-all duration-300 ${tourStep !== null && tourStep >= 2 && tourStep <= 6 ? 'pb-80' : ''
                                        }`}
                                >
                                    <div className="flex justify-between items-center mb-6 flex-shrink-0">
                                        <div className="flex flex-col">
                                            <h3 className="text-2xl font-black tracking-tight">
                                                {editingHabit
                                                    ? (lt(language, 'Editar Rutina', 'Edit Routine'))
                                                    : t.createRoutine}
                                            </h3>
                                            <p className="text-xs text-muted-foreground uppercase tracking-widest font-bold">
                                                {editingHabit
                                                    ? (lt(language, 'Personaliza tu rutina', 'Customize your routine'))
                                                    : t.customizeHabit}
                                            </p>
                                        </div>
                                        <button
                                            onClick={() => {
                                                setShowCreator(false)
                                                setEditingHabit(null)
                                                setHabitType('good')
                                                if (tourStep !== null) {
                                                    endTour()
                                                }
                                            }}
                                            className="p-2 hover:bg-white/10 rounded-full transition-colors text-muted-foreground hover:text-foreground"
                                        >
                                            <XIcon className="w-6 h-6" />
                                        </button>
                                    </div>

                                    <form onSubmit={handleCreateHabit} className="flex flex-col gap-6">
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
                                            {/* Columna Izquierda */}
                                            <div className="space-y-4">
                                                {/* Título de la rutina */}
                                                <div ref={(el) => { tourTargetRefs.current['2'] = el; }} className="space-y-2 relative">
                                                    <label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground/60 ml-1">{t.achieveWhat}</label>
                                                    <input
                                                        type="text"
                                                        placeholder={title ? "" : placeholderExamples[placeholderIndex]}
                                                        value={title}
                                                        onChange={(e) => setTitle(e.target.value)}
                                                        className="w-full h-14 glass-field rounded-xl px-5 outline-none focus:border-zinc-400 dark:focus:border-white/20 text-lg font-medium transition-all"
                                                        autoFocus
                                                    />
                                                    <AnimatePresence>
                                                        {isMounted && tourStep === 2 && (
                                                            <div className="absolute top-full left-0 right-0 z-[110] mt-2">
                                                                <TourTooltip arrowDirection="up">
                                                                    <svg className="absolute bottom-full left-[10%] h-6 w-4 overflow-visible pointer-events-none text-primary">
                                                                        <path d="M 8 24 L 8 0" stroke="currentColor" strokeWidth="2.5" strokeDasharray="3 3" fill="none" />
                                                                        <path d="M 4 6 L 8 0 L 12 6" stroke="currentColor" strokeWidth="2.5" fill="none" />
                                                                    </svg>
                                                                    <p className="text-zinc-800 dark:text-zinc-200 text-sm font-semibold leading-relaxed">
                                                                        {language === 'es' ? (
                                                                            <>
                                                                                <span className="font-bold text-black dark:text-white">Ponle el nombre tu habito;</span> ejemplo <span className="font-bold text-black dark:text-white">Estudiar 30 minutos de ingles</span> preferiblemente algo que tu ya hagas o quieras comenzar a hacer
                                                                            </>
                                                                        ) : language === 'zh' ? (
                                                                            <>
                                                                                <span className="font-bold text-black dark:text-white">为习惯命名；</span>例如：<span className="font-bold text-black dark:text-white">学习英语 30 分钟</span>，最好是你已经在做或打算开始做的事情
                                                                            </>
                                                                        ) : (
                                                                            <>
                                                                                <span className="font-bold text-black dark:text-white">Name your habit;</span> e.g., <span className="font-bold text-black dark:text-white">Study English for 30 minutes</span>, preferably something you already do or want to start doing
                                                                            </>
                                                                        )}
                                                                    </p>
                                                                    <div className="flex justify-end mt-1">
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => {
                                                                                if (!title.trim()) {
                                                                                    showToast(lt(language, "Por favor, ponle un nombre a tu hábito para continuar", "Please enter a name for your habit to continue"), "warning");
                                                                                    return;
                                                                                }
                                                                                nextTourStep();
                                                                            }}
                                                                            className="px-4 py-2 bg-primary text-primary-foreground text-xs font-black uppercase tracking-widest rounded-xl hover:scale-105 active:scale-95 transition-all shadow-md shadow-primary/20 cursor-pointer"
                                                                        >
                                                                            {lt(language, "Siguiente", "Next")}
                                                                        </button>
                                                                    </div>
                                                                </TourTooltip>
                                                            </div>
                                                        )}
                                                    </AnimatePresence>
                                                </div>

                                                {/* Habit Type (Buen Hábito / Mal Hábito) */}
                                                <div className="space-y-2">
                                                    <label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground/60 ml-1">
                                                        {lt(language, 'Tipo de Hábito', 'Habit Type')}
                                                    </label>
                                                    <div className="flex gap-4">
                                                        <button
                                                            type="button"
                                                            onClick={() => setHabitType('good')}
                                                            className={`flex-1 py-3 rounded-xl border-2 transition-all font-black uppercase tracking-widest text-[10px] flex items-center justify-center gap-2 ${habitType === 'good'
                                                                ? 'bg-green-500 text-white border-transparent shadow-lg shadow-green-500/30'
                                                                : 'bg-background/40 text-muted-foreground border-white/5 hover:border-green-500/30'
                                                                }`}
                                                        >
                                                            <div className={`w-2 h-2 rounded-full ${habitType === 'good' ? 'bg-white' : 'bg-green-500'}`} />
                                                            {lt(language, 'Buen Hábito', 'Good Habit')}
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => setHabitType('bad')}
                                                            className={`flex-1 py-3 rounded-xl border-2 transition-all font-black uppercase tracking-widest text-[10px] flex items-center justify-center gap-2 ${habitType === 'bad'
                                                                ? 'bg-red-500 text-white border-transparent shadow-lg shadow-red-500/30'
                                                                : 'bg-background/40 text-muted-foreground border-white/5 hover:border-red-500/30'
                                                                }`}
                                                        >
                                                            <div className={`w-2 h-2 rounded-full ${habitType === 'bad' ? 'bg-white' : 'bg-red-500'}`} />
                                                            {lt(language, 'Mal Hábito', 'Bad Habit')}
                                                        </button>
                                                    </div>
                                                </div>

                                                {/* ¿Contar días perdidos? */}
                                                <div className="space-y-2">
                                                    <label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground/60 ml-1">
                                                        {lt(language, '¿Contar días perdidos?', 'Count lost days?')}
                                                    </label>
                                                    <div className="flex gap-4">
                                                        <button
                                                            type="button"
                                                            onClick={() => setCountLostDays(true)}
                                                            className={`flex-1 py-3 rounded-xl border-2 transition-all font-black uppercase tracking-widest text-xs flex items-center justify-center gap-2 ${countLostDays
                                                                ? 'bg-black text-white dark:bg-white dark:text-black border-transparent shadow-lg'
                                                                : 'bg-background/40 text-muted-foreground border-white/5 hover:border-white/20'
                                                                }`}
                                                        >
                                                            {lt(language, 'Si', 'Yes')}
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => setCountLostDays(false)}
                                                            className={`flex-1 py-3 rounded-xl border-2 transition-all font-black uppercase tracking-widest text-xs flex items-center justify-center gap-2 ${!countLostDays
                                                                ? 'bg-black text-white dark:bg-white dark:text-black border-transparent shadow-lg'
                                                                : 'bg-background/40 text-muted-foreground border-white/5 hover:border-white/20'
                                                                }`}
                                                        >
                                                            No
                                                        </button>
                                                    </div>
                                                    <p className="text-[10px] text-muted-foreground/70 leading-relaxed font-medium mt-1">
                                                        {lt(language, "Ayuda a que en tareas puntuales en las que no puedes atrasarte, llevar un conteo activo de los días que no los haces, útil para ciertas tareas.", "Helps you maintain an active count of skipped days for time-sensitive tasks where you shouldn't fall behind.")}
                                                    </p>
                                                </div>

                                                {/* Icono */}
                                                <div ref={(el) => { tourTargetRefs.current['3'] = el; }} className="space-y-2 relative">
                                                    <label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground/60 ml-1">{common.icon || "Icon"}</label>
                                                    <IconPicker
                                                        value={icon}
                                                        onChange={(val) => {
                                                            setIcon(val);
                                                            if (tourStep === 3) {
                                                                nextTourStep();
                                                            }
                                                        }}
                                                        onOpenChange={setIsIconPickerOpen}
                                                    />
                                                    <AnimatePresence>
                                                        {isMounted && tourStep === 3 && !isIconPickerOpen && (
                                                            <div className="absolute top-full left-0 right-0 z-[110] mt-2">
                                                                <TourTooltip arrowDirection="up">
                                                                    <svg className="absolute bottom-full left-[20%] h-8 w-16 overflow-visible pointer-events-none text-primary">
                                                                        <path d="M 40 32 L 40 12 L 0 12" stroke="currentColor" strokeWidth="2.5" strokeDasharray="3 3" fill="none" />
                                                                        <path d="M 6 7 L 0 12 L 6 17" stroke="currentColor" strokeWidth="2.5" fill="none" />
                                                                    </svg>
                                                                    <p className="text-zinc-800 dark:text-zinc-200 text-sm font-bold leading-relaxed">
                                                                        {lt(language, "Opcional", "Optional")}
                                                                    </p>
                                                                    <p className="text-zinc-700 dark:text-zinc-300 text-sm font-semibold leading-relaxed">
                                                                        {lt(language, "Elije un icono para la identificación rápida de tu habito sin necesidad de leer", "Choose an icon for quick identification of your habit without needing to read")}
                                                                    </p>
                                                                    <div className="flex justify-end mt-1">
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => nextTourStep()}
                                                                            className="px-4 py-2 bg-primary text-primary-foreground text-xs font-black uppercase tracking-widest rounded-xl hover:scale-105 active:scale-95 transition-all shadow-md shadow-primary/20 cursor-pointer"
                                                                        >
                                                                            {lt(language, "Siguiente", "Next")}
                                                                        </button>
                                                                    </div>
                                                                </TourTooltip>
                                                            </div>
                                                        )}
                                                    </AnimatePresence>
                                                </div>

                                                {/* Frecuencia / Recurrencia */}
                                                <div ref={(el) => { tourTargetRefs.current['4'] = el; }} className="space-y-2 relative">
                                                    <label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground/60 ml-1">{common.frequency || "Frequency"}</label>
                                                    <div className="flex flex-col gap-2">
                                                        <div className="flex gap-2">
                                                            <CustomSelect
                                                                options={recurrenceOptions}
                                                                value={recurrence}
                                                                onChange={(val) => {
                                                                    setRecurrence(val as RecurrenceType);
                                                                    if (tourStep === 4) {
                                                                        nextTourStep();
                                                                    }
                                                                }}
                                                                className="flex-1"
                                                                onOpenChange={setIsFrequencySelectOpen}
                                                            />
                                                            {recurrence !== 'Daily' && recurrence !== 'Once' && (
                                                                <input
                                                                    type="number"
                                                                    min="1"
                                                                    max="7"
                                                                    value={frequency}
                                                                    onChange={(e) => setFrequency(Number(e.target.value))}
                                                                    className="bg-background/50 border border-white/10 rounded-xl px-4 py-2 outline-none w-20 text-center text-sm font-bold"
                                                                    placeholder="Vez"
                                                                />
                                                            )}
                                                        </div>
                                                        <motion.button
                                                            type="button"
                                                            whileHover={{ scale: 1.02 }}
                                                            whileTap={{ scale: 0.98 }}
                                                            onClick={() => {
                                                                const newRec = recurrence === 'Once' ? 'Daily' : 'Once';
                                                                setRecurrence(newRec);
                                                                if (tourStep === 4) {
                                                                    nextTourStep();
                                                                }
                                                            }}
                                                            className={`w-full py-2.5 rounded-xl border-2 transition-all font-black uppercase tracking-widest text-[10px] flex items-center justify-center gap-2 shadow-sm ${recurrence === 'Once'
                                                                ? 'bg-green-500 text-white border-green-400 shadow-[0_0_20px_rgba(34,197,94,0.3)]'
                                                                : 'bg-white/5 text-muted-foreground border-white/5 hover:border-green-500/40 hover:bg-green-500/5'
                                                                }`}
                                                        >
                                                            <div className={`w-2 h-2 rounded-full transition-all duration-300 ${recurrence === 'Once' ? 'bg-white scale-125 shadow-[0_0_8px_white]' : 'bg-green-500'}`} />
                                                            {common.recurrence.once}
                                                        </motion.button>
                                                    </div>
                                                    <AnimatePresence>
                                                        {isMounted && tourStep === 4 && !isFrequencySelectOpen && (
                                                            <div className="absolute top-full left-0 right-0 z-[110] mt-2">
                                                                <TourTooltip arrowDirection="up">
                                                                    <svg className="absolute bottom-full left-[15%] h-8 w-4 overflow-visible pointer-events-none text-primary">
                                                                        <path d="M 8 32 L 8 0" stroke="currentColor" strokeWidth="2.5" fill="none" />
                                                                        <path d="M 4 6 L 8 0 L 12 6" stroke="currentColor" strokeWidth="2.5" fill="none" />
                                                                    </svg>
                                                                    <p className="text-zinc-800 dark:text-zinc-200 text-sm font-semibold leading-relaxed">
                                                                        {language === 'es' ? (
                                                                            <>
                                                                                <span className="font-bold text-black dark:text-white">Diario</span> todos los días<br />
                                                                                <span className="font-bold text-black dark:text-white">Una vez</span> una sola vez luego se <span className="text-red-500 font-extrabold">elimina el habito</span>
                                                                            </>
                                                                        ) : language === 'zh' ? (
                                                                            <>
                                                                                <span className="font-bold text-black dark:text-white">每天</span> 每天重复<br />
                                                                                <span className="font-bold text-black dark:text-white">仅一次</span> 完成后将自动<span className="text-red-500 font-extrabold">移除该习惯</span>
                                                                            </>
                                                                        ) : (
                                                                            <>
                                                                                <span className="font-bold text-black dark:text-white">Daily</span> every day<br />
                                                                                <span className="font-bold text-black dark:text-white">Once</span> only once, then the <span className="text-red-500 font-extrabold">habit is deleted</span>
                                                                            </>
                                                                        )}
                                                                    </p>
                                                                </TourTooltip>
                                                            </div>
                                                        )}
                                                    </AnimatePresence>
                                                </div>
                                            </div>

                                            {/* Columna Derecha */}
                                            <div className="space-y-4">
                                                {/* Importancia */}
                                                <div ref={(el) => { tourTargetRefs.current['5'] = el; tourTargetRefs.current['6'] = el; }} className="space-y-2 relative">
                                                    <label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground/60 ml-1">{t.importance}</label>
                                                    <div className={`flex gap-3 relative p-1 rounded-xl transition-all duration-300 ${tourStep === 5 ? 'border-2 border-dashed border-red-500 neon-glow-red z-[105]' : ''
                                                        }`}>
                                                        {[
                                                            { id: 'High', label: 'Alta', active: 'bg-red-500 text-white border-transparent shadow-lg shadow-red-500/30', inactive: 'bg-background/40 text-muted-foreground border-white/5 hover:border-red-500/30' },
                                                            { id: 'Medium', label: 'Media', active: 'bg-yellow-500 text-white border-transparent shadow-lg shadow-yellow-500/30', inactive: 'bg-background/40 text-muted-foreground border-white/5 hover:border-yellow-500/30' },
                                                            { id: 'Low', label: 'Baja', active: 'bg-green-500 text-white border-transparent shadow-lg shadow-green-500/30', inactive: 'bg-background/40 text-muted-foreground border-white/5 hover:border-green-500/30' }
                                                        ].map((p) => {
                                                            const isHighTourStep = tourStep === 6 && p.id === 'High';
                                                            return (
                                                                <div key={p.id} className={`flex-1 relative ${isHighTourStep ? 'z-[105]' : ''}`}>
                                                                    <button
                                                                        type="button"
                                                                        translate="no"
                                                                        onClick={(e) => {
                                                                            if (tourStep !== null) {
                                                                                e.stopPropagation();
                                                                            }
                                                                            setEnergyLevel(p.id as any);
                                                                        }}
                                                                        className={`w-full py-3 rounded-xl border-2 transition-all font-black uppercase tracking-widest text-[10px] ${energyLevel === p.id ? p.active : p.inactive
                                                                            } ${isHighTourStep ? 'border-2 border-dashed border-red-500 neon-glow-red scale-[1.02]' : ''
                                                                            }`}
                                                                    >
                                                                        {common.energyLevels[p.id.toLowerCase() as keyof typeof common.energyLevels] || p.label}
                                                                    </button>
                                                                </div>
                                                            );
                                                        })}
                                                    </div>
                                                    <AnimatePresence>
                                                        {isMounted && tourStep === 5 && (
                                                            <div className="absolute top-full left-0 right-0 z-[110] mt-2 w-full max-w-sm mx-auto" onClick={(e) => e.stopPropagation()}>
                                                                <TourTooltip arrowDirection="up">
                                                                    <svg className="absolute bottom-full left-1/2 -translate-x-1/2 h-6 w-4 overflow-visible pointer-events-none">
                                                                        <path d="M 8 24 L 8 0" stroke="#ef4444" strokeWidth="2.5" strokeDasharray="3 3" fill="none" />
                                                                        <path d="M 4 6 L 8 0 L 12 6" stroke="#ef4444" strokeWidth="2.5" fill="none" />
                                                                    </svg>
                                                                    <div className="flex flex-col gap-2">
                                                                        <h4 className="text-lg font-black text-red-600 tracking-tight text-center">
                                                                            {lt(language, "Orden de prioridades", "Priority Order")}
                                                                        </h4>
                                                                        <p className="text-zinc-800 dark:text-zinc-200 text-sm font-semibold leading-relaxed text-center">
                                                                            {lt(language, "Todos sabemos que hay tareas mas importantes que otras, asi que dependiendo lo importante que sea seleccióna entre las tres, y se van a dividir dependiendo su proridad", "We all know some tasks are more important than others, so depending on how important it is, select among the three, and they will be divided based on their priority")
                                                                            }
                                                                        </p>
                                                                        <div className="flex justify-end mt-1">
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => nextTourStep()}
                                                                                className="px-4 py-2 bg-primary text-primary-foreground text-xs font-black uppercase tracking-widest rounded-xl hover:scale-105 active:scale-95 transition-all shadow-md shadow-primary/20 cursor-pointer"
                                                                            >
                                                                                {lt(language, "Siguiente", "Next")}
                                                                            </button>
                                                                        </div>
                                                                    </div>
                                                                </TourTooltip>
                                                            </div>
                                                        )}
                                                        {isMounted && tourStep === 6 && (
                                                            <div className="absolute top-full left-0 right-0 z-[110] mt-2 w-full max-w-sm mx-auto" onClick={(e) => e.stopPropagation()}>
                                                                <TourTooltip arrowDirection="up">
                                                                    <svg className="absolute bottom-full left-[16.6%] -translate-x-1/2 h-6 w-4 overflow-visible pointer-events-none">
                                                                        <path d="M 8 24 L 8 0" stroke="#ef4444" strokeWidth="2.5" strokeDasharray="3 3" fill="none" />
                                                                        <path d="M 4 6 L 8 0 L 12 6" stroke="#ef4444" strokeWidth="2.5" fill="none" />
                                                                    </svg>
                                                                    <div className="flex flex-col gap-2">
                                                                        <h4 className="text-lg font-black text-red-600 tracking-tight text-center">
                                                                            {lt(language, "ATENCION", "ATTENTION")}
                                                                        </h4>
                                                                        <p className="text-zinc-800 dark:text-zinc-200 text-sm font-semibold leading-relaxed text-center">
                                                                            {lt(language, "Cuando completes muchas tarea y no haces las de prioridad alta el app te advertirá para que te enfoques en lo importante. Así también enviarte notificaciones cuando ya se esté acabando el día y aun no has completado eso", "When you complete many tasks and don't do the high priority ones, the app will warn you to focus on what's important. It will also send you notifications when the day is ending and you haven't completed them yet.")
                                                                            }
                                                                        </p>
                                                                        <div className="flex justify-end mt-1">
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => nextTourStep()}
                                                                                className="px-4 py-2 bg-primary text-primary-foreground text-xs font-black uppercase tracking-widest rounded-xl hover:scale-105 active:scale-95 transition-all shadow-md shadow-primary/20 cursor-pointer"
                                                                            >
                                                                                {lt(language, "Siguiente", "Next")}
                                                                            </button>
                                                                        </div>
                                                                    </div>
                                                                </TourTooltip>
                                                            </div>
                                                        )}
                                                    </AnimatePresence>
                                                </div>

                                                {/* Días Activos */}
                                                {recurrence !== 'Once' && (
                                                    <div ref={(el) => { tourTargetRefs.current['activeDays'] = el; }} className={`space-y-3 relative p-4 rounded-2xl transition-all duration-300
                                                    ${tourStep === 4 && showActiveDaysTooltip ? 'border-2 border-dashed border-primary neon-glow z-[105]' : 'border-white/5 bg-white/5'
                                                        }`}>
                                                        {recurrence === 'Monthly' ? (
                                                            <div className="grid grid-cols-7 gap-1">
                                                                {Array.from({ length: 31 }, (_, i) => i + 1).map((day) => {
                                                                    const isActive = activeDays.includes(day);
                                                                    return (
                                                                        <button
                                                                            key={day}
                                                                            type="button"
                                                                            onClick={() => {
                                                                                if (isActive) {
                                                                                    setActiveDays(activeDays.filter(d => d !== day));
                                                                                } else {
                                                                                    setActiveDays([...activeDays, day]);
                                                                                }
                                                                            }}
                                                                            className={`
                                                                        w-full aspect-square flex items-center justify-center rounded-lg text-[10px] font-bold border transition-all
                                                                        ${isActive
                                                                                    ? 'bg-primary text-primary-foreground border-primary shadow-[0_0_10px_rgba(var(--primary),0.3)]'
                                                                                    : 'bg-background/40 text-muted-foreground border-white/5 hover:border-white/20'}
                                                                        ${tourStep === 4 && showActiveDaysTooltip ? 'animate-bounce-purple' : ''}
                                                                    `}
                                                                        >
                                                                            {day}
                                                                        </button>
                                                                    );
                                                                })}
                                                            </div>
                                                        ) : (
                                                            <div className="flex items-center justify-between gap-1 overflow-x-auto scrollbar-hide py-1">
                                                                {[1, 2, 3, 4, 5, 6, 0].map((day) => {
                                                                    const daysKeys = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
                                                                    const label = common.days[daysKeys[day]];
                                                                    const isActive = activeDays.includes(day);

                                                                    return (
                                                                        <button
                                                                            key={day}
                                                                            type="button"
                                                                            onClick={() => {
                                                                                if (isActive) {
                                                                                    setActiveDays(activeDays.filter(d => d !== day));
                                                                                } else {
                                                                                    setActiveDays([...activeDays, day]);
                                                                                }
                                                                            }}
                                                                            className={`
                                                                        flex flex-col items-center justify-center w-12 h-12 rounded-2xl transition-all duration-300 border-2
                                                                        ${isActive
                                                                                    ? 'bg-primary text-primary-foreground border-primary shadow-[0_0_20px_rgba(var(--primary),0.4)]'
                                                                                    : 'bg-background/40 text-muted-foreground border-white/10 hover:border-white/20'}
                                                                        ${tourStep === 4 && showActiveDaysTooltip ? 'animate-bounce-purple' : ''}
                                                                    `}
                                                                        >
                                                                            <span className="text-[10px] font-black uppercase tracking-tight">{label}</span>
                                                                            <div className={`w-1.5 h-1.5 rounded-full mt-1 ${isActive ? 'bg-white' : 'bg-white/10'}`} />
                                                                        </button>
                                                                    );
                                                                })}
                                                            </div>
                                                        )}
                                                        <p className="text-[9px] text-muted-foreground/60 uppercase tracking-widest text-center font-bold">
                                                            {recurrence === 'Monthly' ? t.monthlyActiveDesc : t.weeklyActiveDesc}
                                                        </p>
                                                        <AnimatePresence>
                                                            {isMounted && tourStep === 4 && showActiveDaysTooltip && (
                                                                <div ref={activeDaysTooltipRef} className="absolute top-full left-0 right-0 z-[110] mt-2">
                                                                    <TourTooltip arrowDirection="up">
                                                                        <p className="text-zinc-800 dark:text-zinc-200 text-sm font-semibold leading-relaxed">
                                                                            {language === 'es' ? (
                                                                                <>
                                                                                    <span className="font-bold text-black dark:text-white">Elige la frecuencia</span> con la que quieres hacer esa <span className="font-bold text-black dark:text-white">tarea o hábito</span>: todos los días, una vez a la semana o ciertos días de la semana (los días resaltados representan cuándo estará activo tu hábito).
                                                                                </>
                                                                            ) : language === 'zh' ? (
                                                                                <>
                                                                                    <span className="font-bold text-black dark:text-white">选择执行频率</span>，决定何时进行该<span className="font-bold text-black dark:text-white">任务或习惯</span>：每天、每周一次或每周特定几天（紫色日期代表习惯生效日）。
                                                                                </>
                                                                            ) : (
                                                                                <>
                                                                                    <span className="font-bold text-black dark:text-white">Choose the frequency</span> you want for this <span className="font-bold text-black dark:text-white">task or habit</span>: every day, once a week, or certain days of the week; the highlighted days are when your habit will be active
                                                                                </>
                                                                            )}
                                                                        </p>
                                                                        <div className="flex justify-end mt-1">
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => nextTourStep()}
                                                                                className="px-4 py-2 bg-primary text-primary-foreground text-xs font-black uppercase tracking-widest rounded-xl hover:scale-105 active:scale-95 transition-all shadow-md shadow-primary/20 cursor-pointer"
                                                                            >
                                                                                {lt(language, "Siguiente", "Next")}
                                                                            </button>
                                                                        </div>
                                                                    </TourTooltip>
                                                                </div>
                                                            )}
                                                        </AnimatePresence>
                                                    </div>
                                                )}

                                                {/* Fotos Inspiracionales */}
                                                <div className="space-y-3">
                                                    <div className="flex items-center justify-between">
                                                        <label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground/60 ml-1">{t.inspirationalPhotos}</label>
                                                        <label className="p-2 bg-primary/10 text-primary rounded-xl hover:bg-primary/20 cursor-pointer transition-all flex items-center gap-2 text-xs font-bold uppercase tracking-tighter">
                                                            <Camera className="w-4 h-4" />
                                                            {t.upload}
                                                            <input type="file" className="hidden" accept="image/*" onChange={handleFileChange} />
                                                        </label>
                                                    </div>
                                                    {tempPhotos.length > 0 && (
                                                        <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-hide">
                                                            {tempPhotos.map((photo, i) => (
                                                                <div key={i} className="relative w-20 h-20 rounded-xl overflow-hidden border-2 border-white/10 flex-shrink-0 group">
                                                                    <LocalImage src={photo} alt="" className="w-full h-full object-cover" />
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => setTempPhotos(tempPhotos.filter((_, idx) => idx !== i))}
                                                                        className="absolute top-1 right-1 p-1 bg-black/60 rounded-full text-white hover:bg-red-500 transition-colors opacity-0 group-hover:opacity-100"
                                                                    >
                                                                        <XIcon className="w-3 h-3" />
                                                                    </button>
                                                                </div>
                                                            ))}
                                                        </div>
                                                    )}
                                                </div>

                                                {/* Temporizador de Hábito (Medido / Disciplina) */}
                                                <div className="space-y-3 pt-2 border-t border-zinc-200/70 dark:border-white/10">
                                                    <div className="flex items-center gap-2 ml-1">
                                                        <Clock className="w-3.5 h-3.5 text-muted-foreground" />
                                                        <label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground/60">
                                                            {lt(language, "Temporizador de Hábito", "Habit Timer")}
                                                        </label>
                                                    </div>

                                                    <div className="grid grid-cols-3 gap-2">
                                                        {[
                                                            { id: 'none' as const, label: lt(language, 'Normal', 'Normal') },
                                                            { id: 'measured' as const, label: lt(language, 'Medido', 'Measured') },
                                                            { id: 'discipline' as const, label: lt(language, 'Disciplina', 'Discipline') }
                                                        ].map(opt => (
                                                            <button
                                                                key={opt.id}
                                                                type="button"
                                                                onClick={() => setTimerMode(opt.id)}
                                                                className={`py-2.5 px-2 rounded-xl border-2 text-[10px] font-black uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 ${timerMode === opt.id
                                                                    ? opt.id === 'discipline'
                                                                        ? 'bg-amber-500 text-black border-transparent shadow-md shadow-amber-500/25'
                                                                        : 'bg-primary text-primary-foreground border-transparent shadow-md shadow-primary/20'
                                                                    : 'bg-background/40 text-muted-foreground border-white/10 hover:border-primary/30'
                                                                    }`}
                                                            >
                                                                {opt.id === 'discipline' && <ShieldCheck className="w-3.5 h-3.5 shrink-0" />}
                                                                {opt.id === 'measured' && <Clock className="w-3.5 h-3.5 shrink-0" />}
                                                                <span className="truncate">{opt.label}</span>
                                                            </button>
                                                        ))}
                                                    </div>

                                                    {timerMode !== 'none' && (
                                                        <div className="space-y-3 p-3 rounded-2xl bg-black/[0.03] dark:bg-white/[0.04] border border-zinc-200/70 dark:border-white/10">
                                                            <p className="text-[11px] text-muted-foreground leading-snug">
                                                                {timerMode === 'measured'
                                                                    ? lt(language, "Puedes completarlo manualmente o iniciarlo desde el temporizador para marcarlo al terminar.", "Complete it manually or start it from the timer to auto-complete when finished.")
                                                                    : lt(language, "Solo se completa cuando el temporizador llega a 0. Al 50% pausado se marca en amarillo.", "Only completes when the timer reaches 0. Pausing at 50%+ marks it yellow.")}
                                                            </p>

                                                            {/* Duración */}
                                                            <div className="space-y-2">
                                                                <label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground/70">
                                                                    {lt(language, "Duración (minutos)", "Duration (minutes)")}
                                                                </label>
                                                                <div className="flex flex-wrap items-center gap-1.5">
                                                                    {[10, 15, 30, 45, 60].map((m) => (
                                                                        <button
                                                                            key={m}
                                                                            type="button"
                                                                            onClick={() => {
                                                                                setTimerDurationMinutes(m)
                                                                                setTimerDurationInput(`${m}:00`)
                                                                            }}
                                                                            className={`px-3 py-1.5 rounded-full text-[11px] font-bold transition-all border ${timerDurationMinutes === m
                                                                                ? 'bg-black dark:bg-white text-white dark:text-black border-transparent shadow-sm'
                                                                                : 'bg-white dark:bg-zinc-800/80 text-foreground border-zinc-200 dark:border-white/10 hover:border-primary/40'
                                                                                }`}
                                                                        >
                                                                            {m}m
                                                                        </button>
                                                                    ))}
                                                                </div>
                                                                <div className="flex items-center gap-3 pt-1">
                                                                    <input
                                                                        type="text"
                                                                        inputMode="numeric"
                                                                        placeholder={lt(language, "Introduce el valor 0:00", "Enter value 0:00")}
                                                                        value={timerDurationInput}
                                                                        onChange={(e) => {
                                                                            const raw = e.target.value
                                                                            setTimerDurationInput(raw)
                                                                            const trimmed = raw.trim()
                                                                            if (trimmed.includes(':')) {
                                                                                const [mStr, sStr] = trimmed.split(':')
                                                                                const m = parseInt(mStr, 10) || 0
                                                                                const s = parseInt(sStr, 10) || 0
                                                                                const totalMins = Math.max(1, Math.round(m + s / 60))
                                                                                setTimerDurationMinutes(Math.min(480, totalMins))
                                                                            } else {
                                                                                const num = parseInt(trimmed, 10)
                                                                                if (!isNaN(num) && num > 0) {
                                                                                    setTimerDurationMinutes(Math.min(480, num))
                                                                                }
                                                                            }
                                                                        }}
                                                                        className="flex-1 max-w-[210px] px-3.5 py-2 rounded-xl text-xs font-semibold bg-white dark:bg-zinc-900 border-[1.5px] border-zinc-900 dark:border-white/40 text-foreground placeholder:text-zinc-500 dark:placeholder:text-zinc-400 outline-none focus:ring-2 focus:ring-primary/20"
                                                                        aria-label="Duración personalizada"
                                                                    />
                                                                    <Clock className="w-7 h-7 text-zinc-900 dark:text-zinc-100 shrink-0" strokeWidth={2.2} />
                                                                </div>
                                                            </div>

                                                            {/* Verificación activa solo para Modo Disciplina */}
                                                            {timerMode === 'discipline' && (
                                                                <div className="space-y-1.5 pt-2 border-t border-zinc-200/60 dark:border-white/10">
                                                                    <label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground/70">
                                                                        {lt(language, "Toque de verificación (anti-pausa)", "Presence check-in tap")}
                                                                    </label>
                                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                                        {[
                                                                            { val: null, label: lt(language, 'No', 'Off') },
                                                                            { val: 5, label: '5m' },
                                                                            { val: 10, label: '10m' }
                                                                        ].map((opt) => (
                                                                            <button
                                                                                key={String(opt.val)}
                                                                                type="button"
                                                                                onClick={() => {
                                                                                    setDisciplineCheckInMinutes(opt.val)
                                                                                    setCustomCheckInMode(false)
                                                                                }}
                                                                                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-all border ${!customCheckInMode && disciplineCheckInMinutes === opt.val
                                                                                    ? 'bg-amber-500 text-black border-amber-500'
                                                                                    : 'bg-background/60 text-foreground border-zinc-200 dark:border-white/10 hover:border-amber-500/40'
                                                                                    }`}
                                                                            >
                                                                                {opt.label}
                                                                            </button>
                                                                        ))}
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => {
                                                                                setCustomCheckInMode(true)
                                                                                if (!disciplineCheckInMinutes) setDisciplineCheckInMinutes(15)
                                                                            }}
                                                                            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-all border ${customCheckInMode
                                                                                ? 'bg-amber-500 text-black border-amber-500'
                                                                                : 'bg-background/60 text-foreground border-zinc-200 dark:border-white/10 hover:border-amber-500/40'
                                                                                }`}
                                                                        >
                                                                            {lt(language, 'Otro', 'Custom')}
                                                                        </button>
                                                                        {customCheckInMode && (
                                                                            <input
                                                                                type="number"
                                                                                min={1}
                                                                                max={timerDurationMinutes}
                                                                                value={disciplineCheckInMinutes ?? 5}
                                                                                onChange={(e) => setDisciplineCheckInMinutes(Math.max(1, parseInt(e.target.value, 10) || 1))}
                                                                                className="w-16 px-2 py-1.5 rounded-lg text-[11px] font-bold text-center bg-background border border-amber-500/50 text-foreground outline-none"
                                                                                aria-label="Intervalo de verificación en minutos"
                                                                            />
                                                                        )}
                                                                    </div>
                                                                </div>
                                                            )}
                                                        </div>
                                                    )}
                                                </div>

                                                {/* Subhábitos / Subhabits Configuration */}
                                                <div className="mt-4 pt-4 border-t border-zinc-200 dark:border-white/10 space-y-3">
                                                    <div className="flex items-center justify-between">
                                                        <span className="text-[11px] font-black uppercase tracking-widest text-muted-foreground">
                                                            {lt(language, "Subhábitos (opcional)", "Subhabits (optional)")}
                                                        </span>
                                                        <span className="text-[10px] text-muted-foreground">
                                                            {lt(language, "50% = Amarillo · 100% = Verde", "50% = Yellow · 100% = Green")}
                                                        </span>
                                                    </div>

                                                    <div className="flex gap-2">
                                                        <input
                                                            type="text"
                                                            value={newSubHabitTitle}
                                                            onChange={(e) => setNewSubHabitTitle(e.target.value)}
                                                            onKeyDown={(e) => {
                                                                if (e.key === 'Enter') {
                                                                    e.preventDefault()
                                                                    const clean = newSubHabitTitle.trim()
                                                                    if (!clean) return
                                                                    setSubHabits((prev) => [...prev, { id: `sh_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, title: clean, activeDays: [], completedDates: [] }])
                                                                    setNewSubHabitTitle("")
                                                                }
                                                            }}
                                                            placeholder={lt(language, "Ej: Día de pierna, Entrenar brazos...", "e.g., Leg day, Arms...")}
                                                            className="flex-1 h-10 px-3 rounded-xl bg-background border border-zinc-200 dark:border-white/10 text-xs font-medium text-foreground outline-none focus:border-primary/50"
                                                        />
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                const clean = newSubHabitTitle.trim()
                                                                if (!clean) return
                                                                setSubHabits((prev) => [...prev, { id: `sh_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, title: clean, activeDays: [], completedDates: [] }])
                                                                setNewSubHabitTitle("")
                                                            }}
                                                            className="px-3.5 h-10 rounded-xl bg-primary text-primary-foreground text-xs font-bold flex items-center gap-1 hover:opacity-90 active:scale-95 transition-all cursor-pointer"
                                                        >
                                                            <Plus className="w-3.5 h-3.5" />
                                                            {lt(language, "Agregar", "Add")}
                                                        </button>
                                                    </div>

                                                    {subHabits.length > 0 && (
                                                        <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                                                            {subHabits.map((sh) => {
                                                                const dayLabels = language === 'es'
                                                                    ? [{ d: 1, l: 'L' }, { d: 2, l: 'M' }, { d: 3, l: 'X' }, { d: 4, l: 'J' }, { d: 5, l: 'V' }, { d: 6, l: 'S' }, { d: 0, l: 'D' }]
                                                                    : [{ d: 1, l: 'M' }, { d: 2, l: 'T' }, { d: 3, l: 'W' }, { d: 4, l: 'T' }, { d: 5, l: 'F' }, { d: 6, l: 'S' }, { d: 0, l: 'S' }]
                                                                const days = sh.activeDays || []
                                                                const isDaily = days.length === 0 || days.length === 7
                                                                return (
                                                                    <div key={sh.id} className="p-2.5 rounded-xl border border-zinc-200 dark:border-white/10 bg-background/60 space-y-2">
                                                                        <div className="flex items-center gap-2">
                                                                            <input
                                                                                type="text"
                                                                                value={sh.title}
                                                                                onChange={(e) => setSubHabits((prev) => prev.map((x) => x.id === sh.id ? { ...x, title: e.target.value } : x))}
                                                                                className="flex-1 bg-transparent text-xs font-bold text-foreground outline-none"
                                                                            />
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => setSubHabits((prev) => prev.filter((x) => x.id !== sh.id))}
                                                                                className="p-1 rounded-lg text-muted-foreground hover:text-red-500 hover:bg-red-500/10 transition-colors cursor-pointer"
                                                                                title={lt(language, "Quitar subhábito", "Remove subhabit")}
                                                                            >
                                                                                <Trash2 className="w-3.5 h-3.5" />
                                                                            </button>
                                                                        </div>
                                                                        <div className="flex items-center gap-1 flex-wrap">
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => setSubHabits((prev) => prev.map((x) => x.id === sh.id ? { ...x, activeDays: [] } : x))}
                                                                                className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition-colors cursor-pointer ${isDaily
                                                                                    ? 'bg-primary text-primary-foreground'
                                                                                    : 'bg-zinc-200/70 dark:bg-white/10 text-muted-foreground'
                                                                                    }`}
                                                                            >
                                                                                {lt(language, "Diario", "Daily")}
                                                                            </button>
                                                                            {dayLabels.map(({ d, l }) => {
                                                                                const selected = !isDaily && days.includes(d)
                                                                                return (
                                                                                    <button
                                                                                        key={d}
                                                                                        type="button"
                                                                                        onClick={() => {
                                                                                            setSubHabits((prev) => prev.map((x) => {
                                                                                                if (x.id !== sh.id) return x
                                                                                                const cur = x.activeDays || []
                                                                                                const next = cur.includes(d) ? cur.filter((v) => v !== d) : [...cur, d]
                                                                                                return { ...x, activeDays: next }
                                                                                            }))
                                                                                        }}
                                                                                        className={`w-6 h-6 rounded-md text-[10px] font-bold transition-colors cursor-pointer ${selected
                                                                                            ? 'bg-primary text-primary-foreground'
                                                                                            : 'bg-zinc-200/60 dark:bg-white/10 text-muted-foreground hover:text-foreground'
                                                                                            }`}
                                                                                    >
                                                                                        {l}
                                                                                    </button>
                                                                                )
                                                                            })}
                                                                        </div>
                                                                    </div>
                                                                )
                                                            })}
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                        </div>

                                        {/* Botones de acción inferiores */}
                                        <div className="flex gap-4 pt-6 border-t border-zinc-200 dark:border-white/10 mt-4 justify-end items-center">
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setShowCreator(false)
                                                    setEditingHabit(null)
                                                    setHabitType('good')
                                                    if (tourStep !== null) {
                                                        endTour()
                                                    }
                                                }}
                                                className="px-6 h-12 rounded-xl text-xs font-black uppercase tracking-widest hover:bg-black/5 dark:hover:bg-white/5 transition-all text-muted-foreground hover:text-foreground animate-none"
                                            >
                                                {common.cancel || "Cancelar"}
                                            </button>
                                            <div className="relative">
                                                <div className={`relative transition-all duration-300 ${tourStep === 7 ? 'p-1 border-2 border-dashed border-green-500 rounded-2xl' : ''}`}>
                                                    <button
                                                        type="submit"
                                                        onClick={(e) => {
                                                            if (tourStep === 7) {
                                                                e.preventDefault();
                                                                nextTourStep();
                                                                handleCreateHabit(e);
                                                            }
                                                        }}
                                                        className={`px-8 h-12 text-primary-foreground rounded-xl font-bold text-xs uppercase tracking-widest transition-all shadow-md flex items-center justify-center whitespace-nowrap ${tourStep === 7
                                                            ? 'animate-pulse-purple-green scale-[1.02] border-none'
                                                            : 'bg-primary hover:bg-primary/90 hover:scale-[1.02] active:scale-[0.98]'
                                                            }`}
                                                    >
                                                        {editingHabit
                                                            ? (lt(language, 'Guardar Cambios', 'Save Changes'))
                                                            : t.startRoutine}
                                                    </button>
                                                </div>
                                                <AnimatePresence>
                                                    {isMounted && tourStep === 7 && (
                                                        <div className="absolute bottom-full right-0 mb-4 z-[120] w-48" onClick={(e) => e.stopPropagation()}>
                                                            <motion.div
                                                                initial={{ opacity: 0, scale: 0.95, y: 10 }}
                                                                animate={{ opacity: 1, scale: 1, y: 0 }}
                                                                exit={{ opacity: 0, scale: 0.95 }}
                                                                transition={{ duration: 1.0, ease: [0.16, 1, 0.3, 1] }}
                                                                className="p-4 rounded-3xl bg-white border border-zinc-200 shadow-[0_20px_50px_rgba(0,0,0,0.5)] flex flex-col gap-2 text-center items-center justify-center relative w-full will-change-[transform,opacity,filter]"
                                                            >
                                                                {/* Arrow pointing down to the green dashed area */}
                                                                <svg className="absolute top-full left-[80%] h-6 w-4 overflow-visible pointer-events-none">
                                                                    <path d="M 8 0 L 8 16" stroke="#22c55e" strokeWidth="2.5" strokeDasharray="3 3" fill="none" />
                                                                    <path d="M 4 10 L 8 16 L 12 10" stroke="#22c55e" strokeWidth="2.5" fill="none" />
                                                                </svg>

                                                                <span className="font-dancing text-3xl text-black leading-none py-1 select-none" style={{ fontFamily: 'var(--font-dancing-script), cursive' }}>
                                                                    ¡Listo!
                                                                </span>
                                                            </motion.div>
                                                        </div>
                                                    )}
                                                </AnimatePresence>
                                            </div>
                                        </div>
                                    </form>
                                </div>
                            </GlassSurface>
                        </div>
                    )}
                </AnimatePresence>,
                document.body
            )}

            {/* History Modal */}
            {isMounted && createPortal(
                <AnimatePresence>
                    {showHistoryModal && (
                        <div className="fixed inset-0 z-[200000] flex items-center justify-center p-4 sm:p-6">
                            <motion.div
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1 }}
                                exit={{ opacity: 0 }}
                                onClick={() => setShowHistoryModal(false)}
                                className={`absolute inset-0 bg-black/60 ${historyModalBlur ? "backdrop-blur-md" : ""}`}
                            />
                            <motion.div
                                initial={{ opacity: 0, y: 20, scale: 0.9 }}
                                animate={{ opacity: 1, y: 0, scale: 1 }}
                                exit={{ opacity: 0, y: 20, scale: 0.9 }}
                                className="relative z-10 my-auto w-full max-w-lg glass-panel p-6 sm:p-8 rounded-3xl border border-zinc-200 dark:border-white/10 bg-card shadow-[0_20px_50px_rgba(0,0,0,0.15)] overflow-hidden flex flex-col max-h-[80vh]"
                            >
                                <button
                                    onClick={() => setShowHistoryModal(false)}
                                    className="absolute top-4 right-4 p-2 text-muted-foreground hover:text-foreground transition-colors hover:bg-white/5 rounded-full"
                                >
                                    <XIcon className="w-5 h-5" />
                                </button>

                                <h3 className="text-2xl font-black mb-1 flex items-center gap-2">
                                    <History className="w-6 h-6 text-primary" />
                                    {lt(language, 'Historial de Hábitos', 'Habits History')}
                                </h3>
                                <p className="text-xs text-muted-foreground uppercase tracking-widest font-bold mb-6">
                                    {lt(language, 'Últimos 7 días', 'Last 7 days')}
                                </p>

                                <div className="flex-1 overflow-y-auto pr-1 space-y-6 custom-scrollbar min-h-[300px]">
                                    {habitHistory.length === 0 ? (
                                        <div className="py-12 flex flex-col items-center justify-center border-2 border-dashed border-white/5 rounded-2xl opacity-40">
                                            <History className="w-8 h-8 mb-2" />
                                            <p className="text-xs font-bold uppercase tracking-widest">
                                                {lt(language, 'No hay hábitos completados', 'No completed habits')}
                                            </p>
                                        </div>
                                    ) : (
                                        habitHistory.map((dayGroup) => (
                                            <div key={dayGroup.dateStr} className="space-y-2">
                                                <h4 className="text-xs font-black uppercase tracking-wider text-primary">
                                                    {dayGroup.label}
                                                </h4>
                                                <div className="space-y-1.5">
                                                    {dayGroup.items.map((item, i) => (
                                                        <div
                                                            key={`${dayGroup.dateStr}-${i}`}
                                                            className="flex items-center justify-between p-3 rounded-xl bg-white/[0.03] border border-white/5"
                                                        >
                                                            <span className="font-semibold text-sm text-foreground">
                                                                {item.habitTitle}
                                                            </span>
                                                            <span className="text-xs font-bold text-muted-foreground/60 bg-white/5 px-2 py-0.5 rounded-md flex items-center gap-1">
                                                                <Check className="w-3.5 h-3.5 text-green-500" />
                                                                {item.time}
                                                            </span>
                                                        </div>
                                                    ))}
                                                </div>
                                            </div>
                                        ))
                                    )}
                                </div>

                                <button
                                    onClick={() => setShowHistoryModal(false)}
                                    className="w-full py-3 bg-white/5 hover:bg-white/10 border border-white/10 text-foreground font-bold rounded-2xl mt-6 transition-all"
                                >
                                    {lt(language, 'Cerrar', 'Close')}
                                </button>
                            </motion.div>
                        </div>
                    )}
                </AnimatePresence>,
                document.body
            )}

            {/* Onboarding Banners for Steps 8, 9, 10 */}
            <AnimatePresence mode="wait">
                {isMounted && tourStep !== null && tourStep >= 8 && tourStep <= 10 && (
                    <motion.div
                        key={tourStep}
                        initial={{ opacity: 0, y: 30, scale: 0.95 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 20, scale: 0.95 }}
                        transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
                        onClick={() => {
                            if (tourStep === 10) {
                                endTour()
                            } else {
                                nextTourStep()
                            }
                        }}
                        className="fixed bottom-[calc(84px+var(--app-inset-bottom,0px))] md:bottom-10 left-4 right-4 md:left-auto md:right-10 mx-auto md:mx-0 w-[92%] max-w-sm z-[100] cursor-pointer bg-primary text-primary-foreground hover:opacity-95 p-5 rounded-3xl shadow-2xl border border-black/10 dark:border-white/15 flex flex-col gap-2 select-none will-change-[transform,opacity,filter]"
                    >
                        <p className="text-sm font-semibold leading-relaxed text-center px-2 py-1 text-primary-foreground">
                            {tourStep === 8 && (
                                language === 'es'
                                    ? <>Puedes marcar tu nuevo hábito como <span className="font-extrabold text-primary-foreground underline decoration-current/50">completado para que ¡lo pruebes!</span></>
                                    : language === 'zh'
                                        ? <>你可以将新习惯标记为<span className="font-extrabold text-primary-foreground underline decoration-current/50">已完成，快来试试吧！</span></>
                                        : <>You can mark your new habit as <span className="font-extrabold text-primary-foreground underline decoration-current/50">completed to test it out!</span></>
                            )}
                            {tourStep === 9 && (
                                language === 'es'
                                    ? <>Recuerda que dependiendo de la frecuencia se reiniciará, <span className="font-extrabold text-primary-foreground underline decoration-current/50">¡no olvides volver mañana!</span></>
                                    : language === 'zh'
                                        ? <>习惯会根据设定的频率自动重置，<span className="font-extrabold text-primary-foreground underline decoration-current/50">别忘了明天再来！</span></>
                                        : <>Remember that depending on the frequency it will reset, <span className="font-extrabold text-primary-foreground underline decoration-current/50">don't forget to return tomorrow!</span></>
                            )}
                            {tourStep === 10 && (
                                language === 'es'
                                    ? <>Te recomendamos probar las <span className="font-extrabold text-primary-foreground underline decoration-current/50">Notas</span>; ¡aparecen incluso como <span className="font-extrabold text-primary-foreground underline decoration-current/50">widgets!</span></>
                                    : language === 'zh'
                                        ? <>推荐你试试<span className="font-extrabold text-primary-foreground underline decoration-current/50">笔记功能</span>；它们甚至可以作为<span className="font-extrabold text-primary-foreground underline decoration-current/50">桌面小组件</span>显示！</>
                                        : <>We recommend you <span className="font-extrabold text-primary-foreground underline decoration-current/50">try Notes</span>; they even appear as <span className="font-extrabold text-primary-foreground underline decoration-current/50">widgets!</span></>
                            )}
                        </p>
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    )
}

const HabitCardSkeleton = () => (
    <div className="animate-pulse glass-panel p-4 rounded-xl flex flex-col gap-3 border border-border/10 bg-white/[0.01]">
        <div className="flex items-center justify-between w-full gap-4">
            <div className="flex items-center gap-4 flex-1">
                <div className="w-8 h-8 rounded-full bg-zinc-300 dark:bg-zinc-800" />
                <div className="flex-1 space-y-2">
                    <div className="h-4 bg-zinc-300 dark:bg-zinc-800 rounded w-3/4" />
                    <div className="h-3 bg-zinc-300 dark:bg-zinc-800 rounded w-1/4" />
                </div>
            </div>
        </div>
    </div>
)

const HabitCard = memo(({
    habit,
    isCompleted,
    missed,
    onEditHabit,
    onOpenLostDaysModal,
    updateTask,
    setIsDeleting,
    handleToggleTask,
    isHighPriorityHighlighted,
    isFocusEffectActive,
    isAiTypewriting,
    priority,
    language,
    t,
    common
}: {
    habit: Task;
    isCompleted: boolean;
    missed: number;
    onEditHabit: (habit: Task) => void;
    onOpenLostDaysModal?: (habit: Task) => void;
    updateTask: any;
    setIsDeleting: (id: string | null) => void;
    handleToggleTask: (h: Task) => void;
    isHighPriorityHighlighted: boolean;
    isFocusEffectActive: boolean;
    isAiTypewriting?: boolean;
    priority: "High" | "Medium" | "Low";
    language: string;
    t: any;
    common: any;
}) => {
    const todayObj = new Date()
    const todayStr = getLocalDateString()
    const currentDay = todayObj.getDay() // 0=Sun, 1=Mon, ..., 6=Sat
    const isTodayActive = habit.recurrence === 'None' || habit.recurrence === 'Once' || !habit.activeDays || (habit.recurrence === 'Monthly' ? habit.activeDays.includes(todayObj.getDate()) : habit.activeDays.includes(currentDay))
    const displayCompleted = isCompleted && isTodayActive
    const isPartialToday = !displayCompleted && isTodayActive && Array.isArray(habit.partialCompletedDates) && habit.partialCompletedDates.includes(todayStr)
    const toggleSubHabit = useStore((s) => s.toggleSubHabit)
    const [showSubHabits, setShowSubHabits] = useState(false)
    const allSubHabits = Array.isArray(habit.subHabits) ? habit.subHabits : []
    const hasSubHabits = allSubHabits.length > 0
    const activeSubHabits = allSubHabits.filter((sh) => !sh.activeDays || sh.activeDays.length === 0 || sh.activeDays.includes(currentDay))
    const visibleSubHabits = activeSubHabits.length > 0 ? activeSubHabits : allSubHabits
    const completedSubCount = visibleSubHabits.filter((sh) => (sh.completedDates || []).includes(todayStr)).length
    const dayNames = language === 'es'
        ? ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado']
        : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

    const handleCardClick = (e: React.MouseEvent) => {
        const target = e.target as HTMLElement;
        if (target.closest('button') || target.closest('input')) return;

        if (habit.countLostDays && missed > 0 && onOpenLostDaysModal) {
            onOpenLostDaysModal(habit);
            return;
        }
        if (!isTodayActive) return;
        if (hasSubHabits) {
            setShowSubHabits((v) => !v);
            return;
        }
        handleToggleTask(habit);
    };

    return (
        <MobileContextMenu
            title={habit.title}
            onEdit={() => {
                onEditHabit(habit)
            }}
            onDelete={() => setIsDeleting(habit.id)}
        >
            <div className="relative rounded-xl select-none">
                {isHighPriorityHighlighted && priority === 'High' && (
                    <svg className="absolute inset-0 w-full h-full pointer-events-none z-20 rounded-xl" style={{ overflow: 'visible' }}>
                        <rect
                            x="0"
                            y="0"
                            width="100%"
                            height="100%"
                            rx="12"
                            fill="none"
                            stroke="#ef4444"
                            strokeWidth="2.5"
                            strokeDasharray="120 400"
                            strokeLinecap="round"
                            className="animate-spin-border"
                        />
                    </svg>
                )}
                <div
                    onClick={handleCardClick}
                    className={`relative z-10 glass-panel p-4 rounded-xl flex flex-col gap-3 cursor-pointer group transition-all shadow-sm select-none ${!isTodayActive
                        ? 'border border-border/50 bg-white/[0.02] opacity-40 grayscale'
                        : displayCompleted
                            ? 'border border-green-500/20 bg-green-500/[0.02]'
                            : isPartialToday
                                ? 'border border-amber-400/45 bg-amber-400/[0.06]'
                                : habit.habitType === 'bad'
                                    ? 'bg-[#E50000] border-transparent text-white shadow-[0_0_20px_rgba(229,0,0,0.3)] hover:bg-[#D40000]'
                                    : 'border border-border hover:border-primary/20 hover:bg-white/5'
                        }`}
                >
                    <div className="flex items-center justify-between w-full min-w-0 gap-4">
                        <div className="flex items-center gap-4 min-w-0 flex-1">
                            <button
                                disabled={!isTodayActive && (!habit.countLostDays || missed <= 0)}
                                onClick={(e) => {
                                    e.stopPropagation();
                                    if (habit.countLostDays && missed > 0 && onOpenLostDaysModal) {
                                        onOpenLostDaysModal(habit);
                                    } else if (isTodayActive) {
                                        if (hasSubHabits) {
                                            setShowSubHabits((v) => !v);
                                        } else {
                                            handleToggleTask(habit);
                                        }
                                    }
                                }}
                                className={`relative group/check flex-shrink-0 ${!isTodayActive && (!habit.countLostDays || missed <= 0) ? 'cursor-not-allowed' : ''}`}
                            >
                                <div
                                    className={`w-8 h-8 rounded-full border-2 flex items-center justify-center transition-transform transition-colors duration-200 active:scale-90 relative z-10
                                    ${!isTodayActive
                                            ? 'bg-zinc-500/10 border-zinc-500/35 text-zinc-400 opacity-60 cursor-not-allowed'
                                            : displayCompleted
                                                ? 'bg-green-500 border-green-500 text-black shadow-[0_0_16px_rgba(34,197,94,0.38)] habit-check-pop'
                                                : isPartialToday
                                                    ? 'bg-amber-400 border-amber-400 text-black shadow-[0_0_14px_rgba(251,191,36,0.42)]'
                                                    : habit.habitType === 'bad'
                                                        ? 'bg-transparent hover:border-white border-white/80 text-white'
                                                        : 'bg-transparent border-zinc-500 hover:border-primary'
                                        }`}
                                >
                                    {!isTodayActive ? (
                                        <div className="w-3 h-0.5 bg-zinc-400 dark:bg-zinc-500 rounded-full" />
                                    ) : displayCompleted ? (
                                        <span className="habit-icon-in flex items-center justify-center">
                                            {habit.habitType === 'bad' ? (
                                                <XIcon className="w-5 h-5 text-black stroke-[3.5]" />
                                            ) : (
                                                <Check className="w-5 h-5" />
                                            )}
                                        </span>
                                    ) : isPartialToday ? (
                                        <span className="flex items-center justify-center">
                                            <Check className="w-5 h-5 stroke-[2.8]" />
                                        </span>
                                    ) : (
                                        habit.icon && ICON_MAP[habit.icon] ? (
                                            (() => {
                                                const Icon = ICON_MAP[habit.icon]
                                                return <Icon className={`w-4 h-4 text-muted-foreground group-hover/check:text-primary transition-colors ${habit.habitType === 'bad' ? 'group-hover/check:text-white text-white' : ''}`} />
                                            })()
                                        ) : null
                                    )}
                                </div>

                                {displayCompleted && isTodayActive && (
                                    <span className="absolute inset-0 bg-green-500/30 rounded-full z-0 pointer-events-none habit-ripple-anim" />
                                )}
                            </button>
                            <div className="flex-1 min-w-0 flex flex-col justify-center">
                                <div className="flex items-center gap-2 w-full">
                                    <div
                                        className={`font-semibold text-base md:text-lg transition-all break-words leading-snug ${displayCompleted ? 'text-muted-foreground line-through decoration-primary/50' : ''}`}
                                        onDoubleClick={() => {
                                            onEditHabit(habit)
                                        }}
                                    >
                                        <TypewriterText text={habit.title} active={!!isAiTypewriting} />
                                    </div>
                                </div>
                                <div className={`text-xs flex flex-wrap items-center gap-2 mt-1 ${habit.habitType === 'bad' && !displayCompleted ? 'text-white/80' : 'text-muted-foreground'}`}>
                                    <span className="bg-white/10 px-2 py-0.5 rounded uppercase tracking-wider text-[10px]">{habit.recurrence}</span>
                                    {(habit.timerMode === 'measured' || habit.timerMode === 'discipline') && (
                                        <button
                                            type="button"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                if (!displayCompleted && isTodayActive) {
                                                    useStore.getState().openHabitTimerModal(habit.id);
                                                }
                                            }}
                                            title={`${habit.timerDurationMinutes || 30} min`}
                                            className={`inline-flex items-center justify-center p-0.5 rounded-full transition-colors ${habit.habitType === 'bad' && !displayCompleted
                                                ? 'text-white/90 hover:text-white'
                                                : 'text-zinc-600 dark:text-zinc-300 hover:text-foreground'
                                                }`}
                                        >
                                            <Clock className="w-3.5 h-3.5" strokeWidth={2} />
                                        </button>
                                    )}
                                    {!isTodayActive && (
                                        <span className="text-[10px] bg-zinc-500/20 text-zinc-400 px-2 py-0.5 rounded uppercase font-black tracking-wider">
                                            {lt(language, 'Inactivo hoy', 'Inactive today')}
                                        </span>
                                    )}
                                    {habit.streak ? <span className={`font-bold flex items-center gap-1 ${habit.habitType === 'bad' && !displayCompleted ? 'text-amber-200' : 'text-orange-400'}`}><Flame className={`w-3.5 h-3.5 ${habit.habitType === 'bad' && !displayCompleted ? 'text-amber-300 fill-amber-300' : 'text-orange-500 fill-orange-500'}`} /> {habit.streak}</span> : null}
                                </div>
                            </div>
                        </div>

                        <div className="flex items-center gap-3 flex-shrink-0">
                            {/* Missed Counter / Lost Days badge ONLY for habits with countLostDays enabled */}
                            {habit.countLostDays ? (
                                <div
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        if (onOpenLostDaysModal) onOpenLostDaysModal(habit);
                                    }}
                                    className={`flex flex-col items-end cursor-pointer hover:scale-105 transition-transform ${habit.habitType === 'bad' ? 'text-white' : 'text-red-400'}`}
                                >
                                    <div className={`text-[10px] font-bold uppercase tracking-wider flex items-center gap-1 ${habit.habitType === 'bad' ? 'opacity-90' : 'opacity-70'}`}>
                                        {lt(language, 'PERDIDO', 'LOST')}
                                    </div>
                                    <div className="text-xl font-black leading-none">{missed}</div>
                                </div>
                            ) : null}

                            <div className="hidden md:flex items-center gap-1">
                                <motion.button
                                    whileHover={{ scale: 1.1, rotate: 5 }}
                                    whileTap={{ scale: 0.9, rotate: -3 }}
                                    onClick={() => {
                                        onEditHabit(habit)
                                    }}
                                    className={`p-2 rounded-lg opacity-0 group-hover:opacity-100 transition-all ${habit.habitType === 'bad' && !displayCompleted ? 'hover:bg-white/20 text-white/80 hover:text-white' : 'hover:bg-primary/10 text-muted-foreground hover:text-primary'}`}
                                    title="Edit Habit"
                                >
                                    <Edit2 className="w-4 h-4" />
                                </motion.button>

                                <motion.button
                                    whileHover={{ scale: 1.1, rotate: 5 }}
                                    whileTap={{ scale: 0.9, rotate: -3 }}
                                    onClick={() => setIsDeleting(habit.id)}
                                    className={`p-2 rounded-lg opacity-0 group-hover:opacity-100 transition-all ${habit.habitType === 'bad' && !displayCompleted ? 'hover:bg-white/20 text-white/80 hover:text-white' : 'hover:bg-red-500/10 text-muted-foreground hover:text-red-400'}`}
                                    title="Delete Habit"
                                >
                                    <Trash2 className="w-4 h-4" />
                                </motion.button>
                            </div>

                            {/* Habit Photo Preview on the Right */}
                            {habit.photos && habit.photos.length > 0 && (
                                <div className="relative w-16 h-16 md:w-20 md:h-20 flex-shrink-0 rounded-lg overflow-hidden border border-white/10 shadow-sm cursor-pointer hover:opacity-90 transition-opacity">
                                    <LocalImage
                                        src={habit.photos[0]}
                                        alt=""
                                        className="w-full h-full object-cover"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            onEditHabit(habit);
                                        }}
                                    />
                                    {habit.photos.length > 1 && (
                                        <div className="absolute bottom-1 right-1 bg-black/75 px-1.5 py-0.5 rounded text-[9px] font-black text-white leading-none">
                                            +{habit.photos.length - 1}
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    </div>
                </div>

                {/* Collapsible Subhábitos Tree (dashed branches) */}
                <AnimatePresence initial={false}>
                    {hasSubHabits && showSubHabits && (
                        <motion.div
                            initial={{ opacity: 0, height: 0 }}
                            animate={{ opacity: 1, height: "auto" }}
                            exit={{ opacity: 0, height: 0 }}
                            transition={{ duration: 0.2 }}
                            className="overflow-hidden pl-7 pr-2 pt-2 pb-1"
                        >
                            <div className="relative pl-5 space-y-2.5 border-l-2 border-dashed border-zinc-400/70 dark:border-zinc-600">
                                {visibleSubHabits.map((sh) => {
                                    const shDone = (sh.completedDates || []).includes(todayStr)
                                    const dayTag = sh.activeDays && sh.activeDays.length > 0 && sh.activeDays.length < 7
                                        ? ` (${sh.activeDays.map((d) => dayNames[d]).join(', ')})`
                                        : ''
                                    return (
                                        <div key={sh.id} className="relative flex items-center justify-between gap-3 py-1">
                                            <span
                                                aria-hidden="true"
                                                className="absolute -left-5 top-1/2 -translate-y-1/2 w-4 border-t-2 border-dashed border-zinc-400/70 dark:border-zinc-600"
                                            />
                                            <span className={`text-sm font-bold leading-snug transition-colors ${shDone ? 'line-through text-muted-foreground' : 'text-foreground'}`}>
                                                {sh.title}
                                                {dayTag && <span className="font-semibold text-muted-foreground text-xs">{dayTag}</span>}
                                            </span>
                                            <button
                                                type="button"
                                                onClick={(e) => {
                                                    e.stopPropagation()
                                                    toggleSubHabit(habit.id, sh.id, todayStr)
                                                }}
                                                className={`w-7 h-7 rounded-full border-2 flex items-center justify-center shrink-0 transition-all active:scale-90 cursor-pointer ${shDone
                                                    ? 'bg-green-500 border-green-500 text-black shadow-sm'
                                                    : 'bg-transparent border-zinc-500 dark:border-zinc-400 text-zinc-500 hover:border-primary'
                                                    }`}
                                                title={shDone ? lt(language, "Desmarcar subhábito", "Uncheck subhabit") : lt(language, "Completar subhábito", "Complete subhabit")}
                                            >
                                                <Check className={`w-4 h-4 stroke-[2.8] ${shDone ? 'opacity-100' : 'opacity-40'}`} />
                                            </button>
                                        </div>
                                    )
                                })}
                                <div className="flex items-center justify-between text-[10px] font-bold text-muted-foreground pt-0.5">
                                    <span>
                                        {completedSubCount}/{visibleSubHabits.length} {lt(language, "completados", "completed")}
                                    </span>
                                    <span>
                                        {completedSubCount >= visibleSubHabits.length
                                            ? lt(language, "100% Completado", "100% Completed")
                                            : completedSubCount >= visibleSubHabits.length / 2
                                                ? lt(language, "Progreso parcial", "Partial progress")
                                                : lt(language, "En curso", "In progress")}
                                    </span>
                                </div>
                            </div>
                        </motion.div>
                    )}
                </AnimatePresence>
            </div>
        </MobileContextMenu>
    )
}, (prev, next) => (
    prev.habit === next.habit &&
    prev.isCompleted === next.isCompleted &&
    prev.missed === next.missed &&
    prev.language === next.language &&
    prev.isHighPriorityHighlighted === next.isHighPriorityHighlighted &&
    prev.isFocusEffectActive === next.isFocusEffectActive &&
    prev.isAiTypewriting === next.isAiTypewriting &&
    prev.priority === next.priority &&
    prev.handleToggleTask === next.handleToggleTask &&
    prev.t === next.t &&
    prev.common === next.common
))
HabitCard.displayName = "HabitCard"
