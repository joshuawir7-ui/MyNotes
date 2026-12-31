"use client"

import { motion, AnimatePresence } from "framer-motion"
import { useState, useEffect } from "react"
import { Capacitor } from "@capacitor/core"
import { X } from "lucide-react"
import { useStore, WidgetSync } from "@/lib/store"
import { pick } from "@/lib/i18n-inline"

const FIRST_OPEN_KEY = "mynotes:first-open-ts"
const CALENDAR_VISITS_KEY = "mynotes:calendar-visits-count"
const CALENDAR_WIDGETS_PROMO_DONE_KEY = "mynotes:calendar-widgets-promo-done"
const TEST_OPEN_CALENDAR_PROMO_KEY = "mynotes:test-open-calendar-widgets-promo"
const NINE_DAYS_MS = 9 * 24 * 60 * 60 * 1000 // 1 semana y 2 días

export function CalendarWidgetsPromoModal() {
    const language = useStore(state => state.language) || "es"
    const showToast = useStore(state => state.showToast)
    const [isOpen, setIsOpen] = useState(false)

    useEffect(() => {
        if (typeof window === "undefined") return

        const handleManualOpen = () => {
            setIsOpen(true)
        }
        window.addEventListener("openCalendarWidgetsPromoModal", handleManualOpen)

        try {
            // If triggered from Settings Dev Mode while on another route
            if (sessionStorage.getItem(TEST_OPEN_CALENDAR_PROMO_KEY) === "1") {
                sessionStorage.removeItem(TEST_OPEN_CALENDAR_PROMO_KEY)
                const t = setTimeout(() => setIsOpen(true), 250)
                return () => {
                    clearTimeout(t)
                    window.removeEventListener("openCalendarWidgetsPromoModal", handleManualOpen)
                }
            }

            // Track first open if missing & increment calendar visits
            let firstOpen = parseInt(localStorage.getItem(FIRST_OPEN_KEY) || "0", 10)
            if (!firstOpen || isNaN(firstOpen)) {
                firstOpen = Date.now()
                localStorage.setItem(FIRST_OPEN_KEY, String(firstOpen))
            }

            const prevVisits = parseInt(localStorage.getItem(CALENDAR_VISITS_KEY) || "0", 10)
            const nextVisits = (isNaN(prevVisits) ? 0 : prevVisits) + 1
            localStorage.setItem(CALENDAR_VISITS_KEY, String(nextVisits))

            const alreadyDone = localStorage.getItem(CALENDAR_WIDGETS_PROMO_DONE_KEY) === "1"
            const elapsed = Date.now() - firstOpen

            // Show once after 1 week + 2 days (9 days) and >3 visits to Calendar
            if (!alreadyDone && elapsed >= NINE_DAYS_MS && nextVisits > 3) {
                localStorage.setItem(CALENDAR_WIDGETS_PROMO_DONE_KEY, "1")
                const t = setTimeout(() => setIsOpen(true), 450)
                return () => {
                    clearTimeout(t)
                    window.removeEventListener("openCalendarWidgetsPromoModal", handleManualOpen)
                }
            }
        } catch { }

        return () => {
            window.removeEventListener("openCalendarWidgetsPromoModal", handleManualOpen)
        }
    }, [])

    const handleClose = () => {
        setIsOpen(false)
    }

    const handleAddWidget = async () => {
        if (Capacitor.isNativePlatform()) {
            try {
                const res = await WidgetSync.requestPinCountdownWidget?.()
                if (res?.supported && res?.requested) {
                    handleClose()
                    return
                }
            } catch (err) {
                console.error("requestPinCountdownWidget failed:", err)
            }
            showToast(
                pick(language, {
                    es: "Mantén presionada tu pantalla de inicio → Widgets → MyNotes → Cuenta Regresiva o Evento Más Reciente.",
                    en: "Long-press your home screen → Widgets → MyNotes → Countdown or Nearest Event.",
                    zh: "长按主屏幕 → 小组件 → MyNotes → 倒计时或最近日程小组件。"
                }),
                "info"
            )
            handleClose()
        } else {
            showToast(
                pick(language, {
                    es: "Disponible en Android: mantén presionada tu pantalla de inicio y añade el Widget de Cuenta Regresiva.",
                    en: "Available on Android: long-press your home screen to add the Countdown Widget.",
                    zh: "仅在 Android 上可用：长按主屏幕添加倒计时小组件。"
                }),
                "info"
            )
            handleClose()
        }
    }

    const easeSoft: [number, number, number, number] = [0.22, 1, 0.36, 1]

    return (
        <AnimatePresence>
            {isOpen && (
                <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.45, ease: easeSoft }}
                    className="fixed inset-0 z-[140] flex items-center justify-center p-4 bg-black/45 backdrop-blur-md"
                    onClick={handleClose}
                >
                    <motion.div
                        initial={{ opacity: 0, scale: 0.94, filter: "blur(10px)", y: 12 }}
                        animate={{ opacity: 1, scale: 1, filter: "blur(0px)", y: 0 }}
                        exit={{ opacity: 0, scale: 0.96, filter: "blur(8px)", y: 8 }}
                        transition={{ duration: 0.5, ease: easeSoft }}
                        onClick={(e) => e.stopPropagation()}
                        className="no-scrollbar relative w-full max-w-[430px] md:max-w-[820px] max-h-[92vh] overflow-y-auto rounded-[2rem] bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 border border-black/10 dark:border-white/10 shadow-2xl px-5 py-6 sm:px-8 sm:py-7"
                    >
                        <button
                            type="button"
                            onClick={handleClose}
                            aria-label={pick(language, { es: "Cerrar", en: "Close", zh: "关闭" })}
                            className="absolute top-4 right-4 p-1.5 rounded-full text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer z-40"
                        >
                            <X className="w-4 h-4" />
                        </button>

                        {/* Header */}
                        <motion.div
                            initial={{ opacity: 0, y: 8, filter: "blur(4px)" }}
                            animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                            transition={{ duration: 0.45, delay: 0.08, ease: easeSoft }}
                            className="text-center mb-5 md:mb-6"
                        >
                            <h2 className="font-[family-name:var(--font-dancing-script)] text-3xl sm:text-[38px] font-bold leading-tight">
                                {pick(language, {
                                    es: "No lo pierdas de vista",
                                    en: "Don't lose sight of it",
                                    zh: "别错过重要时刻"
                                })}
                            </h2>
                            <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-300 mt-1 font-medium">
                                {pick(language, {
                                    es: "¡Los widgets de cuenta regresiva ya están disponibles!",
                                    en: "Countdown widgets are now available!",
                                    zh: "倒计时小组件现已上线！"
                                })}
                            </p>
                        </motion.div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 md:gap-8 items-center mb-5 md:mb-6">
                            {/* Left column: Fija un evento importante + 3 staggered cards */}
                            <div>
                                <motion.div
                                    initial={{ opacity: 0, y: 8 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    transition={{ duration: 0.45, delay: 0.22, ease: easeSoft }}
                                    className="mb-3"
                                >
                                    <h3 className="font-[family-name:var(--font-dancing-script)] text-xl sm:text-2xl font-bold leading-snug">
                                        {pick(language, {
                                            es: "Fija un evento importante",
                                            en: "Pin an important event",
                                            zh: "置顶重要日程"
                                        })}
                                    </h3>
                                    <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-snug max-w-[230px]">
                                        {pick(language, {
                                            es: "Y se mostrará en la pantalla de inicio",
                                            en: "And it will appear on your home screen",
                                            zh: "它将会显示在你的主屏幕上"
                                        })}
                                    </p>
                                </motion.div>

                                {/* Stacked staggered widget cards: 1. Verano, 2. Navidad, 3. Graduación */}
                                <div className="relative h-[180px] sm:h-[195px] md:h-[190px] w-full select-none">
                                    {/* 1. Verano (bottom-left) */}
                                    <motion.div
                                        initial={{ opacity: 0, y: 20, scale: 0.9, filter: "blur(6px)" }}
                                        animate={{ opacity: 1, y: 0, scale: 1, filter: "blur(0px)" }}
                                        transition={{ duration: 0.62, delay: 0.45, ease: easeSoft }}
                                        className="absolute left-0 bottom-0 w-[60%] z-10"
                                    >
                                        <img
                                            src="/images/calendar-promo/verano.png"
                                            alt="Verano widget"
                                            className="w-full h-auto rounded-2xl shadow-lg"
                                            draggable={false}
                                        />
                                    </motion.div>

                                    {/* 2. Navidad (middle overlap) */}
                                    <motion.div
                                        initial={{ opacity: 0, y: 20, scale: 0.9, filter: "blur(6px)" }}
                                        animate={{ opacity: 1, y: 0, scale: 1, filter: "blur(0px)" }}
                                        transition={{ duration: 0.62, delay: 1.0, ease: easeSoft }}
                                        className="absolute left-[20%] bottom-[24%] w-[60%] z-20"
                                    >
                                        <img
                                            src="/images/calendar-promo/navidad.png"
                                            alt="Navidad widget"
                                            className="w-full h-auto rounded-2xl shadow-xl"
                                            draggable={false}
                                        />
                                    </motion.div>

                                    {/* 3. Graduación (top-right overlap) */}
                                    <motion.div
                                        initial={{ opacity: 0, y: 20, scale: 0.9, filter: "blur(6px)" }}
                                        animate={{ opacity: 1, y: 0, scale: 1, filter: "blur(0px)" }}
                                        transition={{ duration: 0.62, delay: 1.55, ease: easeSoft }}
                                        className="absolute right-0 top-0 w-[60%] z-30"
                                    >
                                        <img
                                            src="/images/calendar-promo/graduacion.png"
                                            alt="Graduación widget"
                                            className="w-full h-auto rounded-2xl shadow-2xl"
                                            draggable={false}
                                        />
                                    </motion.div>
                                </div>
                            </div>

                            {/* Right column: Widget Automatizado de Eventos */}
                            <div className="flex flex-col items-center">
                                <motion.div
                                    initial={{ opacity: 0, y: 10, filter: "blur(4px)" }}
                                    animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                                    transition={{ duration: 0.5, delay: 2.05, ease: easeSoft }}
                                    className="text-center mb-3"
                                >
                                    <h3 className="font-[family-name:var(--font-dancing-script)] text-2xl sm:text-[26px] font-bold">
                                        {pick(language, {
                                            es: "¡Widget Automatizado de Eventos!",
                                            en: "Automated Events Widget!",
                                            zh: "智能自动日程小组件！"
                                        })}
                                    </h3>
                                </motion.div>

                                <motion.div
                                    initial={{ opacity: 0, y: 14, scale: 0.94, filter: "blur(6px)" }}
                                    animate={{ opacity: 1, y: 0, scale: 1, filter: "blur(0px)" }}
                                    transition={{ duration: 0.55, delay: 2.35, ease: easeSoft }}
                                    className="w-[84%] max-w-[300px] mx-auto mb-3 select-none"
                                >
                                    <img
                                        src="/images/calendar-promo/proximo-evento.png"
                                        alt="Tu próximo evento widget"
                                        className="w-full h-auto rounded-2xl shadow-lg"
                                        draggable={false}
                                    />
                                </motion.div>

                                <motion.p
                                    initial={{ opacity: 0, y: 8 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    transition={{ duration: 0.45, delay: 2.6, ease: easeSoft }}
                                    className="text-xs sm:text-[13px] text-center text-zinc-700 dark:text-zinc-300 leading-relaxed px-1"
                                >
                                    {pick(language, {
                                        es: "De forma automática te dice cuántos días faltan para tu próximo evento, el cumple de tu novia/o, el Examen de Química, una cita médica, ¡vamos que nada se te va a perder de vista!",
                                        en: "Automatically shows how many days are left until your next event — your partner's birthday, Chemistry Exam, or a doctor's appointment. Nothing will slip out of sight!",
                                        zh: "它会自动告诉你距离下一个日程还有多少天——无论是伴侣生日、化学考试还是就医预约，重要安排都不会错过！"
                                    })}
                                </motion.p>
                            </div>
                        </div>

                        {/* Action buttons */}
                        <motion.div
                            initial={{ opacity: 0, y: 8 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ duration: 0.45, delay: 2.8, ease: easeSoft }}
                            className="flex items-center justify-center gap-3"
                        >
                            <button
                                type="button"
                                onClick={handleAddWidget}
                                className="px-7 py-2.5 rounded-xl bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 text-xs sm:text-sm font-bold shadow-md hover:opacity-90 active:scale-95 transition-all cursor-pointer"
                            >
                                {pick(language, {
                                    es: "Probar",
                                    en: "Try it",
                                    zh: "立即体验"
                                })}
                            </button>
                            <button
                                type="button"
                                onClick={handleClose}
                                className="px-5 py-2.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 text-xs sm:text-sm font-bold hover:bg-zinc-200 dark:hover:bg-zinc-700 active:scale-95 transition-all cursor-pointer"
                            >
                                {pick(language, {
                                    es: "Cerrar",
                                    en: "Close",
                                    zh: "关闭"
                                })}
                            </button>
                        </motion.div>
                    </motion.div>
                </motion.div>
            )}
        </AnimatePresence>
    )
}
