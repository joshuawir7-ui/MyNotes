"use client"

import { AppSidebar } from "@/components/layout/app-sidebar"
import { KeyboardShortcuts } from "@/components/layout/keyboard-shortcuts"
import { translations } from "@/lib/translations"
import { useStore, WidgetSync, syncWidgetData, checkAndRunAutoBackup2Days } from "@/lib/store"
import { useEffect } from "react"
import { useTheme } from "next-themes"
import { FloatingTimer } from "@/components/dashboard/floating-timer"
import { HabitTimerModal } from "@/components/dashboard/habit-timer-modal"
import { WidgetsPromoModal } from "@/components/ui/widgets-promo-modal"
import { HabitNotificationToast } from "@/components/ui/habit-notification-toast"
import { GlassToast } from "@/components/ui/glass-toast"
import { motion, AnimatePresence, LayoutGroup, MotionConfig } from "framer-motion"
import { useState, useRef } from "react"
import { X, Sparkles, Gauge, CircleHelp } from "lucide-react"
import { App as CapacitorApp } from "@capacitor/app"
import { useRouter, usePathname } from "next/navigation"
import { NotificationManager } from "@/lib/notifications"
import { registerWebNotifications, startWebNotificationPolling, stopWebNotificationPolling } from "@/lib/web-notifications"
import { Capacitor } from '@capacitor/core'
import {
    getPerfFlags,
    subscribePerfDebug,
    markNavEnd,
    recordStartupMark,
    getLastNavDuration,
    getNavMedian,
    PerfFlags
} from "@/lib/perf-debug"
import dynamic from "next/dynamic"

const CelebrationModal = dynamic(() => import("@/components/ui/celebration-modal").then(m => m.CelebrationModal), { ssr: false })
const CloudPrompt = dynamic(() => import("@/components/ui/cloud-prompt").then(m => m.CloudPrompt), { ssr: false })
const SyncConflictDialog = dynamic(() => import("@/components/ui/sync-conflict-dialog").then(m => m.SyncConflictDialog), { ssr: false })
const AiAssistantPanel = dynamic(() => import("@/components/ai/ai-assistant-panel").then(m => m.AiAssistantPanel), { ssr: false })
const BirthdayPromptModal = dynamic(() => import("@/components/ui/birthday-prompt-modal").then(m => m.BirthdayPromptModal), { ssr: false })
const PerfDebugModal = dynamic(() => import("@/components/ui/perf-debug-modal").then(m => m.PerfDebugModal), { ssr: false })
const PerfHud = dynamic(() => import("@/components/ui/perf-hud").then(m => m.PerfHud), { ssr: false })
import { useIsMobile } from "@/hooks/use-is-mobile"
import { useIsMobileLandscape } from "@/lib/use-mobile-landscape"
import { isIdle, whenIdle } from "@/lib/interaction-gate"
import { timerEngine } from "@/lib/timer-engine"
import { lt } from "@/lib/i18n-inline"
import { initTextZoom } from "@/lib/text-zoom"
import { syncSafeInsets } from "@/lib/safe-insets"
import { importSharedPayload } from "@/lib/share-package"
import { initPerfTier, registerAutoDowngradeToastHandler } from "@/lib/perf-tier"
import { startFrameSampler, markAnimationWindow } from "@/lib/frame-sampler"
import { useMotionTier } from "@/hooks/use-motion-tier"
import { initWebAuth } from "@/lib/web-auth"
import { SalaryIncomeModal, BossReturnedModal } from "@/components/balance/salary-modals"

const isNative = Capacitor.isNativePlatform();

const TourArrow = ({ targetId, startRef }: { targetId: string, startRef: React.RefObject<HTMLDivElement | null> }) => {
    const [path, setPath] = useState<string>("");

    useEffect(() => {
        const updatePath = () => {
            let activeTargetId = targetId;
            if (targetId.startsWith("nav-item-tasks")) {
                activeTargetId = window.innerWidth < 768 ? "nav-item-tasks" : "nav-item-tasks-desktop";
            }
            const targetEl = document.getElementById(activeTargetId);
            const startEl = startRef.current;
            if (!targetEl || !startEl) return;

            const targetRect = targetEl.getBoundingClientRect();
            const startRect = startEl.getBoundingClientRect();

            let x1 = startRect.left + startRect.width / 2;
            let y1 = startRect.bottom;

            let x2 = targetRect.left + targetRect.width / 2;
            let y2 = targetRect.top;

            if (targetRect.left < startRect.left) {
                // Target is to the left of the start element
                x1 = startRect.left;
                y1 = startRect.top + startRect.height / 2;
                x2 = targetRect.right + 12; // offset a bit into the element
                y2 = targetRect.top + targetRect.height / 2;
            } else if (targetRect.left > startRect.right) {
                // Target is to the right of the start element
                x1 = startRect.right;
                y1 = startRect.top + startRect.height / 2;
                x2 = targetRect.left - 12;
                y2 = targetRect.top + targetRect.height / 2;
            }

            const dx = x2 - x1;
            const dy = y2 - y1;
            let d;

            if (Math.abs(dx) > Math.abs(dy)) {
                const controlX = x1 + dx * 0.5;
                d = `M ${x1} ${y1} C ${controlX} ${y1}, ${controlX} ${y2}, ${x2} ${y2}`;
            } else {
                const controlY = y1 + dy * 0.5;
                d = `M ${x1} ${y1} C ${x1} ${controlY}, ${x2} ${controlY}, ${x2} ${y2}`;
            }
            setPath(d);
        };

        updatePath();
        window.addEventListener('resize', updatePath);
        window.addEventListener('scroll', updatePath);
        
        const interval = setInterval(() => {
            if (document.visibilityState === 'visible') {
                updatePath()
            }
        }, 250);

        return () => {
            window.removeEventListener('resize', updatePath);
            window.removeEventListener('scroll', updatePath);
            clearInterval(interval);
        };
    }, [targetId, startRef]);

    if (!path) return null;

    return (
        <svg
            className={`fixed inset-0 pointer-events-none z-[10000] w-full h-full ${
                useStore.getState().appColor === 'purple' ? 'text-[#8b5cf6]' : 'text-zinc-900 dark:text-white'
            }`}
        >
            <defs>
                <marker
                    id="arrowhead"
                    markerWidth="10"
                    markerHeight="10"
                    refX="6"
                    refY="3"
                    orient="auto"
                    markerUnits="strokeWidth"
                >
                    <path d="M0,0 L0,6 L9,3 Z" fill="currentColor" />
                </marker>
            </defs>
            <path
                d={path}
                stroke="currentColor"
                strokeWidth="3"
                strokeDasharray="6 6"
                fill="none"
                markerEnd="url(#arrowhead)"
                className="animate-[dash_2s_linear_infinite]"
            />
            <style>{`
                @keyframes dash {
                    to {
                        stroke-dashoffset: -20;
                    }
                }
            `}</style>
        </svg>
    );
};

