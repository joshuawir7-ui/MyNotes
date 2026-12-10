"use client"

import { motion, AnimatePresence } from "framer-motion"
import { useStore, WidgetSync } from "@/lib/store"
import { useEffect, useRef, useState } from "react"
import { pick } from "@/lib/i18n-inline"
import { LocalNotifications } from "@capacitor/local-notifications"
import { Capacitor } from "@capacitor/core"
import {
    getPhilosophicalQuoteForDate,
    getRandomPhilosophicalQuote,
    getLocalizedPhilosophicalQuoteText,
    shouldSendPhilosophicalQuoteToday,
    type PhilosophicalQuote
} from "@/lib/philosophical-quotes"

export function HabitNotificationToast() {
    const tasks = useStore(state => state.tasks)
    const language = useStore(state => state.language)
    const notificationsEnabled = useStore(state => state.notificationsEnabled)
    const setNotificationsEnabled = useStore(state => state.setNotificationsEnabled)
    const notificationPromptStatus = useStore(state => state.notificationPromptStatus)
    const handleNotificationPromptResponse = useStore(state => state.handleNotificationPromptResponse)
    const inAppNotificationDates = useStore(state => state.inAppNotificationDates)
    const addInAppNotificationDate = useStore(state => state.addInAppNotificationDate)
    const philosophicalQuotesEnabled = useStore(state => state.philosophicalQuotesEnabled)

    const [shouldShow, setShouldShow] = useState(false)
    const [toggleActive, setToggleActive] = useState(false)
    const [activeQuote, setActiveQuote] = useState<PhilosophicalQuote | null>(null)
    const toastRef = useRef<HTMLDivElement>(null)

    useEffect(() => {
        if (typeof window === 'undefined') return;
        const FIRST_SEEN_KEY = 'mynotes_notif_first_seen_at';
        const SYS_PROMPTED_KEY = 'mynotes_notif_sys_prompted';
        const FIVE_DAYS_MS = 5 * 24 * 60 * 60 * 1000;

        let firstSeenAt = Number(localStorage.getItem(FIRST_SEEN_KEY) || '0');
        if (!firstSeenAt) {
            firstSeenAt = Date.now();
            try { localStorage.setItem(FIRST_SEEN_KEY, String(firstSeenAt)); } catch {}
        }

        // On first visit: trigger the OS native notification permission dialog instead of the floating card
        const alreadySystemPrompted = localStorage.getItem(SYS_PROMPTED_KEY) === '1';
        if (!alreadySystemPrompted) {
            try { localStorage.setItem(SYS_PROMPTED_KEY, '1'); } catch {}
            const askSystemPermission = async () => {
                try {
                    if (Capacitor.isNativePlatform()) {
                        const perm = await LocalNotifications.requestPermissions();
                        if (perm.display === 'granted') {
                            handleNotificationPromptResponse('accepted');
                            setNotificationsEnabled(true);
                        } else {
                            setNotificationsEnabled(false);
                        }
                        return;
                    }
                    if ('Notification' in window) {
                        if (Notification.permission === 'granted') {
                            handleNotificationPromptResponse('accepted');
                            setNotificationsEnabled(true);
                        } else if (Notification.permission === 'default') {
                            const res = await Notification.requestPermission();
                            if (res === 'granted') {
                                handleNotificationPromptResponse('accepted');
                                setNotificationsEnabled(true);
                            } else {
                                setNotificationsEnabled(false);
                            }
                        } else {
                            setNotificationsEnabled(false);
                        }
                    }
                } catch {}
            };
            const t = setTimeout(askSystemPermission, 1500);
            return () => clearTimeout(t);
        }

        // If user already accepted notifications, do not show the reminder card
        if (notificationPromptStatus === 'accepted' && notificationsEnabled) {
            return;
        }

        // Wait at least 5 days before showing the floating notification reminder card
        const now = Date.now();
        if (now - firstSeenAt < FIVE_DAYS_MS) {
            return;
        }

        const hasHabits = tasks.some(t => t.recurrence === 'Daily');
        if (!hasHabits) return;

        // Check if we already showed it 3 times within the last 7 days
        const oneWeekAgo = now - 7 * 24 * 60 * 60 * 1000;
        const recentDates = (inAppNotificationDates || []).filter(d => d > oneWeekAgo);
        if (recentDates.length >= 3) {
            return;
        }

        const showTimer = setTimeout(() => {
            setToggleActive(false);
            setShouldShow(true);
            addInAppNotificationDate();
        }, 3000);

        return () => {
            clearTimeout(showTimer);
        };
    }, [notificationsEnabled, notificationPromptStatus, inAppNotificationDates, tasks, addInAppNotificationDate, handleNotificationPromptResponse, setNotificationsEnabled])

    // Auto-dismiss notification prompt after 10s OR after 2 clicks outside the card
    useEffect(() => {
        if (!shouldShow) return;

        const dismissTimer = setTimeout(() => {
            setShouldShow(false);
        }, 10000);

        let outsideClicks = 0;
        const handleOutsidePointerDown = (e: PointerEvent) => {
            if (toastRef.current && !toastRef.current.contains(e.target as Node)) {
                outsideClicks += 1;
                if (outsideClicks >= 2) {
                    setShouldShow(false);
                }
            }
        };

        document.addEventListener('pointerdown', handleOutsidePointerDown, true);
        return () => {
            clearTimeout(dismissTimer);
            document.removeEventListener('pointerdown', handleOutsidePointerDown, true);
        };
    }, [shouldShow])

    // Allow Settings (or tests) to manually trigger this notification prompt card
    useEffect(() => {
        const handleManualPrompt = () => {
            setToggleActive(notificationPromptStatus === 'accepted')
            setShouldShow(true)
        }
        window.addEventListener('mynotes:show-notification-prompt', handleManualPrompt)
        return () => window.removeEventListener('mynotes:show-notification-prompt', handleManualPrompt)
    }, [notificationPromptStatus])

    // Show occasional-day philosophical discipline quote in-app (Dancing Script)
    useEffect(() => {
        if (!notificationsEnabled || !philosophicalQuotesEnabled) return;

        const now = new Date();
        const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
        const storageKey = `mynotes_last_quote_shown_date`;

        if (shouldSendPhilosophicalQuoteToday(now)) {
            const lastShown = typeof window !== 'undefined' ? localStorage.getItem(storageKey) : null;
            if (lastShown !== todayStr) {
                const quoteTimer = setTimeout(() => {
                    if (typeof window !== 'undefined') {
                        localStorage.setItem(storageKey, todayStr);
                    }
                    setActiveQuote(getPhilosophicalQuoteForDate(now));
                }, 4500);
                return () => clearTimeout(quoteTimer);
            }
        }
    }, [notificationsEnabled, philosophicalQuotesEnabled])

    // Listen for manual philosophical quote preview from Settings
    useEffect(() => {
        const handleManualQuote = () => {
            setActiveQuote(getRandomPhilosophicalQuote());
        };
        window.addEventListener('mynotes:show-philosophical-quote', handleManualQuote);
        return () => window.removeEventListener('mynotes:show-philosophical-quote', handleManualQuote);
    }, []);

    // Auto-dismiss philosophical quote banner after 12s
    useEffect(() => {
        if (!activeQuote) return;
        const t = setTimeout(() => setActiveQuote(null), 12000);
        return () => clearTimeout(t);
    }, [activeQuote]);

    const handleClick = async () => {
        setToggleActive(true)
        setTimeout(() => setShouldShow(false), 260)

        try {
            if (Capacitor.isNativePlatform()) {
                const perm = await LocalNotifications.requestPermissions();
                const nativeRes = await WidgetSync.requestNotificationPermission() as { granted?: boolean } | void;
                const granted = perm.display === 'granted' || (nativeRes && nativeRes.granted === true);

                if (granted) {
                    setNotificationsEnabled(true);
                    handleNotificationPromptResponse('accepted');
                } else {
                    // System denied or permanently blocked -> open Android app notification settings
                    await WidgetSync.openAppSettings();
                }
            } else {
                await WidgetSync.requestNotificationPermission();
                if ("Notification" in window) {
                    if (Notification.permission === 'default') {
                        const result = await Notification.requestPermission();
                        if (result === 'granted') {
                            setNotificationsEnabled(true);
                            handleNotificationPromptResponse('accepted');
                        }
                    } else if (Notification.permission === 'granted') {
                        setNotificationsEnabled(true);
                        handleNotificationPromptResponse('accepted');
                    } else if (Notification.permission === 'denied') {
                        await WidgetSync.openAppSettings();
                    }
                }
            }
        } catch (err) {
            console.error("No se pudo pedir permiso o abrir la configuración:", err)
        }
    }

    const isEs = language === 'es' || (language as string) === 'es-419';

    return (
        <>
            <AnimatePresence>
                {shouldShow && (
                    <motion.div
                        ref={toastRef}
                        initial={{ opacity: 0, y: -50, scale: 0.95 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.95, y: -20 }}
                        transition={{ type: "spring", stiffness: 400, damping: 25 }}
                        drag="x"
                        dragConstraints={{ left: -100, right: 100 }}
                        onDragEnd={(_, info) => {
                            if (Math.abs(info.offset.x) > 50) {
                                setShouldShow(false)
                            }
                        }}
                        className="fixed left-4 right-4 z-[70] mx-auto max-w-md cursor-pointer select-none mt-2 md:mt-8"
                        style={{ top: 'env(safe-area-inset-top, 0px)' }}
                    >
                        <motion.div
                            animate={{ y: [0, -4, 0] }}
                            transition={{ duration: 3.6, repeat: Infinity, ease: "easeInOut" }}
                            style={{
                                willChange: "transform",
                                transform: "translateZ(0)",
                                backfaceVisibility: "hidden",
                                WebkitFontSmoothing: "antialiased",
                            }}
                            onClick={handleClick}
                            className="bg-white dark:bg-[#161618] px-6 py-5 rounded-[28px] shadow-[0_10px_30px_rgba(0,0,0,0.12)] dark:shadow-[0_12px_32px_rgba(0,0,0,0.55)] border border-black/10 dark:border-white/15 flex items-center justify-between gap-4"
                        >
                            {/* Left content */}
                            <div className="flex flex-col flex-1 text-left min-w-0">
                                <h3 className="font-dancing-n text-[28px] leading-none text-black dark:text-white tracking-wide">
                                    {pick(language, { es: "notificaciones", en: "notifications", zh: "通知" })}
                                </h3>
                                <div className="h-[1px] w-full bg-black/80 dark:bg-white/60 mt-1.5 mb-2.5" />
                                <p className="text-black/85 dark:text-white/85 text-[13px] leading-snug font-normal">
                                    {pick(language, {
                                        es: "¿Le gustaría recibir recordatorios de eventos y hábitos?, incluso completar hábitos sin abrir la app",
                                        en: "Would you like to receive reminders for events and habits?, even complete habits without opening the app",
                                        zh: "您想接收事件和习惯的提醒吗？甚至无需打开应用即可完成习惯",
                                    })}
                                </p>
                                <p className="text-black dark:text-white text-[13px] font-bold mt-1.5">
                                    {pick(language, { es: "Active las notificaciones de Mynotes", en: "Enable Mynotes notifications", zh: "开启 Mynotes 通知" })}
                                </p>
                            </div>

                            {/* Right pill toggle switch + light-mode-only bottom shadow */}
                            <div className="flex flex-col items-center justify-center flex-shrink-0 pl-1">
                                <div
                                    className={`relative w-[48px] h-[28px] rounded-full p-[3px] transition-colors duration-200 flex items-center bg-black dark:bg-white`}
                                >
                                    <motion.div
                                        animate={{ x: toggleActive ? 20 : 20 }}
                                        initial={false}
                                        transition={{ type: "spring", stiffness: 500, damping: 30 }}
                                        className="w-[22px] h-[22px] rounded-full bg-white dark:bg-black"
                                    />
                                </div>
                                {/* Subtle shadow ONLY in light mode, hidden in dark mode */}
                                <div className="w-9 h-1.5 mt-3.5 rounded-full bg-black/20 blur-[4px] dark:hidden pointer-events-none" />
                            </div>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>

            {/* Philosophical discipline quote in-app toast (Dancing Script) */}
            <AnimatePresence>
                {activeQuote && !shouldShow && (
                    <motion.div
                        initial={{ opacity: 0, y: -40, scale: 0.96 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: -20, scale: 0.96 }}
                        transition={{ type: "spring", stiffness: 380, damping: 28 }}
                        drag="x"
                        dragConstraints={{ left: -100, right: 100 }}
                        onDragEnd={(_, info) => {
                            if (Math.abs(info.offset.x) > 50) setActiveQuote(null)
                        }}
                        onClick={() => setActiveQuote(null)}
                        className="fixed left-4 right-4 z-[65] mx-auto max-w-md mt-2 md:mt-8 cursor-pointer select-none"
                        style={{ top: 'env(safe-area-inset-top, 0px)' }}
                    >
                        <div className="bg-white dark:bg-[#161618] px-6 py-5 rounded-[28px] shadow-[0_10px_30px_rgba(0,0,0,0.12)] dark:shadow-[0_12px_32px_rgba(0,0,0,0.55)] border border-black/10 dark:border-white/15">
                            <p className="font-dancing-n text-[22px] leading-snug text-black dark:text-white text-center">
                                &ldquo;{getLocalizedPhilosophicalQuoteText(activeQuote, language).text}&rdquo;
                            </p>
                            <p className="text-[11px] font-semibold uppercase tracking-widest text-black/50 dark:text-white/50 text-center mt-2">
                                — {getLocalizedPhilosophicalQuoteText(activeQuote, language).author}
                            </p>
                        </div>
                    </motion.div>
                )}
            </AnimatePresence>
        </>
    )
}
