"use client"

import React, { useState, useRef, useEffect } from "react"
import { useRouter, usePathname } from "next/navigation"
import { useTheme } from "next-themes"
import { motion, AnimatePresence } from "framer-motion"
import { useStore } from "@/lib/store"
import { lt } from "@/lib/i18n-inline"
import { Sparkles, X, Settings2, Send, Trash2, Plus, CheckCircle2, Eye, EyeOff, Loader2, FileText, Images, RefreshCw, Mic, Database, Wallet, Target, CalendarDays, Clock, Check, ArrowLeft } from "lucide-react"
import { getFileIcon } from "@/lib/file-icons"
import { FloatingLiveDictationButton } from "@/components/notes/voice-note"
import { captureChoreoSnapshot, playChoreographyFLIP } from "@/lib/ai-choreography"
import {
    AI_PROVIDER_PRESETS,
    type AIAssistantStatus,
    type AIScopeKey,
    type AIChoreoMeta,
    type AIConfig,
    type AIProviderId,
    type AITokenMode,
    type AIMemoryEntry,
    type ChatTurn,
    type PendingAccessRequest,
    type PendingAttachment,
    type PendingPermissionAction,
    type RemoteModelOption,
    DEFAULT_PARTIAL_PERMISSIONS,
    loadAIConfig,
    saveAIConfig,
    loadAIMemories,
    deleteAIMemoryEntry,
    checkDueAIMemoriesToday,
    fetchAvailableModels,
    runAIAssistantTurn,
    setCalendarAlwaysAllowed,
} from "@/lib/ai-assistant"
import { extractReadableTextFromFile } from "@/lib/office-doc-reader"

const QUICK_PROMPTS = [
    "Revisa mis hábitos y ordénalos por prioridad (alta, media, baja)",
    "Revisa mis notas recientes y dame un resumen",
    "¿Cómo va mi balance y el progreso de mis metas?",
]

// Fondo oscuro -> para Modo Claro (botón negro)
const AI_LIGHT_MODE_GIFS = [
    "/images/ai-gifs/Gemini_Generated_Gif_1jsy0v1jsy0v1jsy.gif",
    "/images/ai-gifs/Gemini_Generated_Gif_30xsu530xsu530xs.gif",
    "/images/ai-gifs/Gemini_Generated_Gif_f480lvf480lvf480.gif",
    "/images/ai-gifs/Gemini_Generated_Gif_ho09bmho09bmho09.gif",
    "/images/ai-gifs/Gemini_Generated_Gif_iiv6s6iiv6s6iiv6.gif",
    "/images/ai-gifs/Gemini_Generated_Gif_rxze6urxze6urxze.gif",
    "/images/ai-gifs/pencil-dark.gif",
    "/images/ai-gifs/search-dark.gif",
    "/images/ai-gifs/chat-question-dark.gif",
    "/images/ai-gifs/rocket-dark.gif",
    "/images/ai-gifs/shopping-dark.gif",
    "/images/ai-gifs/book-dark.gif",
    "/images/ai-gifs/music-dark.gif",
    "/images/ai-gifs/graduation-dark.gif",
    "/images/ai-gifs/clock-dark.gif",
    "/images/ai-gifs/calendar-dark.gif",
    "/images/ai-gifs/zoom-plus-dark.gif",
    "/images/ai-gifs/car-dark.gif",
    "/images/ai-gifs/mail-dark.gif",
    "/images/ai-gifs/balloon-dark.gif",
    "/images/ai-gifs/wave-dark.gif",
    "/images/ai-gifs/koi-dark.gif",
]

// Exclusivo y raro para Modo Claro
const RARE_LIGHT_MODE_GIF = "/images/ai-gifs/blackhole-rare.gif"

// Fondo claro -> para Modo Oscuro (botón blanco)
const AI_DARK_MODE_GIFS = [
    "/images/ai-gifs/Gemini_Generated_Gif_a49fuqa49fuqa49f.gif",
    "/images/ai-gifs/Gemini_Generated_Gif_a5f4hta5f4hta5f4.gif",
    "/images/ai-gifs/Gemini_Generated_Gif_lnmq43lnmq43lnmq.gif",
    "/images/ai-gifs/Gemini_Generated_Gif_s30phvs30phvs30p.gif",
    "/images/ai-gifs/Gemini_Generated_Gif_xz1ys6xz1ys6xz1y.gif",
    "/images/ai-gifs/Gemini_Generated_Gif_z87kobz87kobz87k.gif",
    "/images/ai-gifs/pencil-light.gif",
    "/images/ai-gifs/search-light.gif",
    "/images/ai-gifs/chat-question-light.gif",
    "/images/ai-gifs/rocket-light.gif",
    "/images/ai-gifs/shopping-light.gif",
    "/images/ai-gifs/book-light.gif",
    "/images/ai-gifs/music-light.gif",
    "/images/ai-gifs/graduation-light.gif",
    "/images/ai-gifs/clock-light.gif",
    "/images/ai-gifs/calendar-light.gif",
    "/images/ai-gifs/zoom-plus-light.gif",
    "/images/ai-gifs/car-light.gif",
    "/images/ai-gifs/mail-light.gif",
    "/images/ai-gifs/balloon-light.gif",
    "/images/ai-gifs/wave-light.gif",
    "/images/ai-gifs/koi-light.gif",
]

const GIF_DISPLAY_CONFIG: Record<string, { scale: number; fit: "cover" | "contain" }> = {
    // Gráfica: más pequeña y contenida para que no se salga del círculo
    "/images/ai-gifs/Gemini_Generated_Gif_1jsy0v1jsy0v1jsy.gif": { scale: 0.72, fit: "contain" },
    "/images/ai-gifs/Gemini_Generated_Gif_xz1ys6xz1ys6xz1y.gif": { scale: 0.72, fit: "contain" },
    // Lápiz: mucho más grande en modo claro y oscuro
    "/images/ai-gifs/pencil-dark.gif": { scale: 1.58, fit: "cover" },
    "/images/ai-gifs/pencil-light.gif": { scale: 1.58, fit: "cover" },
}