export default function Layout({ children }: { children: React.ReactNode }) {
    const language = useStore(state => state.language)
    const appColor = useStore(state => state.appColor)
    const { theme, resolvedTheme } = useTheme()

    const noteFontFamily = useStore(state => state.noteFontFamily ?? 'default');
    const customFonts = useStore(state => state.customFonts || []);

    const developerMode = useStore(state => state.developerMode ?? false)
    const showPerfHud = useStore(state => state.showPerfHud ?? true)
    const isMobileLandscape = useIsMobileLandscape()
    const { motionTier } = useMotionTier()
    const [showSalaryModal, setShowSalaryModal] = useState(false)
    const [showBossReturnedModal, setShowBossReturnedModal] = useState(false)

    useEffect(() => {
        if (typeof document !== 'undefined') {
            if (appColor === 'black') {
                document.documentElement.classList.add('theme-black');
            } else {
                document.documentElement.classList.remove('theme-black');
            }
        }
    }, [appColor]);

    useEffect(() => {
        if (typeof document === 'undefined') return;

        let styleTag = document.getElementById('custom-note-fonts-style') as HTMLStyleElement | null;
        if (!styleTag) {
            styleTag = document.createElement('style');
            styleTag.id = 'custom-note-fonts-style';
            document.head.appendChild(styleTag);
        }

        let cssRules = '';
        for (const font of customFonts) {
            if (font.name && font.dataUrl) {
                cssRules += `@font-face { font-family: "${font.name}"; src: url("${font.dataUrl}"); font-display: swap; }\n`;
            }
        }
        styleTag.textContent = cssRules;

        let fontVal = 'inherit';
        if (noteFontFamily === 'serif') fontVal = 'ui-serif, Georgia, Cambria, "Times New Roman", Times, serif';
        else if (noteFontFamily === 'monospace') fontVal = 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
        else if (noteFontFamily === 'cursive') fontVal = 'var(--font-dancing-script), cursive';
        else if (noteFontFamily !== 'default' && noteFontFamily) {
            fontVal = noteFontFamily.startsWith('var(') || noteFontFamily.includes(',') ? noteFontFamily : `"${noteFontFamily}", sans-serif`;
        }

        document.documentElement.style.setProperty('--note-font-family', fontVal);
    }, [noteFontFamily, customFonts]);

    useEffect(() => {
        if (isNative) {
            syncWidgetData(undefined, undefined, undefined, undefined, true).catch(console.error);
        }
    }, [theme, resolvedTheme]);
    
    // Tour state & actions
    const tourStep = useStore(state => state.tourStep)
    const tourCompleted = useStore(state => state.tourCompleted)
    const isTourManuallyStarted = useStore(state => state.isTourManuallyStarted)
    const startTour = useStore(state => state.startTour)
    const startTourManually = useStore(state => state.startTourManually)
    const nextTourStep = useStore(state => state.nextTourStep)
    const endTour = useStore(state => state.endTour)
    const appOpenCount = useStore(state => state.appOpenCount)
    const isHydrated = useStore(state => state.isHydrated)
    
    const welcomeModalRef = useRef<HTMLDivElement>(null)
    const router = useRouter()
    const pathname = usePathname()
    const isMobile = useIsMobile()

    const [perfFlags, setPerfFlags] = useState<PerfFlags>(getPerfFlags())
    const [isPerfModalOpen, setIsPerfModalOpen] = useState(false)
    const [lastNavDuration, setLastNavDuration] = useState<number | null>(getLastNavDuration())
    const [medianNav, setMedianNav] = useState<number | null>(getNavMedian())

    useEffect(() => {
        const unsub = subscribePerfDebug(() => {
            setPerfFlags(getPerfFlags())
            setLastNavDuration(getLastNavDuration())
            setMedianNav(getNavMedian())
        })
        return () => { unsub(); }
    }, [])

    useEffect(() => {
        markNavEnd()
        markAnimationWindow(400)
    }, [pathname])

    useEffect(() => {
        if (isHydrated) {
            recordStartupMark('hydrated')
            const t = setTimeout(() => {
                checkAndRunAutoBackup2Days().catch(console.error)
            }, 3000)

            const handleSharedContent = (content: string | null | undefined) => {
                if (!content) return
                const res = importSharedPayload(content)
                if (!res) return
                const st = useStore.getState()
                if (res.kind === "note") {
                    st.showToast(
                        lt(st.language, "Nota compartida guardada", "Shared note saved"),
                        "success"
                    )
                    router.push(`/notes?noteId=${encodeURIComponent(res.id)}`)
                } else {
                    st.showToast(
                        lt(st.language, "Meta compartida guardada", "Shared goal saved"),
                        "success"
                    )
                    router.push("/goals")
                }
            }

            let listenerHandle: { remove: () => Promise<void> } | null = null
            const wsAny = WidgetSync as any
            if (isNative && wsAny) {
                wsAny.getPendingSharedFile?.()
                    .then((res: any) => handleSharedContent(res?.content))
                    .catch(() => {})
                wsAny.addListener?.("sharedFileReceived", (data: any) => {
                    handleSharedContent(data?.content)
                }).then((h: any) => {
                    listenerHandle = h
                }).catch(() => {})
            }

            return () => {
                clearTimeout(t)
                listenerHandle?.remove().catch(() => {})
            }
        }
    }, [isHydrated, router])


    const [showQuote, setShowQuote] = useState(true)
    const [randomQuote, setRandomQuote] = useState<{ quote: string; author: string }>({ quote: "", author: "" })
    const [mounted, setMounted] = useState(false)

    useEffect(() => {
        setMounted(true)
        initTextZoom().catch(() => {})
        syncSafeInsets().catch(() => {})
        initPerfTier().catch(() => {})
        registerAutoDowngradeToastHandler((msg) => {
            useStore.getState().showToast(msg, "info")
        })
        const stopSampler = startFrameSampler()
        return () => {
            stopSampler()
        }
    }, [])
    const quoteTimerRef = useRef<NodeJS.Timeout | null>(null)

    useEffect(() => {
        if (tourStep === 0) {
            setShowQuote(true);
            const bestQuotes = [
                { quote: "Somos lo que hacemos repetidamente. La excelencia, entonces, no es un acto, sino un hábito.", author: "Aristóteles" },
                { quote: "No es que tengamos poco tiempo, sino que perdemos mucho.", author: "Séneca" },
                { quote: "El hombre que mueve montañas comienza apartando piedrecitas.", author: "Confucio" },
                { quote: "El secreto de avanzar es empezar.", author: "Mark Twain" },
                { quote: "La disciplina es el puente entre las metas y los logros.", author: "Jim Rohn" },
                { quote: "Cree que puedes y estarás a mitad del camino.", author: "Theodore Roosevelt" },
                { quote: "La motivación nos impulsa a comenzar, el hábito nos permite continuar.", author: "Jim Ryun" },
                { quote: "Aquel que conquista a otros es fuerte; aquel que se conquista a sí mismo es poderoso.", author: "Lao Tsé" },
                { quote: "Nuestra mayor gloria no está en no caer nunca, sino en levantarnos cada vez que caemos.", author: "Confucio" },
                { quote: "No limites tus desafíos, desafía tus límites.", author: "Anónimo" },
                { quote: "La voluntad es el único músculo que se hace más fuerte con la fatiga.", author: "Anónimo" },
                { quote: "La primera y mejor victoria es conquistarse a uno mismo.", author: "Platón" }
            ];
            const selected = bestQuotes[Math.floor(Math.random() * bestQuotes.length)];
            setRandomQuote(selected);

            if (quoteTimerRef.current) clearTimeout(quoteTimerRef.current);
            quoteTimerRef.current = setTimeout(() => {
                setShowQuote(false);
            }, 7000);
        }
        return () => {
            if (quoteTimerRef.current) {
                clearTimeout(quoteTimerRef.current);
            }
        };
    }, [tourStep]);

    const handleQuoteSkip = () => {
        if (quoteTimerRef.current) {
            clearTimeout(quoteTimerRef.current);
            quoteTimerRef.current = null;
        }
        setShowQuote(false);
    };

    useEffect(() => {
        // Sync & reconcile instantly when tab becomes visible
        const handleVisibilityChange = () => {
            if (document.visibilityState === 'visible') {
                timerEngine.reconcile()
                useStore.getState().pullOfflineCompletedTasks()
                useStore.getState().pullOfflineNotes()
                useStore.getState().pullOfflineAppointments()
                useStore.getState().checkHabitStreaks()
                useStore.getState().syncHabitsNotification()
                checkAndRunAutoBackup2Days().catch(console.error)

                // Auto-sync with Google Drive
                const state = useStore.getState();
                if (state.googleUser && !state.googleSessionExpired) {
                    import('../../lib/store').then(({ triggerBackgroundSync }) => triggerBackgroundSync());
                }
            }
        }

        document.addEventListener('visibilitychange', handleVisibilityChange)

        let stateListener: any;
        if (CapacitorApp && typeof CapacitorApp.addListener === 'function') {
            CapacitorApp.addListener('appStateChange', ({ isActive }) => {
                if (isActive) {
                    handleVisibilityChange();
                } else {
                    const state = useStore.getState();
                    if (state.googleUser && !state.googleSessionExpired) {
                        console.log("[Background] Forcing Google Drive sync on app exit...");
                        state.syncCycle(true).catch(console.error);
                    }
                }
            }).then((l: any) => stateListener = l).catch(console.error);
        }

        // Periodic sync (every 30 seconds) for both Web and Native — gated on user idle to avoid scroll lag
        let syncCycleInterval: NodeJS.Timeout | undefined;
        syncCycleInterval = setInterval(async () => {
            if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
            if (!isIdle(1500)) return;
            const state = useStore.getState();
            if (state.googleUser && !state.googleSessionExpired) {
                console.log("[Sync] Triggering periodic syncCycle...");
                state.syncCycle().catch(console.error);
            }
        }, 30000);

        return () => {
            if (syncCycleInterval) {
                clearInterval(syncCycleInterval);
            }
            document.removeEventListener('visibilitychange', handleVisibilityChange)
            if (stateListener && stateListener.remove) {
                stateListener.remove();
            }
        }
    }, [])

    // Request notification permission and register SW on mount
    useEffect(() => {
        let unsubHydrate: (() => void) | undefined;
        const store = useStore.getState();

        // Immediate: increment open count
        store.incrementAppOpenCount();

        // Touch & scroll tracking to avoid running Stage 2 during active user interaction
        let lastInteractionTime = 0;
        const markInteraction = () => {
            lastInteractionTime = Date.now();
        };

        if (typeof window !== 'undefined') {
            window.addEventListener('touchstart', markInteraction, { passive: true });
            window.addEventListener('scroll', markInteraction, { passive: true });
        }

        const yieldToMain = async () => {
            if (typeof window !== 'undefined' && 'scheduler' in window && typeof (window as any).scheduler?.yield === 'function') {
                await (window as any).scheduler.yield();
            } else {
                await new Promise(resolve => setTimeout(resolve, 0));
            }
        };

        const runIdle = (fn: () => void | Promise<void>, timeoutMs: number): (() => void) => {
            if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
                const handle = window.requestIdleCallback(() => { Promise.resolve(fn()).catch(console.error); }, { timeout: timeoutMs });
                return () => window.cancelIdleCallback(handle);
            } else {
                const handle = setTimeout(() => { Promise.resolve(fn()).catch(console.error); }, timeoutMs);
                return () => clearTimeout(handle);
            }
        };

        let cancelStage1: (() => void) | undefined;
        let cancelStage2: (() => void) | undefined;
        let cancelStage3: (() => void) | undefined;

        const triggerStartupSync = async () => {
            // Stage 3 (6000ms): Run heavier operations: local filesystem backup and syncCycle
            cancelStage3 = runIdle(async () => {
                whenIdle(async () => {
                    const storeState = useStore.getState();
                    if (storeState.googleUser && !storeState.googleSessionExpired) {
                        storeState.syncCycle().catch(console.error);
                    }
                    await yieldToMain();

                    // On native (Android), first save locally, then sync cloud
                    if (isNative) {
                        try {
                            const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem');
                            const state = useStore.getState();
                            const dataToExport = {
                                notes: state.notes,
                                tasks: state.tasks,
                                goals: state.goals,
                                appointments: state.appointments,
                                projects: state.projects,
                                taskGroups: state.taskGroups,
                                dailySnapshots: state.dailySnapshots,
                                user: state.user
                            };
                            const jsonStr = JSON.stringify(dataToExport);
                            const now = new Date();
                            const year = now.getFullYear();
                            const month = String(now.getMonth() + 1).padStart(2, '0');
                            const day = String(now.getDate()).padStart(2, '0');
                            const hours = String(now.getHours()).padStart(2, '0');
                            const minutes = String(now.getMinutes()).padStart(2, '0');
                            const seconds = String(now.getSeconds()).padStart(2, '0');
                            const timestamp = `${year}${month}${day}_${hours}${minutes}${seconds}`;
                            const fileName = `mynotes_auto_backup_${timestamp}.json`;
                            await Filesystem.writeFile({
                                path: fileName,
                                data: jsonStr,
                                directory: Directory.Documents,
                                encoding: Encoding.UTF8
                            });
                            console.log(`[Startup] Local backup saved: ${fileName}`);

                            await yieldToMain();

                            // Rotate auto-backups, keep only 4 most recent
                            const dirResult = await Filesystem.readdir({ path: '', directory: Directory.Documents });
                            const autoBackupFiles = dirResult.files
                                .map(f => typeof f === 'string' ? f : f.name)
                                .filter(name => name.startsWith('mynotes_auto_backup_') && name.endsWith('.json'))
                                .sort();
                            if (autoBackupFiles.length > 4) {
                                const toDelete = autoBackupFiles.slice(0, autoBackupFiles.length - 4);
                                for (const file of toDelete) {
                                    try { await Filesystem.deleteFile({ path: file, directory: Directory.Documents }); } catch (e) { }
                                }
                            }
                        } catch (err) {
                            console.error("[Startup] Local backup failed:", err);
                        }
                    }

                    // After local save completes (or on web), trigger cloud sync
                    const currentStore = useStore.getState();
                    if (currentStore.googleUser && !currentStore.googleSessionExpired) {
                        console.log("Startup auto-sync triggered after hydration");
                        currentStore.syncCycle().catch(console.error);
                    }
                }, 800);
            }, 6000);
        };

        const runStage1And2 = () => {
            // Stage 1: Yielded local logic (streaks, notifications, reminders)
            // Deferred to 3200ms and gated on user idle so the initial UI and first route render are completely unblocked
            cancelStage1 = runIdle(async () => {
                whenIdle(async () => {
                    console.log("[Startup] Running Stage 1: Habit streaks and reminders");
                    const currentStore = useStore.getState();
                    await currentStore.migrateBase64Images().catch(console.error);
                    await yieldToMain();
                    currentStore.checkHabitStreaks();
                    await yieldToMain();
                    currentStore.syncHabitsNotification();
                    await yieldToMain();
                    currentStore.startTaskGroupReminder();
                    recordStartupMark('stage1End');
                }, 1000);
            }, 3200);

            // Stage 2: Pull widget data (Capacitor plugin calls) - deferred during active interaction
            const executeStage2 = async () => {
                whenIdle(async () => {
                    console.log("[Startup] Running Stage 2: Pulling offline widget data");
                    const currentStore = useStore.getState();
                    try {
                        await currentStore.pullOfflineCompletedTasks();
                        await yieldToMain();
                        await currentStore.pullOfflineNotes();
                        await yieldToMain();
                        await currentStore.pullOfflineAppointments();
                    } catch (err) {
                        console.error("[Startup] Stage 2 pulling failed:", err);
                    }
                    recordStartupMark('stage2End');
                }, 1000);
            };

            cancelStage2 = runIdle(() => executeStage2(), 4500);
        };

        if (useStore.persist.hasHydrated()) {
            runStage1And2();
            triggerStartupSync();
        } else {
            unsubHydrate = useStore.persist.onFinishHydration(() => {
                runStage1And2();
                triggerStartupSync();
                if (unsubHydrate) {
                    unsubHydrate();
                    unsubHydrate = undefined;
                }
            });
        }

        if ("Notification" in window && Notification.permission === "default") {
            // Let the explicit custom UI prompt handle this later if possible
            // Notification.requestPermission()
        }
        
        NotificationManager.initialize().then(() => {
            const st = useStore.getState();
            NotificationManager.schedulePhilosophicalQuote(
                st.notificationsEnabled && st.philosophicalQuotesEnabled,
                st.language
            ).catch(console.error);
        });

        // Web notifications: register SW + permission + start polling loop
        if (!Capacitor.isNativePlatform()) {
            registerWebNotifications().then((granted) => {
                if (granted) {
                    startWebNotificationPolling(
                        () => useStore.getState().tasks,
                        () => useStore.getState().appointments,
                        () => useStore.getState().language,
                        () => useStore.getState().notificationsEnabled,
                        () => useStore.getState().priorityReminderSettings,
                        () => useStore.getState().philosophicalQuotesEnabled
                    );
                }
            });
        }

        // Listen for widget notes deep links
        const handleWidgetNoteOpen = (e: Event) => {
            try {
                const customEvent = e as CustomEvent;
                let data = customEvent.detail;
                if (typeof data === 'string') {
                    data = JSON.parse(data);
                }
                if (data && data.noteId) {
                    router.push(`/notes?noteId=${data.noteId}`);
                }
            } catch (err) {
                console.error("Failed to parse widgetOpenNote event:", err);
            }
        };

        window.addEventListener('widgetOpenNote', handleWidgetNoteOpen);

        // Optional listener for capacitor app plugin deep links
        let appListener: any;
        let appStateBalanceListener: any;
        const processedWidgetTxIds = new Set<string>();

        const applyWidgetBalanceTx = (tx: any) => {
            if (!tx || typeof tx !== 'object') return;
            const txId = String(tx.id || `${tx.amount}_${tx.type}_${tx.lastUpdated || ''}`);
            if (processedWidgetTxIds.has(txId)) return;
            processedWidgetTxIds.add(txId);

            useStore.getState().addTransaction({
                amount: Number(tx.amount) || 0,
                type: tx.type === 'income' ? 'income' : 'expense',
                description: tx.description || (tx.type === 'income' ? 'Ingreso (widget)' : 'Gasto (widget)'),
                date: tx.date || new Date().toISOString().split('T')[0],
                currency: tx.currency || '$',
            });
        };

        const drainPendingBalanceTransactions = async () => {
            if (!Capacitor.isNativePlatform()) return;
            try {
                const res = await WidgetSync.getPendingBalanceTransactions?.();
                if (res?.transactions) {
                    const arr = JSON.parse(res.transactions);
                    if (Array.isArray(arr) && arr.length > 0) {
                        for (const tx of arr) {
                            applyWidgetBalanceTx(tx);
                        }
                    }
                }
                // Always keep widget transactions & savingsGoal in sync with current store
                const st = useStore.getState();
                await WidgetSync.updateBalanceTransactions?.({
                    transactions: JSON.stringify(st.transactions || []),
                    goal: st.savingsGoal ?? 400
                });
            } catch (err) {
                console.error("Failed to drain pending balance transactions:", err);
            }
        };

        const initDeepLinks = async () => {
            if (Capacitor.isNativePlatform()) {
                appListener = await CapacitorApp.addListener('appUrlOpen', data => {
                    const url = new URL(data.url);
                    if (url.protocol === 'mynotes:' && url.hostname === 'note') {
                        const noteId = url.pathname.replace('/', '');
                        if (noteId) {
                            router.push(`/notes?noteId=${noteId}`);
                        }
                    }
                });

                appStateBalanceListener = await CapacitorApp.addListener('appStateChange', ({ isActive }) => {
                    if (isActive) {
                        drainPendingBalanceTransactions();
                    }
                });

                await drainPendingBalanceTransactions();

                // Check if there is a pending widget deep link (app was closed)
                try {
                    const { noteId } = await WidgetSync.getPendingOpenNote();
                    if (noteId) {
                        router.push(`/notes?noteId=${noteId}`);
                    }
                } catch (err) {
                    console.error("Failed to check pending open note:", err);
                }
                try {
                    const res = await WidgetSync.getPendingOpenHabitTimer?.();
                    if (res?.taskId) {
                        useStore.getState().openHabitTimerModal(res.taskId);
                        await WidgetSync.clearPendingOpenHabitTimer?.();
                    }
                } catch (err) {
                    console.error("Failed to check pending open habit timer:", err);
                }

                try {
                    const pendingAct = await (WidgetSync as any).getPendingAssistantAction?.();
                    if (pendingAct?.action) {
                        handleAssistantAction(pendingAct.action);
                    }
                } catch (err) {
                    console.error("Failed to check pending assistant action:", err);
                }
            }
        };

        initDeepLinks();

        const handleAssistantAction = (actionJson: string) => {
            try {
                const payload = typeof actionJson === 'string' ? JSON.parse(actionJson) : actionJson;
                if (!payload || !payload.type) return;
                const st = useStore.getState();

                if (payload.type === 'share_to_note') {
                    const blocks: any[] = [];
                    if (payload.text) {
                        blocks.push({
                            id: `blk_${Date.now()}_t`,
                            type: 'text',
                            content: `<p>${String(payload.text).replace(/\n/g, '<br>')}</p>`,
                            lastUpdated: Date.now(),
                        });
                    }
                    if (payload.imageUri) {
                        blocks.push({
                            id: `blk_${Date.now()}_i`,
                            type: 'image',
                            content: String(payload.imageUri),
                            lastUpdated: Date.now(),
                        });
                    }
                    if (blocks.length === 0) {
                        blocks.push({ id: `blk_${Date.now()}_e`, type: 'text', content: '', lastUpdated: Date.now() });
                    }
                    const created = st.addNote({
                        title: String(payload.title || 'Nota compartida'),
                        blocks,
                        tags: [],
                        isPinned: false,
                    });
                    st.showToast('Nota guardada en MyNotes', 'success');
                    router.push(`/notes?noteId=${created.id}`);
                    return;
                }

                if (payload.type === 'deeplink') {
                    const host = String(payload.host || '').toLowerCase();
                    const p = payload.params || {};
                    if (host === 'create-note') {
                        if (p.title || p.text) {
                            const created = st.addNote({
                                title: String(p.title || 'Nueva nota'),
                                blocks: [{
                                    id: `blk_${Date.now()}`,
                                    type: 'text',
                                    content: p.text ? `<p>${String(p.text).replace(/\n/g, '<br>')}</p>` : '',
                                    lastUpdated: Date.now(),
                                }],
                                tags: [],
                                isPinned: false,
                            });
                            st.showToast('Nota creada', 'success');
                            router.push(`/notes?noteId=${created.id}`);
                        } else {
                            router.push('/notes');
                        }
                    } else if (host === 'create-task') {
                        if (p.title) {
                            st.addTask({
                                title: String(p.title),
                                energyLevel: 'Medium',
                                projectId: 'inbox',
                                recurrence: 'Daily',
                                isHabit: true,
                                habitType: 'good',
                                photos: [],
                                completionTimes: [],
                            });
                            st.showToast('Hábito creado', 'success');
                        }
                        router.push('/tasks');
                    } else if (host === 'open') {
                        const tab = String(p.tab || '').toLowerCase();
                        if (tab.includes('note') || tab.includes('nota')) router.push('/notes');
                        else if (tab.includes('task') || tab.includes('habit') || tab.includes('hábito') || tab.includes('habito')) router.push('/tasks');
                        else if (tab.includes('balance') || tab.includes('dinero')) router.push('/balance');
                        else if (tab.includes('goal') || tab.includes('meta')) router.push('/goals');
                        else if (tab.includes('cal')) router.push('/calendar');
                        else router.push('/');
                    }
                }
            } catch (err) {
                console.error('Failed to handle assistant action:', err);
            }
        };

        let updatedListener: any;
        let appointmentsListener: any;
        let notesListener: any;
        let noteOpenListener: any;
        let habitTimerOpenListener: any;
        let balanceTxListener: any;
        let assistantActionListener: any;
        const setupListener = async () => {
            if (isNative) {
                try {
                    updatedListener = await (WidgetSync as any).addListener('tasksUpdated', () => {
                        console.log("Tasks updated from notification, pulling changes...");
                        useStore.getState().pullOfflineCompletedTasks();
                    });
                    appointmentsListener = await (WidgetSync as any).addListener('appointmentsUpdated', () => {
                        console.log("Appointments updated from notification, pulling changes...");
                        useStore.getState().pullOfflineAppointments();
                    });
                    notesListener = await (WidgetSync as any).addListener('notesUpdated', () => {
                        console.log("Notes updated from widget, pulling changes...");
                        useStore.getState().pullOfflineNotes(true);
                    });
                    noteOpenListener = await (WidgetSync as any).addListener('noteOpenRequested', ({ noteId }: any) => {
                        console.log("Note open requested via WidgetSync event:", noteId);
                        if (noteId) {
                            router.push(`/notes?noteId=${noteId}`);
                        }
                    });
                    habitTimerOpenListener = await (WidgetSync as any).addListener('habitTimerOpenRequested', ({ taskId }: any) => {
                        if (taskId) {
                            useStore.getState().openHabitTimerModal(taskId);
                            WidgetSync.clearPendingOpenHabitTimer?.().catch(() => {});
                        }
                    });
                    assistantActionListener = await (WidgetSync as any).addListener('assistantAction', ({ action }: any) => {
                        if (action) {
                            handleAssistantAction(action);
                        }
                    });
                    balanceTxListener = await (WidgetSync as any).addListener('balanceTransactionAdded', ({ transaction }: any) => {
                        try {
                            if (transaction) {
                                const tx = JSON.parse(transaction);
                                applyWidgetBalanceTx(tx);
                                // Clear pending queue since we already applied it live
                                WidgetSync.getPendingBalanceTransactions?.().catch(() => {});
                            }
                        } catch (e) {
                            console.error("balanceTransactionAdded parse error:", e);
                        }
                    });
                } catch (e) {
                    console.error("Failed to add listeners:", e);
                }
            }
        };
        setupListener();

        return () => {
            if (cancelStage1) cancelStage1();
            if (cancelStage2) cancelStage2();
            if (cancelStage3) cancelStage3();
            if (unsubHydrate) {
                unsubHydrate();
            }
            stopWebNotificationPolling();
            if (appListener && appListener.remove) {
                appListener.remove();
            }
            if (appStateBalanceListener && appStateBalanceListener.remove) {
                appStateBalanceListener.remove();
            }
            if (balanceTxListener && balanceTxListener.remove) {
                balanceTxListener.remove();
            }
            if (updatedListener && updatedListener.remove) {
                updatedListener.remove();
            }
            if (appointmentsListener && appointmentsListener.remove) {
                appointmentsListener.remove();
            }
            if (notesListener && notesListener.remove) {
                notesListener.remove();
            }
            if (noteOpenListener && noteOpenListener.remove) {
                noteOpenListener.remove();
            }
            if (habitTimerOpenListener && habitTimerOpenListener.remove) {
                habitTimerOpenListener.remove();
            }
        };
    }, [])

    useEffect(() => {
        // Wait for Zustand to finish hydrating from localStorage/storage before
        // evaluating whether the user is new. Without this guard, the check runs
        // before persisted data is loaded, sees an empty store, and incorrectly
        // starts the welcome tour for existing users.
        if (!isHydrated) return;

        if (typeof window !== 'undefined') {
            const hasCompleted = localStorage.getItem('mynotes_tour_completed') === 'true';
            const state = useStore.getState();
            const hasData =
                (state.tasks?.length > 0) ||
                (state.notes?.length > 0) ||
                (state.goals?.length > 0) ||
                (state.transactions?.length > 0) ||
                (state.appointments?.length > 0);

            if (hasData) {
                if (!hasCompleted) {
                    localStorage.setItem('mynotes_tour_completed', 'true');
                }
                // Only kill the tour if it was NOT manually started by the user
                if (tourStep !== null && !isTourManuallyStarted) {
                    endTour();
                }
                return;
            }

            if (!hasCompleted && appOpenCount <= 1 && tourStep === null) {
                const timer = setTimeout(() => {
                    startTour();
                }, 1500);
                return () => clearTimeout(timer);
            }
        }
    }, [isHydrated, appOpenCount, tourStep]);

    // Auto-save local backup to Documents folder every 5 seconds after a change on native platforms (keeping max 4 auto-backups)
    useEffect(() => {
        if (!isNative) return;

        let debounceTimeout: NodeJS.Timeout;
        let lastTimestamp = useStore.getState().lastUpdated;

        const unsubscribe = useStore.subscribe((state) => {
            if (state.lastUpdated !== lastTimestamp) {
                lastTimestamp = state.lastUpdated;
                clearTimeout(debounceTimeout);
                debounceTimeout = setTimeout(() => {
                    whenIdle(async () => {
                        try {
                            const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem');

                            const dataToExport = {
                                notes: state.notes,
                                tasks: state.tasks,
                                goals: state.goals,
                                appointments: state.appointments,
                                projects: state.projects,
                                taskGroups: state.taskGroups,
                                dailySnapshots: state.dailySnapshots,
                                user: state.user
                            };
                            const jsonStr = JSON.stringify(dataToExport);

                            const now = new Date();
                            const year = now.getFullYear();
                            const month = String(now.getMonth() + 1).padStart(2, '0');
                            const day = String(now.getDate()).padStart(2, '0');
                            const hours = String(now.getHours()).padStart(2, '0');
                            const minutes = String(now.getMinutes()).padStart(2, '0');
                            const seconds = String(now.getSeconds()).padStart(2, '0');
                            const timestamp = `${year}${month}${day}_${hours}${minutes}${seconds}`;
                            const fileName = `mynotes_auto_backup_${timestamp}.json`;

                            await Filesystem.writeFile({
                                path: fileName,
                                data: jsonStr,
                                directory: Directory.Documents,
                                encoding: Encoding.UTF8
                            });
                            console.log(`Local auto-backup saved to Documents/${fileName}`);

                            // Manage rotation of auto-backups to keep only the 4 most recent
                            const dirResult = await Filesystem.readdir({
                                path: '',
                                directory: Directory.Documents
                            });

                            const autoBackupFiles = dirResult.files
                                .map(f => typeof f === 'string' ? f : f.name)
                                .filter(name => name.startsWith('mynotes_auto_backup_') && name.endsWith('.json'))
                                .sort();

                            if (autoBackupFiles.length > 4) {
                                const filesToDelete = autoBackupFiles.slice(0, autoBackupFiles.length - 4);
                                for (const file of filesToDelete) {
                                    try {
                                        await Filesystem.deleteFile({
                                            path: file,
                                            directory: Directory.Documents
                                        });
                                        console.log(`Deleted old auto-backup: ${file}`);
                                    } catch (delErr) {
                                        console.error(`Error deleting old auto-backup ${file}`, delErr);
                                    }
                                }
                            }
                        } catch (err) {
                            console.error("Local auto-backup failed", err);
                        }
                    }, 1200);
                }, 5000);
            }
        });

        return () => {
            clearTimeout(debounceTimeout);
            unsubscribe();
        };
    }, []);

    // Salario automático + "El Jefe ha vuelto" + apertura manual desde Balance
    useEffect(() => {
        const openSalary = () => setShowSalaryModal(true);
        const openBoss = () => setShowBossReturnedModal(true);
        window.addEventListener("mynotes:open-salary-modal", openSalary);
        window.addEventListener("mynotes:open-boss-modal", openBoss);

        const runCheck = () => {
            const st = useStore.getState();
            if (!st.isHydrated) return;
            const res = st.processSalaryAndInactivity();
            if (res.bossReturned) {
                setShowBossReturnedModal(true);
            }
        };

        if (useStore.getState().isHydrated) {
            runCheck();
        } else {
            const unsub = useStore.subscribe((s) => {
                if (s.isHydrated) {
                    unsub();
                    runCheck();
                }
            });
        }

        return () => {
            window.removeEventListener("mynotes:open-salary-modal", openSalary);
            window.removeEventListener("mynotes:open-boss-modal", openBoss);
        };
    }, []);

    // El modal de Salario se abre al finalizar la guía completa de Balance (Registro de gastos -> Entendido), o manualmente desde Balance.

    // Sesión de Google persistente en web (sin popup; refresh silencioso contra /api/google/token)
    useEffect(() => {
        if (Capacitor.isNativePlatform()) return;
        const whenStoreHydrated = (fn: () => void) => {
            if (useStore.getState().isHydrated) {
                fn();
                return;
            }
            const unsub = useStore.subscribe((s) => {
                if (s.isHydrated) {
                    unsub();
                    fn();
                }
            });
        };
        initWebAuth({
            onToken: (token, user, { justConnected }) => {
                whenStoreHydrated(() => {
                    const st = useStore.getState();
                    const prev = st.googleUser;
                    if (prev?.isDemo) return;
                    const nextUser = {
                        name: user?.name || prev?.name || "",
                        email: user?.email || prev?.email || "",
                        imageUrl: user?.imageUrl || prev?.imageUrl || "",
                        accessToken: token,
                        isDemo: false,
                    };
                    useStore.setState({ googleUser: nextUser, googleSessionExpired: false, syncError: null });
                    if (justConnected) {
                        st.showToast(
                            lt(
                                st.language,
                                `Cuenta conectada: ${nextUser.email || nextUser.name}`,
                                `Account connected: ${nextUser.email || nextUser.name}`
                            ),
                            "success"
                        );
                        setTimeout(() => {
                            useStore.getState().syncCycle(true).catch(console.error);
                        }, 400);
                    } else if (prev && st.syncError) {
                        import("../../lib/store").then(({ triggerBackgroundSync }) => triggerBackgroundSync());
                    }
                });
            },
            onReauthRequired: () => {
                whenStoreHydrated(() => {
                    const st = useStore.getState();
                    if (!st.googleUser || st.googleUser.isDemo) return;
                    const errMsg = st.language === "es"
                        ? "Reconecta tu cuenta para reanudar la sincronización."
                        : st.language === "zh"
                            ? "请重新连接您的账号以恢复云同步。"
                            : "Reconnect your account to resume cloud sync.";
                    useStore.setState({ googleSessionExpired: true, isSyncingCloud: false, syncError: errMsg });
                });
            },
            onLoggedOut: () => {
                whenStoreHydrated(() => {
                    const st = useStore.getState();
                    if (st.googleUser && !st.googleUser.isDemo) {
                        useStore.setState({ googleUser: null, googleSessionExpired: false });
                    }
                });
            },
            onLoginError: (reason) => {
                if (reason === "denied") return;
                const st = useStore.getState();
                st.showToast(
                    lt(
                        st.language,
                        "No se pudo conectar con Google. Inténtalo de nuevo.",
                        "Could not connect with Google. Please try again."
                    ),
                    "error"
                );
            },
        });
    }, []);

    // Instant sync when closing/leaving tab on web
    useEffect(() => {
        const handleBeforeUnload = () => {
            const state = useStore.getState();
            if (state.googleUser && !state.googleSessionExpired) {
                console.log("[BeforeUnload] Instantly syncing with Google Drive before unload...");
                import('../../lib/store').then(({ triggerBackgroundSync }) => triggerBackgroundSync());
            }
        };
        window.addEventListener('beforeunload', handleBeforeUnload);

        return () => {
            window.removeEventListener('beforeunload', handleBeforeUnload);
        };
    }, []);

    return (
        <MotionConfig reducedMotion={motionTier === "minimal" ? "always" : "user"}>
        <div className="flex flex-col min-h-screen" suppressHydrationWarning>
            {mounted && tourStep === null && !tourCompleted && (
                <button
                    onClick={() => {
                        router.push('/');
                        startTourManually();
                    }}
                    className="fixed z-[40] flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-zinc-200 dark:border-white/10 bg-white/70 dark:bg-zinc-900/70 backdrop-blur-md shadow-sm text-xs font-black text-primary hover:scale-105 active:scale-95 transition-all cursor-pointer"
                    style={{
                        top: 'calc(var(--sat, 0px) + 12px)',
                        right: 'calc(var(--sar, 0px) + 12px)',
                    }}
                >
                    <CircleHelp className="w-3.5 h-3.5 text-primary animate-pulse" />
                    <span>{lt(language, 'Guía', 'Guide')}</span>
                </button>
            )}

            {mounted && (
                <AnimatePresence mode="wait">
                    {tourStep === 0 && (
                        showQuote ? (
                            <motion.div
                                key="quote"
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1 }}
                                exit={{ opacity: 0 }}
                                transition={{ duration: 0.35, ease: "easeOut" }}
                                onClick={handleQuoteSkip}
                                className="fixed inset-0 z-[99999] flex flex-col items-center justify-center p-8 select-none cursor-pointer bg-white dark:bg-zinc-950 text-center"
                            >
                                <div className="max-w-xl mx-auto flex flex-col items-center gap-4">
                                    <p className="text-xl sm:text-2xl font-medium text-zinc-800 dark:text-zinc-200 leading-relaxed italic font-serif">
                                        "{randomQuote.quote}"
                                    </p>
                                    {randomQuote.author && (
                                        <p className="text-sm font-bold tracking-widest text-black dark:text-white uppercase mt-2">
                                            {randomQuote.author}
                                        </p>
                                    )}
                                    <p className="text-[10px] text-zinc-400 dark:text-zinc-600 mt-8 animate-pulse tracking-wider">
                                        {lt(language, 'Toca la pantalla para omitir', 'Tap screen to skip')}
                                    </p>
                                </div>
                            </motion.div>
                        ) : (
                            <motion.div
                                key="welcome"
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1 }}
                                exit={{ opacity: 0 }}
                                className="fixed inset-0 z-[9999] flex items-center justify-center p-4"
                            >
                                <motion.div
                                     initial={{ opacity: 0 }}
                                     animate={{ opacity: 1 }}
                                     exit={{ opacity: 0 }}
                                     onClick={() => endTour()}
                                     className="absolute inset-0 bg-transparent backdrop-blur-none"
                                />
                                <motion.div
                                    ref={welcomeModalRef}
                                    initial={{ opacity: 0, scale: 0.9, y: 20 }}
                                    animate={{ opacity: 1, scale: 1, y: 0 }}
                                    exit={{ opacity: 0, scale: 0.9, y: 20 }}
                                    transition={{ type: "spring", damping: 25, stiffness: 300 }}
                                    className="relative w-full max-w-sm p-6 rounded-3xl border border-zinc-200 dark:border-white/10 bg-white dark:bg-zinc-900 shadow-2xl flex flex-col items-center text-center z-10"
                                >
                                    <button
                                        onClick={() => endTour()}
                                        className="absolute top-4 right-4 p-1.5 rounded-full text-muted-foreground hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
                                    >
                                        <X className="w-4 h-4" />
                                    </button>
                                    <div className="flex flex-col items-center gap-1 mb-4 select-none">
                                        <h2 className="text-3xl font-extrabold tracking-tight text-black dark:text-white font-dancing">MyNotes</h2>
                                        <div className="w-12 h-0.5 bg-primary/30 rounded-full" />
                                    </div>
                                    <p className="text-zinc-700 dark:text-zinc-300 text-sm font-semibold leading-relaxed mb-6">
                                        {lt(language, "Bienvenido nuevo usuario, desarrollemos juntos tu mejor versión, primero queremos explicar cómo funciona la app", "Welcome new user, let's develop your best version together! First, we want to explain how the app works.")}
                                    </p>
                                    <button
                                        onClick={() => {
                                            router.push('/tasks');
                                            nextTourStep();
                                        }}
                                        className="w-full py-3.5 bg-primary text-primary-foreground font-black text-xs uppercase tracking-widest rounded-2xl hover:scale-105 active:scale-95 transition-all shadow-xl shadow-primary/30 flex items-center justify-center gap-2 cursor-pointer"
                                    >
                                        {lt(language, "Crea tu primer hábito", "Create your first habit")}
                                    </button>
                                </motion.div>
                                <TourArrow targetId={window.innerWidth < 768 ? "nav-item-tasks" : "nav-item-tasks-desktop"} startRef={welcomeModalRef} />
                            </motion.div>
                        )
                    )}
                </AnimatePresence>
            )}

            <KeyboardShortcuts />
            <HabitNotificationToast />
            <CelebrationModal />
            <GlassToast />
            <SalaryIncomeModal
                isOpen={showSalaryModal}
                onClose={() => {
                    setShowSalaryModal(false)
                    try {
                        sessionStorage.setItem("mynotes:show-salary-hint", "1")
                    } catch { }
                    window.dispatchEvent(new Event("mynotes:salary-modal-closed"))
                }}
            />
            <BossReturnedModal isOpen={showBossReturnedModal} onClose={() => setShowBossReturnedModal(false)} />
            <CloudPrompt />
            <SyncConflictDialog />
            <AppSidebar />
            <FloatingTimer />
            <HabitTimerModal />
            <WidgetsPromoModal />
            <AiAssistantPanel />
            <BirthdayPromptModal />

            <main
                className={`flex-1 max-w-full bg-background text-foreground ${
                    isMobileLandscape
                        ? 'pt-0 pb-10'
                        : 'md:ml-64 pt-4 md:pt-10 pb-32 md:pb-10'
                } overflow-x-hidden`}
                style={isMobileLandscape ? {
                    marginLeft: 'calc(var(--sal, 0px) + 64px + 24px)',
                    paddingRight: 'calc(var(--sar, 0px) + var(--edge-gap, 16px))',
                    paddingTop: 'calc(var(--sat, 0px) + 12px)',
                } : undefined}
                suppressHydrationWarning
            >
                <div className={`px-4 ${isMobileLandscape ? 'max-w-none' : 'md:px-12 max-w-7xl'} mx-auto w-full`} suppressHydrationWarning>
                    {children}
                </div>
            </main>

            {/* Live Performance Navigation Overlay Badge — Active ONLY when Modo Desarrollador is enabled */}
            {developerMode && (lastNavDuration !== null || Object.values(perfFlags).some(Boolean)) && (
                <button
                    onClick={() => setIsPerfModalOpen(true)}
                    className="fixed bottom-[calc(80px+var(--app-inset-bottom,0px))] right-4 md:bottom-6 md:right-6 z-[9990] flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/90 dark:bg-zinc-900/95 text-white border border-white/20 shadow-xl md:backdrop-blur-md text-[11px] font-mono hover:scale-105 active:scale-95 transition-all cursor-pointer"
                    title="Abrir Debug de Rendimiento"
                >
                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                    <span>⚡ {lastNavDuration !== null ? `${lastNavDuration}ms` : 'Perf'}</span>
                    {medianNav !== null && <span className="text-zinc-400">({medianNav}ms)</span>}
                </button>
            )}

            <PerfDebugModal
                isOpen={isPerfModalOpen}
                onClose={() => setIsPerfModalOpen(false)}
            />

            {/* Perf HUD: solo con Modo Desarrollador y showPerfHud activo */}
            {developerMode && showPerfHud && <PerfHud />}
        </div>
        </MotionConfig>
    )
}
