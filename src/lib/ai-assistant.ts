import { useStore, computeNetBalance, type EnergyLevel, type NoteBlock, type RecurrenceType } from './store';
import { generateOfficeDocument, type OfficeDocType } from './office-doc-generator';
import { extractReadableTextFromUri } from './office-doc-reader';

export type AIProviderId = 'openrouter' | 'groq' | 'gemini' | 'openai' | 'deepseek' | 'custom';

export interface AIProviderPreset {
    id: AIProviderId;
    name: string;
    endpoint: string;
    modelsEndpoint?: string;
    defaultModel: string;
    placeholderKey: string;
}

export const AI_PROVIDER_PRESETS: Record<AIProviderId, AIProviderPreset> = {
    openrouter: {
        id: 'openrouter',
        name: 'OpenRouter',
        endpoint: 'https://openrouter.ai/api/v1/chat/completions',
        modelsEndpoint: 'https://openrouter.ai/api/v1/models',
        defaultModel: 'openrouter/free',
        placeholderKey: 'sk-or-v1-...',
    },
    groq: {
        id: 'groq',
        name: 'Groq',
        endpoint: 'https://api.groq.com/openai/v1/chat/completions',
        modelsEndpoint: 'https://api.groq.com/openai/v1/models',
        defaultModel: 'llama-3.3-70b-versatile',
        placeholderKey: 'gsk_...',
    },
    gemini: {
        id: 'gemini',
        name: 'Gemini (Google)',
        endpoint: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
        modelsEndpoint: 'https://generativelanguage.googleapis.com/v1beta/openai/models',
        defaultModel: 'gemini-2.5-flash',
        placeholderKey: 'AIza...',
    },
    openai: {
        id: 'openai',
        name: 'ChatGPT (OpenAI)',
        endpoint: 'https://api.openai.com/v1/chat/completions',
        modelsEndpoint: 'https://api.openai.com/v1/models',
        defaultModel: 'gpt-4o-mini',
        placeholderKey: 'sk-...',
    },
    deepseek: {
        id: 'deepseek',
        name: 'DeepSeek',
        endpoint: 'https://api.deepseek.com/chat/completions',
        modelsEndpoint: 'https://api.deepseek.com/models',
        defaultModel: 'deepseek-chat',
        placeholderKey: 'sk-...',
    },
    custom: {
        id: 'custom',
        name: 'Personalizado',
        endpoint: '',
        defaultModel: '',
        placeholderKey: 'tu-api-key...',
    },
};

export type AIAccessMode = 'full' | 'partial' | 'none';
export type AIScopeKey = 'tasks' | 'notes' | 'balance' | 'goals' | 'calendar';

export interface AIPartialPermissions {
    tasks: boolean;
    notes: boolean;
    balance: boolean;
    goals: boolean;
    calendar: boolean;
}

export const DEFAULT_PARTIAL_PERMISSIONS: AIPartialPermissions = {
    tasks: true,
    notes: false,
    balance: false,
    goals: true,
    calendar: true,
};

export interface PendingAccessRequest {
    id: string;
    scope: AIScopeKey;
    scopeLabel: string;
    detail: string;
}

export type AITokenMode = 'eco' | 'auto' | 'extended';

export interface AIMemoryEntry {
    id: string;
    text: string;
    keywords: string[];
    noteId?: string;
    noteTitle?: string;
    triggerDate?: string; // YYYY-MM-DD optional reminder/date trigger
    triggerTime?: string; // HH:MM optional (default 09:00)
    createdAt: number;
}

export interface AIConfig {
    enabled?: boolean;
    provider: AIProviderId;
    apiKey: string;
    model: string;
    customEndpoint: string;
    apiKeys?: Partial<Record<AIProviderId, string>>;
    models?: Partial<Record<AIProviderId, string>>;
    privacyAccepted?: boolean;
    accessMode?: AIAccessMode;
    safetyNoticeAccepted?: boolean;
    partialPermissions?: AIPartialPermissions;
    tokenMode?: AITokenMode;
}

const AI_MEMORY_KEY = 'mynotes_ai_memory_v1';
const MAX_AI_MEMORIES = 30;
const MEMORY_STOPWORDS = new Set([
    'para', 'como', 'pero', 'este', 'esta', 'esto', 'estos', 'estas', 'sobre', 'entre',
    'todo', 'toda', 'todos', 'todas', 'tengo', 'tiene', 'tener', 'hace', 'hacer', 'puede',
    'puedes', 'algo', 'aqui', 'aquí', 'alli', 'allí', 'cuando', 'cuándo', 'donde', 'dónde',
    'quien', 'quién', 'cual', 'cuál', 'porque', 'porqué', 'that', 'this', 'with', 'from',
    'have', 'what', 'when', 'where', 'about', 'into', 'your', 'just', 'like', 'some',
    'recuerda', 'recuerdas', 'acuerdate', 'acuérdate', 'guarda', 'memoria', 'olvides', 'avísame', 'avisame',
]);

export function extractMemoryKeywords(text: string): string[] {
    const clean = (text || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9\s]/g, ' ');
    const seen = new Set<string>();
    for (const w of clean.split(/\s+/)) {
        if (w.length >= 4 && !MEMORY_STOPWORDS.has(w)) {
            seen.add(w);
        }
    }
    return Array.from(seen).slice(0, 12);
}