function renderFormattedText(text: string): React.ReactNode {
    const lines = (text || "").split("\n")
    return lines.map((line, lineIdx) => {
        // Parse **bold**, *italic*, `code` cleanly without leaving raw asterisks
        const tokens = line.split(/(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g)
        const renderedTokens = tokens.map((tok, i) => {
            if (tok.startsWith("**") && tok.endsWith("**") && tok.length > 4) {
                return <strong key={i} className="font-bold">{tok.slice(2, -2)}</strong>
            }
            if (tok.startsWith("*") && tok.endsWith("*") && tok.length > 2) {
                return <em key={i} className="italic">{tok.slice(1, -1)}</em>
            }
            if (tok.startsWith("`") && tok.endsWith("`") && tok.length > 2) {
                return <span key={i} className="px-1 py-0.5 rounded bg-black/5 dark:bg-white/10 font-sans text-[12px]">{tok.slice(1, -1)}</span>
            }
            // Strip any stray unmatched **
            return tok.replace(/\*\*/g, "")
        })
        return (
            <React.Fragment key={lineIdx}>
                {renderedTokens}
                {lineIdx < lines.length - 1 && <br />}
            </React.Fragment>
        )
    })
}

const AI_HISTORY_STORAGE_KEY = "mynotes_ai_chat_history_v1"

interface SavedAIConversation {
    id: string
    title: string
    updatedAt: number
    messages: ChatTurn[]
}

function loadSavedConversations(): SavedAIConversation[] {
    if (typeof window === "undefined") return []
    try {
        const raw = localStorage.getItem(AI_HISTORY_STORAGE_KEY)
        if (!raw) return []
        const parsed = JSON.parse(raw)
        return Array.isArray(parsed) ? parsed.filter((c) => c && c.id && Array.isArray(c.messages)) : []
    } catch {
        return []
    }
}

function persistSavedConversations(list: SavedAIConversation[]) {
    if (typeof window === "undefined") return
    try {
        const compact = list.slice(0, 40).map((c) => ({
            ...c,
            messages: c.messages.map((m) => ({
                ...m,
                attachments: m.attachments?.map((a) => ({ name: a.name, isImage: a.isImage })),
            })),
        }))
        localStorage.setItem(AI_HISTORY_STORAGE_KEY, JSON.stringify(compact))
    } catch {}
}

export function AiAssistantPanel() {
    const router = useRouter()
    const pathname = usePathname()
    const { resolvedTheme } = useTheme()
    const isDarkTheme = resolvedTheme === "dark"
    const activeGifList = isDarkTheme ? AI_DARK_MODE_GIFS : AI_LIGHT_MODE_GIFS
    const tourCompleted = useStore((s) => s.tourCompleted)
    const tourStep = useStore((s) => s.tourStep)
    const isHydrated = useStore((s) => s.isHydrated)
    const language = useStore((s) => s.language) || "es"

    const [isOpen, setIsOpen] = useState(false)
    const [showPromoBubble, setShowPromoBubble] = useState(false)
    const [showSettings, setShowSettings] = useState(false)
    const [showHistory, setShowHistory] = useState(false)
    const [savedConversations, setSavedConversations] = useState<SavedAIConversation[]>([])
    const [savedMemories, setSavedMemories] = useState<AIMemoryEntry[]>([])
    const [activeConversationId, setActiveConversationId] = useState<string>(() => `conv_${Date.now()}`)
    const [mounted, setMounted] = useState(false)
    const [config, setConfig] = useState<AIConfig>(() => loadAIConfig())
    const [showKey, setShowKey] = useState(false)
    const [messages, setMessages] = useState<ChatTurn[]>([])
    const [input, setInput] = useState("")
    const [attachments, setAttachments] = useState<PendingAttachment[]>([])
    const [isLoading, setIsLoading] = useState(false)
    const [aiStatus, setAiStatus] = useState<AIAssistantStatus>("thinking")
    const [remoteModels, setRemoteModels] = useState<RemoteModelOption[]>([])
    const [loadingModels, setLoadingModels] = useState(false)
    const [isShowcasing, setIsShowcasing] = useState(false)
    const [activeGifSrc, setActiveGifSrc] = useState<string | null>(null)
    const [unreadCount, setUnreadCount] = useState(0)
    const [isDictatingChat, setIsDictatingChat] = useState(false)
    const [pendingPermissions, setPendingPermissions] = useState<PendingPermissionAction[]>([])
    const [pendingAccessRequest, setPendingAccessRequest] = useState<PendingAccessRequest | null>(null)
    const [showPartialSetup, setShowPartialSetup] = useState(false)
    const [guidedDemoStep, setGuidedDemoStep] = useState<0 | 1 | 2 | 3>(0)
    const [showHabitReorderAskModal, setShowHabitReorderAskModal] = useState(false)
    const [habitReorderRevertTasks, setHabitReorderRevertTasks] = useState<any[] | null>(null)
    const lastBlockedQueryRef = useRef<{ text: string; attachments: PendingAttachment[] } | null>(null)
    const habitReorderAskTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
    const pendingPermissionMetaRef = useRef<AIChoreoMeta | null>(null)
    const isOpenRef = useRef(isOpen)
    isOpenRef.current = isOpen
    const gifCountRef = useRef(0)
    const shuffledQueueRef = useRef<string[]>([])
    const lastGifRef = useRef<string | null>(null)

    useEffect(() => {
        if (isOpen) {
            setUnreadCount(0)
        }
    }, [isOpen])

    useEffect(() => {
        if (!isHydrated || !tourCompleted || tourStep !== null || config.enabled === false) return
        if (isOpen) {
            if (showPromoBubble) {
                setShowPromoBubble(false)
                try { localStorage.setItem("mynotes_ai_promo_shown", "1") } catch {}
            }
            return
        }
        try {
            if (localStorage.getItem("mynotes_ai_promo_shown") === "1") return
        } catch {}

        const showTimer = setTimeout(() => {
            setShowPromoBubble(true)
            try { localStorage.setItem("mynotes_ai_promo_shown", "1") } catch {}
        }, 900)
        const hideTimer = setTimeout(() => {
            setShowPromoBubble(false)
        }, 9000)

        return () => {
            clearTimeout(showTimer)
            clearTimeout(hideTimer)
        }
    }, [isHydrated, tourCompleted, tourStep, config.enabled, isOpen])

    useEffect(() => {
        shuffledQueueRef.current = []
    }, [activeGifList])

    useEffect(() => {
        if (isOpen) {
            setActiveGifSrc(null)
            return
        }
        let cancelled = false
        let nextTimer: ReturnType<typeof setTimeout> | null = null
        let hideTimer: ReturnType<typeof setTimeout> | null = null

        const pickNextRandomGif = (): string => {
            if (shuffledQueueRef.current.length === 0) {
                const copy = [...activeGifList]
                for (let i = copy.length - 1; i > 0; i--) {
                    const j = Math.floor(Math.random() * (i + 1))
                    ;[copy[i], copy[j]] = [copy[j], copy[i]]
                }
                if (copy.length > 1 && copy[0] === lastGifRef.current) {
                    const swapIdx = 1 + Math.floor(Math.random() * (copy.length - 1))
                    ;[copy[0], copy[swapIdx]] = [copy[swapIdx], copy[0]]
                }
                shuffledQueueRef.current = copy
            }
            const picked = shuffledQueueRef.current.shift()!
            lastGifRef.current = picked
            return picked
        }

        const scheduleNext = () => {
            // Random spiral wait between 6.5s and 13.5s so appearances feel organic
            const waitMs = 6500 + Math.floor(Math.random() * 7000)
            nextTimer = setTimeout(() => {
                if (cancelled) return
                const showRareBlackHole = !isDarkTheme && gifCountRef.current >= 4 && Math.random() < 0.07
                const src = showRareBlackHole ? RARE_LIGHT_MODE_GIF : pickNextRandomGif()
                const displayMs = showRareBlackHole ? 4800 : 3800
                gifCountRef.current += 1
                setActiveGifSrc(src)

                hideTimer = setTimeout(() => {
                    if (cancelled) return
                    setActiveGifSrc(null)
                    scheduleNext()
                }, displayMs)
            }, waitMs)
        }

        scheduleNext()

        return () => {
            cancelled = true
            if (nextTimer) clearTimeout(nextTimer)
            if (hideTimer) clearTimeout(hideTimer)
        }
    }, [isOpen, isDarkTheme, activeGifList])

    const docInputRef = useRef<HTMLInputElement>(null)
    const imageInputRef = useRef<HTMLInputElement>(null)
    const scrollRef = useRef<HTMLDivElement>(null)
    const chatTextareaRef = useRef<HTMLTextAreaElement>(null)
    const [composerHeight, setComposerHeight] = useState(40)
    const [composerOverflow, setComposerOverflow] = useState(false)
    const [chatOpenCount, setChatOpenCount] = useState(0)
    const [showComposerIconGifs, setShowComposerIconGifs] = useState(false)

    useEffect(() => {
        if (!isOpen) {
            setShowComposerIconGifs(false)
            return
        }
        setChatOpenCount((c) => c + 1)
        setShowComposerIconGifs(true)
        const t = setTimeout(() => {
            setShowComposerIconGifs(false)
        }, 2900)
        return () => clearTimeout(t)
    }, [isOpen])

    useEffect(() => {
        const el = chatTextareaRef.current
        if (!el) return
        if (!input) {
            el.style.height = "40px"
            setComposerHeight(40)
            setComposerOverflow(false)
            return
        }
        el.style.height = "40px"
        const measured = el.scrollHeight
        const clamped = Math.max(40, Math.min(156, measured))
        el.style.height = `${clamped}px`
        setComposerHeight(clamped)
        setComposerOverflow(measured > 156)
    }, [input, isOpen])

    useEffect(() => {
        setMounted(true)
        setConfig(loadAIConfig())
        setSavedConversations(loadSavedConversations())
        setSavedMemories(loadAIMemories())
        checkDueAIMemoriesToday()
        const onCfgChange = () => setConfig(loadAIConfig())
        const onOpenPrivacyPreview = () => {
            const cur = loadAIConfig()
            const resetCfg: AIConfig = { ...cur, privacyAccepted: false, accessMode: undefined, safetyNoticeAccepted: false }
            saveAIConfig(resetCfg)
            setConfig(resetCfg)
            try { localStorage.removeItem("mynotes_ai_guided_demo_v1") } catch {}
            setGuidedDemoStep(0)
            setShowHabitReorderAskModal(false)
            setHabitReorderRevertTasks(null)
            setInput("")
            setShowPartialSetup(false)
            setShowSettings(false)
            setIsOpen(true)
        }
        window.addEventListener("mynotes:ai-config-changed", onCfgChange)
        window.addEventListener("openAiPrivacyOnboarding", onOpenPrivacyPreview)
        return () => {
            window.removeEventListener("mynotes:ai-config-changed", onCfgChange)
            window.removeEventListener("openAiPrivacyOnboarding", onOpenPrivacyPreview)
            if (habitReorderAskTimerRef.current) clearTimeout(habitReorderAskTimerRef.current)
        }
    }, [])

    useEffect(() => {
        if (scrollRef.current) {
            scrollRef.current.scrollTop = scrollRef.current.scrollHeight
        }
    }, [messages, isLoading, isOpen])

    const loadModelsForActiveProvider = async (cfg: AIConfig) => {
        setLoadingModels(true)
        try {
            const list = await fetchAvailableModels(cfg.provider, cfg.apiKey, cfg.customEndpoint)
            setRemoteModels(list)
        } finally {
            setLoadingModels(false)
        }
    }

    useEffect(() => {
        if (isOpen && showSettings) {
            loadModelsForActiveProvider(config)
        }
    }, [isOpen, showSettings, config.provider])

    const handleProviderChange = (provider: AIProviderId) => {
        const savedKey = config.apiKeys?.[provider] || ""
        const savedModel = config.models?.[provider] || AI_PROVIDER_PRESETS[provider].defaultModel
        const next: AIConfig = {
            ...config,
            provider,
            apiKey: savedKey,
            model: savedModel,
        }
        setConfig(next)
        saveAIConfig(next)
    }

    const handleApiKeyChange = (apiKey: string) => {
        const next: AIConfig = {
            ...config,
            apiKey,
            apiKeys: {
                ...(config.apiKeys || {}),
                [config.provider]: apiKey,
            },
        }
        setConfig(next)
        saveAIConfig(next)
    }

    const handleModelChange = (model: string) => {
        const next: AIConfig = {
            ...config,
            model,
            models: {
                ...(config.models || {}),
                [config.provider]: model,
            },
        }
        setConfig(next)
        saveAIConfig(next)
    }

    const handleEndpointChange = (customEndpoint: string) => {
        const next: AIConfig = { ...config, customEndpoint }
        setConfig(next)
        saveAIConfig(next)
    }

    const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const files = Array.from(e.target.files || [])
        if (files.length === 0) return

        const loaded: PendingAttachment[] = []
        for (const file of files.slice(0, 4)) {
            const isImage = file.type.startsWith("image/") || /\.(png|jpe?g|webp|gif|bmp|heic|svg)$/i.test(file.name)
            const isAudio = file.type.startsWith("audio/") || /\.(mp3|wav|m4a|ogg|aac|flac)$/i.test(file.name)
            const dataUrl = await new Promise<string>((resolve) => {
                const reader = new FileReader()
                reader.onload = () => resolve(String(reader.result || ""))
                reader.onerror = () => resolve("")
                reader.readAsDataURL(file)
            })
            const extractedText = !isImage && !isAudio ? await extractReadableTextFromFile(file) : ""
            if (dataUrl) {
                loaded.push({
                    name: file.name,
                    mimeType: file.type || "application/octet-stream",
                    dataUrl,
                    isImage,
                    ...(extractedText ? { extractedText } : {}),
                })
            }
        }
        setAttachments((prev) => [...prev, ...loaded].slice(0, 4))
        e.target.value = ""
    }

    const runShowcaseChoreography = (commits: Array<() => void>, meta: AIChoreoMeta) => {
        if (commits.length === 0) return
        const hasNoteChoreo = (meta?.createdNoteIds?.length || 0) > 0
        const hasTaskChoreo = (meta?.movedTaskIds?.length || 0) > 0 || (meta?.typewriteTaskIds?.length || 0) > 0
        const hasCalChoreo = (meta?.affectedEventIds?.length || 0) > 0 || Boolean(meta?.eventFocusDate)
        const hasGoalChoreo = (meta?.affectedGoalIds?.length || 0) > 0
        const hasBalanceChoreo = (meta?.affectedTransactionIds?.length || 0) > 0

        const targetRoute = hasNoteChoreo
            ? "/notes"
            : hasTaskChoreo
            ? "/tasks"
            : hasCalChoreo
            ? "/calendar"
            : hasGoalChoreo
            ? "/goals"
            : hasBalanceChoreo
            ? "/balance"
            : null

        const needsNav = Boolean(targetRoute && pathname !== targetRoute)

        setIsShowcasing(true)
        if (needsNav && targetRoute) {
            ;(window as any).__mynotesPendingChoreo = { meta, ts: Date.now() }
            router.push(targetRoute)
        }

        const commitDelay = needsNav ? 600 : 380
        const seqCount = Math.max(meta?.movedTaskIds?.length || 0, meta?.affectedEventIds?.length || 0)
        const extraSeqMs = seqCount > 1 ? Math.min(seqCount, 12) * 420 + 600 : 0
        const returnDelay = Math.max(needsNav ? 3050 : 2550, commitDelay + extraSeqMs + 900)

        setTimeout(() => {
            const beforeSnapshot = captureChoreoSnapshot()
            commits.forEach((commitFn) => commitFn())
            ;(window as any).__mynotesPendingChoreo = { meta, ts: Date.now() }
            window.dispatchEvent(new CustomEvent("mynotes:ai-choreography", { detail: meta }))
            playChoreographyFLIP(beforeSnapshot, meta)
        }, commitDelay)
        setTimeout(() => {
            setIsShowcasing(false)
        }, returnDelay)
    }

    const handleSend = async (overrideText?: string) => {
        const text = (overrideText ?? input).trim()
        if ((!text && attachments.length === 0) || isLoading) return

        if (!config.apiKey.trim()) {
            setShowSettings(true)
            setMessages((prev) => [
                ...prev,
                {
                    id: `e_${Date.now()}`,
                    role: "assistant",
                    content: lt(
                        language,
                        `Falta configurar tu API Key de ${AI_PROVIDER_PRESETS[config.provider].name} en este navegador. Pégala arriba en Configuración y vuelve a enviar tu mensaje.`,
                        `Your ${AI_PROVIDER_PRESETS[config.provider].name} API Key is not configured in this browser yet. Paste it in Settings above and try again.`
                    ),
                    error: true,
                },
            ])
            return
        }

        const userTurn: ChatTurn = {
            id: `u_${Date.now()}`,
            role: "user",
            content: text || "Revisa estos archivos adjuntos.",
            attachments: attachments.map((a) => ({
                name: a.name,
                isImage: a.isImage,
                previewUrl: a.isImage ? a.dataUrl : undefined,
            })),
        }

        const currentAttachments = [...attachments]
        const prevHistory = [...messages]

        setMessages((prev) => [...prev, userTurn])
        if (!overrideText) setInput("")
        setAttachments([])
        setAiStatus("thinking")
        setIsLoading(true)

        try {
            const result = await runAIAssistantTurn({
                config,
                history: prevHistory,
                userText: userTurn.content,
                attachments: currentAttachments,
                onStatusChange: (status) => setAiStatus(status),
            })

            if (result.pendingAccessRequest) {
                lastBlockedQueryRef.current = { text, attachments: currentAttachments }
                setPendingAccessRequest(result.pendingAccessRequest)
                return
            }
            setSavedMemories(loadAIMemories())

            setMessages((prev) => [
                ...prev,
                {
                    id: `a_${Date.now()}`,
                    role: "assistant",
                    content: result.reply,
                    actions: result.actions,
                },
            ])
            if (!isOpenRef.current) {
                setUnreadCount((c) => c + 1)
            }

            if (result.pendingPermissions && result.pendingPermissions.length > 0) {
                pendingPermissionMetaRef.current = result.choreoMeta
                setPendingPermissions(result.pendingPermissions)
            }

            if (result.pendingCommits.length > 0) {
                runShowcaseChoreography(result.pendingCommits, result.choreoMeta)
            }

            if (guidedDemoStep === 1 && (result.choreoMeta?.createdNoteIds?.length || 0) > 0) {
                const canUseGoals = config.accessMode === "full" || (config.accessMode === "partial" && Boolean((config.partialPermissions || DEFAULT_PARTIAL_PERMISSIONS).goals))
                if (canUseGoals) {
                    setGuidedDemoStep(2)
                    setInput("Crea una meta constructiva para mejorar mi salud en 30 días")
                } else {
                    const hasTasks = (useStore.getState().tasks || []).length > 0
                    const canUseTasks = config.accessMode === "full" || (config.accessMode === "partial" && Boolean((config.partialPermissions || DEFAULT_PARTIAL_PERMISSIONS).tasks))
                    if (hasTasks && canUseTasks) {
                        setGuidedDemoStep(3)
                        if (habitReorderAskTimerRef.current) clearTimeout(habitReorderAskTimerRef.current)
                        habitReorderAskTimerRef.current = setTimeout(() => {
                            setShowHabitReorderAskModal(true)
                        }, 13000)
                    } else {
                        setGuidedDemoStep(0)
                        try { localStorage.setItem("mynotes_ai_guided_demo_v1", "done") } catch {}
                    }
                }
            } else if (guidedDemoStep === 2) {
                const hasTasks = (useStore.getState().tasks || []).length > 0
                const canUseTasks = config.accessMode === "full" || (config.accessMode === "partial" && Boolean((config.partialPermissions || DEFAULT_PARTIAL_PERMISSIONS).tasks))
                if (hasTasks && canUseTasks) {
                    setGuidedDemoStep(3)
                    if (habitReorderAskTimerRef.current) clearTimeout(habitReorderAskTimerRef.current)
                    habitReorderAskTimerRef.current = setTimeout(() => {
                        setShowHabitReorderAskModal(true)
                    }, 13000)
                } else {
                    setGuidedDemoStep(0)
                    try { localStorage.setItem("mynotes_ai_guided_demo_v1", "done") } catch {}
                }
            } else if (guidedDemoStep === 3) {
                setGuidedDemoStep(0)
                try { localStorage.setItem("mynotes_ai_guided_demo_v1", "done") } catch {}
            }
        } catch (err: any) {
            setMessages((prev) => [
                ...prev,
                {
                    id: `e_${Date.now()}`,
                    role: "assistant",
                    content: err?.message || "No pude conectar con el proveedor de IA.",
                    error: true,
                },
            ])
        } finally {
            setIsLoading(false)
        }
    }

    const activePreset = AI_PROVIDER_PRESETS[config.provider]
    useEffect(() => {
        if (!mounted || messages.length === 0) return
        const firstUser = messages.find((m) => m.role === "user")?.content?.trim()
        const title = firstUser
            ? (firstUser.length > 52 ? `${firstUser.slice(0, 52)}…` : firstUser)
            : "Conversación"
        setSavedConversations((prev) => {
            const existingIdx = prev.findIndex((c) => c.id === activeConversationId)
            const entry: SavedAIConversation = {
                id: activeConversationId,
                title,
                updatedAt: Date.now(),
                messages,
            }
            const next = existingIdx >= 0
                ? [entry, ...prev.filter((c) => c.id !== activeConversationId)]
                : [entry, ...prev]
            const sliced = next.slice(0, 40)
            persistSavedConversations(sliced)
            return sliced
        })
    }, [messages, activeConversationId, mounted])

    const isMobileExpanded = showSettings || showHistory || messages.length > 0

    if (!mounted || config.enabled === false) {
        return null
    }

    return (
        <>
            {/* Floating AI Trigger Button */}
            <div className="fixed bottom-[calc(86px+var(--app-inset-bottom,0px))] right-4 md:bottom-6 md:right-6 z-[115] flex items-center gap-3">
                <AnimatePresence>
                    {showPromoBubble && !isOpen && (
                        <motion.button
                            type="button"
                            initial={{ opacity: 0, x: 12, scale: 0.94 }}
                            animate={{ opacity: 1, x: 0, scale: 1 }}
                            exit={{ opacity: 0, x: 8, scale: 0.94 }}
                            transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
                            onClick={() => {
                                setShowPromoBubble(false)
                                setIsOpen(true)
                            }}
                            className="relative flex items-center bg-black dark:bg-white text-white dark:text-black px-5 py-2.5 rounded-xl shadow-xl text-xs sm:text-sm font-medium whitespace-nowrap cursor-pointer"
                        >
                            <span>{lt(language, "Prueba la IA de MyNotes!", "Try MyNotes AI!")}</span>
                            <span
                                aria-hidden="true"
                                className="absolute -right-2 top-1/2 -translate-y-1/2 w-0 h-0 border-y-[6px] border-y-transparent border-l-[9px] border-l-black dark:border-l-white"
                            />
                        </motion.button>
                    )}
                </AnimatePresence>
                <div className="relative">
                    <button
                        type="button"
                        onClick={() => {
                            setShowPromoBubble(false)
                            setUnreadCount(0)
                            setIsOpen((v) => !v)
                        }}
                        className="relative w-12 h-12 rounded-full bg-black dark:bg-white shadow-lg border border-black/15 dark:border-white/20 overflow-hidden flex items-center justify-center hover:scale-105 active:scale-95 transition-transform cursor-pointer p-0"
                        title="Asistente IA de MyNotes"
                        aria-label="Abrir Asistente IA"
                    >
                        <AnimatePresence mode="wait">
                            {!isOpen && activeGifSrc !== null ? (() => {
                                const gifCfg = GIF_DISPLAY_CONFIG[activeGifSrc] || { scale: 1, fit: "cover" as const }
                                return (
                                    <motion.img
                                        key={`gif-${isDarkTheme ? "dark" : "light"}-${activeGifSrc}`}
                                        src={activeGifSrc}
                                        alt="MyNotes IA"
                                        initial={{ opacity: 0, scale: gifCfg.scale * 0.88 }}
                                        animate={{ opacity: 1, scale: gifCfg.scale }}
                                        exit={{ opacity: 0, scale: gifCfg.scale * 0.88 }}
                                        transition={{ duration: 0.25 }}
                                        className={`w-full h-full ${gifCfg.fit === "contain" ? "object-contain" : "object-cover"}`}
                                    />
                                )
                            })() : (
                                <motion.img
                                    key="spiral-avatar"
                                    src="/images/ai-avatar.jpg"
                                    alt="MyNotes IA"
                                    initial={{ opacity: 0, scale: 0.85 }}
                                    animate={{ opacity: 1, scale: 0.86 }}
                                    exit={{ opacity: 0, scale: 0.85 }}
                                    transition={{ duration: 0.25 }}
                                    className="w-full h-full object-cover dark:invert"
                                />
                            )}
                        </AnimatePresence>
                    </button>
                    {!isOpen && unreadCount > 0 && (
                        <span className="absolute -top-1 -left-1 min-w-[20px] h-5 px-1 rounded-full bg-black dark:bg-white text-white dark:text-black border-2 border-white dark:border-zinc-950 text-[11px] font-bold flex items-center justify-center shadow-md pointer-events-none z-10">
                            {unreadCount}
                        </span>
                    )}
                </div>
            </div>

            {isOpen && (
                <div
                    className={`fixed inset-0 z-[125] flex items-end md:items-stretch justify-center md:justify-end p-0 transition-all duration-500 ease-out bg-transparent ${
                        isShowcasing ? "pointer-events-none" : ""
                    }`}
                    onClick={() => !isShowcasing && setIsOpen(false)}
                >
                    {isShowcasing && (
                        <div className="fixed bottom-[calc(86px+var(--app-inset-bottom,0px))] right-4 md:bottom-6 md:right-6 z-[130] px-3.5 py-2 rounded-full bg-zinc-900/90 dark:bg-white/95 text-white dark:text-zinc-900 text-xs font-semibold shadow-xl flex items-center gap-2 animate-pulse">
                            <span className="w-4 h-4 rounded-full bg-black dark:bg-white p-0 flex items-center justify-center overflow-hidden">
                                <img src="/images/ai-avatar.jpg" alt="" className="w-full h-full object-cover dark:invert" />
                            </span>
                            Aplicando cambios...
                        </div>
                    )}
                    <div
                        className={`w-full md:w-[420px] ${isMobileExpanded ? "h-[86dvh]" : "h-[65dvh]"} md:h-dvh max-h-[100dvh] bg-white dark:bg-[#141416] text-zinc-900 dark:text-zinc-100 rounded-t-[28px] md:rounded-none md:rounded-l-[24px] shadow-2xl border border-zinc-200 dark:border-zinc-800 md:border-r-0 flex flex-col overflow-hidden transition-all duration-350 ease-out ${
                            isShowcasing
                                ? "opacity-0 translate-y-full md:translate-y-0 md:translate-x-full pointer-events-none"
                                : "opacity-100 translate-y-0 md:translate-x-0"
                        }`}
                        onClick={(e) => e.stopPropagation()}
                    >
                        {/* Header */}
                        <div className="shrink-0 px-4 py-3.5 flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2.5 min-w-0">
                                <div className="w-8 h-8 rounded-full bg-black dark:bg-white overflow-hidden border border-black/15 dark:border-white/20 flex items-center justify-center shrink-0 p-0">
                                    <img src="/images/ai-avatar.jpg" alt="MyNotes IA" className="w-full h-full object-cover dark:invert" />
                                </div>
                                <div className="min-w-0">
                                    <div className="text-sm font-bold leading-tight flex items-center gap-1.5">
                                        <span>MyNotes IA</span>
                                        {config.privacyAccepted && config.accessMode && (
                                            <button
                                                type="button"
                                                onClick={() => setShowSettings((v) => !v)}
                                                className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors cursor-pointer"
                                                title="Cambiar nivel de acceso de la IA"
                                            >
                                                {config.accessMode === "full"
                                                    ? "Completo"
                                                    : config.accessMode === "partial"
                                                    ? "Parcial"
                                                    : "Solo chat"}
                                            </button>
                                        )}
                                    </div>
                                    <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                                        {activePreset.name} · {config.model || "sin modelo"}
                                    </div>
                                </div>
                            </div>

                            <div className="flex items-center gap-1">
                                <button
                                    type="button"
                                    onClick={() => {
                                        setShowHistory((v) => !v)
                                        setShowSettings(false)
                                    }}
                                    className={`p-2 rounded-full transition-colors cursor-pointer ${showHistory ? "bg-zinc-200 dark:bg-zinc-800" : "hover:bg-zinc-100 dark:hover:bg-zinc-800"}`}
                                    title={lt(language, "Historial de conversaciones", "Conversation history")}
                                    aria-label={lt(language, "Historial de conversaciones", "Conversation history")}
                                >
                                    <Clock className="w-4 h-4" />
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setShowSettings((v) => !v)
                                        setShowHistory(false)
                                    }}
                                    className={`p-2 rounded-full transition-colors cursor-pointer ${showSettings ? "bg-zinc-200 dark:bg-zinc-800" : "hover:bg-zinc-100 dark:hover:bg-zinc-800"}`}
                                    title="Configurar proveedor de IA"
                                >
                                    <Settings2 className="w-4 h-4" />
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setMessages([])
                                        setActiveConversationId(`conv_${Date.now()}`)
                                        setShowHistory(false)
                                    }}
                                    className="p-2 rounded-full hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                                    title="Nueva conversación"
                                >
                                    <Plus className="w-4 h-4" />
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setIsOpen(false)}
                                    className="p-2 rounded-full hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                                    title="Cerrar"
                                >
                                    <X className="w-4 h-4" />
                                </button>
                            </div>
                        </div>

                        {/* Settings Panel */}
                        {showSettings && (
                            <div className="p-4 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 space-y-3 text-xs">
                                <div>
                                    <div className="font-semibold mb-1.5 text-zinc-700 dark:text-zinc-300">Proveedor de IA</div>
                                    <div className="flex flex-wrap gap-1.5">
                                        {(Object.keys(AI_PROVIDER_PRESETS) as AIProviderId[]).map((pid) => (
                                            <button
                                                key={pid}
                                                type="button"
                                                onClick={() => handleProviderChange(pid)}
                                                className={`px-2.5 py-1.5 rounded-full font-medium border transition-colors cursor-pointer ${
                                                    config.provider === pid
                                                        ? "bg-zinc-900 text-white border-zinc-900 dark:bg-white dark:text-zinc-900 dark:border-white"
                                                        : "bg-white dark:bg-zinc-800 border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-700"
                                                }`}
                                            >
                                                {AI_PROVIDER_PRESETS[pid].name}
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                {config.provider === "custom" && (
                                    <div>
                                        <label className="block font-semibold mb-1 text-zinc-700 dark:text-zinc-300">URL del Endpoint (Chat Completions)</label>
                                        <input
                                            type="url"
                                            value={config.customEndpoint}
                                            onChange={(e) => handleEndpointChange(e.target.value)}
                                            placeholder="https://tu-endpoint.com/v1/chat/completions"
                                            className="w-full px-3 py-2 rounded-xl bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 outline-none"
                                        />
                                    </div>
                                )}

                                <div>
                                    <label className="block font-semibold mb-1 text-zinc-700 dark:text-zinc-300">API Key ({activePreset.name})</label>
                                    <div className="relative">
                                        <input
                                            type={showKey ? "text" : "password"}
                                            value={config.apiKey}
                                            onChange={(e) => handleApiKeyChange(e.target.value)}
                                            placeholder={activePreset.placeholderKey}
                                            className="w-full pl-3 pr-8 py-2 rounded-xl bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 outline-none"
                                        />
                                        <button
                                            type="button"
                                            onClick={() => setShowKey((v) => !v)}
                                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600 cursor-pointer"
                                        >
                                            {showKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                                        </button>
                                    </div>
                                </div>

                                <div className="space-y-1.5">
                                    <div className="flex items-center justify-between">
                                        <label className="font-semibold text-zinc-700 dark:text-zinc-300">Modelo</label>
                                        <button
                                            type="button"
                                            onClick={() => loadModelsForActiveProvider(config)}
                                            className="inline-flex items-center gap-1 text-[11px] text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 cursor-pointer"
                                            title="Recargar modelos disponibles"
                                        >
                                            <RefreshCw className={`w-3 h-3 ${loadingModels ? "animate-spin" : ""}`} />
                                            {loadingModels ? "Cargando..." : "Ver modelos activos"}
                                        </button>
                                    </div>

                                    {remoteModels.length > 0 && (
                                        <select
                                            value={remoteModels.some((m) => m.id === config.model) ? config.model : ""}
                                            onChange={(e) => {
                                                if (e.target.value) handleModelChange(e.target.value)
                                            }}
                                            className="w-full px-3 py-2 rounded-xl bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 outline-none"
                                        >
                                            <option value="">Elegir de la lista de modelos disponibles...</option>
                                            {remoteModels.map((m) => (
                                                <option key={m.id} value={m.id}>
                                                    {m.label}
                                                </option>
                                            ))}
                                        </select>
                                    )}

                                    <input
                                        type="text"
                                        value={config.model}
                                        onChange={(e) => handleModelChange(e.target.value)}
                                        placeholder={activePreset.defaultModel || "nombre-del-modelo"}
                                        className="w-full px-3 py-2 rounded-xl bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 outline-none"
                                    />
                                </div>

                                <div className="pt-1 border-t border-zinc-200 dark:border-zinc-800 space-y-2">
                                    <div className="font-semibold text-zinc-700 dark:text-zinc-300">Nivel de acceso a tus datos</div>
                                    <div className="grid grid-cols-3 gap-1.5">
                                        {([
                                            { id: "full", label: "Completo" },
                                            { id: "partial", label: "Parcial" },
                                            { id: "none", label: "Anular" },
                                        ] as const).map((opt) => (
                                            <button
                                                key={opt.id}
                                                type="button"
                                                onClick={() => {
                                                    const next: AIConfig = { ...config, privacyAccepted: true, accessMode: opt.id }
                                                    setConfig(next)
                                                    saveAIConfig(next)
                                                }}
                                                className={`py-1.5 rounded-xl font-semibold border transition-colors cursor-pointer ${
                                                    (config.accessMode || "full") === opt.id
                                                        ? "bg-zinc-900 text-white border-zinc-900 dark:bg-white dark:text-zinc-900 dark:border-white"
                                                        : "bg-white dark:bg-zinc-800 border-zinc-200 dark:border-zinc-700"
                                                }`}
                                            >
                                                {opt.label}
                                            </button>
                                        ))}
                                    </div>
                                    {config.accessMode === "partial" && (
                                        <div className="flex flex-wrap gap-1.5 pt-1">
                                            {([
                                                { key: "tasks", label: "Hábitos" },
                                                { key: "notes", label: "Notas" },
                                                { key: "balance", label: "Balance" },
                                                { key: "goals", label: "Metas" },
                                                { key: "calendar", label: "Calendario" },
                                            ] as Array<{ key: AIScopeKey; label: string }>).map((sc) => {
                                                const active = Boolean((config.partialPermissions || DEFAULT_PARTIAL_PERMISSIONS)[sc.key])
                                                return (
                                                    <button
                                                        key={sc.key}
                                                        type="button"
                                                        onClick={() => {
                                                            const cur = config.partialPermissions || DEFAULT_PARTIAL_PERMISSIONS
                                                            const next: AIConfig = {
                                                                ...config,
                                                                partialPermissions: { ...cur, [sc.key]: !active },
                                                            }
                                                            setConfig(next)
                                                            saveAIConfig(next)
                                                        }}
                                                        className={`px-2.5 py-1 rounded-full text-[11px] font-medium border cursor-pointer transition-colors ${
                                                            active
                                                                ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
                                                                : "bg-zinc-100 dark:bg-zinc-800 text-zinc-500 border-zinc-200 dark:border-zinc-700"
                                                        }`}
                                                    >
                                                        {active ? "✓ " : ""}{sc.label}
                                                    </button>
                                                )
                                            })}
                                        </div>
                                    )}
                                </div>

                                <div className="space-y-1.5 pt-1">
                                    <div className="font-semibold text-zinc-700 dark:text-zinc-300">Modo de tokens</div>
                                    <div className="grid grid-cols-3 gap-1.5">
                                        {([
                                            { id: "eco", label: "Ahorro" },
                                            { id: "auto", label: "Auto" },
                                            { id: "extended", label: "Extendido" },
                                        ] as Array<{ id: AITokenMode; label: string }>).map((opt) => (
                                            <button
                                                key={opt.id}
                                                type="button"
                                                onClick={() => {
                                                    const next: AIConfig = { ...config, tokenMode: opt.id }
                                                    setConfig(next)
                                                    saveAIConfig(next)
                                                }}
                                                className={`py-1.5 rounded-xl font-semibold border transition-colors cursor-pointer ${
                                                    (config.tokenMode || "auto") === opt.id
                                                        ? "bg-zinc-900 text-white border-zinc-900 dark:bg-white dark:text-zinc-900 dark:border-white"
                                                        : "bg-white dark:bg-zinc-800 border-zinc-200 dark:border-zinc-700"
                                                }`}
                                            >
                                                {opt.label}
                                            </button>
                                        ))}
                                    </div>
                                    <p className="text-[10px] text-zinc-500">
                                        {(config.tokenMode || "auto") === "eco"
                                            ? "Historial corto y respuestas breves para gastar el mínimo."
                                            : (config.tokenMode || "auto") === "extended"
                                                ? "Mayor contexto y respuestas detalladas (ideal con API key propia)."
                                                : "Se adapta automáticamente según la complejidad de tu mensaje."}
                                    </p>
                                </div>

                                <div className="space-y-1.5 pt-1">
                                    <div className="flex items-center justify-between">
                                        <span className="font-semibold text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                                            <Database className="w-3.5 h-3.5" />
                                            Memoria ({savedMemories.length})
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() => setSavedMemories(loadAIMemories())}
                                            className="text-[10px] text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 cursor-pointer"
                                        >
                                            Actualizar
                                        </button>
                                    </div>
                                    {savedMemories.length === 0 ? (
                                        <p className="text-[10px] text-zinc-500 italic">
                                            Aún no hay recuerdos guardados. Puedes decirle por ejemplo: «Recuerda que el viernes tengo cita».
                                        </p>
                                    ) : (
                                        <div className="max-h-32 overflow-y-auto space-y-1 pr-1">
                                            {savedMemories.map((m) => (
                                                <div
                                                    key={m.id}
                                                    className="flex items-start justify-between gap-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800/70 px-2.5 py-1.5"
                                                >
                                                    <div className="min-w-0 flex-1">
                                                        <p className="text-[11px] leading-snug text-zinc-800 dark:text-zinc-100 break-words">
                                                            {m.text}
                                                        </p>
                                                        {(m.triggerDate || m.noteTitle) && (
                                                            <div className="flex flex-wrap gap-1.5 mt-0.5 text-[9.5px] text-zinc-500">
                                                                {m.triggerDate && <span>📅 {m.triggerDate}</span>}
                                                                {m.noteTitle && <span>📝 {m.noteTitle}</span>}
                                                            </div>
                                                        )}
                                                    </div>
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            deleteAIMemoryEntry(m.id)
                                                            setSavedMemories(loadAIMemories())
                                                        }}
                                                        className="p-1 text-zinc-400 hover:text-red-500 cursor-pointer shrink-0"
                                                        title="Eliminar recuerdo"
                                                    >
                                                        <Trash2 className="w-3 h-3" />
                                                    </button>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>

                                <div className="flex items-center justify-between pt-1">
                                    <span className="text-[11px] text-zinc-500">Cada proveedor guarda su propia API Key localmente.</span>
                                    <button
                                        type="button"
                                        onClick={() => setShowSettings(false)}
                                        className="px-3.5 py-1.5 rounded-full bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 font-semibold cursor-pointer"
                                    >
                                        Listo
                                    </button>
                                </div>
                            </div>
                        )}

                        {/* Privacy Onboarding Gate (Step 1: Data Notice, Step 2: Access Mode) */}
                        {!config.privacyAccepted ? (
                            <div className="flex-1 min-h-0 overflow-y-auto p-6 flex flex-col items-center justify-center text-center">
                                <svg
                                    viewBox="0 0 24 24"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="1.25"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    className="w-14 h-14 text-zinc-900 dark:text-white mb-2 shrink-0"
                                    aria-hidden="true"
                                >
                                    <ellipse cx="12" cy="5.5" rx="8.5" ry="3.2" />
                                    <path d="M3.5 5.5v13c0 1.77 3.8 3.2 8.5 3.2s8.5-1.43 8.5-3.2v-13" />
                                    <path d="M3.5 9.8c0 1.77 3.8 3.2 8.5 3.2s8.5-1.43 8.5-3.2" />
                                    <path d="M3.5 14.2c0 1.77 3.8 3.2 8.5 3.2s8.5-1.43 8.5-3.2" />
                                </svg>
                                <h3
                                    className="font-dancing text-[28px] leading-tight text-zinc-900 dark:text-white mb-3 select-none"
                                    style={{ fontFamily: "var(--font-dancing-script), 'Dancing Script', cursive" }}
                                >
                                    Atención con tus datos personales
                                </h3>
                                <p className="text-xs sm:text-[13px] text-zinc-700 dark:text-zinc-300 leading-relaxed max-w-xs mb-6">
                                    La inteligencia artificial de MyNotes está potenciada por proveedores externos de IA. Ten en cuenta que la información necesaria sale momentáneamente de la App mientras la IA te ayuda; pensamos que es importante recordarte eso. Si eres menor de edad, necesitas autorización de tus padres o de plano no usarla.
                                </p>
                                <div className="w-full max-w-[210px] space-y-2.5">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const next: AIConfig = { ...config, privacyAccepted: true }
                                            setConfig(next)
                                            saveAIConfig(next)
                                        }}
                                        className="w-full h-11 rounded-xl bg-black dark:bg-white text-white dark:text-black text-sm font-bold hover:opacity-90 active:scale-[0.98] transition-all cursor-pointer"
                                    >
                                        Usar
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setIsOpen(false)}
                                        className="w-full h-10 rounded-xl bg-zinc-200 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200 text-sm font-medium hover:bg-zinc-300/80 dark:hover:bg-zinc-700 active:scale-[0.98] transition-all cursor-pointer"
                                    >
                                        No usar
                                    </button>
                                </div>
                            </div>
                        ) : !config.accessMode ? (
                            <div className="flex-1 min-h-0 overflow-y-auto p-6 flex flex-col items-center justify-center text-center">
                                <div
                                    className="font-dancing text-[52px] font-bold leading-none text-zinc-900 dark:text-white mb-3 select-none"
                                    style={{ fontFamily: "var(--font-dancing-script), 'Dancing Script', cursive" }}
                                >
                                    n
                                </div>
                                <div className="w-full max-w-xs border-t border-zinc-200 dark:border-zinc-800 mb-4" />
                                <p className="text-xs sm:text-[13px] text-zinc-700 dark:text-zinc-300 leading-relaxed max-w-xs mb-6">
                                    La IA necesita trabajar con tus datos para realizar ciertas funciones que son importantes para ella; sin su permiso no podrás sacarle su máximo potencial, pero si eres cauteloso puedes darle acceso parcial o nulo.
                                </p>

                                {!showPartialSetup ? (
                                    <div className="w-full max-w-[230px] space-y-2.5">
                                        <button
                                            type="button"
                                            onClick={() => {
                                                const next: AIConfig = { ...config, accessMode: "full" }
                                                setConfig(next)
                                                saveAIConfig(next)
                                            }}
                                            className="w-full h-10 rounded-xl bg-black dark:bg-white text-white dark:text-black text-sm font-bold hover:opacity-90 active:scale-[0.98] transition-all cursor-pointer"
                                        >
                                            Acceso Completo
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setShowPartialSetup(true)}
                                            className="w-full h-10 rounded-xl bg-[#767676] dark:bg-zinc-700 text-white text-sm font-bold hover:opacity-90 active:scale-[0.98] transition-all cursor-pointer"
                                        >
                                            Acceso Parcial
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                const next: AIConfig = { ...config, accessMode: "none" }
                                                setConfig(next)
                                                saveAIConfig(next)
                                            }}
                                            className="w-full h-10 rounded-xl bg-[#767676] dark:bg-zinc-800 text-white dark:text-zinc-200 text-sm font-bold hover:opacity-90 active:scale-[0.98] transition-all cursor-pointer"
                                        >
                                            Anular acceso
                                        </button>
                                    </div>
                                ) : (
                                    <div className="w-full max-w-xs space-y-1.5 text-left">
                                        <p className="text-xs font-bold text-center text-zinc-700 dark:text-zinc-300 mb-2">
                                            Selecciona a qué apartados tiene acceso directo:
                                        </p>
                                        {([
                                            { key: "tasks", label: "Hábitos y Tareas", icon: <CheckCircle2 className="w-4 h-4 text-zinc-600 dark:text-zinc-300 shrink-0" strokeWidth={1.8} /> },
                                            { key: "notes", label: "Notas y Archivos", icon: <FileText className="w-4 h-4 text-zinc-600 dark:text-zinc-300 shrink-0" strokeWidth={1.8} /> },
                                            { key: "balance", label: "Balance y Gastos", icon: <Wallet className="w-4 h-4 text-zinc-600 dark:text-zinc-300 shrink-0" strokeWidth={1.8} /> },
                                            { key: "goals", label: "Metas", icon: <Target className="w-4 h-4 text-zinc-600 dark:text-zinc-300 shrink-0" strokeWidth={1.8} /> },
                                            { key: "calendar", label: "Calendario y Recordatorios", icon: <CalendarDays className="w-4 h-4 text-zinc-600 dark:text-zinc-300 shrink-0" strokeWidth={1.8} /> },
                                        ] as Array<{ key: AIScopeKey; label: string; icon: React.ReactNode }>).map((sc) => {
                                            const cur = config.partialPermissions || DEFAULT_PARTIAL_PERMISSIONS
                                            const checked = Boolean(cur[sc.key])
                                            return (
                                                <label key={sc.key} className="flex items-center justify-between px-2 py-2 rounded-lg hover:bg-black/[0.03] dark:hover:bg-white/[0.04] text-sm font-medium text-zinc-800 dark:text-zinc-200 cursor-pointer transition-colors">
                                                    <span className="flex items-center gap-2.5 min-w-0">
                                                        {sc.icon}
                                                        <span className="truncate">{sc.label}</span>
                                                    </span>
                                                    <input
                                                        type="checkbox"
                                                        checked={checked}
                                                        onChange={() => {
                                                            const next: AIConfig = {
                                                                ...config,
                                                                partialPermissions: { ...cur, [sc.key]: !checked },
                                                            }
                                                            setConfig(next)
                                                            saveAIConfig(next)
                                                        }}
                                                        className="w-4 h-4 accent-black dark:accent-white cursor-pointer"
                                                    />
                                                </label>
                                            )
                                        })}
                                        <div className="flex gap-2 pt-3">
                                            <button
                                                type="button"
                                                onClick={() => setShowPartialSetup(false)}
                                                className="flex-1 h-10 rounded-xl bg-zinc-200 dark:bg-zinc-800 text-xs font-bold cursor-pointer"
                                            >
                                                Atrás
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    const next: AIConfig = { ...config, accessMode: "partial" }
                                                    setConfig(next)
                                                    saveAIConfig(next)
                                                    setShowPartialSetup(false)
                                                }}
                                                className="flex-1 h-10 rounded-xl bg-black dark:bg-white text-white dark:text-black text-xs font-bold cursor-pointer"
                                            >
                                                Confirmar Parcial
                                            </button>
                                        </div>
                                    </div>
                                )}
                            </div>
                        ) : !config.safetyNoticeAccepted ? (
                            <div className="flex-1 min-h-0 overflow-y-auto p-6 flex flex-col items-center justify-center text-center">
                                <svg
                                    viewBox="0 0 24 24"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="1.9"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    className="w-14 h-14 text-zinc-900 dark:text-white mb-2.5 shrink-0"
                                    aria-hidden="true"
                                >
                                    <path d="M12 2.5 4.5 5.6v5.8c0 4.9 3.2 9.4 7.5 10.6 4.3-1.2 7.5-5.7 7.5-10.6V5.6L12 2.5Z" />
                                    <path d="m8.8 12.2 2.2 2.2 4.3-4.4" />
                                </svg>
                                <div className="w-full max-w-xs border-t border-zinc-200 dark:border-zinc-800 mb-3" />
                                <h3
                                    className="font-dancing text-[26px] leading-tight text-zinc-900 dark:text-white mb-3 select-none"
                                    style={{ fontFamily: "var(--font-dancing-script), 'Dancing Script', cursive" }}
                                >
                                    Seguridad con la información proporcionada
                                </h3>
                                <p className="text-xs sm:text-[13px] text-zinc-700 dark:text-zinc-300 leading-relaxed max-w-xs mb-6">
                                    La inteligencia Artificial tiene filtros que la obligan a buscar información en sitios seguros y verificados al momento en que le pides información sobre temas sensibles como{" "}
                                    <strong className="font-bold text-zinc-900 dark:text-white">
                                        salud, vida personal, temas que te pongan riesgo, temas psicológicos y Financieros
                                    </strong>
                                    , esto ya que queremos que la IA te muestre información clara y verificada por profesionales, y que no te ponga en riesgo o estafa. En caso de padecer alguna enfermedad médica, consulta cualquier recomendación de la IA con tu médico y recuerda verificar información importante (
                                    <strong className="font-bold text-zinc-900 dark:text-white">Salud y Financiera</strong>).
                                </p>
                                <div className="w-full max-w-[210px]">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const next: AIConfig = { ...config, safetyNoticeAccepted: true }
                                            setConfig(next)
                                            saveAIConfig(next)
                                            const canUseNotes =
                                                next.accessMode === "full" ||
                                                (next.accessMode === "partial" && Boolean((next.partialPermissions || DEFAULT_PARTIAL_PERMISSIONS).notes))
                                            let alreadyDone = false
                                            try { alreadyDone = localStorage.getItem("mynotes_ai_guided_demo_v1") === "done" } catch {}
                                            if (canUseNotes && !alreadyDone) {
                                                setGuidedDemoStep(1)
                                                setInput("Crea una nota de La galaxia del sombrero con una imagen de la galaxia y genera una tesis corta de la galaxia del sombrero docx dentro de la nota")
                                            }
                                        }}
                                        className="w-full h-11 rounded-xl bg-black dark:bg-white text-white dark:text-black text-sm font-bold hover:opacity-90 active:scale-[0.98] transition-all cursor-pointer"
                                    >
                                        Comprendo
                                    </button>
                                </div>
                            </div>
                        ) : (
                        <>

                        {/* Conversation History Panel */}
                        {showHistory && (
                            <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3">
                                <div className="flex items-center justify-between">
                                    <span className="text-xs font-bold text-zinc-700 dark:text-zinc-300">
                                        {lt(language, "Historial de conversaciones", "Conversation history")}
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setMessages([])
                                            setActiveConversationId(`conv_${Date.now()}`)
                                            setShowHistory(false)
                                        }}
                                        className="px-3 py-1 rounded-full bg-black dark:bg-white text-white dark:text-black text-[11px] font-bold cursor-pointer hover:opacity-90 transition-opacity"
                                    >
                                        + {lt(language, "Nueva", "New")}
                                    </button>
                                </div>

                                {savedConversations.length === 0 ? (
                                    <div className="py-12 text-center text-xs text-zinc-500 dark:text-zinc-400">
                                        {lt(language, "Aún no hay conversaciones guardadas.", "No saved conversations yet.")}
                                    </div>
                                ) : (
                                    <div className="space-y-1.5">
                                        {savedConversations.map((conv) => {
                                            const isCurrent = conv.id === activeConversationId && messages.length > 0
                                            const dateLabel = new Date(conv.updatedAt).toLocaleString(undefined, {
                                                day: "2-digit",
                                                month: "short",
                                                hour: "2-digit",
                                                minute: "2-digit",
                                            })
                                            return (
                                                <div
                                                    key={conv.id}
                                                    onClick={() => {
                                                        setActiveConversationId(conv.id)
                                                        setMessages(conv.messages)
                                                        setShowHistory(false)
                                                    }}
                                                    className={`group flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border transition-colors cursor-pointer ${
                                                        isCurrent
                                                            ? "bg-zinc-100 dark:bg-zinc-800 border-zinc-300 dark:border-zinc-700"
                                                            : "border-transparent hover:bg-zinc-100/80 dark:hover:bg-zinc-800/60"
                                                    }`}
                                                >
                                                    <div className="min-w-0 flex-1">
                                                        <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                                                            {conv.title}
                                                        </p>
                                                        <p className="text-[10px] text-zinc-500 dark:text-zinc-400">
                                                            {dateLabel} · {conv.messages.length} {lt(language, "mensajes", "messages")}
                                                        </p>
                                                    </div>
                                                    <button
                                                        type="button"
                                                        onClick={(e) => {
                                                            e.stopPropagation()
                                                            setSavedConversations((prev) => {
                                                                const next = prev.filter((c) => c.id !== conv.id)
                                                                persistSavedConversations(next)
                                                                return next
                                                            })
                                                            if (conv.id === activeConversationId) {
                                                                setMessages([])
                                                                setActiveConversationId(`conv_${Date.now()}`)
                                                            }
                                                        }}
                                                        className="p-1.5 rounded-full text-zinc-400 hover:text-red-500 hover:bg-red-500/10 opacity-70 group-hover:opacity-100 transition-all cursor-pointer shrink-0"
                                                        title={lt(language, "Eliminar conversación", "Delete conversation")}
                                                    >
                                                        <Trash2 className="w-3.5 h-3.5" />
                                                    </button>
                                                </div>
                                            )
                                        })}
                                    </div>
                                )}
                            </div>
                        )}

                        {/* Chat Messages */}
                        {!showHistory && (
                        <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3">
                            {messages.length === 0 ? (
                                <div className="h-full flex flex-col justify-center items-center text-center px-3 space-y-4">
                                    <div className="space-y-1">
                                        <p className="text-sm font-semibold">¿Qué quieres organizar hoy?</p>
                                        <p className="text-xs text-zinc-500 dark:text-zinc-400">
                                            Puedo crear y priorizar hábitos, revisar u organizar notas, adjuntar imágenes/archivos y consultar tu balance o metas.
                                        </p>
                                    </div>
                                    {!config.apiKey.trim() && (
                                        <button
                                            type="button"
                                            onClick={() => setShowSettings(true)}
                                            className="px-3.5 py-2 rounded-full text-xs font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 cursor-pointer"
                                        >
                                            Configurar API Key ({activePreset.name})
                                        </button>
                                    )}
                                    <div className="w-full space-y-2 pt-1">
                                        {QUICK_PROMPTS.map((q) => (
                                            <button
                                                key={q}
                                                type="button"
                                                onClick={() => handleSend(q)}
                                                className="w-full text-left px-3.5 py-2.5 rounded-2xl text-xs bg-zinc-100/80 dark:bg-zinc-800/70 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 border border-zinc-200/70 dark:border-zinc-700/60 transition-colors cursor-pointer"
                                            >
                                                {q}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            ) : (
                                messages.map((m) => (
                                    <motion.div
                                        key={m.id}
                                        initial={{ opacity: 0, y: 12, scale: 0.97 }}
                                        animate={{ opacity: 1, y: 0, scale: 1 }}
                                        transition={{ type: "spring", stiffness: 360, damping: 28 }}
                                        className={`flex flex-col ${m.role === "user" ? "items-end" : "items-start"}`}
                                    >
                                        {m.attachments && m.attachments.length > 0 && (
                                            <div className="flex flex-wrap gap-1.5 mb-1.5 max-w-[85%]">
                                                {m.attachments.map((att, idx) => {
                                                    if (att.isImage && att.previewUrl) {
                                                        return (
                                                            <img
                                                                key={idx}
                                                                src={att.previewUrl}
                                                                alt={att.name}
                                                                className="w-16 h-16 object-cover rounded-xl border border-zinc-200 dark:border-zinc-700 shadow-sm"
                                                            />
                                                        )
                                                    }
                                                    const { Icon, imageSrc } = getFileIcon("", att.name)
                                                    const ext = (att.name.split(".").pop() || "FILE").toUpperCase()
                                                    const isAudioExt = ["MP3", "WAV", "OGG", "M4A", "AUDIO", "MPEG", "AAC"].includes(ext)
                                                    return (
                                                        <span
                                                            key={idx}
                                                            className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-zinc-100 dark:bg-zinc-800/95 border border-black/5 dark:border-white/10 text-[11px]"
                                                        >
                                                            {imageSrc ? (
                                                                <img
                                                                    src={imageSrc}
                                                                    alt={ext}
                                                                    className={`w-5 h-5 object-contain shrink-0 ${isAudioExt ? "dark:invert" : ""}`}
                                                                />
                                                            ) : (
                                                                <Icon className="w-4 h-4 text-zinc-500 shrink-0" />
                                                            )}
                                                            <span className="font-semibold truncate max-w-[150px]">{att.name}</span>
                                                        </span>
                                                    )
                                                })}
                                            </div>
                                        )}

                                        {m.actions && m.actions.length > 0 && (
                                            <div className="flex flex-wrap gap-1 mb-1.5 max-w-[90%]">
                                                {m.actions.map((act, idx) => (
                                                    <span
                                                        key={idx}
                                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 text-[11px] font-medium"
                                                    >
                                                        <CheckCircle2 className="w-3 h-3 shrink-0" />
                                                        {act}
                                                    </span>
                                                ))}
                                            </div>
                                        )}

                                        <div
                                            className={`max-w-[85%] px-3.5 py-2.5 rounded-2xl text-[13px] leading-relaxed ${
                                                m.role === "user"
                                                    ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-900 rounded-br-sm"
                                                    : m.error
                                                    ? "bg-red-500/10 text-red-700 dark:text-red-300 border border-red-500/25 rounded-bl-sm"
                                                    : "bg-zinc-100 dark:bg-zinc-800/90 text-zinc-900 dark:text-zinc-100 rounded-bl-sm"
                                            }`}
                                        >
                                            {m.role === "assistant" && !m.error ? renderFormattedText(m.content) : m.content}
                                        </div>
                                    </motion.div>
                                ))
                            )}

                            {isLoading && (() => {
                                const statusMap: Record<AIAssistantStatus, { label: string; lightGif: string; darkGif: string }> = {
                                    thinking: {
                                        label: lt(language, "Razonando respuesta...", "Reasoning response..."),
                                        lightGif: "/images/ai-gifs/status-thinking-light.gif",
                                        darkGif: "/images/ai-gifs/status-thinking-dark.gif",
                                    },
                                    searching: {
                                        label: lt(language, "Buscando información válida en la web...", "Searching verified web info..."),
                                        lightGif: "/images/ai-gifs/status-search-light.gif",
                                        darkGif: "/images/ai-gifs/status-search-dark.gif",
                                    },
                                    action: {
                                        label: lt(language, "Ejecutando acción...", "Executing action..."),
                                        lightGif: "/images/ai-gifs/status-action-light.gif",
                                        darkGif: "/images/ai-gifs/status-action-dark.gif",
                                    },
                                }
                                const current = statusMap[aiStatus] || statusMap.thinking
                                return (
                                    <AnimatePresence mode="wait">
                                        <motion.div
                                            key={aiStatus}
                                            initial={{ opacity: 0, y: 4 }}
                                            animate={{ opacity: 1, y: 0 }}
                                            exit={{ opacity: 0, y: -4 }}
                                            transition={{ duration: 0.18, ease: "easeOut" }}
                                            className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400 px-1 py-0.5"
                                        >
                                            <img
                                                src={isDarkTheme ? current.darkGif : current.lightGif}
                                                alt=""
                                                aria-hidden="true"
                                                className={`w-5 h-5 object-contain shrink-0 pointer-events-none select-none ${
                                                    isDarkTheme ? "mix-blend-screen" : "mix-blend-multiply"
                                                }`}
                                            />
                                            <span>{current.label}</span>
                                        </motion.div>
                                    </AnimatePresence>
                                )
                            })()}
                        </div>
                        )}

                        {/* Attachment Preview Strip */}
                        {attachments.length > 0 && (
                            <div className="px-3 pt-1.5 pb-0.5 flex flex-wrap items-center gap-2">
                                {attachments.map((att, idx) => {
                                    if (att.isImage && att.dataUrl) {
                                        return (
                                            <div
                                                key={idx}
                                                className="relative w-14 h-14 rounded-xl overflow-hidden border border-zinc-200 dark:border-zinc-700 shadow-sm shrink-0 group"
                                            >
                                                <img
                                                    src={att.dataUrl}
                                                    alt={att.name}
                                                    className="w-full h-full object-cover"
                                                />
                                                <button
                                                    type="button"
                                                    onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}
                                                    className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/65 hover:bg-red-500 text-white text-xs leading-none flex items-center justify-center cursor-pointer transition-colors"
                                                    aria-label="Quitar imagen"
                                                >
                                                    ×
                                                </button>
                                            </div>
                                        )
                                    }
                                    const { Icon, imageSrc } = getFileIcon(att.mimeType, att.name)
                                    const ext = (att.name.split(".").pop() || "FILE").toUpperCase()
                                    const isAudioExt = ["MP3", "WAV", "OGG", "M4A", "AUDIO", "MPEG", "AAC"].includes(ext)
                                    return (
                                        <div
                                            key={idx}
                                            className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-zinc-100 dark:bg-zinc-800/95 border border-black/5 dark:border-white/10 text-xs max-w-[220px]"
                                        >
                                            {imageSrc ? (
                                                <img
                                                    src={imageSrc}
                                                    alt={ext}
                                                    className={`w-6 h-6 object-contain shrink-0 ${isAudioExt ? "dark:invert" : ""}`}
                                                />
                                            ) : (
                                                <Icon className="w-4 h-4 text-zinc-500 shrink-0" />
                                            )}
                                            <div className="flex flex-col min-w-0 flex-1 leading-tight">
                                                <span className="font-semibold truncate text-[11px] text-zinc-900 dark:text-zinc-100">{att.name}</span>
                                                <span className="text-[9px] font-bold uppercase tracking-wider text-zinc-400">{ext}</span>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}
                                                className="text-zinc-400 hover:text-red-500 text-sm leading-none px-0.5 cursor-pointer shrink-0"
                                                aria-label="Quitar archivo"
                                            >
                                                ×
                                            </button>
                                        </div>
                                    )
                                })}
                            </div>
                        )}

                        {/* Guided Onboarding Tooltip Bubble above Input Bar */}
                        <AnimatePresence>
                            {guidedDemoStep > 0 && guidedDemoStep < 3 && (
                                <motion.div
                                    initial={{ opacity: 0, y: 8, scale: 0.96 }}
                                    animate={{ opacity: 1, y: 0, scale: 1 }}
                                    exit={{ opacity: 0, y: 6, scale: 0.96 }}
                                    transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                                    className="mx-3 mb-1.5 px-3.5 py-2 rounded-2xl bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 text-xs font-medium shadow-lg flex items-center justify-between gap-2"
                                >
                                    <span>
                                        {guidedDemoStep === 1
                                            ? "Prueba cómo el agente puede hacer tareas por ti (escolares o trabajo)"
                                            : "Prueba otro ejemplo: crea una meta constructiva para mejorar tu salud en 30 días"}
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setGuidedDemoStep(0)
                                            try { localStorage.setItem("mynotes_ai_guided_demo_v1", "done") } catch {}
                                        }}
                                        className="opacity-70 hover:opacity-100 text-sm leading-none px-1 cursor-pointer shrink-0"
                                        aria-label="Cerrar sugerencia"
                                    >
                                        ×
                                    </button>
                                </motion.div>
                            )}
                        </AnimatePresence>

                        {/* Keep / Revert Habit Reorder Floating Bar */}
                        <AnimatePresence>
                            {habitReorderRevertTasks && (
                                <motion.div
                                    initial={{ opacity: 0, y: 8, scale: 0.96 }}
                                    animate={{ opacity: 1, y: 0, scale: 1 }}
                                    exit={{ opacity: 0, y: 6, scale: 0.96 }}
                                    transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                                    className="mx-3 mb-1.5 flex items-center justify-center gap-3"
                                >
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setHabitReorderRevertTasks(null)
                                            try { localStorage.setItem("mynotes_ai_guided_demo_v1", "done") } catch {}
                                            useStore.getState().showToast(lt(language, "Orden de hábitos conservado", "Habit order kept"), "success")
                                        }}
                                        className="w-16 h-11 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-700 text-zinc-900 dark:text-white flex items-center justify-center shadow-sm hover:bg-zinc-100 dark:hover:bg-zinc-800 active:scale-95 transition-all cursor-pointer"
                                        title={lt(language, "Conservar cambio", "Keep change")}
                                        aria-label={lt(language, "Conservar cambio", "Keep change")}
                                    >
                                        <Check className="w-5 h-5" strokeWidth={2.5} />
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const prev = habitReorderRevertTasks
                                            setHabitReorderRevertTasks(null)
                                            useStore.setState({ tasks: prev })
                                            try { localStorage.setItem("mynotes_ai_guided_demo_v1", "done") } catch {}
                                            useStore.getState().showToast(lt(language, "Orden anterior restaurado", "Previous order restored"), "info")
                                        }}
                                        className="w-16 h-11 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-700 text-zinc-900 dark:text-white flex items-center justify-center shadow-sm hover:bg-zinc-100 dark:hover:bg-zinc-800 active:scale-95 transition-all cursor-pointer"
                                        title={lt(language, "Revertir cambio", "Revert change")}
                                        aria-label={lt(language, "Revertir cambio", "Revert change")}
                                    >
                                        <ArrowLeft className="w-5 h-5" strokeWidth={2.5} />
                                    </button>
                                </motion.div>
                            )}
                        </AnimatePresence>

                        {/* Live Voice Dictation Wave Pill for AI Chat */}
                        <FloatingLiveDictationButton
                            language={language}
                            hideIdleButton
                            externalListening={isDictatingChat}
                            onListeningChange={setIsDictatingChat}
                            onFinalText={(chunk) => {
                                const clean = chunk.trim()
                                if (!clean) return
                                setInput((prev) => (prev.trim() ? `${prev.trim()} ${clean}` : clean))
                            }}
                            onError={(msg) => useStore.getState().showToast(msg, "warning")}
                            wrapperClassName="absolute bottom-3 left-1/2 -translate-x-1/2 z-[30] flex flex-col items-center gap-2 w-[88%] max-w-[94%]"
                        />

                        {/* Input Bar (sin línea divisoria gris) */}
                        <div className="shrink-0 p-3 pb-[calc(12px+env(safe-area-inset-bottom,0px))] flex items-end gap-1.5">
                            <input
                                ref={docInputRef}
                                type="file"
                                multiple
                                accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.mp3,.wav,.m4a,.ogg,audio/*,application/pdf"
                                className="hidden"
                                onChange={handleFileSelect}
                            />
                            <input
                                ref={imageInputRef}
                                type="file"
                                multiple
                                accept="image/*"
                                className="hidden"
                                onChange={handleFileSelect}
                            />
                            <button
                                type="button"
                                onClick={() => docInputRef.current?.click()}
                                className="p-2 rounded-full hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white shrink-0 cursor-pointer transition-colors"
                                title={lt(language, "Adjuntar documento o audio", "Attach document or audio")}
                                aria-label={lt(language, "Adjuntar documento o audio", "Attach document or audio")}
                            >
                                <span className="relative w-[19px] h-[19px] flex items-center justify-center overflow-visible">
                                    {showComposerIconGifs ? (
                                        <>
                                            <img
                                                key={`file-gif-l-${chatOpenCount}`}
                                                src={`/images/ai-gifs/chat-file-light.gif?v=${chatOpenCount}`}
                                                alt=""
                                                className="w-[19px] h-[19px] object-contain pointer-events-none select-none dark:hidden"
                                            />
                                            <img
                                                key={`file-gif-d-${chatOpenCount}`}
                                                src={`/images/ai-gifs/chat-file-dark.gif?v=${chatOpenCount}`}
                                                alt=""
                                                className="w-[19px] h-[19px] object-contain pointer-events-none select-none hidden dark:block"
                                            />
                                        </>
                                    ) : (
                                        <FileText className="w-[19px] h-[19px]" strokeWidth={1.8} />
                                    )}
                                </span>
                            </button>
                            <button
                                type="button"
                                onClick={() => imageInputRef.current?.click()}
                                className="p-2 rounded-full hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white shrink-0 cursor-pointer transition-colors"
                                title={lt(language, "Seleccionar imágenes", "Select images")}
                                aria-label={lt(language, "Seleccionar imágenes", "Select images")}
                            >
                                <span className="relative w-[19px] h-[19px] flex items-center justify-center overflow-visible">
                                    {showComposerIconGifs ? (
                                        <>
                                            <img
                                                key={`img-gif-l-${chatOpenCount}`}
                                                src={`/images/ai-gifs/chat-images-light.gif?v=${chatOpenCount}`}
                                                alt=""
                                                className="w-[19px] h-[19px] object-contain pointer-events-none select-none dark:hidden"
                                            />
                                            <img
                                                key={`img-gif-d-${chatOpenCount}`}
                                                src={`/images/ai-gifs/chat-images-dark.gif?v=${chatOpenCount}`}
                                                alt=""
                                                className="w-[19px] h-[19px] object-contain pointer-events-none select-none hidden dark:block"
                                            />
                                        </>
                                    ) : (
                                        <Images className="w-[19px] h-[19px]" strokeWidth={1.8} />
                                    )}
                                </span>
                            </button>

                            <motion.div
                                animate={{ height: composerHeight }}
                                transition={{ type: "spring", stiffness: 310, damping: 19, mass: 0.72 }}
                                className="flex-1 flex items-end bg-zinc-100 dark:bg-zinc-800/90 rounded-[22px] pr-1.5 origin-bottom will-change-[height]"
                            >
                                <textarea
                                    ref={chatTextareaRef}
                                    value={input}
                                    onChange={(e) => setInput(e.target.value)}
                                    onKeyDown={(e) => {
                                        if (e.key === "Enter" && !e.shiftKey) {
                                            e.preventDefault()
                                            handleSend()
                                        }
                                    }}
                                    placeholder={lt(language, "Escriba aquí", "Write here")}
                                    rows={1}
                                    className={`flex-1 resize-none min-h-[40px] max-h-[156px] px-3.5 py-2.5 bg-transparent text-sm leading-[20px] outline-none ${composerOverflow ? "overflow-y-auto" : "overflow-hidden"}`}
                                />
                                <button
                                    type="button"
                                    onClick={() => setIsDictatingChat((v) => !v)}
                                    className="p-1.5 mb-1.5 rounded-full text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white transition-colors shrink-0 cursor-pointer"
                                    title={lt(language, "Dictar por voz", "Voice dictation")}
                                >
                                    <Mic className="w-4 h-4" />
                                </button>
                            </motion.div>

                            <button
                                type="button"
                                onClick={() => handleSend()}
                                disabled={isLoading || (!input.trim() && attachments.length === 0)}
                                className="p-2.5 rounded-full bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 disabled:opacity-40 shrink-0 cursor-pointer"
                                title="Enviar"
                            >
                                <Send className="w-4 h-4" />
                            </button>
                        </div>
                        </>
                        )}
                    </div>
                </div>
            )}

            {/* Step 3 Guided Demo Modal: Ask to Reprioritize Habits */}
            <AnimatePresence>
                {showHabitReorderAskModal && (
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        onClick={() => {
                            setShowHabitReorderAskModal(false)
                            setGuidedDemoStep(0)
                            try { localStorage.setItem("mynotes_ai_guided_demo_v1", "done") } catch {}
                        }}
                        className="fixed inset-0 z-[136] flex items-center justify-center p-4 bg-black/45 backdrop-blur-sm"
                    >
                        <motion.div
                            initial={{ opacity: 0, scale: 0.92, y: 16 }}
                            animate={{ opacity: 1, scale: 1, y: 0 }}
                            exit={{ opacity: 0, scale: 0.94, y: 10 }}
                            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                            onClick={(e) => e.stopPropagation()}
                            className="w-full max-w-sm bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-white/10 rounded-[28px] shadow-2xl p-6 text-center"
                        >
                            <div className="flex justify-center mb-2">
                                <CheckCircle2 className="w-11 h-11 text-zinc-700 dark:text-zinc-200" strokeWidth={1.9} />
                            </div>
                            <div className="w-full border-t border-zinc-200 dark:border-zinc-800 my-3" />
                            <h3
                                className="font-dancing text-[28px] leading-snug text-zinc-900 dark:text-white mb-5 select-none"
                                style={{ fontFamily: "var(--font-dancing-script), 'Dancing Script', cursive" }}
                            >
                                ¿le gustaría reordenar por prioridades sus hábitos?
                            </h3>
                            <div className="flex items-center justify-center gap-3 max-w-[220px] mx-auto">
                                <button
                                    type="button"
                                    onClick={() => {
                                        setShowHabitReorderAskModal(false)
                                        setGuidedDemoStep(0)
                                        try { localStorage.setItem("mynotes_ai_guided_demo_v1", "done") } catch {}
                                    }}
                                    className="flex-1 h-10 rounded-xl bg-[#767676] dark:bg-zinc-700 text-white text-sm font-bold hover:opacity-90 active:scale-95 transition-all cursor-pointer"
                                >
                                    No
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        const snapshot = JSON.parse(JSON.stringify(useStore.getState().tasks || []))
                                        setHabitReorderRevertTasks(snapshot)
                                        setShowHabitReorderAskModal(false)
                                        handleSend("Revisa mis hábitos y ordénalos por prioridad (alta, media, baja)")
                                    }}
                                    className="flex-1 h-10 rounded-xl bg-black dark:bg-white text-white dark:text-black text-sm font-bold hover:opacity-90 active:scale-95 transition-all cursor-pointer"
                                >
                                    Sí
                                </button>
                            </div>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>

            {/* Partial Access 3-Button Authorization Modal */}
            <AnimatePresence>
                {pendingAccessRequest && (
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        onClick={() => {
                            setPendingAccessRequest(null)
                            lastBlockedQueryRef.current = null
                        }}
                        className="fixed inset-0 z-[135] flex items-center justify-center p-4 bg-black/45 backdrop-blur-sm"
                    >
                        <motion.div
                            initial={{ opacity: 0, scale: 0.92, y: 16 }}
                            animate={{ opacity: 1, scale: 1, y: 0 }}
                            exit={{ opacity: 0, scale: 0.94, y: 10 }}
                            transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
                            onClick={(e) => e.stopPropagation()}
                            className="w-full max-w-md bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-white/10 rounded-[26px] shadow-2xl p-6"
                        >
                            <div className="flex items-center gap-3.5 mb-2.5">
                                <span
                                    className="font-dancing text-[48px] font-bold text-zinc-900 dark:text-white leading-none -mt-2.5 select-none shrink-0"
                                    style={{ fontFamily: "var(--font-dancing-script), 'Dancing Script', cursive" }}
                                >
                                    n
                                </span>
                                <h3 className="text-base font-extrabold text-zinc-900 dark:text-white">
                                    ¿Conceder acceso a {pendingAccessRequest.scopeLabel}?
                                </h3>
                            </div>
                            <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed mb-5">
                                {pendingAccessRequest.detail} Puedes negarlo o permitirle hacerlo.
                            </p>
                            <div className="flex flex-wrap items-center gap-2">
                                <button
                                    type="button"
                                    onClick={() => {
                                        const label = pendingAccessRequest.scopeLabel
                                        setPendingAccessRequest(null)
                                        lastBlockedQueryRef.current = null
                                        setMessages((prev) => [
                                            ...prev,
                                            {
                                                id: `a_deny_${Date.now()}`,
                                                role: "assistant",
                                                content: `Entendido, mantendré bloqueado el acceso a ${label}.`,
                                            },
                                        ])
                                    }}
                                    className="flex-1 min-w-[72px] h-10 rounded-full bg-zinc-200 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 text-xs font-bold hover:opacity-90 active:scale-95 transition-all cursor-pointer"
                                >
                                    No
                                </button>
                                <button
                                    type="button"
                                    onClick={async () => {
                                        const scope = pendingAccessRequest.scope
                                        const cur = config.partialPermissions || DEFAULT_PARTIAL_PERMISSIONS
                                        const next: AIConfig = {
                                            ...config,
                                            accessMode: "partial",
                                            partialPermissions: { ...cur, [scope]: true },
                                        }
                                        setConfig(next)
                                        saveAIConfig(next)
                                        setPendingAccessRequest(null)
                                        const replay = lastBlockedQueryRef.current
                                        lastBlockedQueryRef.current = null
                                        if (replay?.text) {
                                            setIsLoading(true)
                                            try {
                                                const res2 = await runAIAssistantTurn({
                                                    config: next,
                                                    history: messages,
                                                    userText: replay.text,
                                                    attachments: replay.attachments,
                                                    onStatusChange: (s) => setAiStatus(s),
                                                })
                                                setMessages((prev) => [
                                                    ...prev,
                                                    { id: `a_${Date.now()}`, role: "assistant", content: res2.reply, actions: res2.actions },
                                                ])
                                                if (res2.pendingCommits.length > 0) runShowcaseChoreography(res2.pendingCommits, res2.choreoMeta)
                                            } finally {
                                                setIsLoading(false)
                                            }
                                        }
                                    }}
                                    className="flex-1 min-w-[96px] h-10 rounded-full bg-black dark:bg-white text-white dark:text-black text-xs font-bold hover:opacity-90 active:scale-95 transition-all cursor-pointer"
                                >
                                    Sí, permitir
                                </button>
                                <button
                                    type="button"
                                    onClick={async () => {
                                        const next: AIConfig = { ...config, accessMode: "full" }
                                        setConfig(next)
                                        saveAIConfig(next)
                                        setPendingAccessRequest(null)
                                        const replay = lastBlockedQueryRef.current
                                        lastBlockedQueryRef.current = null
                                        if (replay?.text) {
                                            setIsLoading(true)
                                            try {
                                                const res2 = await runAIAssistantTurn({
                                                    config: next,
                                                    history: messages,
                                                    userText: replay.text,
                                                    attachments: replay.attachments,
                                                    onStatusChange: (s) => setAiStatus(s),
                                                })
                                                setMessages((prev) => [
                                                    ...prev,
                                                    { id: `a_${Date.now()}`, role: "assistant", content: res2.reply, actions: res2.actions },
                                                ])
                                                if (res2.pendingCommits.length > 0) runShowcaseChoreography(res2.pendingCommits, res2.choreoMeta)
                                            } finally {
                                                setIsLoading(false)
                                            }
                                        }
                                    }}
                                    className="px-3.5 h-10 rounded-full border border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 text-xs font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-800 active:scale-95 transition-all cursor-pointer"
                                >
                                    Acceso Completo
                                </button>
                            </div>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>

            {/* AI Action Permission Confirmation Modal ("hello sir") */}
            <AnimatePresence>
                {pendingPermissions.length > 0 && (
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        onClick={() => setPendingPermissions([])}
                        className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-black/45 backdrop-blur-sm"
                    >
                        <motion.div
                            initial={{ opacity: 0, scale: 0.92, y: 18 }}
                            animate={{ opacity: 1, scale: 1, y: 0 }}
                            exit={{ opacity: 0, scale: 0.94, y: 12 }}
                            transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
                            onClick={(e) => e.stopPropagation()}
                            className="relative w-full max-w-sm mt-10 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-white/10 rounded-[28px] shadow-2xl px-6 pt-14 pb-6 text-center"
                        >
                            {/* Protruding circular spiral avatar */}
                            <div className="absolute -top-12 left-1/2 -translate-x-1/2 w-24 h-24 rounded-full bg-black dark:bg-white shadow-xl border-4 border-white dark:border-zinc-900 overflow-hidden flex items-center justify-center">
                                <img
                                    src="/images/ai-avatar.jpg"
                                    alt="MyNotes IA"
                                    className="w-full h-full object-cover scale-90 dark:invert"
                                />
                            </div>

                            <div
                                className="text-2xl text-zinc-900 dark:text-white mb-2 select-none"
                                style={{ fontFamily: "var(--font-dancing), 'Dancing Script', cursive" }}
                            >
                                hello sir
                            </div>

                            <p className="text-sm text-zinc-800 dark:text-zinc-200 leading-snug mb-3">
                                <strong className="font-bold">{lt(language, "Permitir que su asistente IA", "Allow your AI assistant")}</strong>{" "}
                                {lt(language, "realice la siguiente acción:", "to perform the following action:")}
                            </p>

                            <div className="mb-5 px-3.5 py-2.5 rounded-2xl bg-zinc-100/80 dark:bg-white/5 text-xs font-semibold text-zinc-700 dark:text-zinc-300 space-y-1">
                                {pendingPermissions.map((p) => (
                                    <div key={p.id}>{p.description}</div>
                                ))}
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                                <button
                                    type="button"
                                    onClick={() => {
                                        const toRun = [...pendingPermissions]
                                        const meta = pendingPermissionMetaRef.current || {
                                            movedTaskIds: [],
                                            typewriteTaskIds: [],
                                            createdNoteIds: [],
                                            affectedEventIds: ["__pending_event__"],
                                            affectedGoalIds: [],
                                            affectedTransactionIds: [],
                                        }
                                        if (meta.affectedEventIds.length === 0) meta.affectedEventIds.push("__pending_event__")
                                        pendingPermissionMetaRef.current = null
                                        setPendingPermissions([])
                                        runShowcaseChoreography(toRun.map((p) => p.execute), meta)
                                        useStore.getState().showToast(lt(language, "Acción permitida esta vez", "Action allowed once"), "success")
                                    }}
                                    className="h-11 rounded-xl bg-zinc-200 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 text-sm font-bold hover:opacity-90 active:scale-95 transition-all cursor-pointer"
                                >
                                    {lt(language, "Una vez", "Once")}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        const toRun = [...pendingPermissions]
                                        const meta = pendingPermissionMetaRef.current || {
                                            movedTaskIds: [],
                                            typewriteTaskIds: [],
                                            createdNoteIds: [],
                                            affectedEventIds: ["__pending_event__"],
                                            affectedGoalIds: [],
                                            affectedTransactionIds: [],
                                        }
                                        if (meta.affectedEventIds.length === 0) meta.affectedEventIds.push("__pending_event__")
                                        pendingPermissionMetaRef.current = null
                                        setPendingPermissions([])
                                        setCalendarAlwaysAllowed(true)
                                        runShowcaseChoreography(toRun.map((p) => p.execute), meta)
                                        useStore.getState().showToast(lt(language, "Permitido siempre para el calendario", "Always allowed for calendar"), "success")
                                    }}
                                    className="h-11 rounded-xl bg-black dark:bg-white text-white dark:text-black text-sm font-bold hover:opacity-90 active:scale-95 transition-all cursor-pointer"
                                >
                                    {lt(language, "Siempre", "Always")}
                                </button>
                            </div>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>
        </>
    )
}
