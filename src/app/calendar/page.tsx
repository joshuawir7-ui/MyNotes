"use client"

import { useStore, EventPresetType } from "@/lib/store"
import { useState, useMemo, useCallback, useEffect } from "react"
import { motion, LayoutGroup, AnimatePresence } from "framer-motion"
import { ChevronLeft, ChevronRight, ChevronUp, ChevronDown, Plus, MapPin, Clock, CheckCircle2, XCircle, Trash2, AlertCircle, UserCheck, UserX, Clock3, Flame, Calendar, ImagePlus, X, Repeat, Check, ArrowLeft, Cake, BookOpen, CreditCard, Users, Shuffle } from "lucide-react"
import { Reveal } from "@/components/ui/reveal"
import { PageDescription } from "@/components/ui/page-description"

import { translations } from "@/lib/translations"
import { useDeferredBlur } from "@/hooks/use-deferred-blur"
import { lt, pick } from "@/lib/i18n-inline"
import { getYearlyHolidayImage, pickRandomPresetImage } from "@/lib/holiday-images"
import { CalendarWidgetsPromoModal } from "@/components/ui/calendar-widgets-promo-modal"

export default function CalendarPage() {
    const appointments = useStore(state => state.appointments)
    const tasks = useStore(state => state.tasks)
    const addAppointment = useStore(state => state.addAppointment)
    const updateAppointment = useStore(state => state.updateAppointment)
    const deleteAppointment = useStore(state => state.deleteAppointment)
    const calendarNotes = useStore(state => state.calendarNotes)
    const setCalendarNote = useStore(state => state.setCalendarNote)
    const language = useStore(state => state.language)
    const loadAllTasks = useStore(state => state.loadAllTasks)
    const unloadTasks = useStore(state => state.unloadTasks)
    const t = translations[language].pages.calendar
    const common = translations[language].common
    const [isMounted, setIsMounted] = useState(false)
    const [currentDate, setCurrentDate] = useState(new Date())
    const [selectedDate, setSelectedDate] = useState<string | null>(null)
    const [showAddModal, setShowAddModal] = useState(false)
    const modalBlur = useDeferredBlur(showAddModal)
    const [newApptTitle, setNewApptTitle] = useState("")
    const [newApptNotes, setNewApptNotes] = useState("")
    const [newApptTime, setNewApptTime] = useState("12:00")
    const [selectedColor, setSelectedColor] = useState("#7f0df2") // Default to primary
    const [newApptImage, setNewApptImage] = useState<string | null>(null)
    const [newApptWidgetColor, setNewApptWidgetColor] = useState<'pink' | 'red' | 'yellow' | 'green' | 'purple' | 'blue' | 'turquoise' | 'orange'>('pink')
    const [newApptRecurrence, setNewApptRecurrence] = useState<'none' | 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'yearly'>('none')
    const [eventPreset, setEventPreset] = useState<EventPresetType>('general')
    const [presetPersonName, setPresetPersonName] = useState("")
    const [presetMedicalPlace, setPresetMedicalPlace] = useState("")
    const [presetMeetingPlace, setPresetMeetingPlace] = useState("")
    const [presetAcademicKind, setPresetAcademicKind] = useState<'Prueba' | 'Ejercicios' | 'Práctica' | 'Examen' | 'Tarea'>('Prueba')
    const [presetAcademicTopic, setPresetAcademicTopic] = useState("")
    const [presetAcademicSubject, setPresetAcademicSubject] = useState("")
    const [showAcademicKindMenu, setShowAcademicKindMenu] = useState(false)

    const selectEventPreset = (nextPreset: EventPresetType) => {
        setEventPreset(nextPreset)
        setShowAcademicKindMenu(false)
        if (nextPreset === 'birthday') {
            setNewApptRecurrence('yearly')
            setSelectedColor('#ec4899')
            setNewApptWidgetColor('pink')
            setNewApptImage(prev => pickRandomPresetImage('birthday', prev))
        } else if (nextPreset === 'medical') {
            setNewApptRecurrence('none')
            setSelectedColor('#14b8a6')
            setNewApptWidgetColor('turquoise')
            setNewApptTitle(pick(language, { es: 'Cita Médica', en: 'Medical Appointment', zh: '医疗预约' }))
            setNewApptImage(prev => pickRandomPresetImage('medical', prev))
        } else if (nextPreset === 'academic') {
            setNewApptRecurrence('none')
            setSelectedColor('#3b82f6')
            setNewApptWidgetColor('blue')
            setPresetAcademicKind('Prueba')
            setNewApptImage(prev => pickRandomPresetImage('academic', prev))
        } else if (nextPreset === 'payment') {
            setNewApptRecurrence('monthly')
            setSelectedColor('#f59e0b')
            setNewApptWidgetColor('yellow')
            setNewApptTitle('')
            setNewApptImage(prev => pickRandomPresetImage('payment', prev))
        } else if (nextPreset === 'meeting') {
            setNewApptRecurrence('none')
            setSelectedColor('#8b5cf6')
            setNewApptWidgetColor('purple')
            setNewApptTitle('')
            setNewApptImage(prev => pickRandomPresetImage('meeting', prev))
        } else {
            setNewApptRecurrence('none')
            setSelectedColor('#7f0df2')
            setNewApptWidgetColor('pink')
            setNewApptTitle('')
            setNewApptImage(null)
        }
    }
    const [showRepeatSheet, setShowRepeatSheet] = useState(false)
    const [showTimePicker, setShowTimePicker] = useState(false)
    const [showMonthPicker, setShowMonthPicker] = useState(false)
    const [pickerYear, setPickerYear] = useState(new Date().getFullYear())
    const [showMonthHintGlow, setShowMonthHintGlow] = useState(false)

    const recurrenceOptions: { id: 'none' | 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'yearly'; labelEs: string; labelEn: string; labelZh: string }[] = [
        { id: 'none', labelEs: 'Nunca', labelEn: 'Never', labelZh: '从不' },
        { id: 'daily', labelEs: 'Diariamente', labelEn: 'Daily', labelZh: '每天' },
        { id: 'weekdays', labelEs: 'Lunes a viernes', labelEn: 'Weekdays', labelZh: '周一至周五' },
        { id: 'weekly', labelEs: 'Semanalmente', labelEn: 'Weekly', labelZh: '每周' },
        { id: 'monthly', labelEs: 'Mensualmente', labelEn: 'Monthly', labelZh: '每月' },
        { id: 'yearly', labelEs: 'Anualmente', labelEn: 'Yearly', labelZh: '每年' },
    ]

    const getRecurrenceLabel = (rec: string) => {
        const found = recurrenceOptions.find(o => o.id === rec) || recurrenceOptions[0]
        if (language === 'zh') return found.labelZh
        return language === 'es' ? found.labelEs : found.labelEn
    }

    const widgetPastelColors: { id: 'pink' | 'red' | 'yellow' | 'green' | 'purple' | 'blue' | 'turquoise' | 'orange'; label: string; gradient: string }[] = [
        { id: 'pink', label: 'Rosa', gradient: 'linear-gradient(135deg, #F093FB 0%, #B857B2 100%)' },
        { id: 'red', label: 'Rojo', gradient: 'linear-gradient(135deg, #FF512F 0%, #B30000 100%)' },
        { id: 'yellow', label: 'Amarillo', gradient: 'linear-gradient(135deg, #FFF000 0%, #FF8A00 100%)' },
        { id: 'green', label: 'Verde', gradient: 'linear-gradient(135deg, #B9E8A0 0%, #6CC454 100%)' },
        { id: 'purple', label: 'Morado', gradient: 'linear-gradient(135deg, #D0A3FF 0%, #8A4FFF 100%)' },
        { id: 'blue', label: 'Azul', gradient: 'linear-gradient(135deg, #8EC5FC 0%, #4A90E2 100%)' },
        { id: 'turquoise', label: 'Turquesa', gradient: 'linear-gradient(135deg, #84FAB0 0%, #26C6DA 100%)' },
        { id: 'orange', label: 'Naranja', gradient: 'linear-gradient(135deg, #FFD194 0%, #FF7E5F 100%)' },
    ]

    const handleEventImageSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0]
        if (!file) return
        const reader = new FileReader()
        reader.onload = () => {
            const img = new Image()
            img.onload = () => {
                const maxDim = 256
                let { width, height } = img
                if (width > maxDim || height > maxDim) {
                    const ratio = Math.min(maxDim / width, maxDim / height)
                    width = Math.round(width * ratio)
                    height = Math.round(height * ratio)
                }
                const canvas = document.createElement('canvas')
                canvas.width = width
                canvas.height = height
                const ctx = canvas.getContext('2d')
                if (ctx) {
                    ctx.clearRect(0, 0, width, height)
                    ctx.drawImage(img, 0, 0, width, height)
                    setNewApptImage(canvas.toDataURL('image/png'))
                }
            }
            img.src = reader.result as string
        }
        reader.readAsDataURL(file)
        e.target.value = ''
    }

    const formatTime12h = (timeStr?: string) => {
        if (!timeStr || !timeStr.includes(':')) return timeStr || 'All Day'
        const [hStr, mStr] = timeStr.split(':')
        const h = parseInt(hStr, 10)
        const m = parseInt(mStr, 10)
        if (isNaN(h) || isNaN(m)) return timeStr
        const period = h >= 12 ? 'PM' : 'AM'
        const h12 = h % 12 === 0 ? 12 : h % 12
        return `${h12}:${m.toString().padStart(2, '0')} ${period}`
    }
    const [quickNoteText, setQuickNoteText] = useState("")
    const [quickNoteTitle, setQuickNoteTitle] = useState("")
    const [noteSaved, setNoteSaved] = useState(false)
    const [aiAffectedEventIds, setAiAffectedEventIds] = useState<Set<string>>(new Set())

    useEffect(() => {
        const triggerCalChoreo = (detail: any) => {
            const ids = Array.isArray(detail?.affectedEventIds)
                ? detail.affectedEventIds.filter((id: string) => id && id !== '__pending_event__')
                : []
            const focusDate = typeof detail?.eventFocusDate === 'string' ? detail.eventFocusDate : ''
            if (focusDate && /^\d{4}-\d{2}-\d{2}$/.test(focusDate)) {
                const [y, m] = focusDate.split('-').map(Number)
                if (y && m) {
                    setCurrentDate(new Date(y, m - 1, 1))
                    setSelectedDate(focusDate)
                }
            }
            if (ids.length > 0) {
                setAiAffectedEventIds(new Set(ids))
            }
            if (ids.length > 0 || focusDate) {
                setTimeout(() => {
                    const el =
                        (ids[0] ? document.querySelector(`[data-event-id="${ids[0]}"]`) : null) ||
                        (focusDate ? document.querySelector(`[data-calendar-date="${focusDate}"]`) : null)
                    if (el) {
                        el.scrollIntoView({ behavior: "smooth", block: "center" })
                    }
                }, 160)
                setTimeout(() => {
                    setAiAffectedEventIds(new Set())
                }, 2800)
            }
        }
        const handler = (e: Event) => triggerCalChoreo((e as CustomEvent)?.detail || {})
        window.addEventListener("mynotes:ai-choreography", handler)
        const pending = (window as any).__mynotesPendingChoreo
        if (pending && Date.now() - pending.ts < 4500 && ((pending.meta?.affectedEventIds?.length || 0) > 0 || pending.meta?.eventFocusDate)) {
            triggerCalChoreo(pending.meta)
        }
        return () => window.removeEventListener("mynotes:ai-choreography", handler)
    }, [])

    useEffect(() => {
        loadAllTasks()
        setIsMounted(true)
        setSelectedDate(new Date().toISOString().split('T')[0])

        try {
            const firstEvTs = parseInt(localStorage.getItem('mynotes:cal-first-event-ts') || '0', 10)
            const hintSeen = localStorage.getItem('mynotes:cal-month-hint-seen') === '1'
            if (!hintSeen && firstEvTs > 0 && Date.now() - firstEvTs >= 3 * 24 * 60 * 60 * 1000) {
                setShowMonthHintGlow(true)
            }
        } catch { }

        // Auto-seed annual default holidays (and backfill their PNG images if missing)
        const currentYear = new Date().getFullYear()
        const existingAppts = useStore.getState().appointments || []
        const existingById = new Map(existingAppts.map(a => [a.id, a]))
        const defaultHolidays = [
            { id: 'holiday_new_year', title: 'Año Nuevo', date: `${currentYear}-01-01`, color: '#3b82f6', widgetColor: 'blue' as const, image: getYearlyHolidayImage('holiday_new_year', currentYear) || '/images/holiday-new-year.png', notes: '¡Feliz Año Nuevo!' },
            { id: 'holiday_valentines', title: 'San Valentín', date: `${currentYear}-02-14`, color: '#ec4899', widgetColor: 'pink' as const, image: getYearlyHolidayImage('holiday_valentines', currentYear) || '/images/holiday-valentines.png', notes: 'Día del amor y la amistad.' },
            { id: 'holiday_halloween', title: 'Halloween', date: `${currentYear}-10-31`, color: '#f97316', widgetColor: 'orange' as const, image: getYearlyHolidayImage('holiday_halloween', currentYear) || '/images/holiday-halloween.png', notes: 'Noche de brujas.' },
            { id: 'holiday_christmas', title: 'Navidad', date: `${currentYear}-12-25`, color: '#22c55e', widgetColor: 'green' as const, image: getYearlyHolidayImage('holiday_christmas', currentYear) || '/images/holiday-christmas.png', notes: '¡Feliz Navidad!' },
        ]
        const missing = defaultHolidays.filter(h => !existingById.has(h.id))
        const needsImageSync = defaultHolidays.some(h => {
            const cur = existingById.get(h.id)
            return cur && cur.image !== h.image
        })
        if (missing.length > 0 || needsImageSync) {
            const imgMap = new Map(defaultHolidays.map(h => [h.id, h.image]))
            useStore.setState((s) => ({
                appointments: [
                    ...(s.appointments || []).map(a =>
                        imgMap.has(a.id) && a.image !== imgMap.get(a.id)
                            ? { ...a, image: imgMap.get(a.id), lastUpdated: Date.now() }
                            : a
                    ),
                    ...missing.map(h => ({
                        ...h,
                        time: '09:00',
                        status: 'pending' as const,
                        recurrence: 'yearly' as const,
                        isSystemHoliday: true,
                        lastUpdated: Date.now(),
                    })),
                ],
            }))
        }

        const hintHandler = () => setShowMonthHintGlow(true)
        window.addEventListener('mynotes:trigger-cal-month-hint', hintHandler)
        return () => {
            unloadTasks()
            window.removeEventListener('mynotes:trigger-cal-month-hint', hintHandler)
        }
    }, [loadAllTasks, unloadTasks])

    // Sync quickNoteText+Title when selectedDate changes
    useEffect(() => {
        if (selectedDate) {
            const saved = calendarNotes[selectedDate]
            setQuickNoteTitle(saved?.title || "")
            setQuickNoteText(saved?.text || "")
            setNoteSaved(false)
        }
    }, [selectedDate, calendarNotes])

    const handleSaveNote = () => {
        if (!selectedDate) return
        setCalendarNote(selectedDate, quickNoteTitle, quickNoteText)
        setNoteSaved(true)
        setTimeout(() => setNoteSaved(false), 2000)
    }

    const eventColors = [
        { name: 'Purple', value: '#7f0df2', bg: 'bg-[#7f0df2]/20', text: 'text-[#7f0df2]', border: 'border-[#7f0df2]/30' },
        { name: 'Pink', value: '#ec4899', bg: 'bg-[#ec4899]/20', text: 'text-[#ec4899]', border: 'border-[#ec4899]/30' },
        { name: 'Rose', value: '#f43f5e', bg: 'bg-[#f43f5e]/20', text: 'text-[#f43f5e]', border: 'border-[#f43f5e]/30' },
        { name: 'Red', value: '#ef4444', bg: 'bg-[#ef4444]/20', text: 'text-[#ef4444]', border: 'border-[#ef4444]/30' },
        { name: 'Orange', value: '#f97316', bg: 'bg-[#f97316]/20', text: 'text-[#f97316]', border: 'border-[#f97316]/30' },
        { name: 'Yellow', value: '#eab308', bg: 'bg-[#eab308]/20', text: 'text-[#eab308]', border: 'border-[#eab308]/30' },
        { name: 'Green', value: '#22c55e', bg: 'bg-[#22c55e]/20', text: 'text-[#22c55e]', border: 'border-[#22c55e]/30' },
        { name: 'Emerald', value: '#10b981', bg: 'bg-[#10b981]/20', text: 'text-[#10b981]', border: 'border-[#10b981]/30' },
        { name: 'Teal', value: '#14b8a6', bg: 'bg-[#14b8a6]/20', text: 'text-[#14b8a6]', border: 'border-[#14b8a6]/30' },
        { name: 'Cyan', value: '#06b6d4', bg: 'bg-[#06b6d4]/20', text: 'text-[#06b6d4]', border: 'border-[#06b6d4]/30' },
        { name: 'Blue', value: '#3b82f6', bg: 'bg-[#3b82f6]/20', text: 'text-[#3b82f6]', border: 'border-[#3b82f6]/30' },
        { name: 'Indigo', value: '#6366f1', bg: 'bg-[#6366f1]/20', text: 'text-[#6366f1]', border: 'border-[#6366f1]/30' },
    ]

    const daysInMonth = new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 0).getDate()
    const firstDayOfMonth = new Date(currentDate.getFullYear(), currentDate.getMonth(), 1).getDay()

    // Sunday start (0)
    const startingDay = firstDayOfMonth

    const monthNames = language === 'es'
        ? ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"]
        : language === 'zh'
            ? ["一月", "二月", "三月", "四月", "五月", "六月", "七月", "八月", "九月", "十月", "十一月", "十二月"]
            : ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]

    const prevMonth = () => {
        setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() - 1, 1))
    }

    const nextMonth = () => {
        setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 1))
    }

    const appointmentMatchesDate = useCallback((apt: any, dateStr: string) => {
        if (!apt?.date || !/^\d{4}-\d{2}-\d{2}$/.test(apt.date)) return false
        const rec = apt.recurrence || 'none'
        if (rec === 'none') return apt.date === dateStr
        if (rec === 'yearly') {
            return apt.date.slice(5) === dateStr.slice(5)
        }
        if (dateStr < apt.date) return false
        if (rec === 'daily') return true
        const dObj = new Date(dateStr + 'T12:00:00')
        const dow = dObj.getDay()
        if (rec === 'weekdays') return dow >= 1 && dow <= 5
        const aObj = new Date(apt.date + 'T12:00:00')
        if (rec === 'weekly') return dow === aObj.getDay()
        if (rec === 'monthly') return dObj.getDate() === aObj.getDate()
        return apt.date === dateStr
    }, [])

    const appointmentsByDate = useMemo(() => {
        const map: Record<string, any[]> = {}
        const viewYear = currentDate.getFullYear()
        appointments.forEach(apt => {
            if (!map[apt.date]) map[apt.date] = []
            map[apt.date].push({
                id: apt.id,
                title: apt.title,
                type: 'appointment' as const,
                status: apt.status,
                color: apt.color,
                notes: apt.notes,
                time: apt.time,
                image: getYearlyHolidayImage(apt.id, viewYear) || apt.image,
                widgetColor: apt.widgetColor,
                recurrence: apt.recurrence,
                isSystemHoliday: apt.isSystemHoliday
            })
        })
        return map
    }, [appointments, currentDate])

    const relevantCalendarTasks = useMemo(() => {
        return tasks.filter(t => !t.isHabit || t.projectId === 'someday')
    }, [tasks])

    const calendarItemsByDate = useMemo(() => {
        const map: Record<string, any[]> = {}
        const year = currentDate.getFullYear()
        const month = currentDate.getMonth()
        const daysInM = new Date(year, month + 1, 0).getDate()

        for (let d = 1; d <= daysInM; d++) {
            const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
            map[dateStr] = []
            const dayAppts = appointments.filter(apt => appointmentMatchesDate(apt, dateStr)).map(apt => ({
                id: apt.id,
                title: apt.title,
                type: 'appointment' as const,
                status: apt.status,
                color: apt.color,
                notes: apt.notes,
                time: apt.time,
                image: getYearlyHolidayImage(apt.id, year) || apt.image,
                widgetColor: apt.widgetColor,
                recurrence: apt.recurrence,
                isSystemHoliday: apt.isSystemHoliday
            }))
            if (dayAppts.length > 0) {
                map[dateStr].push(...dayAppts)
            }
            // Add Quick Note as an event if it exists and has content
            const note = calendarNotes[dateStr]
            if (note && (note.title || note.text)) {
                map[dateStr].push({
                    id: `note-${dateStr}`,
                    title: note.title || note.text.slice(0, 30),
                    type: 'note' as const,
                    status: 'pending' as const,
                    color: '#6b7280'
                })
            }
        }

        relevantCalendarTasks.forEach(task => {
            if (!task.isHabit) {
                if (task.dueDate && map[task.dueDate]) {
                    const isCompleted = task.completed
                    map[task.dueDate].push({
                        id: task.id,
                        title: task.title,
                        type: 'task' as const,
                        status: isCompleted ? ('completed' as const) : ('pending' as const),
                        color: '#3b82f6'
                    })
                }
            } else {
                const completedSet = new Set(task.completedDates || [])
                const activeDaysSet = task.activeDays ? new Set(task.activeDays) : null

                for (let d = 1; d <= daysInM; d++) {
                    const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
                    if (task.dueDate && dateStr < task.dueDate) {
                        continue
                    }

                    const dateObj = new Date(year, month, d)
                    const dayOfWeek = dateObj.getDay()

                    let isActive = false;
                    if (task.recurrence === 'Daily' || task.recurrence === 'Weekly') {
                        isActive = !activeDaysSet || activeDaysSet.has(dayOfWeek)
                    } else if (task.recurrence === 'Monthly') {
                        isActive = !activeDaysSet || activeDaysSet.has(d)
                    }

                    if (isActive) {
                        const isCompleted = completedSet.has(dateStr)
                        map[dateStr].push({
                            id: task.id,
                            title: task.title,
                            type: 'habit' as const,
                            status: isCompleted ? ('completed' as const) : ('pending' as const),
                            color: '#7f0df2'
                        })
                    }
                }
            }
        })

        return map
    }, [currentDate, appointments, appointmentMatchesDate, relevantCalendarTasks, calendarNotes])

    const getCalendarItemsForDate = useCallback((dateString: string) => {
        if (calendarItemsByDate[dateString]) {
            return calendarItemsByDate[dateString];
        }

        const dayAppointments = appointmentsByDate[dateString] || [];

        const dateObj = new Date(dateString + 'T12:00:00');
        const dayOfWeek = dateObj.getDay();

        // Include quick note as event
        const noteItems: any[] = []
        const note = calendarNotes[dateString]
        if (note && (note.title || note.text)) {
            noteItems.push({
                id: `note-${dateString}`,
                title: note.title || note.text.slice(0, 30),
                type: 'note' as const,
                status: 'pending' as const,
                color: '#6b7280'
            })
        }

        const dayTasks = relevantCalendarTasks.filter(task => {
            if (!task.isHabit) {
                return task.dueDate === dateString;
            }
            if (task.dueDate && dateString < task.dueDate) {
                return false;
            }
            if (task.recurrence === 'Daily' || task.recurrence === 'Weekly') {
                return !task.activeDays || task.activeDays.includes(dayOfWeek);
            }
            if (task.recurrence === 'Monthly') {
                const dayOfMonth = dateObj.getDate();
                return !task.activeDays || task.activeDays.includes(dayOfMonth);
            }
            return false;
        }).map(task => {
            const isCompleted = task.isHabit
                ? (task.completedDates?.includes(dateString) ?? false)
                : task.completed;
            return {
                id: task.id,
                title: task.title,
                type: task.isHabit ? ('habit' as const) : ('task' as const),
                status: isCompleted ? ('completed' as const) : ('pending' as const),
                color: task.isHabit ? '#7f0df2' : '#3b82f6'
            };
        });

        return [...dayAppointments, ...noteItems, ...dayTasks];
    }, [calendarItemsByDate, appointmentsByDate, relevantCalendarTasks, calendarNotes])

    const handleAddAppointment = (e: React.FormEvent) => {
        e.preventDefault()
        if (!selectedDate) return

        let finalTitle = newApptTitle.trim()
        let finalNotes = newApptNotes.trim()
        let personNameMeta: string | undefined
        let academicKindMeta: string | undefined
        let academicTopicMeta: string | undefined
        let academicSubjectMeta: string | undefined

        if (eventPreset === 'birthday') {
            const pName = presetPersonName.trim()
            if (pName) {
                personNameMeta = pName
                finalTitle = pick(language, {
                    es: `Cumpleaños de ${pName}`,
                    en: `${pName}'s Birthday`,
                    zh: `${pName}的生日`,
                })
            } else {
                finalTitle = pick(language, { es: 'Cumpleaños', en: 'Birthday', zh: '生日' })
            }
        } else if (eventPreset === 'medical') {
            finalTitle = finalTitle || pick(language, { es: 'Cita Médica', en: 'Medical Appointment', zh: '医疗预约' })
            const place = presetMedicalPlace.trim()
            const tip = pick(language, {
                es: 'Procura estar una hora antes.',
                en: 'Try to arrive one hour early.',
                zh: '请尽量提前一小时到达。',
            })
            const parts = [
                place ? `${pick(language, { es: 'Ubicación', en: 'Location', zh: '地点' })}: ${place}` : '',
                finalNotes,
                tip,
            ].filter(Boolean)
            finalNotes = parts.join(' · ')
        } else if (eventPreset === 'academic') {
            const topic = presetAcademicTopic.trim()
            const subj = presetAcademicSubject.trim()
            academicKindMeta = presetAcademicKind
            academicTopicMeta = topic || presetAcademicKind
            academicSubjectMeta = subj || undefined
            finalTitle = topic ? `${presetAcademicKind}: ${topic}` : presetAcademicKind
            finalNotes = [
                subj ? `${pick(language, { es: 'Materia', en: 'Subject', zh: '科目' })}: ${subj}` : '',
                finalNotes,
            ].filter(Boolean).join(' · ')
        } else if (eventPreset === 'meeting') {
            finalTitle = finalTitle || pick(language, { es: 'Reunión', en: 'Meeting', zh: '会议' })
            const place = presetMeetingPlace.trim()
            finalNotes = [
                place ? `${pick(language, { es: 'Lugar', en: 'Place', zh: '地点' })}: ${place}` : '',
                finalNotes,
            ].filter(Boolean).join(' · ')
        } else if (eventPreset === 'payment') {
            finalTitle = finalTitle || pick(language, { es: 'Pago', en: 'Payment', zh: '账单' })
        } else {
            finalTitle = finalTitle || pick(language, { es: 'Evento', en: 'Event', zh: '日程' })
        }

        addAppointment({
            title: finalTitle,
            date: selectedDate,
            time: newApptTime || "12:00",
            notes: finalNotes,
            status: 'pending',
            color: selectedColor,
            image: newApptImage || undefined,
            widgetColor: newApptWidgetColor,
            recurrence: newApptRecurrence,
            presetType: eventPreset,
            personName: personNameMeta,
            academicKind: academicKindMeta,
            academicTopic: academicTopicMeta,
            academicSubject: academicSubjectMeta,
        })
        try {
            if (!localStorage.getItem('mynotes:cal-first-event-ts')) {
                localStorage.setItem('mynotes:cal-first-event-ts', String(Date.now()))
            }
        } catch { }
        setNewApptTitle("")
        setNewApptNotes("")
        setNewApptTime("12:00")
        setSelectedColor("#7f0df2")
        setNewApptImage(null)
        setNewApptWidgetColor('pink')
        setNewApptRecurrence('none')
        setEventPreset('general')
        setPresetPersonName("")
        setPresetMedicalPlace("")
        setPresetMeetingPlace("")
        setPresetAcademicKind('Prueba')
        setPresetAcademicTopic("")
        setPresetAcademicSubject("")
        setShowAcademicKindMenu(false)
        setShowAddModal(false)
    }

    const renderCalendarDays = () => {
        const days = []
        for (let i = 0; i < startingDay; i++) {
            days.push(<div key={`empty-${i}`} className="min-h-[90px] md:min-h-[100px] bg-transparent border-b border-r border-white/5" />)
        }

        for (let d = 1; d <= daysInMonth; d++) {
            const dateString = `${currentDate.getFullYear()}-${String(currentDate.getMonth() + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
            const isToday = dateString === new Date().toISOString().split('T')[0]
            const isSelected = selectedDate === dateString

            const dayItems = getCalendarItemsForDate(dateString)

            const dateObj = new Date(currentDate.getFullYear(), currentDate.getMonth(), d);
            const dayOfWeek = dateObj.getDay(); // 0 = Sun, ..., 6 = Sat

            const prevDateStr = `${currentDate.getFullYear()}-${String(currentDate.getMonth() + 1).padStart(2, '0')}-${String(d - 1).padStart(2, '0')}`
            const nextDateStr = `${currentDate.getFullYear()}-${String(currentDate.getMonth() + 1).padStart(2, '0')}-${String(d + 1).padStart(2, '0')}`
            const leftFree = dayOfWeek > 0 && d > 1 && getCalendarItemsForDate(prevDateStr).length === 0
            const rightFree = dayOfWeek < 6 && d < daysInMonth && getCalendarItemsForDate(nextDateStr).length === 0

            const chipExpandClass =
                leftFree && rightFree
                    ? 'w-max min-w-full max-w-[215%] self-center z-20'
                    : leftFree && !rightFree
                        ? 'w-max min-w-full max-w-[185%] self-end z-20'
                        : !leftFree && rightFree
                            ? 'w-max min-w-full max-w-[185%] self-start z-20'
                            : 'w-full max-w-full'
            const isSurrounded = !leftFree && !rightFree

            days.push(
                <div
                    key={d}
                    data-calendar-date={dateString}
                    onClick={() => setSelectedDate(dateString)}
                    className={`min-h-[90px] md:min-h-[100px] p-1 md:p-2 border-b border-r border-white/5 relative group cursor-pointer transition-all hover:bg-white/[0.03] flex flex-col items-center ${dayItems.length > 0 ? 'overflow-visible z-20 hover:z-30' : 'overflow-hidden md:overflow-visible z-0'}
                ${isSelected ? 'bg-primary/[0.07] ring-1 ring-inset ring-primary/20' : ''}
                ${isToday ? 'bg-white/[0.02]' : ''}
            `}
                >
                    <div className={`text-xs font-bold mb-1 md:mb-1.5 w-5 h-5 md:w-6 md:h-6 flex items-center justify-center rounded-full transition-colors shrink-0
                ${isToday ? 'bg-primary text-primary-foreground dark:text-black font-black shadow-[0_0_10px_rgba(var(--primary-rgb),0.4)]' : 'text-muted-foreground group-hover:text-foreground'}
            `}>
                        {d}
                    </div>

                    {(() => {
                        const imgEvent = dayItems.find(item => item.type === 'appointment' && item.image)
                        if (!imgEvent?.image) return null
                        return (
                            <img
                                src={imgEvent.image}
                                alt={imgEvent.title || ''}
                                loading="lazy"
                                decoding="async"
                                className="w-5 h-5 md:w-6 md:h-6 object-contain mb-0.5 shrink-0 drop-shadow-sm pointer-events-none select-none"
                            />
                        )
                    })()}

                    {dayItems.length > 0 && (
                        <div className="flex items-center justify-center gap-0.5 md:gap-1 flex-wrap mb-1 md:mb-1.5 px-0.5 z-10 shrink-0">
                            {dayItems.map((item, idx) => {
                                let dotColor = '#7f0df2'
                                if (item.type === 'appointment') {
                                    dotColor = item.color || '#7f0df2'
                                } else if (item.type === 'task') {
                                    dotColor = '#3b82f6'
                                } else if (item.type === 'habit') {
                                    dotColor = '#7f0df2'
                                } else if (item.type === 'note') {
                                    dotColor = '#374151' // dark gray for notes
                                }
                                return (
                                    <div
                                        key={`dot-${item.id}-${idx}`}
                                        className="w-2 h-2 md:w-2.5 md:h-2.5 rounded-full shrink-0 shadow-sm border border-black/10 dark:border-white/20 transition-transform hover:scale-125"
                                        style={{ backgroundColor: dotColor }}
                                    />
                                )
                            })}
                        </div>
                    )}

                    <div className="relative z-30 flex flex-col items-center space-y-1 w-full box-border overflow-visible">
                        {dayItems.slice(0, 3).map(item => {
                            if (item.type === 'note') {
                                return (
                                    <div
                                        key={item.id}
                                        className={`relative overflow-hidden bg-white dark:bg-[#141416] text-[8px] md:text-[9px] font-bold px-1.5 md:px-2 py-0.5 md:py-1 rounded-md md:rounded border whitespace-normal break-words leading-tight text-center shrink-0 text-[#9ca3af] border-[#6b7280]/30 shadow-sm box-border ${chipExpandClass}`}
                                    >
                                        <span className="absolute inset-0 bg-[#6b7280]/20 pointer-events-none" aria-hidden="true" />
                                        <span className={`relative z-10 ${isSurrounded ? 'line-clamp-2' : ''}`}>{item.title}</span>
                                    </div>
                                )
                            } else if (item.type === 'appointment') {
                                const config = eventColors.find(c => c.value === item.color) || eventColors[0]
                                const isAiEvent = aiAffectedEventIds.has(item.id)
                                const tintBg = (item.status === 'completed' || item.status === 'attendance')
                                    ? 'bg-green-500/20'
                                    : (item.status === 'failed' || item.status === 'absence')
                                        ? 'bg-red-500/20'
                                        : item.status === 'tardiness'
                                            ? 'bg-yellow-500/20'
                                            : config.bg
                                return (
                                    <div
                                        key={item.id}
                                        data-event-id={item.id}
                                        className={`relative overflow-hidden bg-white dark:bg-[#141416] text-[8px] md:text-[9px] font-bold px-1.5 md:px-2 py-0.5 md:py-1 rounded-md md:rounded border whitespace-normal break-words leading-tight flex items-center justify-center gap-0.5 md:gap-1 shrink-0 text-center shadow-sm box-border ${chipExpandClass}
                                        ${item.status === 'completed' || item.status === 'attendance' ? 'text-green-300 border-green-500/30' :
                                                item.status === 'failed' || item.status === 'absence' ? 'text-red-300 border-red-500/30' :
                                                    item.status === 'tardiness' ? 'text-yellow-300 border-yellow-500/30' :
                                                        `${config.text} ${config.border}`}
                                        ${isAiEvent ? 'ring-2 ring-indigo-500 shadow-lg z-30' : ''}
                                     `}
                                    >
                                        <span className={`absolute inset-0 pointer-events-none ${tintBg}`} aria-hidden="true" />
                                        {(item.status === 'completed' || item.status === 'attendance') && <CheckCircle2 className="relative z-10 w-2 h-2 md:w-2.5 md:h-2.5 shrink-0" />}
                                        {(item.status === 'failed' || item.status === 'absence') && <XCircle className="relative z-10 w-2 h-2 md:w-2.5 md:h-2.5 shrink-0" />}
                                        {item.status === 'tardiness' && <Clock3 className="relative z-10 w-2 h-2 md:w-2.5 md:h-2.5 shrink-0" />}
                                        <span className={`relative z-10 leading-tight whitespace-normal break-words ${isSurrounded ? 'line-clamp-2' : ''}`}>{item.title}</span>
                                    </div>
                                )
                            } else {
                                const isComp = item.status === 'completed'
                                const isHabit = item.type === 'habit'
                                const tintBg = isComp ? 'bg-green-500/20' : isHabit ? 'bg-[#7f0df2]/20' : 'bg-[#3b82f6]/20'
                                return (
                                    <div
                                        key={item.id}
                                        className={`relative overflow-hidden bg-white dark:bg-[#141416] text-[8px] md:text-[9px] font-bold px-1.5 md:px-2 py-0.5 md:py-1 rounded-md md:rounded border whitespace-normal break-words leading-tight flex items-center justify-center gap-0.5 md:gap-1 shrink-0 text-center shadow-sm box-border ${chipExpandClass}
                                        ${isComp
                                                ? 'text-green-300 border-green-500/30 line-through opacity-70'
                                                : isHabit
                                                    ? 'text-[#c084fc] border-[#7f0df2]/30'
                                                    : 'text-[#60a5fa] border-[#3b82f6]/30'
                                            }`}
                                    >
                                        <span className={`absolute inset-0 pointer-events-none ${tintBg}`} aria-hidden="true" />
                                        {isComp && <CheckCircle2 className="relative z-10 w-2 h-2 md:w-2.5 md:h-2.5 shrink-0 text-green-400" />}
                                        {!isComp && isHabit && <Flame className="relative z-10 w-2 h-2 md:w-2.5 md:h-2.5 shrink-0 text-orange-400 fill-orange-400" />}
                                        <span className={`relative z-10 leading-tight whitespace-normal break-words ${isSurrounded ? 'line-clamp-2' : ''}`}>{item.title}</span>
                                    </div>
                                )
                            }
                        })}
                        {dayItems.length > 3 && (
                            <div className="text-[7.5px] md:text-[8px] text-muted-foreground text-center font-bold">
                                +{dayItems.length - 3} {lt(language, 'más', 'more')}
                            </div>
                        )}
                    </div>

                    {isSelected && (
                        <button
                            onClick={(e) => { e.stopPropagation(); setSelectedDate(dateString); setShowAddModal(true) }}
                            className={`absolute w-5 h-5 md:w-6 md:h-6 rounded-full bg-primary/20 text-primary hover:bg-primary hover:text-black items-center justify-center transition-all shadow-lg active:scale-95 ${
                                dayItems.length > 0
                                    ? 'hidden md:flex top-1 left-1 md:top-2 md:left-2 z-30'
                                    : 'flex bottom-1 right-1 md:bottom-2 md:right-2 z-10'
                            }`}
                        >
                            <Plus className="w-3 h-3 md:w-3.5 md:h-3.5" />
                        </button>
                    )}
                </div>
            )
        }
        return days
    }


    return (
        <div className="min-h-screen bg-background text-foreground p-2 sm:p-4 md:p-6 transition-colors duration-300 relative selection:bg-primary/30 flex flex-col items-center">
            <CalendarWidgetsPromoModal />
            {/* Ambient Background Gradients */}
            <div className="fixed top-0 left-0 w-full h-full overflow-hidden pointer-events-none z-0" />

            <div className="relative z-10 w-full max-w-5xl">
                <Reveal margin="0px" duration={0.4} className="relative z-40">
                    <header className="flex flex-col md:flex-row items-center justify-between gap-4 md:gap-6 mb-6 md:mb-8 text-center md:text-left">
                        <div className="flex flex-col items-center md:items-start">
                            <h1 className="text-3xl font-black tracking-tighter sm:text-4xl font-dancing-mobile">{t.title}</h1>
                            <div className="hidden md:block">
                                <PageDescription animate={false} size="lg" dancing="all">{t.description}</PageDescription>
                            </div>
                        </div>
                        <div className="relative flex items-center gap-4 bg-white/10 dark:bg-zinc-900/90 md:backdrop-blur-md rounded-2xl p-1.5 border border-white/10 shadow-lg">
                            <button onClick={prevMonth} className="p-2.5 hover:bg-white/10 rounded-xl transition-all hover:scale-105 active:scale-95 cursor-pointer"><ChevronLeft className="w-5 h-5" /></button>
                            <button
                                type="button"
                                onClick={() => {
                                    setPickerYear(currentDate.getFullYear())
                                    setShowMonthPicker((v) => !v)
                                    if (showMonthHintGlow) {
                                        setShowMonthHintGlow(false)
                                        try { localStorage.setItem('mynotes:cal-month-hint-seen', '1') } catch { }
                                    }
                                }}
                                className={`w-40 py-2 rounded-xl text-center font-bold text-sm tracking-tight transition-all cursor-pointer hover:bg-black/5 dark:hover:bg-white/10 ${
                                    showMonthHintGlow
                                        ? 'animate-pulse ring-2 ring-primary/60 bg-primary/10 shadow-[0_0_18px_rgba(var(--primary-rgb),0.45)]'
                                        : ''
                                }`}
                            >
                                {monthNames[currentDate.getMonth()]} {currentDate.getFullYear()}
                            </button>
                            <button onClick={nextMonth} className="p-2.5 hover:bg-white/10 rounded-xl transition-all hover:scale-105 active:scale-95 cursor-pointer"><ChevronRight className="w-5 h-5" /></button>

                            {/* Bubble Month & Year Quick Picker */}
                            <AnimatePresence>
                                {showMonthPicker && (
                                    <>
                                        <div className="fixed inset-0 z-40" onClick={() => setShowMonthPicker(false)} />
                                        <motion.div
                                            initial={{ opacity: 0, scale: 0.78, y: -12 }}
                                            animate={{ opacity: 1, scale: 1, y: 0 }}
                                            exit={{ opacity: 0, scale: 0.85, y: -8 }}
                                            transition={{ type: "spring", stiffness: 360, damping: 24 }}
                                            style={{ transformOrigin: "top center" }}
                                            className="absolute top-full left-1/2 -translate-x-1/2 mt-3 z-[200] w-[min(92vw,380px)] sm:w-[400px] rounded-[1.8rem] bg-white dark:bg-zinc-900 border border-black/10 dark:border-white/15 shadow-[0_24px_60px_rgba(0,0,0,0.35)] p-5"
                                        >
                                            {/* Year switcher */}
                                            <div className="flex items-center justify-between mb-3 px-2">
                                                <button
                                                    type="button"
                                                    onClick={() => setPickerYear((y) => y - 1)}
                                                    className="p-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
                                                >
                                                    <ChevronLeft className="w-4 h-4" />
                                                </button>
                                                <span className="text-base font-black tracking-tight">{pickerYear}</span>
                                                <button
                                                    type="button"
                                                    onClick={() => setPickerYear((y) => y + 1)}
                                                    className="p-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
                                                >
                                                    <ChevronRight className="w-4 h-4" />
                                                </button>
                                            </div>
                                            {/* 12 Months grid */}
                                            <div className="grid grid-cols-3 gap-1.5">
                                                {monthNames.map((mName, idx) => {
                                                    const isCurrent = currentDate.getFullYear() === pickerYear && currentDate.getMonth() === idx
                                                    return (
                                                        <button
                                                            key={mName}
                                                            type="button"
                                                            onClick={() => {
                                                                setCurrentDate(new Date(pickerYear, idx, 1))
                                                                setShowMonthPicker(false)
                                                            }}
                                                            className={`py-2 px-1 rounded-xl text-xs font-bold transition-all cursor-pointer truncate ${
                                                                isCurrent
                                                                    ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-900 shadow-sm'
                                                                    : 'hover:bg-black/5 dark:hover:bg-white/10 text-foreground'
                                                            }`}
                                                        >
                                                            {mName}
                                                        </button>
                                                    )
                                                })}
                                            </div>
                                        </motion.div>
                                    </>
                                )}
                            </AnimatePresence>
                        </div>
                    </header>
                </Reveal>

                {/* Grid */}
                <Reveal delay={0.1} margin="0px" duration={0.4}>
                    <div className="glass-panel rounded-2xl md:rounded-3xl overflow-hidden border border-white/10 shadow-[0_20px_50px_rgba(0,0,0,0.3)]">
                        {/* Week Headers */}
                        <div className="grid grid-cols-7 bg-white/[0.03] border-b border-white/5">
                            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(day => (
                                <div key={day} className="py-2.5 md:py-4 text-center text-[9px] md:text-[10px] font-black uppercase text-muted-foreground/50 tracking-wider md:tracking-[0.2em]">
                                    {common.days[day.toLowerCase() as keyof typeof common.days]}
                                </div>
                            ))}
                        </div>

                        {/* Days Grid */}
                        <LayoutGroup id="calendar-events">
                            <div className="grid grid-cols-7 bg-transparent border-l border-t border-white/5">
                                {renderCalendarDays()}
                            </div>
                        </LayoutGroup>
                    </div>
                </Reveal>

                {/* Selected Date Details */}
                {selectedDate && (
                    <div className="mt-10 grid grid-cols-1 md:grid-cols-2 gap-8 animate-in fade-in slide-in-from-bottom-6 duration-500">
                        <div className="glass-panel p-8 rounded-[2rem] border border-white/10 relative overflow-hidden group">
                            <div className="absolute top-0 right-0 w-32 h-32 bg-primary/5 blur-[60px] rounded-full pointer-events-none" />

                            <div className="flex justify-between items-start mb-6">
                                <div className="flex flex-col gap-1">
                                    <div className="flex items-center gap-2 mb-2">
                                        <div className="w-10 h-10 rounded-full bg-primary flex items-center justify-center text-primary-foreground dark:text-black font-black text-lg shadow-lg shadow-primary/30">
                                            {selectedDate.split('-')[2]}
                                        </div>
                                        <button
                                            onClick={() => setShowAddModal(true)}
                                            className="w-10 h-10 rounded-full bg-primary/20 flex items-center justify-center text-primary shadow-sm active:scale-90 transition-transform"
                                        >
                                            <Plus className="w-6 h-6" />
                                        </button>
                                        {(() => {
                                            const [y, m, d] = selectedDate.split('-').map(Number)
                                            const target = new Date(y, m - 1, d)
                                            const now = new Date()
                                            const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
                                            const diffDays = Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24))
                                            const isEs = language === 'es'
                                            const isZh = language === 'zh'

                                            if (diffDays === 0) {
                                                return (
                                                    <span className="ml-1 text-sm sm:text-base font-medium text-zinc-500 dark:text-white select-none">
                                                        {isEs ? 'Hoy' : isZh ? '今天' : 'Today'}
                                                    </span>
                                                )
                                            }

                                            const isFuture = diffDays > 0
                                            const absDays = Math.abs(diffDays)

                                            if (isZh) {
                                                return (
                                                    <span className="ml-1 text-sm sm:text-base font-medium select-none flex items-baseline gap-1">
                                                        <span className="font-bold text-zinc-900 dark:text-white">{absDays}</span>
                                                        <span className="text-zinc-500 dark:text-white">{isFuture ? '天后' : '天前'}</span>
                                                    </span>
                                                )
                                            }

                                            if (isEs) {
                                                const prefix = isFuture ? 'En' : 'Hace'
                                                const suffix = absDays === 1 ? 'día' : 'días'
                                                return (
                                                    <span className="ml-1 text-sm sm:text-base font-medium select-none flex items-baseline gap-1">
                                                        <span className="text-zinc-500 dark:text-white">{prefix}</span>
                                                        <span className="font-bold text-zinc-900 dark:text-white">{absDays}</span>
                                                        <span className="text-zinc-500 dark:text-white">{suffix}</span>
                                                    </span>
                                                )
                                            } else {
                                                if (isFuture) {
                                                    const suffix = absDays === 1 ? 'day' : 'days'
                                                    return (
                                                        <span className="ml-1 text-sm sm:text-base font-medium select-none flex items-baseline gap-1">
                                                            <span className="text-zinc-500 dark:text-white">In</span>
                                                            <span className="font-bold text-zinc-900 dark:text-white">{absDays}</span>
                                                            <span className="text-zinc-500 dark:text-white">{suffix}</span>
                                                        </span>
                                                    )
                                                } else {
                                                    const suffix = absDays === 1 ? 'day ago' : 'days ago'
                                                    return (
                                                        <span className="ml-1 text-sm sm:text-base font-medium select-none flex items-baseline gap-1">
                                                            <span className="font-bold text-zinc-900 dark:text-white">{absDays}</span>
                                                            <span className="text-zinc-500 dark:text-white">{suffix}</span>
                                                        </span>
                                                    )
                                                }
                                            }
                                        })()}
                                    </div>
                                    <h2 className="text-xl font-bold tracking-tight flex items-center gap-3">
                                        {t.events}
                                    </h2>
                                </div>
                                <div className="text-[10px] font-black text-muted-foreground/40 uppercase tracking-widest bg-white/5 px-3 py-1 rounded-full">{selectedDate}</div>
                            </div>

                            <div className="space-y-4">
                                {(() => {
                                    const selectedDateItems = getCalendarItemsForDate(selectedDate)
                                    if (selectedDateItems.length === 0) {
                                        return (
                                            <div className="py-12 flex flex-col items-center justify-center border-2 border-dashed border-white/5 rounded-2xl opacity-40">
                                                <AlertCircle className="w-8 h-8 mb-2" />
                                                <p className="text-xs font-bold uppercase tracking-widest">{t.noEvents}</p>
                                            </div>
                                        )
                                    }
                                    return selectedDateItems.map(item => {
                                        if (item.type === 'appointment') {
                                            const apt = appointments.find(a => a.id === item.id)
                                            if (!apt) return null
                                            const config = eventColors.find(c => c.value === apt.color) || eventColors[0]
                                            return (
                                                <div key={apt.id} className="group/item flex flex-col gap-3.5 p-4 rounded-2xl bg-white/[0.03] border border-white/5 hover:border-white/20 transition-all hover:bg-white/[0.05]">
                                                    <div className="flex items-start gap-4">
                                                        <div className={`w-1.5 h-10 rounded-full shrink-0 ${apt.status === 'completed' || apt.status === 'attendance' ? 'bg-green-500 shadow-[0_0_10px_rgba(34,197,94,0.3)]' :
                                                            apt.status === 'failed' || apt.status === 'absence' ? 'bg-red-500 shadow-[0_0_10px_rgba(239,68,68,0.3)]' :
                                                                apt.status === 'tardiness' ? 'bg-yellow-500 shadow-[0_0_10px_rgba(234,179,8,0.3)]' :
                                                                    'shadow-[0_0_10px_rgba(0,0,0,0.2)]'
                                                            }`}
                                                            style={{ backgroundColor: (apt.status === 'pending') ? apt.color || '#7f0df2' : undefined }}
                                                        />

                                                        <div className="flex-1 min-w-0">
                                                            <div className={`font-bold text-sm leading-snug break-words ${apt.status === 'completed' || apt.status === 'attendance' ? 'text-muted-foreground line-through opacity-60' : ''}`}
                                                                style={{ color: (apt.status === 'pending') ? apt.color : undefined }}
                                                            >
                                                                {apt.title}
                                                            </div>
                                                            {apt.notes && (
                                                                <div className="text-xs text-muted-foreground mt-1.5 leading-relaxed font-medium break-words">
                                                                    {apt.notes}
                                                                </div>
                                                            )}
                                                            <div className="text-[10px] font-bold text-muted-foreground flex items-center gap-2.5 mt-2 tracking-wide uppercase opacity-70 flex-wrap">
                                                                <span className="flex items-center gap-1.5">
                                                                    <Clock className="w-3 h-3 text-primary" /> {formatTime12h(apt.time)}
                                                                </span>
                                                                {apt.recurrence && apt.recurrence !== 'none' && (
                                                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-primary/10 text-primary text-[9px] font-black">
                                                                        <Repeat className="w-2.5 h-2.5" />
                                                                        {getRecurrenceLabel(apt.recurrence)}
                                                                    </span>
                                                                )}
                                                            </div>
                                                        </div>
                                                    </div>

                                                    <div className="flex items-center justify-end gap-1.5 pt-2 border-t border-white/5 flex-wrap">
                                                        {apt.recurrence && apt.recurrence !== 'none' && (
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    updateAppointment(apt.id, {
                                                                        recurrence: 'none',
                                                                        ...(selectedDate && apt.date < selectedDate ? { date: selectedDate } : {}),
                                                                    })
                                                                    useStore.getState().showToast(
                                                                        pick(language, {
                                                                            es: 'Repetición del evento detenida',
                                                                            en: 'Event repetition stopped',
                                                                            zh: '已停止日程重复',
                                                                        }),
                                                                        'success'
                                                                    )
                                                                }}
                                                                className="mr-auto px-2.5 py-1.5 rounded-xl text-[11px] font-bold flex items-center gap-1.5 text-amber-600 dark:text-amber-400 hover:bg-amber-500/15 transition-all cursor-pointer"
                                                                title={pick(language, { es: 'Detener repetición', en: 'Stop repetition', zh: '停止重复' })}
                                                            >
                                                                <Repeat className="w-3.5 h-3.5" />
                                                                <span>{pick(language, { es: 'Detener repetición', en: 'Stop repeat', zh: '停止重复' })}</span>
                                                            </button>
                                                        )}
                                                        <button
                                                            onClick={() => updateAppointment(apt.id, { status: apt.status === 'attendance' ? 'pending' : 'attendance' })}
                                                            className={`p-2 rounded-xl transition-all scale-90 hover:scale-100 ${apt.status === 'attendance' ? 'bg-green-500 text-black shadow-lg shadow-green-500/20' : 'hover:bg-green-500/20 text-green-500'}`}
                                                            title={t.attendance}
                                                        >
                                                            <UserCheck className="w-4 h-4" />
                                                        </button>
                                                        <button
                                                            onClick={() => updateAppointment(apt.id, { status: apt.status === 'absence' ? 'pending' : 'absence' })}
                                                            className={`p-2 rounded-xl transition-all scale-90 hover:scale-100 ${apt.status === 'absence' ? 'bg-red-500 text-white shadow-lg shadow-red-500/20' : 'hover:bg-red-500/20 text-red-500'}`}
                                                            title={t.absence}
                                                        >
                                                            <UserX className="w-4 h-4" />
                                                        </button>
                                                        <button
                                                            onClick={() => updateAppointment(apt.id, { status: apt.status === 'tardiness' ? 'pending' : 'tardiness' })}
                                                            className={`p-2 rounded-xl transition-all scale-90 hover:scale-100 ${apt.status === 'tardiness' ? 'bg-yellow-500 text-black shadow-lg shadow-yellow-500/20' : 'hover:bg-yellow-500/20 text-yellow-500'}`}
                                                            title={t.tardiness}
                                                        >
                                                            <Clock3 className="w-4 h-4" />
                                                        </button>
                                                        <button
                                                            onClick={() => updateAppointment(apt.id, { status: apt.status === 'completed' ? 'pending' : 'completed' })}
                                                            className={`p-2 rounded-xl transition-all scale-90 hover:scale-100 ${apt.status === 'completed' ? 'bg-zinc-500 text-white shadow-lg shadow-zinc-500/20' : 'hover:bg-zinc-500/20 text-zinc-500'}`}
                                                            title="Complete"
                                                        >
                                                            <CheckCircle2 className="w-4 h-4" />
                                                        </button>
                                                        <button
                                                            onClick={() => deleteAppointment(apt.id)}
                                                            className="p-2 rounded-xl hover:bg-white/10 text-muted-foreground hover:text-red-400 transition-all scale-90 hover:scale-100 ml-1"
                                                            title="Delete"
                                                        >
                                                            <Trash2 className="w-4 h-4" />
                                                        </button>
                                                    </div>
                                                </div>
                                            )
                                        } else {
                                            const isComp = item.status === 'completed'
                                            const isHabit = item.type === 'habit'
                                            return (
                                                <div key={item.id} className="group/item flex items-center justify-between p-4 rounded-2xl bg-white/[0.03] border border-white/5 hover:border-white/20 transition-all hover:bg-white/[0.05]">
                                                    <div className="flex items-center gap-3">
                                                        <div className={`w-1.5 h-8 rounded-full shrink-0 ${isHabit ? 'bg-[#7f0df2]' : 'bg-[#3b82f6]'}`} />
                                                        <div>
                                                            <div className={`font-bold text-sm leading-snug ${isComp ? 'text-muted-foreground line-through opacity-60' : 'text-foreground'}`}>
                                                                {item.title}
                                                            </div>
                                                            <div className="text-[9px] font-black uppercase tracking-wider text-muted-foreground/50 mt-1 flex items-center gap-1.5">
                                                                {isHabit ? (
                                                                    <>
                                                                        <Flame className="w-3 h-3 text-orange-400 fill-orange-400" />
                                                                        {lt(language, 'Hábito', 'Habit')}
                                                                    </>
                                                                ) : (
                                                                    <>
                                                                        <Calendar className="w-3 h-3 text-blue-400" />
                                                                        {lt(language, 'Tarea', 'Task')}
                                                                    </>
                                                                )}
                                                            </div>
                                                        </div>
                                                    </div>
                                                    <div className="flex items-center gap-2">
                                                        {isComp ? (
                                                            <span className="text-xs bg-green-500/10 text-green-500 border border-green-500/20 px-2.5 py-1 rounded-xl font-bold flex items-center gap-1">
                                                                <CheckCircle2 className="w-3.5 h-3.5" />
                                                                {lt(language, 'Completado', 'Completed')}
                                                            </span>
                                                        ) : (
                                                            <span className="text-xs bg-zinc-500/10 text-zinc-400 border border-zinc-500/20 px-2.5 py-1 rounded-xl font-bold">
                                                                {lt(language, 'Pendiente', 'Pending')}
                                                            </span>
                                                        )}
                                                    </div>
                                                </div>
                                            )
                                        }
                                    })
                                })()}
                                <button
                                    onClick={() => setShowAddModal(true)}
                                    className="w-full h-14 rounded-2xl border-2 border-dashed border-white/10 text-[10px] font-black uppercase tracking-[0.2em] text-muted-foreground hover:border-primary/40 hover:text-primary transition-all flex items-center justify-center gap-3 active:scale-95"
                                >
                                    <Plus className="w-4 h-4" /> {common.add} {t.events}
                                </button>
                            </div>
                        </div>

                        <div className="glass-panel p-8 rounded-[2rem] border border-white/10 flex flex-col gap-4">
                            <h2 className="text-xl font-bold tracking-tight flex items-center gap-3">
                                <div className="w-10 h-10 rounded-2xl bg-zinc-500/10 flex items-center justify-center">
                                    <MapPin className="w-5 h-5 text-zinc-400" />
                                </div>
                                Quick Notes
                            </h2>
                            {/* Title input */}
                            <input
                                type="text"
                                className="w-full h-11 bg-white/5 border border-white/5 rounded-2xl px-4 outline-none focus:ring-1 focus:ring-white/20 transition-all text-sm font-bold placeholder:text-muted-foreground/30 shadow-inner"
                                placeholder={lt(language, 'Título de la nota...', 'Note title...')}
                                value={quickNoteTitle}
                                onChange={(e) => { setQuickNoteTitle(e.target.value); setNoteSaved(false) }}
                            />
                            {/* Note body */}
                            <textarea
                                className="w-full flex-1 min-h-[100px] bg-white/5 border border-white/5 rounded-2xl p-4 outline-none focus:ring-1 focus:ring-white/20 transition-all resize-none text-sm placeholder:text-muted-foreground/30 font-medium leading-relaxed shadow-inner"
                                placeholder={lt(language, 'Anota detalles, recordatorios...', 'Jot down details, reminders...')}
                                value={quickNoteText}
                                onChange={(e) => { setQuickNoteText(e.target.value); setNoteSaved(false) }}
                            />
                            <div className="flex items-center justify-between gap-3">
                                <div className={`text-[9px] font-black uppercase tracking-[0.2em] transition-all duration-300 ${noteSaved ? 'text-green-400' : 'text-muted-foreground/30'}`}>
                                    {noteSaved
                                        ? (lt(language, 'Guardado', 'Saved'))
                                        : (calendarNotes[selectedDate!]
                                            ? (lt(language, 'Nota guardada', 'Note saved'))
                                            : (lt(language, 'Sin guardar', 'Not saved')))}
                                </div>
                                <button
                                    onClick={handleSaveNote}
                                    disabled={!quickNoteTitle.trim() && !quickNoteText.trim()}
                                    className="px-6 h-10 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all active:scale-95 bg-black text-white hover:bg-zinc-800 disabled:opacity-30 disabled:cursor-not-allowed dark:bg-white dark:text-black dark:hover:bg-zinc-100"
                                >
                                    {lt(language, 'Guardar', 'Save')}
                                </button>
                            </div>
                        </div>
                    </div>
                )}
            </div>

            {/* Redesigned Modal */}
            {showAddModal && (
                <div className="fixed inset-0 z-[9999] flex items-center justify-center px-4 py-6">
                    <div
                        className="absolute inset-0 bg-black/45 dark:bg-black/75 backdrop-blur-md animate-in fade-in duration-300"
                        onClick={() => setShowAddModal(false)}
                    />
                    <div className="no-scrollbar w-full max-w-md md:max-w-2xl max-h-[88vh] overflow-y-auto relative bg-white dark:bg-zinc-900 rounded-[2.2rem] border border-zinc-200 dark:border-white/10 p-6 sm:p-8 shadow-[0_20px_50px_rgba(0,0,0,0.22)] animate-in zoom-in-95 duration-300">
                        <div className="flex flex-col items-center text-center mb-5">
                            <div className="w-14 h-14 flex items-center justify-center mb-2 overflow-visible">
                                <AnimatePresence mode="wait">
                                    <motion.div
                                        key={`${eventPreset}-${newApptImage || 'default'}`}
                                        initial={{ opacity: 0, scale: 0.25 }}
                                        animate={{ opacity: 1, scale: 1 }}
                                        exit={{ opacity: 0, scale: 0.2 }}
                                        transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                                        className="flex items-center justify-center"
                                    >
                                        {newApptImage && eventPreset !== 'general' ? (
                                            <img src={newApptImage} alt="" className="w-12 h-12 object-contain" />
                                        ) : (
                                            <AlertCircle className="w-7 h-7 text-zinc-500 dark:text-zinc-400" />
                                        )}
                                    </motion.div>
                                </AnimatePresence>
                            </div>
                            <h3 className="text-2xl font-black tracking-tighter">
                                {pick(language, { es: 'Nuevo Evento', en: 'New Event', zh: '新建日程' })}
                            </h3>
                            <p className="text-xs font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-[0.2em] mt-1.5">
                                {pick(language, { es: 'Fecha', en: 'Selected', zh: '日期' })}: {selectedDate}
                            </p>

                            {/* Preconfigured Event Type Selector Bar (single row, icon-only, no gray background) */}
                            <div className="mt-4 flex flex-nowrap items-center justify-center gap-3">
                                {([
                                    { id: 'general' as EventPresetType, label: pick(language, { es: 'Normal', en: 'General', zh: '常规' }), icon: <Calendar className="w-5 h-5" /> },
                                    { id: 'birthday' as EventPresetType, label: pick(language, { es: 'Cumpleaños', en: 'Birthday', zh: '生日' }), icon: <Cake className="w-5 h-5" /> },
                                    {
                                        id: 'medical' as EventPresetType,
                                        label: pick(language, { es: 'Cita Médica', en: 'Medical', zh: '医疗预约' }),
                                        icon: (
                                            <svg viewBox="0 0 24 24" className="w-5 h-5 fill-current" aria-hidden="true">
                                                <path d="M9 3h6a1 1 0 0 1 1 1v4h4a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-4v4a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1v-4H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1h4V4a1 1 0 0 1 1-1z" />
                                            </svg>
                                        ),
                                    },
                                    { id: 'academic' as EventPresetType, label: pick(language, { es: 'Académico', en: 'Academic', zh: '学业' }), icon: <BookOpen className="w-5 h-5" /> },
                                    { id: 'payment' as EventPresetType, label: pick(language, { es: 'Pago', en: 'Payment', zh: '账单' }), icon: <CreditCard className="w-5 h-5" /> },
                                    { id: 'meeting' as EventPresetType, label: pick(language, { es: 'Reunión', en: 'Meeting', zh: '会议' }), icon: <Users className="w-5 h-5" /> },
                                ]).map((p) => {
                                    const active = eventPreset === p.id
                                    return (
                                        <button
                                            key={p.id}
                                            type="button"
                                            onClick={() => selectEventPreset(p.id)}
                                            title={p.label}
                                            aria-label={p.label}
                                            className={`relative w-10 h-10 shrink-0 flex items-center justify-center bg-transparent transition-all duration-200 ease-out cursor-pointer ${
                                                active
                                                    ? 'text-zinc-950 dark:text-white scale-125 after:content-[""] after:absolute after:bottom-0 after:w-1.5 after:h-1.5 after:rounded-full after:bg-zinc-950 dark:after:bg-white'
                                                    : 'text-zinc-400 dark:text-zinc-500 scale-90 hover:scale-105 hover:text-zinc-800 dark:hover:text-zinc-200'
                                            }`}
                                        >
                                            {p.icon}
                                        </button>
                                    )
                                })}
                            </div>
                        </div>

                        <form onSubmit={handleAddAppointment} className="space-y-6">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
                                {/* Columna Izquierda — Campos dinámicos según preset */}
                                <div className="space-y-4">
                                    {eventPreset === 'birthday' && (
                                        <>
                                            <div className="space-y-2">
                                                <label className="text-[10px] font-black text-muted-foreground/60 uppercase tracking-widest ml-4">
                                                    {pick(language, { es: 'Nombre del cumpleañero/a', en: "Person's Name", zh: '寿星姓名' })}
                                                </label>
                                                <input
                                                    autoFocus
                                                    type="text"
                                                    placeholder={pick(language, { es: 'Ej: Sofía', en: 'e.g. Sofia', zh: '例如：Sofia' })}
                                                    value={presetPersonName}
                                                    onChange={(e) => setPresetPersonName(e.target.value)}
                                                    className="w-full h-14 bg-black/[0.03] dark:bg-white/5 border border-black/5 dark:border-white/5 rounded-2xl px-6 outline-none focus:ring-2 focus:ring-pink-400/50 transition-all text-sm font-bold placeholder:text-zinc-400 dark:placeholder:text-muted-foreground/30 shadow-inner"
                                                />
                                                {presetPersonName.trim() && (
                                                    <p className="text-[11px] font-semibold text-pink-500 ml-4">
                                                        {pick(language, {
                                                            es: `Se guardará como: Cumpleaños de ${presetPersonName.trim()}`,
                                                            en: `Will save as: ${presetPersonName.trim()}'s Birthday`,
                                                            zh: `将保存为：${presetPersonName.trim()}的生日`,
                                                        })}
                                                    </p>
                                                )}
                                            </div>

                                            <button
                                                type="button"
                                                onClick={() => setNewApptRecurrence(newApptRecurrence === 'yearly' ? 'none' : 'yearly')}
                                                className={`w-full h-12 rounded-2xl px-4 flex items-center justify-between text-xs font-bold border transition-all cursor-pointer ${
                                                    newApptRecurrence === 'yearly'
                                                        ? 'bg-pink-500/12 border-pink-500/40 text-pink-600 dark:text-pink-300'
                                                        : 'bg-black/[0.03] dark:bg-white/5 border-black/10 dark:border-white/10 text-muted-foreground'
                                                }`}
                                            >
                                                <span className="flex items-center gap-2">
                                                    <Repeat className="w-4 h-4" />
                                                    {pick(language, { es: 'Repetir anualmente', en: 'Repeat yearly', zh: '每年重复' })}
                                                </span>
                                                <span className={`w-5 h-5 rounded-full flex items-center justify-center ${newApptRecurrence === 'yearly' ? 'bg-pink-500 text-white' : 'bg-black/10 dark:bg-white/10'}`}>
                                                    {newApptRecurrence === 'yearly' && <Check className="w-3 h-3" />}
                                                </span>
                                            </button>
                                        </>
                                    )}

                                    {eventPreset === 'medical' && (
                                        <>
                                            <div className="space-y-2">
                                                <label className="text-[10px] font-black text-muted-foreground/60 uppercase tracking-widest ml-4">
                                                    {pick(language, { es: 'Nombre de la cita u hospital', en: 'Appointment or Hospital Name', zh: '预约或医院名称' })}
                                                </label>
                                                <input
                                                    autoFocus
                                                    type="text"
                                                    placeholder={pick(language, { es: 'Ej: Cita Médica, Hospital, Tomar pastilla...', en: 'e.g. Medical Appointment, Hospital, Take pill...', zh: '例如：医疗预约、医院、服药...' })}
                                                    value={newApptTitle}
                                                    onChange={(e) => setNewApptTitle(e.target.value)}
                                                    className="w-full h-13 bg-black/[0.03] dark:bg-white/5 border border-black/5 dark:border-white/5 rounded-2xl px-5 outline-none focus:ring-2 focus:ring-teal-400/50 transition-all text-sm font-bold placeholder:text-zinc-400 dark:placeholder:text-muted-foreground/30 shadow-inner"
                                                />
                                            </div>

                                            <div className="space-y-2">
                                                <label className="text-[10px] font-black text-muted-foreground/60 uppercase tracking-widest ml-4">
                                                    {pick(language, { es: 'Ubicación (opcional)', en: 'Location (optional)', zh: '地点（可选）' })}
                                                </label>
                                                <input
                                                    type="text"
                                                    placeholder={pick(language, { es: 'Ej: Clínica Central, Consultorio 3...', en: 'e.g. Central Clinic, Room 3...', zh: '例如：中心诊所 3号诊室...' })}
                                                    value={presetMedicalPlace}
                                                    onChange={(e) => setPresetMedicalPlace(e.target.value)}
                                                    className="w-full h-13 bg-black/[0.03] dark:bg-white/5 border border-black/5 dark:border-white/5 rounded-2xl px-5 outline-none focus:ring-2 focus:ring-teal-400/50 transition-all text-sm font-semibold placeholder:text-zinc-400 dark:placeholder:text-muted-foreground/30 shadow-inner"
                                                />
                                            </div>

                                            <div className="space-y-2">
                                                <label className="text-[10px] font-black text-muted-foreground/60 uppercase tracking-widest ml-4">
                                                    {pick(language, { es: 'Medicamentos o indicaciones (opcional)', en: 'Medication or Instructions (optional)', zh: '药物或医嘱（可选）' })}
                                                </label>
                                                <textarea
                                                    placeholder={pick(language, {
                                                        es: 'Ej: Tomar pastilla cada 8h, retirar medicamentos, ir en ayunas...',
                                                        en: 'e.g. Take pill at set hour, pick up prescription, fasting...',
                                                        zh: '例如：按时服药、取药、空腹前往...',
                                                    })}
                                                    value={newApptNotes}
                                                    onChange={(e) => setNewApptNotes(e.target.value)}
                                                    className="w-full h-20 bg-black/[0.03] dark:bg-white/5 border border-black/5 dark:border-white/5 rounded-2xl px-5 py-3 outline-none focus:ring-2 focus:ring-teal-400/50 transition-all text-sm font-medium placeholder:text-zinc-400 dark:placeholder:text-muted-foreground/30 shadow-inner resize-none leading-relaxed"
                                                />
                                                <div className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-teal-500/10 border border-teal-500/25 text-teal-700 dark:text-teal-300 text-xs font-bold">
                                                    <Clock className="w-3.5 h-3.5 shrink-0" />
                                                    <span>{pick(language, { es: 'Procura estar una hora antes', en: 'Try to arrive one hour early', zh: '请尽量提前一小时到达' })}</span>
                                                </div>
                                            </div>
                                        </>
                                    )}

                                    {eventPreset === 'academic' && (
                                        <>
                                            <div className="space-y-2">
                                                <label className="text-[10px] font-black text-muted-foreground/60 uppercase tracking-widest ml-4">
                                                    {pick(language, { es: 'Tipo y nombre del tema', en: 'Type & Topic Name', zh: '类型与主题名称' })}
                                                </label>
                                                <div className="flex items-stretch gap-2 relative">
                                                    <div className="relative shrink-0">
                                                        <button
                                                            type="button"
                                                            onClick={() => setShowAcademicKindMenu(v => !v)}
                                                            className="h-14 px-3.5 rounded-2xl bg-zinc-900 text-white dark:bg-white dark:text-zinc-900 text-xs font-black flex items-center gap-1.5 cursor-pointer shadow-sm"
                                                        >
                                                            <span>
                                                                {presetAcademicKind === 'Prueba'
                                                                    ? pick(language, { es: 'Prueba', en: 'Quiz', zh: '测验' })
                                                                    : presetAcademicKind === 'Ejercicios'
                                                                        ? pick(language, { es: 'Ejercicios', en: 'Exercises', zh: '练习' })
                                                                        : presetAcademicKind === 'Práctica'
                                                                            ? pick(language, { es: 'Práctica', en: 'Practice', zh: '实践' })
                                                                            : presetAcademicKind === 'Examen'
                                                                                ? pick(language, { es: 'Examen', en: 'Exam', zh: '考试' })
                                                                                : pick(language, { es: 'Tarea', en: 'Homework', zh: '作业' })}
                                                            </span>
                                                            <ChevronDown className="w-3.5 h-3.5" />
                                                        </button>
                                                        {showAcademicKindMenu && (
                                                            <div className="absolute left-0 top-16 z-50 w-36 rounded-2xl bg-white dark:bg-zinc-800 border border-black/10 dark:border-white/15 shadow-xl p-1.5 space-y-0.5">
                                                                {([
                                                                    { id: 'Prueba', label: pick(language, { es: 'Prueba', en: 'Quiz', zh: '测验' }) },
                                                                    { id: 'Ejercicios', label: pick(language, { es: 'Ejercicios', en: 'Exercises', zh: '练习' }) },
                                                                    { id: 'Práctica', label: pick(language, { es: 'Práctica', en: 'Practice', zh: '实践' }) },
                                                                    { id: 'Examen', label: pick(language, { es: 'Examen', en: 'Exam', zh: '考试' }) },
                                                                    { id: 'Tarea', label: pick(language, { es: 'Tarea', en: 'Homework', zh: '作业' }) },
                                                                ] as const).map((opt) => (
                                                                    <button
                                                                        key={opt.id}
                                                                        type="button"
                                                                        onClick={() => { setPresetAcademicKind(opt.id); setShowAcademicKindMenu(false) }}
                                                                        className={`w-full px-3 py-2 rounded-xl text-left text-xs font-bold flex items-center justify-between cursor-pointer transition-colors ${
                                                                            presetAcademicKind === opt.id
                                                                                ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-900'
                                                                                : 'hover:bg-black/5 dark:hover:bg-white/10 text-foreground'
                                                                        }`}
                                                                    >
                                                                        <span>{opt.label}</span>
                                                                        {presetAcademicKind === opt.id && <Check className="w-3.5 h-3.5" />}
                                                                    </button>
                                                                ))}
                                                            </div>
                                                        )}
                                                    </div>
                                                    <input
                                                        autoFocus
                                                        type="text"
                                                        placeholder={pick(language, { es: 'Nombre o tema...', en: 'Topic name...', zh: '主题名称...' })}
                                                        value={presetAcademicTopic}
                                                        onChange={(e) => setPresetAcademicTopic(e.target.value)}
                                                        className="flex-1 min-w-0 h-14 bg-black/[0.03] dark:bg-white/5 border border-black/5 dark:border-white/5 rounded-2xl px-4 outline-none focus:ring-2 focus:ring-blue-400/50 transition-all text-sm font-bold placeholder:text-zinc-400 dark:placeholder:text-muted-foreground/30 shadow-inner"
                                                    />
                                                </div>
                                            </div>

                                            <div className="space-y-2">
                                                <label className="text-[10px] font-black text-muted-foreground/60 uppercase tracking-widest ml-4">
                                                    {pick(language, { es: 'Materia', en: 'Subject', zh: '科目' })}
                                                </label>
                                                <input
                                                    type="text"
                                                    placeholder={pick(language, { es: 'Ej: Química, Matemáticas...', en: 'e.g. Chemistry, Math...', zh: '例如：化学、数学...' })}
                                                    value={presetAcademicSubject}
                                                    onChange={(e) => setPresetAcademicSubject(e.target.value)}
                                                    className="w-full h-13 bg-black/[0.03] dark:bg-white/5 border border-black/5 dark:border-white/5 rounded-2xl px-5 outline-none focus:ring-2 focus:ring-blue-400/50 transition-all text-sm font-semibold placeholder:text-zinc-400 dark:placeholder:text-muted-foreground/30 shadow-inner"
                                                />
                                            </div>
                                        </>
                                    )}

                                    {eventPreset === 'meeting' && (
                                        <>
                                            <div className="space-y-2">
                                                <label className="text-[10px] font-black text-muted-foreground/60 uppercase tracking-widest ml-4">
                                                    {pick(language, { es: 'Tema de la reunión', en: 'Meeting Topic', zh: '会议主题' })}
                                                </label>
                                                <input
                                                    autoFocus
                                                    type="text"
                                                    placeholder={pick(language, { es: 'Ej: Reunión de equipo', en: 'e.g. Team sync', zh: '例如：团队会议' })}
                                                    value={newApptTitle}
                                                    onChange={(e) => setNewApptTitle(e.target.value)}
                                                    className="w-full h-13 bg-black/[0.03] dark:bg-white/5 border border-black/5 dark:border-white/5 rounded-2xl px-5 outline-none focus:ring-2 focus:ring-purple-400/50 transition-all text-sm font-bold placeholder:text-zinc-400 dark:placeholder:text-muted-foreground/30 shadow-inner"
                                                />
                                            </div>

                                            <div className="space-y-2">
                                                <label className="text-[10px] font-black text-muted-foreground/60 uppercase tracking-widest ml-4">
                                                    {pick(language, { es: 'Nombre del lugar (opcional)', en: 'Place Name (optional)', zh: '地点名称（可选）' })}
                                                </label>
                                                <input
                                                    type="text"
                                                    placeholder={pick(language, { es: 'Ej: Oficina Central, Sala B, Google Meet...', en: 'e.g. Main Office, Room B, Google Meet...', zh: '例如：总部办公室、Google Meet...' })}
                                                    value={presetMeetingPlace}
                                                    onChange={(e) => setPresetMeetingPlace(e.target.value)}
                                                    className="w-full h-13 bg-black/[0.03] dark:bg-white/5 border border-black/5 dark:border-white/5 rounded-2xl px-5 outline-none focus:ring-2 focus:ring-purple-400/50 transition-all text-sm font-semibold placeholder:text-zinc-400 dark:placeholder:text-muted-foreground/30 shadow-inner"
                                                />
                                            </div>

                                            <div className="space-y-2">
                                                <label className="text-[10px] font-black text-muted-foreground/60 uppercase tracking-widest ml-4">
                                                    {pick(language, { es: 'Descripción o enlace (opcional)', en: 'Description or link (optional)', zh: '描述或链接（可选）' })}
                                                </label>
                                                <textarea
                                                    placeholder={pick(language, { es: 'Agrega una nota, enlace o puntos a tratar...', en: 'Add a small description, link or agenda...', zh: '添加简短描述、链接或议程...' })}
                                                    value={newApptNotes}
                                                    onChange={(e) => setNewApptNotes(e.target.value)}
                                                    className="w-full h-20 bg-black/[0.03] dark:bg-white/5 border border-black/5 dark:border-white/5 rounded-2xl px-5 py-3 outline-none focus:ring-2 focus:ring-purple-400/50 transition-all text-sm font-medium placeholder:text-zinc-400 dark:placeholder:text-muted-foreground/30 shadow-inner resize-none leading-relaxed"
                                                />
                                            </div>
                                        </>
                                    )}

                                    {(eventPreset === 'general' || eventPreset === 'payment') && (
                                        <>
                                            <div className="space-y-2">
                                                <label className="text-[10px] font-black text-muted-foreground/60 uppercase tracking-widest ml-4">
                                                    {eventPreset === 'payment'
                                                        ? pick(language, { es: 'Concepto del pago', en: 'Payment Title', zh: '付款项目' })
                                                        : pick(language, { es: 'Título del evento', en: 'Event Title', zh: '日程标题' })}
                                                </label>
                                                <input
                                                    autoFocus
                                                    type="text"
                                                    placeholder={
                                                        eventPreset === 'payment'
                                                            ? pick(language, { es: 'Ej: Internet, Alquiler...', en: 'e.g. Internet, Rent...', zh: '例如：宽带、房租...' })
                                                            : pick(language, { es: '¿Qué tienes planeado?', en: "What's happening?", zh: '有什么安排？' })
                                                    }
                                                    value={newApptTitle}
                                                    onChange={(e) => setNewApptTitle(e.target.value)}
                                                    className="w-full h-14 bg-black/[0.03] dark:bg-white/5 border border-black/5 dark:border-white/5 rounded-2xl px-6 outline-none focus:ring-2 focus:ring-zinc-400 dark:focus:ring-white/20 transition-all text-sm font-bold placeholder:text-zinc-400 dark:placeholder:text-muted-foreground/30 shadow-inner"
                                                />
                                            </div>

                                            <div className="space-y-2">
                                                <label className="text-[10px] font-black text-muted-foreground/60 uppercase tracking-widest ml-4">
                                                    {eventPreset === 'payment'
                                                        ? pick(language, { es: 'Monto o detalle (opcional)', en: 'Amount or note (optional)', zh: '金额或备注（可选）' })
                                                        : pick(language, { es: 'Descripción (opcional)', en: 'Description (Optional)', zh: '描述（可选）' })}
                                                </label>
                                                <textarea
                                                    placeholder={pick(language, { es: 'Agrega una nota o descripción...', en: 'Add a small description or note...', zh: '添加简短描述或备注...' })}
                                                    value={newApptNotes}
                                                    onChange={(e) => setNewApptNotes(e.target.value)}
                                                    className="w-full h-24 bg-black/[0.03] dark:bg-white/5 border border-black/5 dark:border-white/5 rounded-2xl px-6 py-4 outline-none focus:ring-2 focus:ring-zinc-400 dark:focus:ring-white/20 transition-all text-sm font-medium placeholder:text-zinc-400 dark:placeholder:text-muted-foreground/30 shadow-inner resize-none leading-relaxed"
                                                />
                                            </div>
                                        </>
                                    )}
                                </div>

                                {/* Columna Derecha */}
                                <div className="space-y-4">
                                    <div className="space-y-4">
                                        <label className="text-[10px] font-black text-muted-foreground/60 uppercase tracking-widest ml-4">Event Color</label>
                                        <div className="flex flex-wrap gap-3 justify-center">
                                            {eventColors.map(color => (
                                                <button
                                                    key={color.value}
                                                    type="button"
                                                    onClick={() => setSelectedColor(color.value)}
                                                    className={`w-9 h-9 rounded-full transition-all flex items-center justify-center border-2 
                                                        ${selectedColor === color.value ? 'border-white scale-110 shadow-lg' : 'border-transparent opacity-60 hover:opacity-100'}
                                                    `}
                                                    style={{ backgroundColor: color.value }}
                                                >
                                                    {selectedColor === color.value && <div className="w-1.5 h-1.5 bg-white rounded-full" />}
                                                </button>
                                            ))}
                                        </div>
                                    </div>

                                    {/* Event Time Picker (MyNotes styled) */}
                                    <div className="space-y-2 pt-2">
                                        <label className="text-[10px] font-black text-muted-foreground/60 uppercase tracking-widest ml-4 flex items-center gap-1.5">
                                            <Clock className="w-3.5 h-3.5" />
                                            <span>{language === 'es' ? 'Hora del evento' : language === 'zh' ? '事件时间' : 'Time'}</span>
                                        </label>
                                        <button
                                            type="button"
                                            onClick={() => setShowTimePicker(true)}
                                            className="w-full h-12 bg-black/[0.03] dark:bg-white/5 border border-black/10 dark:border-white/10 rounded-2xl px-4 flex items-center justify-between text-sm font-bold text-foreground hover:bg-black/[0.06] dark:hover:bg-white/10 transition-all cursor-pointer"
                                        >
                                            <span>{formatTime12h(newApptTime)}</span>
                                            <span className="text-[11px] font-semibold text-muted-foreground">{newApptTime}</span>
                                        </button>
                                    </div>

                                    {/* Repeat / Recurrence Picker */}
                                    <div className="space-y-2 pt-2">
                                        <label className="text-[10px] font-black text-muted-foreground/60 uppercase tracking-widest ml-4 flex items-center gap-1.5">
                                            <Repeat className="w-3.5 h-3.5" />
                                            <span>{lt(language, 'Repetir', 'Repeat')}</span>
                                        </label>
                                        <button
                                            type="button"
                                            onClick={() => setShowRepeatSheet(true)}
                                            className="w-full h-12 bg-black/[0.03] dark:bg-white/5 border border-black/10 dark:border-white/10 rounded-2xl px-4 flex items-center justify-between text-sm font-bold text-foreground hover:bg-black/[0.06] dark:hover:bg-white/10 transition-all cursor-pointer"
                                        >
                                            <span>{getRecurrenceLabel(newApptRecurrence)}</span>
                                            <ChevronRight className="w-4 h-4 text-muted-foreground" />
                                        </button>
                                    </div>

                                    {/* Optional PNG / Image for Calendar & Countdown Widget */}
                                    <div className="space-y-2 pt-2">
                                        <label className="text-[10px] font-black text-muted-foreground/60 uppercase tracking-widest ml-4 flex items-center gap-1.5">
                                            <ImagePlus className="w-3.5 h-3.5" />
                                            <span>{lt(language, 'Imagen / PNG (opcional)', 'Image / PNG (optional)')}</span>
                                        </label>
                                        <div className="flex items-center gap-3">
                                            <label className="flex-1 h-12 bg-black/[0.03] dark:bg-white/5 border border-dashed border-black/15 dark:border-white/15 rounded-2xl px-4 flex items-center justify-center gap-2 cursor-pointer hover:bg-black/[0.06] dark:hover:bg-white/10 transition-all text-xs font-bold text-muted-foreground">
                                                <ImagePlus className="w-4 h-4 shrink-0" />
                                                <span className="truncate">{newApptImage ? lt(language, 'Cambiar imagen', 'Change image') : lt(language, 'Subir PNG sin fondo', 'Upload PNG / image')}</span>
                                                <input type="file" accept="image/*" onChange={handleEventImageSelect} className="hidden" />
                                            </label>
                                            {newApptImage && (
                                                <div className="flex items-center gap-1.5 shrink-0">
                                                    {(eventPreset === 'birthday' || eventPreset === 'medical' || eventPreset === 'academic' || eventPreset === 'meeting') && (
                                                        <button
                                                            type="button"
                                                            onClick={() => setNewApptImage(pickRandomPresetImage(eventPreset, newApptImage))}
                                                            title={pick(language, { es: 'Variar imagen 3D', en: 'Shuffle 3D image', zh: '随机切换3D图标' })}
                                                            className="w-9 h-12 rounded-xl bg-black/[0.04] dark:bg-white/10 border border-black/10 dark:border-white/10 flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                                                        >
                                                            <Shuffle className="w-3.5 h-3.5" />
                                                        </button>
                                                    )}
                                                    <div className="relative w-12 h-12 rounded-xl bg-black/[0.04] dark:bg-white/10 border border-black/10 dark:border-white/10 flex items-center justify-center shrink-0 overflow-hidden">
                                                        <img src={newApptImage} alt="" className="w-10 h-10 object-contain" />
                                                        <button
                                                            type="button"
                                                            onClick={() => setNewApptImage(null)}
                                                            className="absolute -top-0.5 -right-0.5 w-4 h-4 rounded-full bg-zinc-900 text-white flex items-center justify-center hover:bg-red-500 transition-colors"
                                                            aria-label="Remove image"
                                                        >
                                                            <X className="w-2.5 h-2.5" />
                                                        </button>
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    </div>

                                    {/* Pastel Gradient Widget Color */}
                                    <div className="space-y-2 pt-1">
                                        <label className="text-[10px] font-black text-muted-foreground/60 uppercase tracking-widest ml-4">
                                            {lt(language, 'Color degradado del widget', 'Widget gradient color')}
                                        </label>
                                        <div className="flex flex-wrap gap-2.5 justify-center">
                                            {widgetPastelColors.map(wc => (
                                                <button
                                                    key={wc.id}
                                                    type="button"
                                                    title={wc.label}
                                                    onClick={() => setNewApptWidgetColor(wc.id)}
                                                    className={`w-7 h-7 rounded-full transition-all border-2 ${newApptWidgetColor === wc.id ? 'border-foreground scale-115 shadow-md' : 'border-white/40 opacity-75 hover:opacity-100'}`}
                                                    style={{ background: wc.gradient }}
                                                />
                                            ))}
                                        </div>
                                    </div>
                                </div>
                            </div>

                            <div className="flex gap-4 pt-6 border-t border-zinc-200 dark:border-white/10 mt-6 justify-end">
                                <button
                                    type="button"
                                    onClick={() => setShowAddModal(false)}
                                    className="px-6 h-12 rounded-xl text-xs font-black uppercase tracking-widest hover:bg-black/5 dark:hover:bg-white/5 transition-all text-muted-foreground hover:text-foreground"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    className="px-8 h-12 bg-primary text-primary-foreground rounded-xl font-bold text-xs uppercase tracking-widest hover:bg-primary/90 transition-all shadow-md shadow-zinc-950/10 hover:scale-[1.02] active:scale-[0.98] flex items-center justify-center whitespace-nowrap"
                                >
                                    Secure Event
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* MyNotes Custom Time Picker Modal */}
            {showTimePicker && (() => {
                const [hStr, mStr] = (newApptTime || '12:00').split(':')
                const h24 = parseInt(hStr, 10) || 0
                const min = parseInt(mStr, 10) || 0
                const isPM = h24 >= 12
                const h12 = h24 % 12 === 0 ? 12 : h24 % 12

                const updateTime = (nextH12: number, nextMin: number, nextPM: boolean) => {
                    let h = nextH12 % 12
                    if (nextPM) h += 12
                    const hh = String(h).padStart(2, '0')
                    const mm = String(((nextMin % 60) + 60) % 60).padStart(2, '0')
                    setNewApptTime(`${hh}:${mm}`)
                }

                return (
                    <div className="fixed inset-0 z-[10050] flex items-center justify-center p-4 bg-black/45 backdrop-blur-md" onClick={() => setShowTimePicker(false)}>
                        <div
                            onClick={(e) => e.stopPropagation()}
                            className="w-full max-w-xs rounded-[2rem] bg-white dark:bg-zinc-900 border border-black/5 dark:border-white/10 p-6 shadow-2xl space-y-5"
                        >
                            <div className="flex items-center justify-between">
                                <h3 className="text-lg font-black tracking-tight flex items-center gap-2">
                                    <Clock className="w-4 h-4" />
                                    {language === 'es' ? 'Elegir hora' : language === 'zh' ? '选择时间' : 'Select time'}
                                </h3>
                                <div className="flex rounded-xl bg-black/[0.05] dark:bg-white/[0.08] p-0.5 text-xs font-bold">
                                    <button
                                        type="button"
                                        onClick={() => updateTime(h12, min, false)}
                                        className={`px-2.5 py-1 rounded-lg transition-colors cursor-pointer ${!isPM ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-900' : 'text-muted-foreground'}`}
                                    >
                                        AM
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => updateTime(h12, min, true)}
                                        className={`px-2.5 py-1 rounded-lg transition-colors cursor-pointer ${isPM ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-900' : 'text-muted-foreground'}`}
                                    >
                                        PM
                                    </button>
                                </div>
                            </div>

                            <div className="flex items-center justify-center gap-3 py-2">
                                <div className="flex flex-col items-center gap-1.5">
                                    <button
                                        type="button"
                                        onClick={() => updateTime(h12 === 12 ? 1 : h12 + 1, min, isPM)}
                                        className="w-14 h-8 bg-transparent text-zinc-900 dark:text-white hover:opacity-70 active:scale-90 flex items-center justify-center transition-all cursor-pointer"
                                        aria-label="Increment hour"
                                    >
                                        <ChevronUp className="w-6 h-6" />
                                    </button>
                                    <div className="w-16 h-14 rounded-2xl bg-black/[0.05] dark:bg-white/[0.08] flex items-center justify-center text-2xl font-black tabular-nums">
                                        {String(h12).padStart(2, '0')}
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => updateTime(h12 === 1 ? 12 : h12 - 1, min, isPM)}
                                        className="w-14 h-8 bg-transparent text-zinc-900 dark:text-white hover:opacity-70 active:scale-90 flex items-center justify-center transition-all cursor-pointer"
                                        aria-label="Decrement hour"
                                    >
                                        <ChevronDown className="w-6 h-6" />
                                    </button>
                                </div>

                                <span className="text-2xl font-black text-muted-foreground">:</span>

                                <div className="flex flex-col items-center gap-1.5">
                                    <button
                                        type="button"
                                        onClick={() => updateTime(h12, min + 5, isPM)}
                                        className="w-14 h-8 bg-transparent text-zinc-900 dark:text-white hover:opacity-70 active:scale-90 flex items-center justify-center transition-all cursor-pointer"
                                        aria-label="Increment minute"
                                    >
                                        <ChevronUp className="w-6 h-6" />
                                    </button>
                                    <div className="w-16 h-14 rounded-2xl bg-black/[0.05] dark:bg-white/[0.08] flex items-center justify-center text-2xl font-black tabular-nums">
                                        {String(min).padStart(2, '0')}
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => updateTime(h12, min - 5, isPM)}
                                        className="w-14 h-8 bg-transparent text-zinc-900 dark:text-white hover:opacity-70 active:scale-90 flex items-center justify-center transition-all cursor-pointer"
                                        aria-label="Decrement minute"
                                    >
                                        <ChevronDown className="w-6 h-6" />
                                    </button>
                                </div>
                            </div>

                            <div className="flex flex-wrap justify-center gap-1.5">
                                {['08:00', '12:00', '15:00', '18:00', '20:00'].map((preset) => (
                                    <button
                                        key={preset}
                                        type="button"
                                        onClick={() => setNewApptTime(preset)}
                                        className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition-colors cursor-pointer ${
                                            newApptTime === preset
                                                ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-white dark:text-zinc-900 dark:border-white'
                                                : 'border-black/10 dark:border-white/10 text-muted-foreground hover:text-foreground'
                                        }`}
                                    >
                                        {formatTime12h(preset)}
                                    </button>
                                ))}
                            </div>

                            <button
                                type="button"
                                onClick={() => setShowTimePicker(false)}
                                className="w-full h-11 rounded-2xl bg-zinc-950 dark:bg-white text-white dark:text-zinc-950 text-sm font-bold cursor-pointer"
                            >
                                {language === 'es' ? 'Listo' : language === 'zh' ? '完成' : 'Done'}
                            </button>
                        </div>
                    </div>
                )
            })()}

            {/* Repeat Selection Sheet (above New Event modal) */}
            {showRepeatSheet && (
                <div className="fixed inset-0 z-[10050] flex items-center justify-center p-4 bg-black/55" onClick={() => setShowRepeatSheet(false)}>
                    <div
                        onClick={(e) => e.stopPropagation()}
                        className="w-full max-w-sm rounded-3xl bg-[#F4F6FA] dark:bg-zinc-950 border border-black/5 dark:border-white/10 p-5 shadow-2xl space-y-4"
                    >
                        <div className="flex items-center gap-3">
                            <button
                                type="button"
                                onClick={() => setShowRepeatSheet(false)}
                                className="p-1.5 rounded-full hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                                aria-label="Back"
                            >
                                <ArrowLeft className="w-5 h-5" />
                            </button>
                            <h3 className="text-xl font-bold tracking-tight">{language === 'es' ? 'Repetir' : language === 'zh' ? '重复' : 'Repeat'}</h3>
                        </div>
                        <div className="rounded-2xl bg-white dark:bg-zinc-900 overflow-hidden divide-y divide-black/5 dark:divide-white/5 border border-black/5 dark:border-white/10">
                            {recurrenceOptions.map((opt) => {
                                const active = newApptRecurrence === opt.id
                                return (
                                    <button
                                        key={opt.id}
                                        type="button"
                                        onClick={() => {
                                            setNewApptRecurrence(opt.id)
                                            setShowRepeatSheet(false)
                                        }}
                                        className="w-full px-5 py-3.5 flex items-center justify-between text-left hover:bg-black/[0.03] dark:hover:bg-white/5 transition-colors cursor-pointer"
                                    >
                                        <span className={`text-[15px] font-semibold ${active ? 'text-blue-500' : 'text-foreground'}`}>
                                            {language === 'es' ? opt.labelEs : language === 'zh' ? opt.labelZh : opt.labelEn}
                                        </span>
                                        {active && <Check className="w-4 h-4 text-blue-500" />}
                                    </button>
                                )
                            })}
                        </div>
                    </div>
                </div>
            )}

        </div>
    )
}