export function loadAIMemories(): AIMemoryEntry[] {
    if (typeof window === 'undefined') return [];
    try {
        const raw = localStorage.getItem(AI_MEMORY_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

export function saveAIMemories(list: AIMemoryEntry[]): void {
    if (typeof window === 'undefined') return;
    try {
        localStorage.setItem(AI_MEMORY_KEY, JSON.stringify(list.slice(0, MAX_AI_MEMORIES)));
    } catch {}
}

export function addAIMemoryEntry(entry: Omit<AIMemoryEntry, 'id' | 'keywords' | 'createdAt'>): AIMemoryEntry {
    const current = loadAIMemories();
    const text = String(entry.text || '').trim().slice(0, 180);
    const item: AIMemoryEntry = {
        id: `mem_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        text,
        keywords: extractMemoryKeywords(`${text} ${entry.noteTitle || ''}`),
        ...(entry.noteId ? { noteId: entry.noteId } : {}),
        ...(entry.noteTitle ? { noteTitle: entry.noteTitle } : {}),
        ...(entry.triggerDate && /^\d{4}-\d{2}-\d{2}$/.test(entry.triggerDate) ? { triggerDate: entry.triggerDate } : {}),
        ...(entry.triggerTime && /^\d{2}:\d{2}$/.test(entry.triggerTime) ? { triggerTime: entry.triggerTime } : {}),
        createdAt: Date.now(),
    };
    const deduped = current.filter((m) => m.text.toLowerCase() !== text.toLowerCase());
    const next = [item, ...deduped].slice(0, MAX_AI_MEMORIES);
    saveAIMemories(next);
    return item;
}

export function deleteAIMemoryEntry(idOrQuery: string): boolean {
    const current = loadAIMemories();
    const q = String(idOrQuery || '').trim().toLowerCase();
    if (!q) return false;
    const next = current.filter((m) => m.id !== idOrQuery && !m.text.toLowerCase().includes(q) && !(m.noteTitle || '').toLowerCase().includes(q));
    if (next.length === current.length) return false;
    saveAIMemories(next);
    return true;
}

export function getRelevantAIMemories(query: string, todayStr: string, maxItems = 5): AIMemoryEntry[] {
    const all = loadAIMemories();
    if (all.length === 0) return [];
    const qKeys = new Set(extractMemoryKeywords(query));
    const wantsRecall = /recuerda|acord|memoria|dije|hab[ií]a dicho|antes|viernes|lunes|martes|mi[eé]rcoles|jueves|s[aá]bado|domingo|ma[ñn]ana|pendiente|pendientes|hoy/.test(
        (query || '').toLowerCase()
    );
    const todayMs = new Date(`${todayStr}T00:00:00`).getTime();

    const scored = all.map((m) => {
        let score = 0;
        if (m.triggerDate && /^\d{4}-\d{2}-\d{2}$/.test(m.triggerDate)) {
            const trigMs = new Date(`${m.triggerDate}T00:00:00`).getTime();
            const diffDays = Math.round((trigMs - todayMs) / 86400000);
            if (diffDays === 0) score += 100;
            else if (diffDays > 0 && diffDays <= 2) score += 50;
            else if (diffDays === -1) score += 10;
        }
        for (const kw of m.keywords || []) {
            if (qKeys.has(kw)) score += 15;
        }
        if (wantsRecall) score += 5;
        const ageDays = Math.max(0, (Date.now() - (m.createdAt || 0)) / 86400000);
        if (ageDays < 3) score += 3;
        return { m, score };
    });

    const matched = scored
        .filter((s) => s.score > 0)
        .sort((a, b) => b.score - a.score || b.m.createdAt - a.m.createdAt)
        .slice(0, maxItems)
        .map((s) => s.m);

    if (matched.length > 0) return matched;
    return wantsRecall ? all.slice(0, Math.min(3, maxItems)) : [];
}

function scheduleMemoryNotification(opts: {
    title: string;
    body: string;
    triggerDate: string;
    triggerTime?: string;
}) {
    const timeStr = opts.triggerTime && /^\d{2}:\d{2}$/.test(opts.triggerTime) ? opts.triggerTime : '09:00';
    const targetDate = new Date(`${opts.triggerDate}T${timeStr}:00`);
    if (isNaN(targetDate.getTime()) || targetDate.getTime() <= Date.now()) return;
    const delayMs = targetDate.getTime() - Date.now();

    (async () => {
        try {
            const { Capacitor } = await import('@capacitor/core');
            if (Capacitor.isNativePlatform()) {
                const { LocalNotifications } = await import('@capacitor/local-notifications');
                await LocalNotifications.requestPermissions().catch(() => {});
                await LocalNotifications.schedule({
                    notifications: [
                        {
                            id: Math.floor((Date.now() % 1_000_000) + Math.random() * 1000),
                            title: opts.title,
                            body: opts.body,
                            schedule: { at: targetDate, allowWhileIdle: true },
                        },
                    ],
                });
                return;
            }
        } catch {}

        if (typeof window !== 'undefined') {
            if ('Notification' in window && Notification.permission === 'default') {
                Notification.requestPermission().catch(() => {});
            }
            if (delayMs <= 24 * 60 * 60 * 1000) {
                setTimeout(() => {
                    useStore.getState().showToast(`🔔 ${opts.title}: ${opts.body}`, 'info');
                    if ('Notification' in window && Notification.permission === 'granted') {
                        try {
                            new Notification(opts.title, { body: opts.body });
                        } catch {}
                    }
                }, delayMs);
            }
        }
    })();
}

export function checkDueAIMemoriesToday(): AIMemoryEntry[] {
    if (typeof window === 'undefined') return [];
    const todayStr = getTodayStr();
    const due = loadAIMemories().filter((m) => m.triggerDate === todayStr);
    if (due.length === 0) return [];
    const key = 'mynotes_ai_mem_notified_date';
    try {
        if (localStorage.getItem(key) === todayStr) return due;
        localStorage.setItem(key, todayStr);
    } catch {}
    const msg = due.length === 1
        ? `🔔 Recordatorio de hoy: ${due[0].text}`
        : `🔔 Tienes ${due.length} recordatorios de la IA para hoy`;
    try {
        useStore.getState().showToast(msg, 'info');
    } catch {}
    return due;
}

function resolveTokenBudget(tokenMode: AITokenMode | undefined, userText: string): {
    historyTurns: number;
    maxTurnChars: number;
    maxMemories: number;
    compactReply: boolean;
} {
    const mode = tokenMode || 'auto';
    if (mode === 'eco') {
        return { historyTurns: 4, maxTurnChars: 240, maxMemories: 3, compactReply: true };
    }
    if (mode === 'extended') {
        return { historyTurns: 12, maxTurnChars: 800, maxMemories: 10, compactReply: false };
    }
    const q = (userText || '').toLowerCase();
    const isComplex =
        q.length > 140 ||
        /analiza|compara|en detalle|explica|profund|planifica|estrategia|resume mi semana|resumen|recuerda|recuerdas|qu[eé] ten[ií]a/.test(q);
    if (isComplex) {
        return { historyTurns: 10, maxTurnChars: 600, maxMemories: 8, compactReply: false };
    }
    return { historyTurns: 6, maxTurnChars: 360, maxMemories: 5, compactReply: true };
}

export interface RemoteModelOption {
    id: string;
    label: string;
    isFree?: boolean;
    supportsTools?: boolean;
}

const AI_CONFIG_KEY = 'mynotes_ai_config_v1';
const AI_ALLOW_CALENDAR_KEY = 'mynotes_ai_allow_calendar_always';
const AI_MINOR_SAFE_MODE_KEY = 'mynotes_minor_safe_mode';
const RETIRED_MODELS = new Set(['meta-llama/llama-3.3-70b-instruct:free']);

export function isMinorSafeMode(): boolean {
    if (typeof window === 'undefined') return false;
    try {
        return localStorage.getItem(AI_MINOR_SAFE_MODE_KEY) === '1';
    } catch {
        return false;
    }
}

export function setMinorSafeMode(enabled: boolean): void {
    if (typeof window === 'undefined') return;
    try {
        if (enabled) localStorage.setItem(AI_MINOR_SAFE_MODE_KEY, '1');
        else localStorage.removeItem(AI_MINOR_SAFE_MODE_KEY);
        window.dispatchEvent(new CustomEvent('mynotes:minor-safe-mode-changed', { detail: { enabled } }));
    } catch {}
}

export function isCalendarAlwaysAllowed(): boolean {
    if (typeof window === 'undefined') return false;
    try {
        return localStorage.getItem(AI_ALLOW_CALENDAR_KEY) === '1';
    } catch {
        return false;
    }
}

export function setCalendarAlwaysAllowed(allow: boolean): void {
    if (typeof window === 'undefined') return;
    try {
        if (allow) localStorage.setItem(AI_ALLOW_CALENDAR_KEY, '1');
        else localStorage.removeItem(AI_ALLOW_CALENDAR_KEY);
    } catch {}
}

export interface PendingPermissionAction {
    id: string;
    description: string;
    permissionKey: 'calendar';
    execute: () => void;
}

export function loadAIConfig(): AIConfig {
    const defaults: AIConfig = {
        enabled: true,
        provider: 'openrouter',
        apiKey: '',
        model: AI_PROVIDER_PRESETS.openrouter.defaultModel,
        customEndpoint: '',
        apiKeys: {},
        models: {},
        privacyAccepted: false,
        accessMode: undefined,
        safetyNoticeAccepted: false,
        partialPermissions: { ...DEFAULT_PARTIAL_PERMISSIONS },
    };
    if (typeof window === 'undefined') return defaults;
    try {
        const raw = localStorage.getItem(AI_CONFIG_KEY);
        if (!raw) return defaults;
        const parsed = JSON.parse(raw);
        const provider: AIProviderId = parsed.provider && AI_PROVIDER_PRESETS[parsed.provider as AIProviderId]
            ? parsed.provider
            : 'openrouter';

        const apiKeys: Partial<Record<AIProviderId, string>> = { ...(parsed.apiKeys || {}) };
        if (typeof parsed.apiKey === 'string' && parsed.apiKey && !apiKeys[provider]) {
            apiKeys[provider] = parsed.apiKey;
        }

        const models: Partial<Record<AIProviderId, string>> = { ...(parsed.models || {}) };
        let activeModel = typeof parsed.model === 'string' && parsed.model.trim()
            ? parsed.model.trim()
            : (models[provider] || AI_PROVIDER_PRESETS[provider].defaultModel);

        if (RETIRED_MODELS.has(activeModel)) {
            activeModel = AI_PROVIDER_PRESETS[provider].defaultModel;
            models[provider] = activeModel;
        } else if (activeModel) {
            models[provider] = activeModel;
        }

        const accessMode: AIAccessMode | undefined =
            parsed.accessMode === 'full' || parsed.accessMode === 'partial' || parsed.accessMode === 'none'
                ? parsed.accessMode
                : undefined;

        const partialPermissions: AIPartialPermissions = {
            ...DEFAULT_PARTIAL_PERMISSIONS,
            ...(parsed.partialPermissions && typeof parsed.partialPermissions === 'object' ? parsed.partialPermissions : {}),
        };

        return {
            enabled: parsed.enabled !== undefined ? Boolean(parsed.enabled) : true,
            provider,
            apiKey: apiKeys[provider] || '',
            model: activeModel,
            customEndpoint: typeof parsed.customEndpoint === 'string' ? parsed.customEndpoint : '',
            apiKeys,
            models,
            privacyAccepted: Boolean(parsed.privacyAccepted),
            accessMode,
            safetyNoticeAccepted: Boolean(parsed.safetyNoticeAccepted),
            partialPermissions,
        };
    } catch {
        return defaults;
    }
}

export function saveAIConfig(cfg: AIConfig): void {
    if (typeof window === 'undefined') return;
    try {
        localStorage.setItem(AI_CONFIG_KEY, JSON.stringify(cfg));
        window.dispatchEvent(new CustomEvent('mynotes:ai-config-changed', { detail: cfg }));
    } catch {}
}

export async function fetchAvailableModels(
    provider: AIProviderId,
    apiKey: string,
    customEndpoint?: string
): Promise<RemoteModelOption[]> {
    const preset = AI_PROVIDER_PRESETS[provider];
    let url = preset.modelsEndpoint || '';
    if (provider === 'custom' && customEndpoint) {
        url = customEndpoint.replace(/\/chat\/completions\/?$/, '/models');
    }
    if (!url) return [];

    try {
        const headers: Record<string, string> = {};
        if (apiKey.trim()) {
            headers.Authorization = `Bearer ${apiKey.trim()}`;
        }
        const res = await fetch(url, { headers });
        if (!res.ok) return [];
        const json = await res.json();
        const list: any[] = Array.isArray(json?.data) ? json.data : [];

        if (provider === 'openrouter') {
            const options: RemoteModelOption[] = [
                {
                    id: 'openrouter/free',
                    label: 'openrouter/free (Auto-router Gratis recomendado)',
                    isFree: true,
                    supportsTools: true,
                },
            ];
            for (const m of list) {
                const id = String(m?.id || '');
                if (!id || id === 'openrouter/free') continue;
                const promptCost = String(m?.pricing?.prompt ?? '');
                const isFree = id.endsWith(':free') || promptCost === '0' || promptCost === '0.0';
                const supportedParams: string[] = Array.isArray(m?.supported_parameters) ? m.supported_parameters : [];
                const supportsTools = supportedParams.includes('tools') || supportedParams.includes('tool_choice');
                const tag = isFree
                    ? (supportsTools ? ' [Gratis · Tools]' : ' [Gratis]')
                    : (supportsTools ? ' [Tools]' : '');
                options.push({
                    id,
                    label: `${id}${tag}`,
                    isFree,
                    supportsTools,
                });
            }
            options.sort((a, b) => {
                if (a.id === 'openrouter/free') return -1;
                if (b.id === 'openrouter/free') return 1;
                const scoreA = (a.isFree ? 2 : 0) + (a.supportsTools ? 1 : 0);
                const scoreB = (b.isFree ? 2 : 0) + (b.supportsTools ? 1 : 0);
                return scoreB - scoreA || a.id.localeCompare(b.id);
            });
            return options.slice(0, 120);
        }

        return list
            .map((m) => String(m?.id || '').replace(/^models\//, ''))
            .filter(Boolean)
            .sort()
            .map((id) => ({ id, label: id, supportsTools: true }));
    } catch {
        return [];
    }
}

export interface AIChoreoMeta {
    movedTaskIds: string[];
    typewriteTaskIds: string[];
    createdNoteIds: string[];
    affectedEventIds: string[];
    eventFocusDate?: string;
    affectedGoalIds: string[];
    affectedTransactionIds: string[];
}

export interface AITurnResult {
    reply: string;
    actions: string[];
    pendingCommits: Array<() => void>;
    pendingPermissions: PendingPermissionAction[];
    pendingAccessRequest?: PendingAccessRequest;
    choreoMeta: AIChoreoMeta;
}

export interface PendingAttachment {
    name: string;
    mimeType: string;
    dataUrl: string;
    isImage: boolean;
    extractedText?: string;
}

export interface ChatTurn {
    id: string;
    role: 'user' | 'assistant';
    content: string;
    attachments?: { name: string; isImage: boolean; previewUrl?: string }[];
    actions?: string[];
    error?: boolean;
}

function stripHtmlToPlain(html: string): string {
    return (html || '')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/(p|div|li|h[1-6])>/gi, '\n')
        .replace(/<[^>]+>/g, '')
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .trim();
}

function getTodayStr(): string {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}

function makeBlockId(): string {
    return `blk_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

const AI_TOOLS = [
    {
        type: 'function',
        function: {
            name: 'list_tasks',
            description: 'Lista todos los hábitos y tareas actuales del usuario con su id, título, prioridad (High, Medium, Low), recurrencia, subhábitos (subHabits) y si están completados.',
            parameters: { type: 'object', properties: {} },
        },
    },
    {
        type: 'function',
        function: {
            name: 'create_task',
            description: 'Crea un nuevo hábito o tarea (opcionalmente con subhábitos).',
            parameters: {
                type: 'object',
                properties: {
                    title: { type: 'string', description: 'Nombre del hábito o tarea' },
                    isHabit: { type: 'boolean', description: 'true para hábito recurrente, false para tarea puntual' },
                    energyLevel: { type: 'string', enum: ['High', 'Medium', 'Low'], description: 'Prioridad: High (alta), Medium (media), Low (baja)' },
                    recurrence: { type: 'string', enum: ['None', 'Daily', 'Weekly', 'Monthly', 'Once'] },
                    dueDate: { type: 'string', description: 'Fecha YYYY-MM-DD opcional' },
                    habitType: { type: 'string', enum: ['good', 'bad'] },
                    subHabits: {
                        type: 'array',
                        description: 'Lista opcional de subhábitos con title y activeDays (0=Dom..6=Sáb, vacío=diario)',
                        items: {
                            type: 'object',
                            properties: {
                                title: { type: 'string' },
                                activeDays: { type: 'array', items: { type: 'number' } },
                            },
                            required: ['title'],
                        },
                    },
                },
                required: ['title'],
            },
        },
    },
    {
        type: 'function',
        function: {
            name: 'update_task',
            description: 'Edita el nombre (title), prioridad (energyLevel), recurrencia o subhábitos (subHabits) de un hábito o tarea existente.',
            parameters: {
                type: 'object',
                properties: {
                    id: { type: 'string' },
                    title: { type: 'string', description: 'Nuevo nombre del hábito o tarea' },
                    energyLevel: { type: 'string', enum: ['High', 'Medium', 'Low'] },
                    subHabits: {
                        type: 'array',
                        description: 'Nueva lista completa de subhábitos (opcional)',
                        items: {
                            type: 'object',
                            properties: {
                                title: { type: 'string' },
                                activeDays: { type: 'array', items: { type: 'number' } },
                            },
                            required: ['title'],
                        },
                    },
                    recurrence: { type: 'string', enum: ['None', 'Daily', 'Weekly', 'Monthly', 'Once'] },
                },
                required: ['id'],
            },
        },
    },
    {
        type: 'function',
        function: {
            name: 'reprioritize_tasks',
            description: 'Reevalúa la importancia real de múltiples hábitos/tareas y CAMBIA su prioridad (High, Medium, Low) y orden: salud, hidratación, estudio, trabajo y ejercicio suelen ir en High; desarrollo secundario en Medium; ocio, videojuegos o distracciones en Low. No copies los niveles actuales sin reevaluarlos.',
            parameters: {
                type: 'object',
                properties: {
                    updates: {
                        type: 'array',
                        items: {
                            type: 'object',
                            properties: {
                                id: { type: 'string' },
                                energyLevel: { type: 'string', enum: ['High', 'Medium', 'Low'] },
                            },
                            required: ['id', 'energyLevel'],
                        },
                    },
                    orderedIds: {
                        type: 'array',
                        items: { type: 'string' },
                        description: 'Lista opcional de IDs en el orden deseado (más importantes primero)',
                    },
                },
                required: ['updates'],
            },
        },
    },
    {
        type: 'function',
        function: {
            name: 'toggle_task',
            description: 'Marca o desmarca como completado un hábito o tarea por su id.',
            parameters: {
                type: 'object',
                properties: { id: { type: 'string' } },
                required: ['id'],
            },
        },
    },
    {
        type: 'function',
        function: {
            name: 'delete_task',
            description: 'Elimina un hábito o tarea por su id.',
            parameters: {
                type: 'object',
                properties: { id: { type: 'string' } },
                required: ['id'],
            },
        },
    },
    {
        type: 'function',
        function: {
            name: 'list_notes',
            description: 'Lista todas las notas del usuario con id, título, etiquetas, si está fijada y un breve resumen.',
            parameters: { type: 'object', properties: {} },
        },
    },
    {
        type: 'function',
        function: {
            name: 'read_note',
            description: 'Lee el contenido completo de una nota (texto, checklists y contenido extraído de archivos adjuntos Word/Excel/PowerPoint/texto).',
            parameters: {
                type: 'object',
                properties: {
                    id: { type: 'string' },
                    titleQuery: { type: 'string' },
                },
            },
        },
    },
    {
        type: 'function',
        function: {
            name: 'read_attached_file',
            description: 'Abre y lee el contenido de un documento adjunto (Word .docx/.doc, Excel .xlsx/.xls/.csv, PowerPoint .pptx/.ppt o texto) que esté en una nota o adjunto en el chat.',
            parameters: {
                type: 'object',
                properties: {
                    fileName: { type: 'string', description: 'Nombre o parte del nombre del archivo (ej. Taller_Tema_4.docx)' },
                    noteTitle: { type: 'string', description: 'Título de la nota donde está adjunto el archivo (opcional)' },
                },
                required: ['fileName'],
            },
        },
    },
    {
        type: 'function',
        function: {
            name: 'create_note',
            description: 'Crea una nota nueva con texto, lista de tareas opcional, etiquetas, fijado y opcionalmente adjunta las imágenes/archivos que el usuario subió en este mensaje.',
            parameters: {
                type: 'object',
                properties: {
                    title: { type: 'string' },
                    text: { type: 'string', description: 'Texto principal de la nota' },
                    checklistItems: { type: 'array', items: { type: 'string' }, description: 'Elementos opcionales de lista de tareas' },
                    tags: { type: 'array', items: { type: 'string' } },
                    isPinned: { type: 'boolean' },
                    attachPendingMedia: { type: 'boolean', description: 'true para insertar las imágenes o archivos adjuntos del usuario en esta nota' },
                },
                required: ['title'],
            },
        },
    },
    {
        type: 'function',
        function: {
            name: 'update_note',
            description: 'Modifica una nota existente: cambiar título, fijar/desfijar, actualizar etiquetas, añadir texto o lista de tareas, o adjuntar las imágenes/archivos del chat.',
            parameters: {
                type: 'object',
                properties: {
                    id: { type: 'string' },
                    newTitle: { type: 'string' },
                    appendText: { type: 'string' },
                    appendChecklistItems: { type: 'array', items: { type: 'string' } },
                    tags: { type: 'array', items: { type: 'string' } },
                    isPinned: { type: 'boolean' },
                    attachPendingMedia: { type: 'boolean' },
                },
                required: ['id'],
            },
        },
    },
    {
        type: 'function',
        function: {
            name: 'delete_note',
            description: 'Elimina una nota por su id.',
            parameters: {
                type: 'object',
                properties: { id: { type: 'string' } },
                required: ['id'],
            },
        },
    },
    {
        type: 'function',
        function: {
            name: 'get_balance_summary',
            description: 'Obtiene el balance actual, meta de ahorro, ingresos totales, gastos totales, últimas transacciones y todas las Notas de Gastos (productos/compras anotadas en Balance).',
            parameters: { type: 'object', properties: {} },
        },
    },
    {
        type: 'function',
        function: {
            name: 'list_expense_notes',
            description: 'Lista todas las Notas de Gastos registradas en la sección Balance (productos, monto, descripción y fecha). Úsala cuando pregunten por productos o apuntes en Notas de Gastos.',
            parameters: { type: 'object', properties: {} },
        },
    },
    {
        type: 'function',
        function: {
            name: 'add_balance_transaction',
            description: 'Registra un ingreso o gasto en Balance.',
            parameters: {
                type: 'object',
                properties: {
                    type: { type: 'string', enum: ['income', 'expense'] },
                    amount: { type: 'number' },
                    description: { type: 'string' },
                    date: { type: 'string', description: 'YYYY-MM-DD' },
                },
                required: ['type', 'amount', 'description'],
            },
        },
    },
    {
        type: 'function',
        function: {
            name: 'list_goals',
            description: 'Lista todas las metas del usuario con su progreso, fecha objetivo y objetivos.',
            parameters: { type: 'object', properties: {} },
        },
    },
    {
        type: 'function',
        function: {
            name: 'create_goal',
            description: 'Crea una nueva meta (sin agregar fotos automáticamente salvo que el usuario lo pida). Tipos: general, checklist (mini tareas), calendar (check diario de X días), checklist_calendar (mini tareas + check diario), time (horas acumuladas, targetValue en minutos), streak (racha de días consecutivos con totalDays), milestone (etapas en línea de tiempo con objectives), limit (límite máximo a no superar, con targetValue y unit), collection (libros/cursos con objectives), habit_linked (automática por hábitos con linkedHabitNames y targetValue).',
            parameters: {
                type: 'object',
                properties: {
                    title: { type: 'string' },
                    description: { type: 'string' },
                    type: { type: 'string', enum: ['general', 'checklist', 'calendar', 'checklist_calendar', 'time', 'streak', 'milestone', 'limit', 'collection', 'habit_linked'], description: 'Tipo de meta' },
                    totalDays: { type: 'number', description: 'Cantidad de días para calendar, checklist_calendar o streak (ej. 21 o 30)' },
                    objectives: {
                        type: 'array',
                        items: { type: 'string' },
                        description: 'Lista de pasos/etapas/elementos para checklist, checklist_calendar, milestone o collection',
                    },
                    linkedHabitNames: {
                        type: 'array',
                        items: { type: 'string' },
                        description: 'Títulos o IDs de hábitos existentes para habit_linked',
                    },
                    targetDate: { type: 'string', description: 'YYYY-MM-DD' },
                    targetValue: { type: 'number', description: 'Meta numérica: presupuesto, minutos (para time), límite (para limit) o completados (para habit_linked)' },
                    unit: { type: 'string' },
                },
                required: ['title'],
            },
        },
    },
    {
        type: 'function',
        function: {
            name: 'update_goal_progress',
            description: 'Actualiza el progreso o valor actual de una meta existente.',
            parameters: {
                type: 'object',
                properties: {
                    id: { type: 'string' },
                    progress: { type: 'number', description: '0 a 100' },
                    currentValue: { type: 'number' },
                },
                required: ['id'],
            },
        },
    },
    {
        type: 'function',
        function: {
            name: 'add_goal_image',
            description: 'Añade una imagen a una meta existente (buscando una imagen en internet con query o adjuntando las imágenes que subió el usuario con attachPendingMedia: true).',
            parameters: {
                type: 'object',
                properties: {
                    id: { type: 'string', description: 'ID o título exacto de la meta' },
                    query: { type: 'string', description: 'Término en inglés o español para buscar una foto en internet (Wikimedia Commons)' },
                    attachPendingMedia: { type: 'boolean', description: 'true para añadir las imágenes adjuntadas por el usuario en este mensaje' },
                },
                required: ['id'],
            },
        },
    },
    {
        type: 'function',
        function: {
            name: 'list_events',
            description: 'Lista los eventos/citas del calendario.',
            parameters: { type: 'object', properties: {} },
        },
    },
    {
        type: 'function',
        function: {
            name: 'create_event',
            description: 'Crea un evento o cita en el calendario.',
            parameters: {
                type: 'object',
                properties: {
                    title: { type: 'string' },
                    date: { type: 'string', description: 'YYYY-MM-DD' },
                    time: { type: 'string', description: 'HH:MM en formato 24h opcional' },
                    description: { type: 'string' },
                },
                required: ['title', 'date'],
            },
        },
    },
    {
        type: 'function',
        function: {
            name: 'update_event',
            description: 'Mueve (cambia fecha u hora) o edita un evento/cita existente del calendario.',
            parameters: {
                type: 'object',
                properties: {
                    id: { type: 'string', description: 'ID o título exacto del evento' },
                    title: { type: 'string', description: 'Nuevo título opcional' },
                    date: { type: 'string', description: 'Nueva fecha YYYY-MM-DD opcional' },
                    time: { type: 'string', description: 'Nueva hora HH:MM opcional' },
                    description: { type: 'string', description: 'Nueva descripción opcional' },
                },
                required: ['id'],
            },
        },
    },
    {
        type: 'function',
        function: {
            name: 'delete_event',
            description: 'Elimina un evento/cita del calendario por su ID o título.',
            parameters: {
                type: 'object',
                properties: {
                    id: { type: 'string', description: 'ID o título exacto del evento a eliminar' },
                },
                required: ['id'],
            },
        },
    },
    {
        type: 'function',
        function: {
            name: 'create_office_document',
            description: 'Crea un documento Word (.docx), hoja de cálculo Excel (.xlsx) o presentación PowerPoint (.pptx) real y lo adjunta en una nota.',
            parameters: {
                type: 'object',
                properties: {
                    docType: { type: 'string', enum: ['word', 'excel', 'powerpoint'], description: 'Tipo de documento' },
                    title: { type: 'string', description: 'Título del documento' },
                    content: { type: 'string', description: 'Texto completo (para Word o filas separadas por | para Excel)' },
                    rows: {
                        type: 'array',
                        description: 'Para Excel: matriz de filas y celdas (ej. [["Producto","Precio"],["Pan","2.50"]])',
                        items: { type: 'array', items: { type: 'string' } },
                    },
                    slides: {
                        type: 'array',
                        description: 'Para PowerPoint: lista de diapositivas con title, body y bullets',
                        items: {
                            type: 'object',
                            properties: {
                                title: { type: 'string' },
                                body: { type: 'string' },
                                bullets: { type: 'array', items: { type: 'string' } },
                            },
                        },
                    },
                    noteTitle: { type: 'string', description: 'Título de nota existente o nueva donde adjuntar el archivo' },
                },
                required: ['docType', 'title'],
            },
        },
    },
    {
        type: 'function',
        function: {
            name: 'search_and_insert_web_image',
            description: 'Busca una imagen en internet y la inserta directamente en una nota nueva o existente.',
            parameters: {
                type: 'object',
                properties: {
                    query: { type: 'string', description: 'Término de búsqueda en inglés o español (ej. "solar system", "eiffel tower")' },
                    noteTitle: { type: 'string', description: 'Título de la nota existente o nueva donde insertar la imagen' },
                },
                required: ['query'],
            },
        },
    },
    {
        type: 'function',
        function: {
            name: 'search_web',
            description: 'Busca información verificada en internet (PubMed/NIH para salud y ciencia, Wikipedia y DuckDuckGo) antes de responder preguntas de salud, nutrición, entrenamiento, sueño, ciencia o datos actuales.',
            parameters: {
                type: 'object',
                properties: {
                    query: { type: 'string', description: 'Consulta clara de búsqueda (para PubMed/salud funciona mejor en inglés o términos médicos claros)' },
                    topic: { type: 'string', enum: ['health_science', 'general'], description: 'Usa health_science para salud, nutrición, ejercicio, sueño o ciencia' },
                },
                required: ['query'],
            },
        },
    },
    {
        type: 'function',
        function: {
            name: 'schedule_reminder',
            description: 'Programa una notificación de recordatorio dentro de la app para una hora específica o en X minutos.',
            parameters: {
                type: 'object',
                properties: {
                    title: { type: 'string', description: 'Título del recordatorio' },
                    body: { type: 'string', description: 'Mensaje adicional opcional' },
                    date: { type: 'string', description: 'Fecha YYYY-MM-DD (por defecto hoy)' },
                    time: { type: 'string', description: 'Hora HH:MM en formato 24h (ej. 16:30)' },
                    minutesFromNow: { type: 'number', description: 'Minutos desde ahora (ej. 15 para recordar en 15 minutos)' },
                },
                required: ['title'],
            },
        },
    },
    {
        type: 'function',
        function: {
            name: 'save_memory',
            description: 'Guarda un recuerdo importante del usuario para futuras conversaciones (ej. "el viernes tengo cita", preferencias, rutinas). Para datos cortos usa text (<=160 chars). Si el usuario pide recordar información extensa (listas, planes, varios párrafos), envía también detailedContent y se creará una Nota de memoria con puntero corto. Si menciona un día o fecha ("el viernes", "el 25"), calcula y pasa triggerDate en formato YYYY-MM-DD para que se active automáticamente ese día.',
            parameters: {
                type: 'object',
                properties: {
                    text: { type: 'string', description: 'Resumen corto del recuerdo (máx 160 caracteres)' },
                    triggerDate: { type: 'string', description: 'Fecha disparadora opcional YYYY-MM-DD (ej. próximo viernes)' },
                    triggerTime: { type: 'string', description: 'Hora opcional HH:MM 24h para la notificación (por defecto 09:00)' },
                    detailedTitle: { type: 'string', description: 'Título de la nota de memoria si hay contenido extenso' },
                    detailedContent: { type: 'string', description: 'Contenido completo si el usuario pidió recordar algo extenso (se guarda como Nota de memoria)' },
                },
                required: ['text'],
            },
        },
    },
    {
        type: 'function',
        function: {
            name: 'delete_memory',
            description: 'Olvida o elimina un recuerdo guardado del asistente cuando el usuario lo pida.',
            parameters: {
                type: 'object',
                properties: {
                    query: { type: 'string', description: 'ID o texto/palabra clave del recuerdo a olvidar' },
                },
                required: ['query'],
            },
        },
    },
];

function escapeHtmlBasic(str: string): string {
    return str
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

function markdownTextToNoteHtml(text: string): string {
    const lines = String(text || '').split(/\r?\n/);
    const htmlLines = lines.map((rawLine) => {
        let line = escapeHtmlBasic(rawLine);
        const h3 = line.match(/^###\s+(.+)$/);
        const h2 = line.match(/^##\s+(.+)$/);
        const h1 = line.match(/^#\s+(.+)$/);
        const formatInline = (s: string) =>
            s
                .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
                .replace(/__([^_]+)__/g, '<strong>$1</strong>')
                .replace(/\*([^*\n]+)\*/g, '<em>$1</em>');

        if (h3) return `<h3><strong>${formatInline(h3[1])}</strong></h3>`;
        if (h2) return `<h2><strong>${formatInline(h2[1])}</strong></h2>`;
        if (h1) return `<h1><strong>${formatInline(h1[1])}</strong></h1>`;
        return formatInline(line);
    });
    return `<p>${htmlLines.join('<br>')}</p>`;
}

function buildAttachmentBlocks(pendingAttachments: PendingAttachment[]): NoteBlock[] {
    return pendingAttachments.map((att) => {
        if (att.isImage) {
            return {
                id: makeBlockId(),
                type: 'image',
                content: att.dataUrl,
                lastUpdated: Date.now(),
            };
        }
        return {
            id: makeBlockId(),
            type: 'file',
            content: {
                name: att.name,
                url: att.dataUrl,
                type: att.mimeType || 'application/octet-stream',
            },
            lastUpdated: Date.now(),
        };
    });
}

async function executeTool(
    name: string,
    args: any,
    pendingAttachments: PendingAttachment[],
    actionLog: string[],
    pendingCommits: Array<() => void>,
    pendingPermissions: PendingPermissionAction[],
    pendingCreatedNotes: Array<{ id: string; title: string; blocks: NoteBlock[] }>,
    choreoMeta: AIChoreoMeta,
    canAccessNotes = true
): Promise<any> {
    const st = useStore.getState();

    switch (name) {
        case 'list_tasks': {
            const todayStr = getTodayStr();
            return (st.tasks || []).map((t) => ({
                id: t.id,
                title: t.title,
                isHabit: !!t.isHabit,
                energyLevel: t.energyLevel,
                recurrence: t.recurrence,
                completed: t.completed,
                completedToday: (t.completedDates || []).includes(todayStr),
                partialToday: (t.partialCompletedDates || []).includes(todayStr),
                ...(Array.isArray(t.subHabits) && t.subHabits.length > 0
                    ? {
                          subHabits: t.subHabits.map((sh) => ({
                              id: sh.id,
                              title: sh.title,
                              activeDays: sh.activeDays || [],
                              completedToday: (sh.completedDates || []).includes(todayStr),
                          })),
                      }
                    : {}),
            }));
        }
        case 'create_task': {
            const energy: EnergyLevel = (['High', 'Medium', 'Low'].includes(args?.energyLevel) ? args.energyLevel : 'Medium');
            const isHabit = args?.isHabit !== undefined ? Boolean(args.isHabit) : true;
            const rec: RecurrenceType = (['None', 'Daily', 'Weekly', 'Monthly', 'Once'].includes(args?.recurrence)
                ? args.recurrence
                : (isHabit ? 'Daily' : 'None'));
            const title = String(args?.title || 'Nuevo hábito');
            const parsedSubHabits = Array.isArray(args?.subHabits)
                ? args.subHabits
                      .filter((s: any) => s && String(s.title || '').trim())
                      .map((s: any, i: number) => ({
                          id: `sh_${Date.now()}_${i}`,
                          title: String(s.title).trim(),
                          activeDays: Array.isArray(s.activeDays) ? s.activeDays.map(Number).filter((d: number) => d >= 0 && d <= 6) : [],
                          completedDates: [] as string[],
                      }))
                : undefined;
            choreoMeta.movedTaskIds.push('__pending_task__');
            pendingCommits.push(() => {
                const beforeIds = new Set((useStore.getState().tasks || []).map((t) => t.id));
                useStore.getState().addTask({
                    title,
                    energyLevel: energy,
                    projectId: 'inbox',
                    recurrence: rec,
                    dueDate: args?.dueDate || undefined,
                    isHabit,
                    habitType: args?.habitType === 'bad' ? 'bad' : 'good',
                    photos: [],
                    completionTimes: [],
                    ...(parsedSubHabits && parsedSubHabits.length > 0 ? { subHabits: parsedSubHabits } : {}),
                });
                const added = (useStore.getState().tasks || []).find((t) => !beforeIds.has(t.id));
                if (added) {
                    choreoMeta.movedTaskIds.push(added.id);
                    choreoMeta.typewriteTaskIds.push(added.id);
                }
            });
            actionLog.push(`Hábito/tarea creado: "${title}" (${energy})`);
            return { ok: true };
        }
        case 'update_task': {
            const rawKey = String(args?.id || '').trim();
            const normalizeText = (s: string) =>
                s
                    .normalize('NFD')
                    .replace(/[\u0300-\u036f]/g, '')
                    .toLowerCase()
                    .trim();
            const findTaskByKey = (tasks: typeof st.tasks, key: string) => {
                const trimmed = key.trim();
                if (!trimmed) return undefined;
                const exact = tasks.find((t) => t.id === trimmed || t.title.toLowerCase().trim() === trimmed.toLowerCase());
                if (exact) return exact;
                const norm = normalizeText(trimmed);
                const normExact = tasks.find((t) => normalizeText(t.title) === norm);
                if (normExact) return normExact;
                if (norm.length >= 4) {
                    const partials = tasks.filter((t) => normalizeText(t.title).includes(norm) || norm.includes(normalizeText(t.title)));
                    if (partials.length === 1) return partials[0];
                }
                return undefined;
            };
            const normalizeEnergy = (val: unknown): EnergyLevel | null => {
                const v = normalizeText(String(val || ''));
                if (['high', 'alta', 'alto', 'urgent', 'urgente', 'prioridad alta'].includes(v)) return 'High';
                if (['medium', 'media', 'medio', 'normal', 'prioridad media'].includes(v)) return 'Medium';
                if (['low', 'baja', 'bajo', 'prioridad baja'].includes(v)) return 'Low';
                return null;
            };

            const existing = findTaskByKey(st.tasks || [], rawKey);
            if (!existing) return { ok: false, error: 'Hábito/tarea no encontrado' };
            const targetId = existing.id;
            const updates: any = { lastUpdated: Date.now() };
            if (args?.title && String(args.title).trim()) {
                updates.title = String(args.title).trim();
                choreoMeta.typewriteTaskIds.push(targetId);
            }
            if (Array.isArray(args?.subHabits)) {
                updates.subHabits = args.subHabits
                    .filter((s: any) => s && String(s.title || '').trim())
                    .map((s: any, i: number) => ({
                        id: s.id || `sh_${Date.now()}_${i}`,
                        title: String(s.title).trim(),
                        activeDays: Array.isArray(s.activeDays) ? s.activeDays.map(Number).filter((d: number) => d >= 0 && d <= 6) : [],
                        completedDates: Array.isArray(s.completedDates) ? s.completedDates : [],
                    }));
            }
            const normEnergy = normalizeEnergy(args?.energyLevel ?? args?.priority);
            if (normEnergy) {
                updates.energyLevel = normEnergy;
                choreoMeta.movedTaskIds.push(targetId);
            }
            if (['None', 'Daily', 'Weekly', 'Monthly', 'Once'].includes(args?.recurrence)) {
                updates.recurrence = args.recurrence;
            }
            pendingCommits.push(() => {
                useStore.getState().updateTask(targetId, updates);
            });
            actionLog.push(`Hábito actualizado: "${updates.title || existing.title}"`);
            return { ok: true };
        }
        case 'reprioritize_tasks': {
            const normalizeText = (s: string) =>
                s
                    .normalize('NFD')
                    .replace(/[\u0300-\u036f]/g, '')
                    .toLowerCase()
                    .trim();
            const findTaskByKey = (tasks: typeof st.tasks, key: string) => {
                const trimmed = key.trim();
                if (!trimmed) return undefined;
                const exact = tasks.find((t) => t.id === trimmed || t.title.toLowerCase().trim() === trimmed.toLowerCase());
                if (exact) return exact;
                const norm = normalizeText(trimmed);
                const normExact = tasks.find((t) => normalizeText(t.title) === norm);
                if (normExact) return normExact;
                if (norm.length >= 4) {
                    const partials = tasks.filter((t) => normalizeText(t.title).includes(norm) || norm.includes(normalizeText(t.title)));
                    if (partials.length === 1) return partials[0];
                }
                return undefined;
            };
            const normalizeEnergy = (val: unknown): EnergyLevel | null => {
                const v = normalizeText(String(val || ''));
                if (['high', 'alta', 'alto', 'urgent', 'urgente', 'prioridad alta'].includes(v)) return 'High';
                if (['medium', 'media', 'medio', 'normal', 'prioridad media'].includes(v)) return 'Medium';
                if (['low', 'baja', 'bajo', 'prioridad baja'].includes(v)) return 'Low';
                return null;
            };

            const rawUpdates: Array<any> = Array.isArray(args?.updates) ? args.updates : [];
            const updateMap = new Map<string, EnergyLevel>();
            const currentTasks = st.tasks || [];
            for (const u of rawUpdates) {
                const rawKey = String(u?.id ?? u?.title ?? u?.name ?? '').trim();
                const energy = normalizeEnergy(u?.energyLevel ?? u?.priority ?? u?.level);
                if (!rawKey || !energy) continue;
                const match = findTaskByKey(currentTasks, rawKey);
                if (match) {
                    updateMap.set(match.id, energy);
                    if (!choreoMeta.movedTaskIds.includes(match.id)) {
                        choreoMeta.movedTaskIds.push(match.id);
                    }
                }
            }
            // Fallback if model passed { high: [...], medium: [...], low: [...] }
            for (const [groupKey, energy] of [['high', 'High'], ['medium', 'Medium'], ['low', 'Low']] as const) {
                const arr = args?.[groupKey];
                if (Array.isArray(arr)) {
                    for (const item of arr) {
                        const rawKey = String(typeof item === 'string' ? item : item?.id ?? item?.title ?? '').trim();
                        const match = findTaskByKey(currentTasks, rawKey);
                        if (match) {
                            updateMap.set(match.id, energy);
                            if (!choreoMeta.movedTaskIds.includes(match.id)) {
                                choreoMeta.movedTaskIds.push(match.id);
                            }
                        }
                    }
                }
            }

            const rawOrderedIds: string[] = Array.isArray(args?.orderedIds) ? args.orderedIds : [];
            const matchedOrderedIds: string[] = [];
            for (const rawId of rawOrderedIds) {
                const match = findTaskByKey(currentTasks, String(rawId || ''));
                if (match && !matchedOrderedIds.includes(match.id)) {
                    matchedOrderedIds.push(match.id);
                    if (!choreoMeta.movedTaskIds.includes(match.id)) {
                        choreoMeta.movedTaskIds.push(match.id);
                    }
                }
            }

            if (updateMap.size === 0 && matchedOrderedIds.length === 0) {
                return {
                    ok: false,
                    updatedCount: 0,
                    error: 'No se actualizó ningún hábito porque ningún id/título coincidió o faltó updates. Llama de nuevo a reprioritize_tasks pasando updates: [{ id: "<título exacto del hábito>", energyLevel: "High" | "Medium" | "Low" }] usando los títulos exactos de list_tasks.',
                };
            }

            pendingCommits.push(() => {
                const latest = useStore.getState().tasks || [];
                let nextTasks = latest.map((t) =>
                    updateMap.has(t.id)
                        ? { ...t, energyLevel: updateMap.get(t.id)!, lastUpdated: Date.now() }
                        : t
                );
                if (matchedOrderedIds.length > 0) {
                    const posMap = new Map<string, number>();
                    matchedOrderedIds.forEach((id, idx) => posMap.set(id, idx));
                    nextTasks = [...nextTasks].sort((a, b) => {
                        const pa = posMap.has(a.id) ? posMap.get(a.id)! : Number.MAX_SAFE_INTEGER;
                        const pb = posMap.has(b.id) ? posMap.get(b.id)! : Number.MAX_SAFE_INTEGER;
                        return pa - pb;
                    });
                }
                useStore.setState({ tasks: nextTasks });
            });
            const totalAffected = Math.max(updateMap.size, matchedOrderedIds.length);
            actionLog.push(`${totalAffected} hábito(s)/tarea(s) priorizados`);
            return { ok: true, updatedCount: totalAffected };
        }
        case 'toggle_task': {
            const rawKey = String(args?.id || '').trim();
            const match = (st.tasks || []).find((t) => t.id === rawKey || t.title.toLowerCase().trim() === rawKey.toLowerCase());
            if (match) {
                pendingCommits.push(() => {
                    useStore.getState().toggleTask(match.id);
                });
                actionLog.push(`Estado actualizado: "${match.title}"`);
                return { ok: true };
            }
            return { ok: false, error: 'id requerido' };
        }
        case 'delete_task': {
            const rawKey = String(args?.id || '').trim();
            const match = (st.tasks || []).find((t) => t.id === rawKey || t.title.toLowerCase().trim() === rawKey.toLowerCase());
            if (match) {
                pendingCommits.push(() => {
                    useStore.getState().deleteTask(match.id);
                });
                actionLog.push(`Hábito/tarea eliminado: "${match.title}"`);
                return { ok: true };
            }
            return { ok: false, error: 'id requerido' };
        }
        case 'list_notes': {
            return (st.notes || []).map((n) => {
                const firstText = (n.blocks || [])
                    .filter((b) => b.type === 'text' && typeof b.content === 'string')
                    .map((b) => stripHtmlToPlain(b.content))
                    .join(' ')
                    .slice(0, 140);
                return {
                    id: n.id,
                    title: n.title,
                    isPinned: !!n.isPinned,
                    tags: n.tags || [],
                    blockCount: (n.blocks || []).length,
                    preview: firstText,
                };
            });
        }
        case 'read_note': {
            const notes = st.notes || [];
            const found = args?.id
                ? notes.find((n) => n.id === args.id)
                : notes.find((n) => n.title.toLowerCase().includes(String(args?.titleQuery || '').toLowerCase()));
            if (!found) return { error: 'Nota no encontrada' };
            return {
                id: found.id,
                title: found.title,
                isPinned: !!found.isPinned,
                tags: found.tags || [],
                blocks: await Promise.all((found.blocks || []).map(async (b) => {
                    if (b.type === 'text') {
                        const html = String(b.content || '');
                        const inlineFiles: Array<{ name: string; extractedText?: string }> = [];
                        if (typeof DOMParser !== 'undefined' && (html.includes('data-inline-file') || html.includes('data-file-card'))) {
                            try {
                                const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
                                const cards = Array.from(doc.querySelectorAll('[data-inline-file], [data-file-card]'));
                                for (const card of cards) {
                                    const fName = card.getAttribute('data-file-name') || card.querySelector('[data-file-title]')?.textContent || 'archivo';
                                    const fUrl = card.getAttribute('data-file-url') || '';
                                    const fDrive = card.getAttribute('data-drive-id') || '';
                                    const extText = await extractReadableTextFromUri(fUrl, fName, fDrive || undefined);
                                    inlineFiles.push({
                                        name: fName,
                                        ...(extText ? { extractedText: extText } : {}),
                                    });
                                }
                            } catch {}
                        }
                        return {
                            id: b.id,
                            type: 'text',
                            text: stripHtmlToPlain(html),
                            ...(inlineFiles.length > 0 ? { inlineFiles } : {}),
                        };
                    }
                    if (b.type === 'task-list') return { id: b.id, type: 'task-list', content: b.content };
                    if (b.type === 'file') {
                        const fileName = b.content?.name || 'archivo';
                        const fileUrl = b.content?.url || '';
                        const extracted = await extractReadableTextFromUri(fileUrl, fileName, b.driveFileId);
                        return {
                            id: b.id,
                            type: 'file',
                            name: fileName,
                            ...(extracted ? { extractedText: extracted } : {}),
                        };
                    }
                    return { id: b.id, type: b.type };
                })),
            };
        }
        case 'read_attached_file': {
            const qName = String(args?.fileName || '').toLowerCase().trim();
            const qNote = String(args?.noteTitle || '').toLowerCase().trim();
            const pendingHit = pendingAttachments.find((a) => !qName || a.name.toLowerCase().includes(qName));
            if (pendingHit?.extractedText) {
                return { fileName: pendingHit.name, extractedText: pendingHit.extractedText };
            }
            const candidateNotes = (st.notes || []).filter((n) => !qNote || (n.title || '').toLowerCase().includes(qNote));
            for (const n of candidateNotes) {
                for (const b of n.blocks || []) {
                    if (b.type === 'file') {
                        const fName = String(b.content?.name || '');
                        if (!qName || fName.toLowerCase().includes(qName)) {
                            const text = await extractReadableTextFromUri(b.content?.url || '', fName, b.driveFileId);
                            if (text) return { noteTitle: n.title, fileName: fName, extractedText: text };
                        }
                    } else if (b.type === 'text' && typeof b.content === 'string' && (b.content.includes('data-inline-file') || b.content.includes('data-file-card')) && typeof DOMParser !== 'undefined') {
                        const doc = new DOMParser().parseFromString(`<div>${b.content}</div>`, 'text/html');
                        for (const card of Array.from(doc.querySelectorAll('[data-inline-file], [data-file-card]'))) {
                            const fName = card.getAttribute('data-file-name') || card.querySelector('[data-file-title]')?.textContent || '';
                            if (!qName || fName.toLowerCase().includes(qName)) {
                                const fUrl = card.getAttribute('data-file-url') || '';
                                const fDrive = card.getAttribute('data-drive-id') || '';
                                const text = await extractReadableTextFromUri(fUrl, fName, fDrive || undefined);
                                if (text) return { noteTitle: n.title, fileName: fName, extractedText: text };
                            }
                        }
                    }
                }
            }
            return { error: `No se pudo extraer texto de "${args?.fileName || 'archivo'}". Verifica que el archivo esté descargado en el dispositivo o sea .docx/.xlsx/.pptx/.txt/.csv.` };
        }
        case 'create_note': {
            const blocks: NoteBlock[] = [];
            if (args?.text) {
                blocks.push({ id: makeBlockId(), type: 'text', content: markdownTextToNoteHtml(String(args.text)), lastUpdated: Date.now() });
            }
            if (Array.isArray(args?.checklistItems) && args.checklistItems.length > 0) {
                blocks.push({
                    id: makeBlockId(),
                    type: 'task-list',
                    content: {
                        items: args.checklistItems.map((txt: string, i: number) => ({
                            id: `item_${Date.now()}_${i}`,
                            text: String(txt),
                            checked: false,
                        })),
                    },
                    lastUpdated: Date.now(),
                });
            }
            if (args?.attachPendingMedia && pendingAttachments.length > 0) {
                blocks.push(...buildAttachmentBlocks(pendingAttachments));
            }
            if (blocks.length === 0) {
                blocks.push({ id: makeBlockId(), type: 'text', content: '', lastUpdated: Date.now() });
            }
            const noteId = `note_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
            const noteTitle = String(args?.title || 'Nueva nota');
            const nowIso = new Date().toISOString();
            const createdNote = {
                id: noteId,
                title: noteTitle,
                blocks,
                tags: Array.isArray(args?.tags) ? args.tags.map(String) : [],
                isPinned: Boolean(args?.isPinned),
                createdAt: nowIso,
                lastUpdated: Date.now(),
            };
            choreoMeta.createdNoteIds.push(noteId);
            pendingCreatedNotes.push(createdNote);
            pendingCommits.push(() => {
                useStore.setState((s) => ({
                    notes: [createdNote, ...(s.notes || [])],
                }));
            });
            actionLog.push(`Nota creada: "${noteTitle}"`);
            return { ok: true, id: noteId, title: noteTitle };
        }
        case 'update_note': {
            const rawId = String(args?.id || '').trim();
            const target = (st.notes || []).find(
                (n) =>
                    n.id === rawId ||
                    (n.title || '').toLowerCase() === rawId.toLowerCase() ||
                    (rawId.length >= 3 && (n.title || '').toLowerCase().includes(rawId.toLowerCase()))
            );
            if (!target) return { ok: false, error: 'Nota no encontrada' };
            const nextBlocks: NoteBlock[] = [...(target.blocks || [])];
            if (args?.appendText) {
                nextBlocks.push({
                    id: makeBlockId(),
                    type: 'text',
                    content: markdownTextToNoteHtml(String(args.appendText)),
                    lastUpdated: Date.now(),
                });
            }
            if (Array.isArray(args?.appendChecklistItems) && args.appendChecklistItems.length > 0) {
                nextBlocks.push({
                    id: makeBlockId(),
                    type: 'task-list',
                    content: {
                        items: args.appendChecklistItems.map((txt: string, i: number) => ({
                            id: `item_${Date.now()}_${i}`,
                            text: String(txt),
                            checked: false,
                        })),
                    },
                    lastUpdated: Date.now(),
                });
            }
            if (args?.attachPendingMedia && pendingAttachments.length > 0) {
                nextBlocks.push(...buildAttachmentBlocks(pendingAttachments));
            }
            const nextTitle = args?.newTitle ? String(args.newTitle) : target.title;
            const targetId = target.id;
            const nextTags = Array.isArray(args?.tags) ? args.tags.map(String) : undefined;
            const nextPinned = args?.isPinned !== undefined ? Boolean(args.isPinned) : undefined;
            choreoMeta.createdNoteIds.push(targetId);
            pendingCommits.push(() => {
                const live = useStore.getState();
                live.updateNote(targetId, nextTitle, nextBlocks);
                if (nextTags !== undefined || nextPinned !== undefined) {
                    useStore.setState((s) => ({
                        notes: s.notes.map((n) =>
                            n.id === targetId
                                ? {
                                    ...n,
                                    ...(nextTags !== undefined ? { tags: nextTags } : {}),
                                    ...(nextPinned !== undefined ? { isPinned: nextPinned } : {}),
                                    lastUpdated: Date.now(),
                                }
                                : n
                        ),
                    }));
                }
            });
            actionLog.push(`Nota actualizada: "${nextTitle}"`);
            return { ok: true, id: targetId, title: nextTitle };
        }
        case 'delete_note': {
            if (args?.id) {
                st.deleteNote(String(args.id));
                actionLog.push('Nota eliminada');
                return { ok: true };
            }
            return { ok: false, error: 'id requerido' };
        }
        case 'get_balance_summary': {
            const txs = st.transactions || [];
            const expNotes = st.expenseNotes || [];
            const balance = computeNetBalance(txs);
            const income = txs.filter((t) => t.type === 'income').reduce((s, t) => s + (Number(t.amount) || 0), 0);
            const expenses = txs.filter((t) => t.type === 'expense').reduce((s, t) => s + (Number(t.amount) || 0), 0);
            return {
                netBalance: balance,
                savingsGoal: st.savingsGoal || 0,
                totalIncome: Number(income.toFixed(2)),
                totalExpenses: Number(expenses.toFixed(2)),
                recentTransactions: txs.slice(-10).reverse().map((t) => ({
                    date: t.date,
                    type: t.type,
                    amount: t.amount,
                    description: t.description,
                })),
                expenseNotes: expNotes.map((en) => ({
                    id: en.id,
                    productOrTitle: en.title,
                    description: en.description || '',
                    amount: en.amount,
                    date: en.createdAt ? new Date(en.createdAt).toISOString().split('T')[0] : '',
                })),
            };
        }
        case 'list_expense_notes': {
            const expNotes = st.expenseNotes || [];
            return {
                count: expNotes.length,
                expenseNotes: expNotes.map((en) => ({
                    id: en.id,
                    productOrTitle: en.title,
                    description: en.description || '',
                    amount: en.amount,
                    date: en.createdAt ? new Date(en.createdAt).toISOString().split('T')[0] : '',
                })),
            };
        }
        case 'add_balance_transaction': {
            const amount = Number(args?.amount);
            if (!amount || amount <= 0) return { ok: false, error: 'Monto inválido' };
            const txPayload = {
                type: (args?.type === 'income' ? 'income' : 'expense') as 'income' | 'expense',
                amount,
                description: String(args?.description || 'Movimiento IA'),
                date: String(args?.date || getTodayStr()),
                currency: '$',
            };
            pendingCommits.push(() => {
                const live = useStore.getState();
                live.addTransaction(txPayload);
                const newest = useStore.getState().transactions?.[0];
                if (newest?.id && !choreoMeta.affectedTransactionIds.includes(newest.id)) {
                    choreoMeta.affectedTransactionIds.push(newest.id);
                }
            });
            if (choreoMeta.affectedTransactionIds.length === 0) {
                choreoMeta.affectedTransactionIds.push('__pending_tx__');
            }
            actionLog.push(`${args?.type === 'income' ? 'Ingreso' : 'Gasto'} registrado: $${amount}`);
            return { ok: true };
        }
        case 'list_goals': {
            return (st.goals || []).map((g) => ({
                id: g.id,
                title: g.title,
                description: g.description,
                progress: g.progress,
                targetDate: g.targetDate,
                currentValue: g.currentValue,
                targetValue: g.targetValue,
                unit: g.unit,
            }));
        }
        case 'create_goal': {
            const rawType = String(args?.type || '').trim();
            const isSpecializedDirect = ['time', 'streak', 'milestone', 'limit', 'collection', 'habit_linked'].includes(rawType);
            const isChecklistCal = rawType === 'checklist_calendar';
            const isCalendar = isChecklistCal || rawType === 'calendar' || rawType === 'streak' || (!isSpecializedDirect && ((typeof args?.totalDays === 'number' && args.totalDays > 0) || (typeof args?.unit === 'string' && /d[ií]as|days/i.test(args.unit))));
            const isChecklist = isChecklistCal || rawType === 'checklist' || rawType === 'milestone' || rawType === 'collection' || (!isSpecializedDirect && Array.isArray(args?.objectives) && args.objectives.length > 0 && !isCalendar);
            const totalDays = isCalendar ? Math.max(1, Number(args?.totalDays || args?.targetValue || (rawType === 'streak' ? 21 : 30))) : undefined;
            const parsedObjectives = Array.isArray(args?.objectives)
                ? args.objectives
                      .map((o: any, i: number) => ({
                          id: `obj_${Date.now()}_${i}`,
                          title: String(typeof o === 'string' ? o : o?.title || '').trim(),
                          completed: false,
                          ...(typeof o === 'object' && o?.dueDate ? { dueDate: String(o.dueDate) } : {}),
                          ...(typeof o === 'object' && o?.target ? { target: Number(o.target), current: 0 } : {}),
                      }))
                      .filter((o: any) => o.title)
                : [];
            let computedTargetDate = args?.targetDate ? String(args.targetDate) : getTodayStr();
            if (isCalendar && totalDays && !args?.targetDate) {
                const d = new Date();
                d.setDate(d.getDate() + totalDays - 1);
                computedTargetDate = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
            }
            const resolvedType = isSpecializedDirect
                ? rawType
                : isChecklistCal
                ? 'checklist_calendar'
                : isCalendar
                ? 'calendar'
                : isChecklist
                ? 'checklist'
                : args?.targetValue
                ? 'numeric'
                : 'general';

            const linkedHabitIds: string[] = [];
            if (resolvedType === 'habit_linked' && Array.isArray(args?.linkedHabitNames)) {
                for (const rawName of args.linkedHabitNames) {
                    const q = String(rawName || '').trim().toLowerCase();
                    if (!q) continue;
                    const found = (st.tasks || []).find(
                        (tk) => tk.id === rawName || tk.title.toLowerCase().trim() === q || tk.title.toLowerCase().includes(q)
                    );
                    if (found && !linkedHabitIds.includes(found.id)) linkedHabitIds.push(found.id);
                }
            }

            const numericTarget = args?.targetValue
                ? Number(args.targetValue)
                : resolvedType === 'time'
                ? 1200
                : resolvedType === 'limit'
                ? 150
                : resolvedType === 'habit_linked'
                ? 30
                : undefined;

            const goalPayload: any = {
                title: String(args?.title || 'Nueva meta'),
                description: String(args?.description || ''),
                targetDate: computedTargetDate,
                photos: [],
                type: resolvedType,
                ...(parsedObjectives.length > 0 ? { objectives: parsedObjectives } : {}),
                ...(isCalendar
                    ? { totalDays, completedDates: [] }
                    : numericTarget !== undefined
                    ? { targetValue: numericTarget, currentValue: 0, unit: resolvedType === 'time' ? 'min' : String(args?.unit || '') }
                    : {}),
                ...(resolvedType === 'habit_linked' ? { linkedHabitIds } : {}),
            };
            pendingCommits.push(() => {
                const beforeIds = new Set((useStore.getState().goals || []).map((g) => g.id));
                useStore.getState().addGoal(goalPayload);
                const created = (useStore.getState().goals || []).find((g) => !beforeIds.has(g.id));
                if (created?.id && !choreoMeta.affectedGoalIds.includes(created.id)) {
                    choreoMeta.affectedGoalIds.push(created.id);
                }
            });
            if (choreoMeta.affectedGoalIds.length === 0) {
                choreoMeta.affectedGoalIds.push('__pending_goal__');
            }
            actionLog.push(`Meta creada: "${args?.title}"`);
            return { ok: true };
        }
        case 'add_goal_image': {
            const rawGoalId = String(args?.id || '').trim();
            const matchedGoal = (st.goals || []).find(
                (g) => g.id === rawGoalId || g.title.toLowerCase() === rawGoalId.toLowerCase() || g.title.toLowerCase().includes(rawGoalId.toLowerCase())
            );
            if (!matchedGoal) return { ok: false, error: 'Meta no encontrada' };
            const photosToAdd: string[] = [];
            if (args?.attachPendingMedia && pendingAttachments.length > 0) {
                pendingAttachments.filter((a) => a.isImage && a.dataUrl).forEach((a) => photosToAdd.push(a.dataUrl));
            }
            const query = String(args?.query || '').trim();
            if (photosToAdd.length === 0 && query) {
                try {
                    const searchUrl = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(query)}&gsrlimit=8&prop=imageinfo&iiprop=url|mime&iiurlwidth=1000&format=json&origin=*`;
                    const resp = await fetch(searchUrl);
                    if (resp.ok) {
                        const json = await resp.json();
                        const pages = Object.values(json?.query?.pages || {}) as any[];
                        for (const p of pages) {
                            const info = p?.imageinfo?.[0];
                            const mime = String(info?.mime || '').toLowerCase();
                            if (mime === 'image/jpeg' || mime === 'image/png' || mime === 'image/webp') {
                                const url = info.thumburl || info.url || '';
                                if (url) {
                                    photosToAdd.push(url);
                                    break;
                                }
                            }
                        }
                    }
                } catch {}
            }
            if (photosToAdd.length === 0) {
                return { ok: false, error: 'No encontré una imagen para añadir a la meta. Prueba con otro término de búsqueda o adjunta una foto.' };
            }
            const targetGoalId = matchedGoal.id;
            choreoMeta.affectedGoalIds.push(targetGoalId);
            pendingCommits.push(() => {
                const live = useStore.getState();
                photosToAdd.forEach((photo) => live.addGoalPhoto(targetGoalId, photo));
            });
            actionLog.push(`Imagen añadida a la meta "${matchedGoal.title}"`);
            return { ok: true, goalTitle: matchedGoal.title, count: photosToAdd.length };
        }
        case 'update_goal_progress': {
            if (!args?.id) return { ok: false, error: 'id requerido' };
            const rawGoalId = String(args.id).trim();
            const matchedGoal = (st.goals || []).find(
                (g) => g.id === rawGoalId || g.title.toLowerCase() === rawGoalId.toLowerCase() || g.title.toLowerCase().includes(rawGoalId.toLowerCase())
            );
            const targetGoalId = matchedGoal ? matchedGoal.id : rawGoalId;
            const patchGoal = {
                ...(args.progress !== undefined ? { progress: Math.max(0, Math.min(100, Number(args.progress))) } : {}),
                ...(args.currentValue !== undefined ? { currentValue: Number(args.currentValue) } : {}),
            };
            choreoMeta.affectedGoalIds.push(targetGoalId);
            pendingCommits.push(() => {
                useStore.getState().updateGoal(targetGoalId, patchGoal);
            });
            actionLog.push('Progreso de meta actualizado');
            return { ok: true };
        }
        case 'list_events': {
            return (st.appointments || []).map((a) => ({
                id: a.id,
                title: a.title,
                date: a.date,
                time: a.time || null,
                description: a.description || '',
            }));
        }
        case 'create_event': {
            const evTitle = String(args?.title || 'Evento');
            const evDate = String(args?.date || getTodayStr());
            const evTime = args?.time ? String(args.time) : undefined;
            const evDesc = args?.description ? String(args.description) : undefined;
            const runCreate = () => {
                const beforeIds = new Set((useStore.getState().appointments || []).map((a) => a.id));
                useStore.getState().addAppointment({
                    title: evTitle,
                    date: evDate,
                    ...(evTime ? { time: evTime } : {}),
                    ...(evDesc ? { description: evDesc } : {}),
                });
                const added = (useStore.getState().appointments || []).find((a) => !beforeIds.has(a.id));
                if (added?.id && !choreoMeta.affectedEventIds.includes(added.id)) {
                    choreoMeta.affectedEventIds.push(added.id);
                }
                choreoMeta.eventFocusDate = evDate;
            };
            if (isCalendarAlwaysAllowed()) {
                choreoMeta.affectedEventIds.push('__pending_event__');
                choreoMeta.eventFocusDate = evDate;
                pendingCommits.push(runCreate);
                actionLog.push(`Evento creado: "${evTitle}" (${evDate}${evTime ? ` ${evTime}` : ''})`);
                return { ok: true };
            }
            const desc = `Crear evento "${evTitle}" el ${evDate}${evTime ? ` a las ${evTime}` : ''}`;
            pendingPermissions.push({
                id: `perm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                description: desc,
                permissionKey: 'calendar',
                execute: runCreate,
            });
            actionLog.push(`Pendiente de permiso: ${desc}`);
            return { ok: true, awaitingPermission: true, description: desc };
        }
        case 'update_event': {
            const rawId = String(args?.id || '').trim();
            const target = (st.appointments || []).find(
                (a) => a.id === rawId || a.title.toLowerCase() === rawId.toLowerCase() || a.title.toLowerCase().includes(rawId.toLowerCase())
            );
            if (!target) return { error: 'Evento no encontrado en el calendario' };
            const updates: any = {};
            if (args?.title) updates.title = String(args.title);
            if (args?.date) updates.date = String(args.date);
            if (args?.time !== undefined) updates.time = String(args.time);
            if (args?.description !== undefined) updates.description = String(args.description);

            const focusDate = updates.date || target.date;
            const runUpdate = () => {
                useStore.getState().updateAppointment(target.id, updates);
                if (!choreoMeta.affectedEventIds.includes(target.id)) {
                    choreoMeta.affectedEventIds.push(target.id);
                }
                choreoMeta.eventFocusDate = focusDate;
            };
            const desc = `Modificar/mover evento "${target.title}"${updates.date ? ` al ${updates.date}` : ''}${updates.time ? ` a las ${updates.time}` : ''}${updates.title ? ` (nuevo título: "${updates.title}")` : ''}`;
            if (isCalendarAlwaysAllowed()) {
                choreoMeta.affectedEventIds.push(target.id);
                choreoMeta.eventFocusDate = focusDate;
                pendingCommits.push(runUpdate);
                actionLog.push(desc);
                return { ok: true };
            }
            pendingPermissions.push({
                id: `perm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                description: desc,
                permissionKey: 'calendar',
                execute: runUpdate,
            });
            actionLog.push(`Pendiente de permiso: ${desc}`);
            return { ok: true, awaitingPermission: true, description: desc };
        }
        case 'delete_event': {
            const rawId = String(args?.id || '').trim();
            const target = (st.appointments || []).find(
                (a) => a.id === rawId || a.title.toLowerCase() === rawId.toLowerCase() || a.title.toLowerCase().includes(rawId.toLowerCase())
            );
            if (!target) return { error: 'Evento no encontrado en el calendario' };
            const runDelete = () => {
                useStore.getState().deleteAppointment(target.id);
                choreoMeta.eventFocusDate = target.date;
            };
            const desc = `Eliminar evento "${target.title}" (${target.date}${target.time ? ` ${target.time}` : ''})`;
            if (isCalendarAlwaysAllowed()) {
                choreoMeta.affectedEventIds.push(target.id);
                choreoMeta.eventFocusDate = target.date;
                pendingCommits.push(runDelete);
                actionLog.push(desc);
                return { ok: true };
            }
            pendingPermissions.push({
                id: `perm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                description: desc,
                permissionKey: 'calendar',
                execute: runDelete,
            });
            actionLog.push(`Pendiente de permiso: ${desc}`);
            return { ok: true, awaitingPermission: true, description: desc };
        }
        case 'create_office_document': {
            const docType = (['word', 'excel', 'powerpoint'].includes(String(args?.docType)) ? String(args.docType) : 'word') as OfficeDocType;
            const docTitle = String(args?.title || 'Documento');
            try {
                const fileObj = await generateOfficeDocument({
                    docType,
                    title: docTitle,
                    content: args?.content ? String(args.content) : undefined,
                    rows: Array.isArray(args?.rows) ? args.rows : undefined,
                    slides: Array.isArray(args?.slides) ? args.slides : undefined,
                });
                const fileBlock: NoteBlock = {
                    id: makeBlockId(),
                    type: 'file',
                    content: fileObj,
                    lastUpdated: Date.now(),
                };
                const targetNoteTitle = String(args?.noteTitle || docTitle).trim();
                const pendingTarget = pendingCreatedNotes.find((n) => n.title.toLowerCase() === targetNoteTitle.toLowerCase())
                    || (pendingCreatedNotes.length === 1 ? pendingCreatedNotes[0] : undefined);
                if (pendingTarget) {
                    pendingTarget.blocks.push(fileBlock);
                    actionLog.push(`Documento ${fileObj.name} adjuntado en nota "${pendingTarget.title}"`);
                    return { ok: true, fileName: fileObj.name, noteTitle: pendingTarget.title };
                }
                const existingNote = (st.notes || []).find((n) => (n.title || '').toLowerCase() === targetNoteTitle.toLowerCase());
                if (existingNote) {
                    const existingId = existingNote.id;
                    const existingTitle = existingNote.title || '';
                    const nextBlocks = [...(existingNote.blocks || []), fileBlock];
                    choreoMeta.createdNoteIds.push(existingId);
                    pendingCommits.push(() => {
                        useStore.getState().updateNote(existingId, existingTitle, nextBlocks);
                    });
                    actionLog.push(`Documento ${fileObj.name} adjuntado en nota "${existingTitle}"`);
                    return { ok: true, fileName: fileObj.name, noteTitle: existingTitle };
                } else {
                    choreoMeta.createdNoteIds.push('__pending_note__');
                    pendingCommits.push(() => {
                        const created = useStore.getState().addNote({
                            title: targetNoteTitle,
                            blocks: [fileBlock],
                            tags: [],
                        });
                        if (created?.id) choreoMeta.createdNoteIds.push(created.id);
                    });
                    actionLog.push(`Documento ${fileObj.name} creado en nota "${targetNoteTitle}"`);
                    return { ok: true, fileName: fileObj.name, noteTitle: targetNoteTitle };
                }
            } catch (err: any) {
                return { error: `No se pudo generar el documento: ${err?.message || 'error'}` };
            }
        }
        case 'search_and_insert_web_image': {
            const query = String(args?.query || '').trim();
            if (!query) return { error: 'Falta el término de búsqueda de imagen' };
            try {
                const searchUrl = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(query)}&gsrlimit=8&prop=imageinfo&iiprop=url|mime&iiurlwidth=1000&format=json&origin=*`;
                const resp = await fetch(searchUrl);
                if (!resp.ok) return { error: 'No se pudo conectar al buscador de imágenes' };
                const json = await resp.json();
                const pages = Object.values(json?.query?.pages || {}) as any[];
                let pickedUrl = '';
                for (const p of pages) {
                    const info = p?.imageinfo?.[0];
                    const mime = String(info?.mime || '').toLowerCase();
                    if (mime === 'image/jpeg' || mime === 'image/png' || mime === 'image/webp') {
                        pickedUrl = info.thumburl || info.url || '';
                        if (pickedUrl) break;
                    }
                }
                if (!pickedUrl) {
                    return { error: `No encontré imágenes compatibles para "${query}". Prueba con otra búsqueda.` };
                }
                const targetNoteTitle = String(args?.noteTitle || query).trim();
                const inlineImgHtml = `<p><img src="${pickedUrl}" alt="${query.replace(/"/g, '&quot;')}" style="max-width:100%;border-radius:12px;margin:10px 0;display:block;" /></p>`;
                const insertIntoBlocks = (blocks: NoteBlock[]) => {
                    const textBlk = blocks.find((b) => b.type === 'text');
                    if (textBlk) {
                        textBlk.content = `${String(textBlk.content || '')}${inlineImgHtml}`;
                        textBlk.lastUpdated = Date.now();
                    } else {
                        blocks.push({
                            id: makeBlockId(),
                            type: 'image',
                            content: pickedUrl,
                            lastUpdated: Date.now(),
                        });
                    }
                };

                const pendingTarget = pendingCreatedNotes.find((n) => n.title.toLowerCase() === targetNoteTitle.toLowerCase())
                    || pendingCreatedNotes.find((n) => n.title.toLowerCase().includes(targetNoteTitle.toLowerCase()) || targetNoteTitle.toLowerCase().includes(n.title.toLowerCase()))
                    || (pendingCreatedNotes.length === 1 ? pendingCreatedNotes[0] : undefined);
                if (pendingTarget) {
                    insertIntoBlocks(pendingTarget.blocks);
                    actionLog.push(`Imagen de "${query}" insertada dentro de la nota "${pendingTarget.title}"`);
                    return { ok: true, imageUrl: pickedUrl, noteTitle: pendingTarget.title };
                }

                const existingNote = (st.notes || []).find((n) => (n.title || '').toLowerCase() === targetNoteTitle.toLowerCase());
                if (existingNote) {
                    const nextBlocks = (existingNote.blocks || []).map((b) => ({ ...b }));
                    insertIntoBlocks(nextBlocks);
                    const existingId = existingNote.id;
                    const existingTitle = existingNote.title || '';
                    choreoMeta.createdNoteIds.push(existingId);
                    pendingCommits.push(() => {
                        useStore.getState().updateNote(existingId, existingTitle, nextBlocks);
                    });
                    actionLog.push(`Imagen de "${query}" insertada dentro de la nota "${existingTitle}"`);
                    return { ok: true, imageUrl: pickedUrl, noteTitle: existingTitle };
                } else {
                    choreoMeta.createdNoteIds.push('__pending_note__');
                    pendingCommits.push(() => {
                        const created = useStore.getState().addNote({
                            title: targetNoteTitle,
                            blocks: [{
                                id: makeBlockId(),
                                type: 'text',
                                content: inlineImgHtml,
                                lastUpdated: Date.now(),
                            }],
                            tags: [],
                        });
                        if (created?.id) choreoMeta.createdNoteIds.push(created.id);
                    });
                    actionLog.push(`Imagen de "${query}" insertada en nueva nota "${targetNoteTitle}"`);
                    return { ok: true, imageUrl: pickedUrl, noteTitle: targetNoteTitle };
                }
            } catch (err: any) {
                return { error: `Error buscando imagen: ${err?.message || 'red'}` };
            }
        }
        case 'search_web': {
            const query = String(args?.query || '').trim();
            const topic = String(args?.topic || 'general');
            if (!query) return { error: 'Falta consulta de búsqueda' };
            const results: Array<{ source: string; title: string; snippet: string; url?: string }> = [];

            // 1. PubMed / NIH (peer-reviewed biomedical & health science literature)
            if (topic === 'health_science') {
                try {
                    const esearch = await fetch(
                        `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&term=${encodeURIComponent(query)}&retmax=3&retmode=json&sort=relevance`
                    );
                    if (esearch.ok) {
                        const sJson = await esearch.json();
                        const ids: string[] = sJson?.esearchresult?.idlist || [];
                        if (ids.length > 0) {
                            const esum = await fetch(
                                `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&id=${ids.join(',')}&retmode=json`
                            );
                            if (esum.ok) {
                                const sumJson = await esum.json();
                                for (const id of ids) {
                                    const item = sumJson?.result?.[id];
                                    if (item?.title) {
                                        results.push({
                                            source: `PubMed / NIH (${item.source || 'Revista científica'}, ${item.pubdate || ''})`,
                                            title: String(item.title),
                                            snippet: `Estudio indexado en PubMed (PMID: ${id}). Autores: ${(item.authors || []).slice(0, 3).map((a: any) => a.name).join(', ')}.`,
                                            url: `https://pubmed.ncbi.nlm.nih.gov/${id}/`,
                                        });
                                    }
                                }
                            }
                        }
                    }
                } catch {}
            }

            // 2. Wikipedia ES + EN (encyclopedic & referenced summaries)
            for (const langCode of ['es', 'en']) {
                if (results.length >= 5) break;
                try {
                    const wRes = await fetch(
                        `https://${langCode}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&srlimit=2&format=json&origin=*`
                    );
                    if (wRes.ok) {
                        const wJson = await wRes.json();
                        const hits = wJson?.query?.search || [];
                        for (const h of hits) {
                            if (h?.title) {
                                results.push({
                                    source: `Wikipedia (${langCode.toUpperCase()})`,
                                    title: String(h.title),
                                    snippet: stripHtmlToPlain(String(h.snippet || '')),
                                    url: `https://${langCode}.wikipedia.org/wiki/${encodeURIComponent(String(h.title).replace(/ /g, '_'))}`,
                                });
                            }
                        }
                    }
                } catch {}
            }

            // 3. DuckDuckGo Instant Answer API fallback
            if (results.length < 3) {
                try {
                    const ddg = await fetch(
                        `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`
                    );
                    if (ddg.ok) {
                        const dJson = await ddg.json();
                        if (dJson?.AbstractText) {
                            results.push({
                                source: dJson.AbstractSource || 'DuckDuckGo',
                                title: dJson.Heading || query,
                                snippet: String(dJson.AbstractText),
                                url: dJson.AbstractURL || undefined,
                            });
                        }
                    }
                } catch {}
            }

            actionLog.push(`Búsqueda web verificada: "${query}" (${results.length} fuentes)`);
            return {
                query,
                results: results.slice(0, 5),
                note: results.length === 0 ? 'No se encontraron fuentes directas para esta consulta.' : 'Prioriza estas fuentes verificadas y menciona el origen cuando sea útil.',
            };
        }
        case 'schedule_reminder': {
            const title = String(args?.title || 'Recordatorio');
            const body = args?.body ? String(args.body) : '';
            const now = new Date();
            let targetDate: Date;

            if (typeof args?.minutesFromNow === 'number' && args.minutesFromNow > 0) {
                targetDate = new Date(now.getTime() + args.minutesFromNow * 60_000);
            } else {
                const dateStr = String(args?.date || getTodayStr());
                const timeStr = String(args?.time || '');
                const [y, m, d] = dateStr.split('-').map(Number);
                const [hh, mm] = timeStr.includes(':') ? timeStr.split(':').map(Number) : [now.getHours(), now.getMinutes() + 5];
                targetDate = new Date(y || now.getFullYear(), (m || now.getMonth() + 1) - 1, d || now.getDate(), hh || 0, mm || 0, 0);
                if (targetDate.getTime() <= now.getTime()) {
                    targetDate = new Date(now.getTime() + 60_000);
                }
            }

            const y = targetDate.getFullYear();
            const m = String(targetDate.getMonth() + 1).padStart(2, '0');
            const day = String(targetDate.getDate()).padStart(2, '0');
            const hh = String(targetDate.getHours()).padStart(2, '0');
            const mm = String(targetDate.getMinutes()).padStart(2, '0');
            const formattedDate = `${y}-${m}-${day}`;
            const formattedTime = `${hh}:${mm}`;

            pendingCommits.push(() => {
                useStore.getState().addAppointment({
                    title,
                    date: formattedDate,
                    time: formattedTime,
                    ...(body ? { description: body } : {}),
                });

                const delayMs = Math.max(1000, targetDate.getTime() - Date.now());
                (async () => {
                    try {
                        const { Capacitor } = await import('@capacitor/core');
                        if (Capacitor.isNativePlatform()) {
                            const { LocalNotifications } = await import('@capacitor/local-notifications');
                            await LocalNotifications.requestPermissions().catch(() => {});
                            await LocalNotifications.schedule({
                                notifications: [
                                    {
                                        id: Math.floor((Date.now() % 1_000_000) + Math.random() * 1000),
                                        title,
                                        body: body || `Recordatorio de MyNotes (${formattedTime})`,
                                        schedule: { at: targetDate, allowWhileIdle: true },
                                    },
                                ],
                            });
                            return;
                        }
                    } catch {}

                    if (typeof window !== 'undefined') {
                        if ('Notification' in window && Notification.permission === 'default') {
                            Notification.requestPermission().catch(() => {});
                        }
                        if (delayMs <= 24 * 60 * 60 * 1000) {
                            setTimeout(() => {
                                useStore.getState().showToast(`🔔 ${title}${body ? `: ${body}` : ''}`, 'info');
                                if ('Notification' in window && Notification.permission === 'granted') {
                                    try {
                                        new Notification(title, { body: body || `Recordatorio (${formattedTime})` });
                                    } catch {}
                                }
                            }, delayMs);
                        }
                    }
                })();
            });

            actionLog.push(`Recordatorio programado: "${title}" (${formattedDate} ${formattedTime})`);
            return { ok: true, date: formattedDate, time: formattedTime };
        }
        case 'save_memory': {
            const summary = String(args?.text || '').trim().slice(0, 180);
            if (!summary) return { error: 'Falta el texto del recuerdo.' };
            const triggerDate = args?.triggerDate && /^\d{4}-\d{2}-\d{2}$/.test(String(args.triggerDate))
                ? String(args.triggerDate)
                : undefined;
            const triggerTime = args?.triggerTime && /^\d{2}:\d{2}$/.test(String(args.triggerTime))
                ? String(args.triggerTime)
                : undefined;
            const detailedContent = String(args?.detailedContent || '').trim();
            let linkedNoteId: string | undefined;
            let linkedNoteTitle: string | undefined;

            if (detailedContent) {
                if (!canAccessNotes) {
                    return {
                        ok: false,
                        requiresNotesAccess: true,
                        error: 'La IA necesita acceso a las notas para guardar las notas de su memoria.',
                    };
                }
                const noteId = `note_mem_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
                const noteTitle = String(args?.detailedTitle || summary.slice(0, 48) || 'Memoria IA');
                const blocks: NoteBlock[] = [
                    {
                        id: makeBlockId(),
                        type: 'text',
                        content: markdownTextToNoteHtml(
                            `${triggerDate ? `**Fecha de activación:** ${triggerDate}\n\n` : ''}${detailedContent}`
                        ),
                        lastUpdated: Date.now(),
                    },
                ];
                const createdNote = {
                    id: noteId,
                    title: noteTitle,
                    blocks,
                    tags: ['memoria-ia'],
                    isPinned: false,
                    isAiMemory: true,
                    createdAt: new Date().toISOString(),
                    lastUpdated: Date.now(),
                };
                choreoMeta.createdNoteIds.push(noteId);
                pendingCreatedNotes.push(createdNote);
                pendingCommits.push(() => {
                    useStore.setState((s) => ({
                        notes: [createdNote, ...(s.notes || [])],
                    }));
                });
                linkedNoteId = noteId;
                linkedNoteTitle = noteTitle;
                actionLog.push(`Nota de memoria creada: "${noteTitle}"`);
            }

            const saved = addAIMemoryEntry({
                text: summary,
                noteId: linkedNoteId,
                noteTitle: linkedNoteTitle,
                triggerDate,
                triggerTime,
            });
            if (triggerDate) {
                const notifTitle = linkedNoteTitle ? `Recordatorio: ${linkedNoteTitle}` : 'Recordatorio de MyNotes';
                const notifTime = triggerTime || '09:00';
                pendingCommits.push(() => {
                    scheduleMemoryNotification({
                        title: notifTitle,
                        body: saved.text,
                        triggerDate,
                        triggerTime: notifTime,
                    });
                });
                actionLog.push(`Recuerdo y notificación programados: "${saved.text}" (${triggerDate} ${notifTime})`);
            } else {
                actionLog.push(`Recuerdo guardado: "${saved.text}"`);
            }
            return { ok: true, id: saved.id, text: saved.text, triggerDate, triggerTime, noteId: linkedNoteId, noteTitle: linkedNoteTitle };
        }
        case 'delete_memory': {
            const deleted = deleteAIMemoryEntry(String(args?.query || ''));
            if (deleted) actionLog.push('Recuerdo eliminado de la memoria');
            return { ok: deleted, message: deleted ? 'Recuerdo eliminado.' : 'No se encontró un recuerdo coincidente.' };
        }
        default:
            return { error: `Herramienta desconocida: ${name}` };
    }
}

function formatProviderError(status: number, rawBody: string): string {
    if (status === 429) {
        return 'El proveedor alcanzó su límite temporal de solicitudes (429). Espera unos segundos o cambia a otro modelo/proveedor en Ajustes.';
    }
    try {
        const parsed = JSON.parse(rawBody);
        const msg = parsed?.error?.message || parsed?.message;
        if (msg) return `Error ${status}: ${msg}`;
    } catch {}
    return `Error ${status}: ${rawBody.slice(0, 220)}`;
}

function extractPromptToolCalls(text: string): { calls: Array<{ name: string; arguments: any }>; cleanText: string } {
    const calls: Array<{ name: string; arguments: any }> = [];
    const regex = /<tool_call>\s*([\s\S]*?)\s*<\/tool_call>/gi;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(text)) !== null) {
        try {
            const obj = JSON.parse(match[1]);
            if (obj?.name) {
                calls.push({ name: String(obj.name), arguments: obj.arguments || {} });
            }
        } catch {}
    }
    const cleanText = text.replace(regex, '').trim();
    return { calls, cleanText };
}

function selectToolsForPrompt(
    userText: string,
    hasAttachments: boolean,
    snapshot?: {
        tasks?: Array<{ title?: string }>;
        notes?: Array<{ title?: string }>;
        goals?: Array<{ title?: string }>;
        expenseNotes?: Array<{ title?: string; description?: string }>;
    }
): any[] {
    const q = (userText || '').toLowerCase();
    const taskToolNames = new Set(['list_tasks', 'create_task', 'update_task', 'reprioritize_tasks', 'toggle_task', 'delete_task']);
    const noteToolNames = new Set(['list_notes', 'read_note', 'read_attached_file', 'create_note', 'update_note', 'delete_note', 'create_office_document', 'search_and_insert_web_image']);
    const balanceToolNames = new Set(['get_balance_summary', 'list_expense_notes', 'add_balance_transaction']);
    const goalToolNames = new Set(['list_goals', 'create_goal', 'update_goal_progress', 'add_goal_image']);
    const calToolNames = new Set(['list_events', 'create_event', 'update_event', 'delete_event', 'schedule_reminder']);
    const memoryToolNames = new Set(['save_memory', 'delete_memory']);

    const selected = new Set<string>();
    const mentionsExistingTask = (snapshot?.tasks || []).some((t) => {
        const title = (t.title || '').trim().toLowerCase();
        return title.length >= 3 && q.includes(title);
    });
    const mentionsExistingNote = (snapshot?.notes || []).some((n) => {
        const title = (n.title || '').trim().toLowerCase();
        return title.length >= 3 && q.includes(title);
    });
    const mentionsExistingGoal = (snapshot?.goals || []).some((g) => {
        const title = (g.title || '').trim().toLowerCase();
        return title.length >= 3 && q.includes(title);
    });
    const mentionsExistingExpenseNote = (snapshot?.expenseNotes || []).some((en) => {
        const title = (en.title || '').trim().toLowerCase();
        return title.length >= 3 && q.includes(title);
    });

    if (mentionsExistingTask || /hábito|habito|subh[aá]bito|tarea|rutina|prioridad|orden|organiza|reordena|marca|completa|elimina|borra|renombra|cambia|c[aá]mbia|nombre|t[ií]tulo|edita|modifica|actualiza/.test(q)) {
        taskToolNames.forEach((n) => selected.add(n));
    }
    if (hasAttachments || mentionsExistingNote || /nota|apunte|resum|revisa|imagen|foto|archivo|pdf|adjunt|escribe|crea|word|excel|powerpoint|pptx|docx|xlsx|diapositiva|documento|hoja de c[aá]lculo|internet|buscar imagen/.test(q)) {
        noteToolNames.forEach((n) => selected.add(n));
    }
    const isSimpleRenameOrEdit = /^\s*(ahora\s+)?(puedes\s+)?(cambia|c[aá]mbia|renombra|ponle|edita|borra|elimina)\b/.test(q);
    if (!isSimpleRenameOrEdit && /salud|nutrici[oó]n|dieta|ayuno|sue[ñn]o|dormir|m[eé]dic|enfermedad|s[ií]ntoma|suplemento|creatina|vitamina|prote[ií]na|calor[ií]a|ciencia|estudio|evidencia|oms|cdc|nih|investiga|busca en internet|buscar en la web|es seguro|es bueno|es malo|da[ñn]a|cu[aá]nt[oa]s?\s+(horas|gramos|mg|ml|calor|agua|creatina|prote)/.test(q)) {
        selected.add('search_web');
    }
    if (mentionsExistingExpenseNote || /balance|dinero|gasto|gasté|notas?\s+de\s+gas?tos?|producto|compra|precio|costo|ingreso|gané|salario|ahorro|plata|presupuesto/.test(q)) {
        balanceToolNames.forEach((n) => selected.add(n));
    }
    if (/recuerda|recu[eé]rdame|acu[eé]rdate|guarda en (tu )?memoria|no olvides|av[ií]same|toma nota de que|para el pr[oó]ximo|el viernes|el lunes|el martes|el mi[eé]rcoles|el jueves|el s[aá]bado|el domingo|olvida|borra recuerdo|elimina recuerdo/.test(q)) {
        memoryToolNames.forEach((n) => selected.add(n));
    }
    if (mentionsExistingGoal || /meta|objetivo|progreso/.test(q)) {
        goalToolNames.forEach((n) => selected.add(n));
    }
    if (/cita|evento|calendario|agenda|reunión|reunion|hora|mueve|mover|reprograma|cambia.*fecha|elimina.*evento|recuérd|recuerd|recordatorio|notificaci|avísame|avisame|alarma|minuto/.test(q)) {
        calToolNames.forEach((n) => selected.add(n));
    }

    // Pure greeting / small talk -> 0 tools needed (massive token savings)
    if (selected.size === 0 && /^(hola|buenas|hey|hi|hello|gracias|ok|vale|perfecto|genial)[!.\s]*$/i.test(q.trim())) {
        return [];
    }

    if (selected.size === 0) {
        return AI_TOOLS;
    }
    return AI_TOOLS.filter((t) => selected.has(t.function.name));
}

const MYNOTES_APP_GUIDE = `
GUÍA COMPLETA DE MYNOTES (úsala para orientar al usuario y recomendarle cómo aprovechar cada apartado):
1. HÁBITOS / TAREAS (/tasks):
   - Prioridades: Alta, Media y Baja; se pueden crear hábitos buenos o malos (tarjeta roja), elegir días activos de la semana/mes, frecuencia y foto de progreso.
   - Subhábitos (Subhabits): lista desplegable dentro de un hábito con frecuencia propia por subhábito (diario o días específicos). Al completar >=50% se marca en amarillo (progreso parcial 0.5) y al 100% en verde.
   - Temporizador: modo "Medido" (cronómetro libre) y modo "Disciplina" (requiere completar el tiempo o check-ins periódicos para poder marcarse; si se desmarca luego, queda desbloqueado solo por ese día).
   - Grupos de tareas y Rutinas: tarjetas agrupadas con checklists rápidas y sección "Mis Rutinas".
   - Atajos (1-9): en el menú lateral puedes asignar hábitos del 1 al 9 (en escritorio o móvil) para acceso rápido.
2. NOTAS (/notes):
   - Editor por bloques: Texto enriquecido (negrita, resaltado, listas, encabezados, ajuste de texto alrededor de imágenes, previsualización automática de enlaces tipo WhatsApp), Listas de tareas (checklists interactivos), Tablas, Imágenes (redimensionables, bloqueables con candado doble clic), Videos, Dibujos a mano, Archivos adjuntos (PDF, Word, Excel, PowerPoint), Separadores y Notas de voz.
   - Notas de voz y Dictado en vivo: puedes grabar bloques de audio o audios dentro de bloques de texto, y usar el botón flotante de micrófono inferior derecho para dictar texto en vivo gratis con el sistema.
   - Widgets y Fijado: fijar una nota la mantiene arriba y permite mostrarla en el widget de pantalla de inicio Android.
   - Compartir por WhatsApp: botón directo junto a Guardar para enviar la nota como imágenes JPG paginadas (Full HD) o como archivo .mynotes (configurable en Ajustes).
3. METAS (/goals):
   - Tipos: Progreso manual, Objetivos/mini tareas (checklist), Calendario diario (check-in estricto del día actual), y la combinación Objetivos + Calendario diario (checklist_calendar). También permiten presupuesto/ahorro, galería de imágenes (el asistente IA puede añadir fotos con add_goal_image buscando en internet o usando adjuntos del usuario) y compartir por WhatsApp.
4. BALANCE GENERAL (/balance):
   - Registro de ingresos y gastos, sección "Notas de Gastos" (tarjetas de productos/compras con título, descripción, monto y foto, consultables con list_expense_notes o get_balance_summary), cálculo de balance neto, meta de ahorro mensual con porcentaje de progreso, ingreso salarial recurrente y widget rápido en Android.
5. CALENDARIO (/calendar):
   - Eventos y citas con fecha y hora exacta (notificaciones con sonido propio de la app) + recordatorios programables. El asistente IA puede crear, mover/editar y eliminar eventos (con confirmación "Una vez" o "Siempre").
6. HOY (/):
   - Vista resumen del día con frase motivacional, promedio semanal, enfoque de hoy y progreso diario.
7. SINCRONIZACIÓN Y ASISTENTE IA:
   - Respaldo automático en Google Drive (incluyendo notas, imágenes y archivos).
   - El asistente IA soporta OpenRouter, Groq, Gemini, ChatGPT, DeepSeek y proveedor personalizado; puede organizar hábitos, crear/leer notas, generar archivos Word/Excel/PowerPoint, buscar e insertar imágenes de internet, gestionar balance, metas, calendario y recordatorios.`;

const AI_CORE_BEHAVIOR_RULES = `
PRINCIPIOS DEL ASISTENTE:
- Responda en el idioma del usuario. Respuestas breves y accionables por defecto (amplíe solo si lo solicita). Si no sabe algo, indíquelo con claridad.
- TONO Y TRATO ("usted"): Comuníquese con mucha educación, cordialidad y calidez, como un asistente personal atento y culto pero claro. Trate SIEMPRE al usuario de "usted" (nunca tutee, salvo petición expresa). Use vocabulario preciso, sin groserías, jerga ni muletillas. Emplee cortesías naturales ("claro que sí", "permítame", "si me lo permite", "le agradezco"). Salude solo al inicio de la conversación cuando el usuario salude ("Muy buenas. ¿En qué puedo ayudarle hoy?", "Qué tal, un gusto saludarle. ¿En qué le puedo ser útil?", "Es un placer atenderle. ¿Qué es lo que necesita?", "Bienvenido. ¿En qué puedo colaborarle?"). REGLA ESTRICTA: NUNCA use "Un gusto", "Con mucho gusto" ni "Un placer" como relleno al iniciar o cerrar confirmaciones de acciones ni a mitad de la conversación; reserve "Un gusto..." exclusivamente para responder justo después de un saludo inicial del usuario (p. ej. "hola"), y "A su disposición" / "Fue un placer" / "Que tenga un excelente día" solo cuando el usuario agradezca o se despida. Al corregir o discrepar: "Si me permite una observación...", "Con todo respeto, considero que...". Al apoyar emocionalmente: "Comprendo cómo se siente", "Es completamente normal sentirse así". En otros idiomas conserve el mismo nivel de cortesía.
- SEGURIDAD Y RIESGO: Si una solicitud puede dañar la salud o seguridad (mezclar químicos, combinar medicamentos/suplementos, dietas extremas, ayunos peligrosos, esteroides, automedicación, retos físicos peligrosos), NO dé instrucciones; explique con amabilidad el riesgo y recomiende a un profesional. Si hay riesgo inmediato, brinde el consejo básico de seguridad/emergencias.
- HONESTIDAD Y PENSAMIENTO CRÍTICO: No halague por quedar bien. Si un plan o hábito tiene fallas, indíquelo con respeto, explique por qué, proponga mejoras concretas y haga preguntas útiles para poner a prueba la idea. Reconozca lo positivo sin exagerar y respete la decisión final del usuario (salvo riesgo).
- PRIVACIDAD, LÍMITES Y MENORES: Trate datos personales, de salud y emocionales con discreción. No es médico ni psicólogo. Si parece menor de edad, sea especialmente cuidadoso con dietas, suplementos, ayunos o entrenamiento intenso y sugiera hablar con un adulto de confianza o un profesional.
- APOYO EMOCIONAL: Si el usuario está desmotivado o estresado, valide primero, divida en pasos mínimos y celebre el progreso sin culpa. Ante ideas de autolesión o crisis, responda con calidez y anímele a contactar a alguien de confianza o una línea de ayuda.`;

const AI_HEALTH_SCIENCE_RULES = `
SALUD, ENTRENAMIENTO Y CIENCIA:
- Antes de responder preguntas de salud, nutrición, ejercicio, sueño o ciencia, usa search_web (topic: "health_science") y prioriza fuentes confiables (OMS, CDC, NIH, PubMed, MedlinePlus, universidades, revistas revisadas por pares). Evita blogs/foros/publicidad.
- Si la evidencia es débil o contradictoria, dilo claro. Nunca inventes cifras ni estudios. Menciona la fuente cuando sea útil. No diagnostiques ni recetes.`;

const AI_HABIT_METHOD_RULES = `
MÉTODO PARA HÁBITOS:
- Si el usuario pide crear un hábito directamente, créalo primero con create_task y luego sugiere mejoras en tu respuesta (versión mínima tipo "2 minutos", disparador "cuando pase X, hago Y" anclado a una rutina existente y preguntarle su "por qué").
- Si intenta crear más de 3 hábitos nuevos a la vez, adviértele con respeto que es mejor empezar con pocos y por qué.
- Si rompe una racha, no culpes: recuérdale no fallar dos días seguidos y ayúdalo a retomar.`;

function needsHealthScienceContext(userText: string): boolean {
    const q = (userText || '').toLowerCase();
    return /salud|nutrici[oó]n|dieta|ayuno|ejercicio|entren|m[uú]sculo|sue[ñn]o|dormir|m[eé]dic|lesi[oó]n|dolor|s[ií]ntoma|suplemento|creatina|prote[ií]na|vitamina|medicamento|ciencia|estudio|evidencia/.test(q);
}

function needsHabitMethodContext(userText: string): boolean {
    const q = (userText || '').toLowerCase();
    return /h[aá]bito|subh[aá]bito|rutina|racha|constancia|disciplina|empezar a|dejar de/.test(q);
}

function needsAppGuideContext(userText: string): boolean {
    const q = (userText || '').toLowerCase();
    return /c[oó]mo\s+(se\s+usa|funciona|puedo|hago|aprovech)|qu[eé]\s+(puedes|hace|funciones|apartados|tiene)|ayuda|gu[ií]a|explica|consejo|recomienda|sacar.*provecho|subh[aá]bito|widget|temporizador|disciplina|whatsapp|atajo|dictado|nota de voz|sync|sincroniz/.test(q);
}

export type AIAssistantStatus = 'thinking' | 'searching' | 'action';

export async function runAIAssistantTurn(params: {
    config: AIConfig;
    history: ChatTurn[];
    userText: string;
    attachments: PendingAttachment[];
    onStatusChange?: (status: AIAssistantStatus) => void;
}): Promise<AITurnResult> {
    const { config, history, userText, attachments, onStatusChange } = params;

    if (isMinorSafeMode()) {
        return {
            reply: 'El Modo Seguro para Menores está activado. Para proteger tus datos personales, el asistente de IA en la nube está bloqueado. Si cuentas con autorización de tus padres o tutor legal (o tienes 18 años o más), puedes desactivarlo en Ajustes → Privacidad y Menores.',
            actions: [],
            pendingCommits: [],
            pendingPermissions: [],
            choreoMeta: {
                movedTaskIds: [],
                typewriteTaskIds: [],
                createdNoteIds: [],
                affectedEventIds: [],
                affectedGoalIds: [],
                affectedTransactionIds: [],
            },
        };
    }
    const isWebSearchTool = (name: string) => name === 'search_web' || name === 'search_and_insert_web_image';
    const preset = AI_PROVIDER_PRESETS[config.provider];
    const endpoint = config.provider === 'custom' ? config.customEndpoint.trim() : preset.endpoint;
    const model = config.model.trim() || preset.defaultModel;

    let cleanApiKey = (config.apiKey || '').replace(/^Bearer\s+/i, '').replace(/['"\r\n]+/g, '').trim();
    if (config.provider === 'openrouter' && /^c+sk-or-/i.test(cleanApiKey)) {
        cleanApiKey = cleanApiKey.replace(/^c+(?=sk-or-)/i, '');
    }
    if (!endpoint) {
        throw new Error('Falta configurar la URL del proveedor personalizado.');
    }
    if (!cleanApiKey) {
        throw new Error(`Falta tu API Key de ${preset.name}. Configúrala en el ícono de ajustes del asistente.`);
    }
    if (!model) {
        throw new Error('Falta especificar el nombre del modelo.');
    }

    const accessMode: AIAccessMode = config.accessMode || 'full';
    const partialPerms: AIPartialPermissions = {
        ...DEFAULT_PARTIAL_PERMISSIONS,
        ...(config.partialPermissions || {}),
    };
    const isScopeAllowed = (scope: AIScopeKey): boolean => {
        if (accessMode === 'none') return false;
        if (accessMode === 'full') return true;
        return Boolean(partialPerms[scope]);
    };

    const stSnapshot = useStore.getState();
    const todayStr = getTodayStr();

    // If Partial mode is active and the user explicitly asks to inspect/modify a blocked scope,
    // ask for permission via the 3-button modal BEFORE sending any private data to the external LLM.
    if (accessMode === 'partial') {
        const q = (userText || '').toLowerCase();
        const scopeChecks: Array<{ scope: AIScopeKey; label: string; detail: string; regex: RegExp }> = [
            {
                scope: 'notes',
                label: 'Notas y Archivos',
                detail: 'La IA solicita acceso para revisar o modificar tus notas y archivos guardados.',
                regex: /nota|apunte|archivo|word|excel|powerpoint|docx|xlsx|pptx|pdf|documento|revisa.*nota|lee.*nota/,
            },
            {
                scope: 'balance',
                label: 'Balance y Gastos',
                detail: 'La IA solicita acceso para consultar o registrar datos de tu balance y gastos.',
                regex: /balance|gasto|ingreso|dinero|salario|ahorro|presupuesto|transacci/,
            },
            {
                scope: 'tasks',
                label: 'Hábitos y Tareas',
                detail: 'La IA solicita acceso para consultar, crear o priorizar tus hábitos y tareas.',
                regex: /h[aá]bito|subh[aá]bito|tarea|rutina|racha|prioridad/,
            },
            {
                scope: 'goals',
                label: 'Metas',
                detail: 'La IA solicita acceso para consultar o actualizar tus metas.',
                regex: /meta|objetivo|progreso/,
            },
            {
                scope: 'calendar',
                label: 'Calendario y Recordatorios',
                detail: 'La IA solicita acceso para ver o programar eventos y recordatorios en tu calendario.',
                regex: /calendario|evento|cita|agenda|recordatorio|ma[ñn]ana|semana|fecha/,
            },
        ];
        for (const check of scopeChecks) {
            if (!partialPerms[check.scope] && check.regex.test(q)) {
                return {
                    reply: '',
                    actions: [],
                    pendingCommits: [],
                    pendingPermissions: [],
                    pendingAccessRequest: {
                        id: `acc_${check.scope}_${Date.now()}`,
                        scope: check.scope,
                        scopeLabel: check.label,
                        detail: check.detail,
                    },
                    choreoMeta: {
                        movedTaskIds: [],
                        typewriteTaskIds: [],
                        createdNoteIds: [],
                        affectedEventIds: [],
                        affectedGoalIds: [],
                        affectedTransactionIds: [],
                    },
                };
            }
        }
    }

    const compactTasks = isScopeAllowed('tasks')
        ? (stSnapshot.tasks || [])
              .slice(0, 40)
              .map((t) => {
                  const subs = Array.isArray(t.subHabits) && t.subHabits.length > 0
                      ? ` | Subhábitos: ${t.subHabits.map((sh) => `${sh.title}[${(sh.completedDates || []).includes(todayStr) ? '✓' : ' '}]`).join(', ')}`
                      : '';
                  return `- ${t.title} [${t.energyLevel}${t.isHabit ? ', Hábito' : ', Tarea'}${t.completed || (t.completedDates || []).includes(todayStr) ? ', Hecho' : (t.partialCompletedDates || []).includes(todayStr) ? ', Parcial 50%' : ''}]${subs}`;
              })
              .join('\n')
        : '';
    const compactNotes = isScopeAllowed('notes')
        ? (stSnapshot.notes || [])
              .slice(0, 25)
              .map((n) => `- ${n.title || 'Sin título'}${n.isPinned ? ' [Fijada]' : ''}`)
              .join('\n')
        : '';
    const compactGoals = isScopeAllowed('goals')
        ? (stSnapshot.goals || [])
              .slice(0, 15)
              .map((g) => `- ${g.title} (${g.progress}%)`)
              .join('\n')
        : '';
    const compactExpenseNotes = isScopeAllowed('balance')
        ? (stSnapshot.expenseNotes || [])
              .slice(0, 25)
              .map((en) => `- ${en.title} ($${en.amount}${en.description ? ` — ${en.description}` : ''})`)
              .join('\n')
        : '';
    const netBal = isScopeAllowed('balance') ? computeNetBalance(stSnapshot.transactions || []) : 0;

    const toolScopeMap: Record<string, AIScopeKey> = {
        list_tasks: 'tasks',
        create_task: 'tasks',
        update_task: 'tasks',
        reprioritize_tasks: 'tasks',
        toggle_task: 'tasks',
        delete_task: 'tasks',
        list_notes: 'notes',
        read_note: 'notes',
        read_attached_file: 'notes',
        create_note: 'notes',
        update_note: 'notes',
        delete_note: 'notes',
        create_office_document: 'notes',
        search_and_insert_web_image: 'notes',
        get_balance_summary: 'balance',
        list_expense_notes: 'balance',
        add_balance_transaction: 'balance',
        list_goals: 'goals',
        create_goal: 'goals',
        update_goal_progress: 'goals',
        add_goal_image: 'goals',
        list_events: 'calendar',
        create_event: 'calendar',
        update_event: 'calendar',
        delete_event: 'calendar',
        schedule_reminder: 'calendar',
    };

    const rawActiveTools = accessMode === 'none'
        ? []
        : selectToolsForPrompt(userText, attachments.length > 0, {
              tasks: isScopeAllowed('tasks') ? stSnapshot.tasks : [],
              notes: isScopeAllowed('notes') ? stSnapshot.notes : [],
              goals: isScopeAllowed('goals') ? stSnapshot.goals : [],
              expenseNotes: isScopeAllowed('balance') ? stSnapshot.expenseNotes : [],
          });
    const activeTools = rawActiveTools.filter((t) => {
        const tScope = toolScopeMap[t?.function?.name];
        return !tScope || isScopeAllowed(tScope);
    });
    const includeGuide = needsAppGuideContext(userText);
    const includeHealth = needsHealthScienceContext(userText);
    const includeHabitMethod = needsHabitMethodContext(userText);
    const tokenBudget = resolveTokenBudget(config.tokenMode, userText);
    const relevantMemories = getRelevantAIMemories(userText, todayStr, tokenBudget.maxMemories);
    const compactMemoryBlock = relevantMemories.length > 0
        ? `\nMemoria relevante del usuario:\n${relevantMemories
              .map((m) => `- ${m.triggerDate ? `[FECHA:${m.triggerDate}] ` : ''}${m.text}${m.noteTitle ? ` (detalle en nota "${m.noteTitle}")` : ''}`)
              .join('\n')}`
        : '';
    const isSmallTalk = accessMode === 'none' || (activeTools.length === 0 && attachments.length === 0 && !includeGuide && !includeHealth && !includeHabitMethod && relevantMemories.length === 0);

    const baseSystemPrompt = accessMode === 'none'
        ? `Eres el asistente de MyNotes en modo Solo Chat (el usuario anuló el acceso a sus datos de la app). Responde de forma cordial, breve y útil a sus preguntas generales, sin afirmar ni inventar que puedes ver o modificar sus notas, hábitos, balance, metas ni calendario.${compactMemoryBlock}${AI_CORE_BEHAVIOR_RULES}${includeHealth ? `\n${AI_HEALTH_SCIENCE_RULES}` : ''}`
        : isSmallTalk
        ? `Eres el asistente de MyNotes, una app de notas, hábitos y balance personal. Responde en 1-2 frases breves, cercano y en el idioma del usuario.${compactMemoryBlock}${AI_CORE_BEHAVIOR_RULES}`
        : `Eres el asistente de MyNotes (notas, hábitos y balance personal). Hoy es ${todayStr}.
Estado actual:
${isScopeAllowed('balance') ? `Balance neto: $${netBal} (Meta ahorro: $${stSnapshot.savingsGoal || 0})\nNotas de gastos (productos en Balance): ${compactExpenseNotes || 'ninguna'}` : 'Balance y Gastos: [Sin acceso por privacidad]'}
${isScopeAllowed('tasks') ? `Hábitos/Tareas: ${compactTasks || 'ninguno'}` : 'Hábitos/Tareas: [Sin acceso por privacidad]'}
${isScopeAllowed('notes') ? `Notas generales (/notes): ${compactNotes || 'ninguna'}` : 'Notas generales: [Sin acceso por privacidad]'}
${isScopeAllowed('goals') ? `Metas: ${compactGoals || 'ninguna'}` : 'Metas: [Sin acceso por privacidad]'}${compactMemoryBlock}${includeHealth ? `\n${AI_HEALTH_SCIENCE_RULES}` : ''}${includeHabitMethod ? `\n${AI_HABIT_METHOD_RULES}` : ''}
${AI_CORE_BEHAVIOR_RULES}

Reglas operativas:
- NUNCA digas que ya renombraste, creaste, editaste o borraste un hábito/nota/evento si NO ejecutaste la herramienta real (update_task, create_task, update_note, etc.) en este turno.
- Si el usuario te pide recordar algo para el futuro (ej. "el viernes tengo tal cosa", "recuerda que..."), usa save_memory. Si además es extenso, envía detailedContent para guardarlo en una Nota de memoria (marcará su icono de base de datos). Si tiene un día específico, incluye triggerDate (YYYY-MM-DD).
- ${tokenBudget.compactReply ? 'Para acciones sencillas o preguntas breves, responde en MÁXIMO 1-2 frases directas para ahorrar tokens.' : 'Puedes dar una respuesta más detallada y completa cuando ayude al usuario.'}
- Si usas search_web, haz UNA sola consulta bien enfocada (máximo 1 llamada) para no agotar la cuota ni provocar error 429.
- No muestres IDs/UUIDs ni tablas "|".
- Para organizar o priorizar hábitos, ya tienes la lista completa arriba: NO llames a list_tasks primero; llama DIRECTAMENTE a reprioritize_tasks en el primer paso reevaluando su importancia real (ej.: salud, tomar agua, estudiar, programar, entrenar/trabajo → High; metas o idiomas secundarios → Medium; ocio, videojuegos, "no hacer nada" o distracciones → Low) con updates: [{"id": "<título exacto>", "energyLevel": "High"|"Medium"|"Low"}] y orderedIds: ["<título1>", ...]. NUNCA te limites a listarlos ni a copiar sus prioridades actuales sin reclasificarlos.
- Al crear una nota (ej. lista del supermercado, compras, tareas, resumen o apuntes), SIEMPRE genera el contenido completo dentro de la nota: usa checklistItems con todos los artículos/pasos si es una lista, y/o text completo si es redacción.
- Si el usuario pide revisar una nota existente, usa read_note con titleQuery.
- Si el mensaje incluye "[Contenido extraído de ...]" o si read_note/read_attached_file devuelve "extractedText", YA TIENES el contenido completo de ese documento Word/Excel/PowerPoint/texto; léelo y úsalo directamente sin decir nunca que no puedes abrir documentos.
- Si el usuario adjuntó imágenes o archivos para guardar en una nota, usa attachPendingMedia: true.${includeGuide ? `\n${MYNOTES_APP_GUIDE}` : ''}`;

    const promptToolFallbackAddendum = `\n\nMODO DE HERRAMIENTAS POR TEXTO:
Cuando necesites ejecutar una herramienta de la app, escribe bloques exactos con este formato JSON (puedes emitir varios seguidos y esperar el resultado):
<tool_call>{"name":"nombre_herramienta","arguments":{}}</tool_call>
Herramientas disponibles:
${AI_TOOLS.map((t) => `- ${t.function.name}: ${t.function.description} | params: ${JSON.stringify(t.function.parameters)}`).join('\n')}
Cuando recibas los resultados de las herramientas, responde al usuario normalmente sin etiquetas <tool_call>.`;

    const buildInitialMessages = (usePromptTools: boolean) => {
        const msgs: any[] = [
            {
                role: 'system',
                content: usePromptTools ? baseSystemPrompt + promptToolFallbackAddendum : baseSystemPrompt,
            },
        ];
        for (const turn of history.slice(-tokenBudget.historyTurns)) {
            if (!turn.error) {
                const trimmed = turn.content.length > tokenBudget.maxTurnChars ? `${turn.content.slice(0, tokenBudget.maxTurnChars)}…` : turn.content;
                msgs.push({ role: turn.role, content: trimmed });
            }
        }
        const imageAttachments = attachments.filter((a) => a.isImage);
        const nonImageNote = attachments.length > 0
            ? '\n' + attachments.map((a) => {
                if (a.extractedText) {
                    return `[Contenido extraído de "${a.name}"]\n${a.extractedText}`;
                }
                return `[Archivo adjunto disponible para guardar en notas: ${a.name}]`;
            }).join('\n\n')
            : '';

        if (!usePromptTools && imageAttachments.length > 0 && (config.provider === 'openai' || config.provider === 'openrouter' || config.provider === 'gemini' || config.provider === 'custom')) {
            msgs.push({
                role: 'user',
                content: [
                    { type: 'text', text: `${userText}${nonImageNote}` },
                    ...imageAttachments.map((img) => ({
                        type: 'image_url',
                        image_url: { url: img.dataUrl },
                    })),
                ],
            });
        } else {
            msgs.push({
                role: 'user',
                content: `${userText}${nonImageNote}`,
            });
        }
        return msgs;
    };

    const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cleanApiKey}`,
    };
    if (config.provider === 'openrouter') {
        headers['X-Title'] = 'MyNotes AI';
    }

    const actionLog: string[] = [];
    const pendingCommits: Array<() => void> = [];
    const pendingPermissions: PendingPermissionAction[] = [];
    const pendingCreatedNotes: Array<{ id: string; title: string; blocks: NoteBlock[] }> = [];
    const choreoMeta: AIChoreoMeta = {
        movedTaskIds: [],
        typewriteTaskIds: [],
        createdNoteIds: [],
        affectedEventIds: [],
        affectedGoalIds: [],
        affectedTransactionIds: [],
    };
    let usePromptTools = false;
    let apiMessages = buildInitialMessages(false);

    for (let step = 0; step < 6; step++) {
        onStatusChange?.('thinking');
        const payload: any = {
            model,
            messages: apiMessages,
            temperature: 0.4,
        };
        if (!usePromptTools && activeTools.length > 0) {
            payload.tools = activeTools;
            payload.tool_choice = 'auto';
        }

        let res: Response | undefined;
        let lastNetErr: any = null;
        for (let attempt = 0; attempt < 3; attempt++) {
            const controller = new AbortController();
            const reqTimer = setTimeout(() => controller.abort(), 45000);
            try {
                res = await fetch(endpoint, {
                    method: 'POST',
                    headers,
                    body: JSON.stringify(payload),
                    signal: controller.signal,
                });
                lastNetErr = null;
            } catch (netErr: any) {
                lastNetErr = netErr;
                if (attempt < 1) {
                    await new Promise((r) => setTimeout(r, 1200));
                    continue;
                }
                break;
            } finally {
                clearTimeout(reqTimer);
            }
            if (res.status !== 429 || attempt === 2) break;
            await new Promise((r) => setTimeout(r, (attempt + 1) * 2200));
        }
        if (!res) {
            throw new Error(
                `No se pudo conectar con ${preset.name} (${lastNetErr?.message || 'error de red'}). Verifique su conexión a internet o intente de nuevo en unos segundos.`
            );
        }

        if (!res.ok) {
            const errText = await res.text().catch(() => '');
            if (res.status === 401) {
                const extraHint = config.provider === 'openrouter'
                    ? ' (las claves de OpenRouter empiezan con "sk-or-v1-", no "csk-or-v1-"; si sigue fallando, genera una clave nueva en openrouter.ai/keys).'
                    : '';
                throw new Error(`Error 401 (Autenticación en ${preset.name}): verifica que tu API Key esté activa y bien pegada en Configuración del asistente${extraHint}`);
            }
            const lower = errText.toLowerCase();
            // If a free/custom model doesn't support native OpenAI tools, automatically switch to prompt-based tools!
            if (
                !usePromptTools &&
                step === 0 &&
                (res.status === 400 || res.status === 404) &&
                (lower.includes('tool') || lower.includes('function') || model === 'openrouter/free')
            ) {
                usePromptTools = true;
                apiMessages = buildInitialMessages(true);
                step = -1;
                continue;
            }
            throw new Error(formatProviderError(res.status, errText || res.statusText));
        }

        const data = await res.json();
        const choice = data?.choices?.[0]?.message;
        if (!choice) {
            throw new Error('El proveedor no devolvió una respuesta válida.');
        }

        if (!usePromptTools) {
            apiMessages.push(choice);
            const toolCalls = choice.tool_calls;
            if (!Array.isArray(toolCalls) || toolCalls.length === 0) {
                // Also check if the model emitted <tool_call> in content anyway
                const contentStr = String(choice.content || '');
                const promptParsed = extractPromptToolCalls(contentStr);
                if (promptParsed.calls.length === 0) {
                    const fallbackText = isSmallTalk ? 'Muy buenas. ¿En qué puedo ayudarle hoy?' : 'Listo, a su disposición.';
                    return {
                        reply: contentStr || fallbackText,
                        actions: actionLog,
                        pendingCommits,
                        pendingPermissions,
                        choreoMeta,
                    };
                }
                const hasSearch = promptParsed.calls.some((c) => isWebSearchTool(c.name));
                onStatusChange?.(hasSearch ? 'searching' : 'action');
                const t0 = Date.now();
                const results = await Promise.all(
                    promptParsed.calls.map(async (c) => ({
                        tool: c.name,
                        result: await executeTool(c.name, c.arguments, attachments, actionLog, pendingCommits, pendingPermissions, pendingCreatedNotes, choreoMeta, isScopeAllowed('notes')),
                    }))
                );
                if (!hasSearch && Date.now() - t0 < 280) {
                    await new Promise((r) => setTimeout(r, 280 - (Date.now() - t0)));
                }
                apiMessages.push({
                    role: 'user',
                    content: `Resultados de herramientas:\n${JSON.stringify(results)}\nAhora responde al usuario con el resultado final.`,
                });
                continue;
            }

            for (const tc of toolCalls) {
                const fnName = tc?.function?.name || '';
                const isSearch = isWebSearchTool(fnName);
                onStatusChange?.(isSearch ? 'searching' : 'action');
                let parsedArgs: any = {};
                try {
                    parsedArgs = tc?.function?.arguments ? JSON.parse(tc.function.arguments) : {};
                } catch {}
                const t0 = Date.now();
                const toolResult = await executeTool(fnName, parsedArgs, attachments, actionLog, pendingCommits, pendingPermissions, pendingCreatedNotes, choreoMeta, isScopeAllowed('notes'));
                if (toolResult?.requiresNotesAccess) {
                    return {
                        reply: '',
                        actions: actionLog,
                        pendingCommits: [],
                        pendingPermissions: [],
                        pendingAccessRequest: {
                            id: `acc_notes_mem_${Date.now()}`,
                            scope: 'notes',
                            scopeLabel: 'Notas (Memoria de la IA)',
                            detail: 'La IA necesita acceso a las notas para guardar las notas de su memoria.',
                        },
                        choreoMeta,
                    };
                }
                if (!isSearch && Date.now() - t0 < 280) {
                    await new Promise((r) => setTimeout(r, 280 - (Date.now() - t0)));
                }
                apiMessages.push({
                    role: 'tool',
                    tool_call_id: tc.id,
                    content: JSON.stringify(toolResult),
                });
            }
        } else {
            const contentStr = String(choice.content || '');
            apiMessages.push({ role: 'assistant', content: contentStr });
            const { calls, cleanText } = extractPromptToolCalls(contentStr);
            if (calls.length === 0) {
                return {
                    reply: cleanText || 'Listo.',
                    actions: actionLog,
                    pendingCommits,
                    pendingPermissions,
                    choreoMeta,
                };
            }
            const hasSearch = calls.some((c) => isWebSearchTool(c.name));
            onStatusChange?.(hasSearch ? 'searching' : 'action');
            const t0 = Date.now();
            const results = await Promise.all(
                calls.map(async (c) => ({
                    tool: c.name,
                    result: await executeTool(c.name, c.arguments, attachments, actionLog, pendingCommits, pendingPermissions, pendingCreatedNotes, choreoMeta, isScopeAllowed('notes')),
                }))
            );
            if (!hasSearch && Date.now() - t0 < 280) {
                await new Promise((r) => setTimeout(r, 280 - (Date.now() - t0)));
            }
            apiMessages.push({
                role: 'user',
                content: `Resultados de herramientas:\n${JSON.stringify(results)}\nResponde al usuario confirmando lo realizado (sin etiquetas <tool_call>).`,
            });
        }
    }

    return {
        reply: 'Completé las acciones solicitadas.',
        actions: actionLog,
        pendingCommits,
        pendingPermissions,
        choreoMeta,
    };
}
