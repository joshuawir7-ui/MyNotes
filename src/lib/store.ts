import { create } from 'zustand'
// Force HMR Update para balance en tiempo real
import { persist, createJSONStorage } from 'zustand/middleware'
import { Language, translations } from './translations'
import { NotificationManager } from './notifications';
import { saveBlobToIndexedDB } from './blob-storage';
import { Preferences } from '@capacitor/preferences'
import { registerPlugin, Capacitor } from '@capacitor/core'
import { get, set as idbSet, del } from 'idb-keyval'
import { App } from '@capacitor/app'
import { BackgroundTask } from '@capawesome/capacitor-background-task'

const isNative = Capacitor.isNativePlatform();
import {
    getAccessToken as getWebAccessToken,
    getValidAccessToken as getValidWebAccessToken,
    isWebLinked,
    isWebReauthRequired,
    refresh as refreshWebSession,
} from './web-auth';

import { isIdle, whenIdle } from './interaction-gate';
import { recordSyncMetric, getPerfFlags, perfStamp, hudRecordSet, hudRecordPersistSend, hudRecordSerialized, hudRecordHydration, hudRecordNotesDiskWrite } from './perf-debug';

export const WidgetSync = registerPlugin<{
    updateWidgetData: (data: { goals?: string, appointments?: string, notes?: string, tasks?: string, dailySnapshots?: string, language?: string, currency?: string, notificationsEnabled?: string, isDarkMode?: string, pinnedNoteId?: string, priorityRemindersEnabled?: boolean, priorityReminderSlots?: string, noteFontFamily?: string }) => Promise<void>;
    showHabitNotification: (data: { tasks: string }) => Promise<void>;
    getTasks: () => Promise<{ tasks: string }>;
    getNotes: () => Promise<{ notes: string }>;
    getAppointments: () => Promise<{ appointments: string }>;
    getPendingOpenNote: () => Promise<{ noteId: string | null }>;
    clearPendingOpenNote: () => Promise<void>;
    getPendingOpenHabitTimer: () => Promise<{ taskId: string | null }>;
    clearPendingOpenHabitTimer: () => Promise<void>;
    requestPinNotesWidget: () => Promise<{ supported: boolean, requested: boolean }>;
    requestPinCountdownWidget?: () => Promise<{ supported: boolean, requested: boolean }>;
    enqueueCloudSync: (data: { token: string, payload: string }) => Promise<void>;
    openMiuiAutostart: () => Promise<void>;
    openBatteryOptimizationSettings: () => Promise<void>;
    startTaskGroupReminder: () => Promise<void>;
    stopTaskGroupReminder: () => Promise<void>;
    enqueueImageDownload: (data: { token: string, driveFileId: string, noteId: string, blockId: string, fileName?: string }) => Promise<void>;
    openAppSettings: () => Promise<void>;
    requestNotificationPermission: () => Promise<{ granted?: boolean } | void>;
    openFile: (data: { url: string, mimeType?: string }) => Promise<void>;
    generateVideoThumbnailNative: (data: { videoPath: string }) => Promise<{ base64: string }>;
    updateBalanceTransactions: (data: { transactions: string, goal?: number }) => Promise<void>;
    getPendingBalanceTransactions: () => Promise<{ transactions: string }>;
}>('WidgetSync');

if (isNative) {
    (WidgetSync as any).addListener('imageDownloaded', (data: { driveFileId: string, noteId: string, blockId: string, localUri: string }) => {
        const state = useStore.getState();
        if (state.updateNoteBlockContent) {
            const note = state.notes.find(n => n.id === data.noteId);
            const block = note?.blocks?.find(b => b.id === data.blockId);
            if (block?.type === 'file') {
                const oldContent = typeof block.content === 'object' && block.content !== null ? block.content : {};
                state.updateNoteBlockContent(data.noteId, data.blockId, { ...oldContent, url: data.localUri });
            } else {
                state.updateNoteBlockContent(data.noteId, data.blockId, data.localUri);
            }
        }
    });
}

import { Filesystem, Directory, Encoding } from '@capacitor/filesystem'
import { combineBackupData, detectSyncConflicts, mergeBackupData, sanitizeDataForDriveUpload, shouldEarlyExit } from './sync-logic'
import { getOrCreateBackupFolderStructure, getTargetSubfolderId, moveDriveFile, organizeLooseDriveFiles } from './drive-folder-manager'

const writeDebounces: Record<string, any> = {};
const pendingWrites: Record<string, string> = {};

const indexedDBStore = {
    db: null as any,
    init: async () => {
        if (typeof window === 'undefined') return null;
        if (indexedDBStore.db) return indexedDBStore.db;
        return new Promise((resolve) => {
            try {
                const request = indexedDB.open('MyNotesDatabase', 1);
                request.onupgradeneeded = (e: any) => {
                    const db = e.target.result;
                    if (!db.objectStoreNames.contains('files')) {
                        db.createObjectStore('files');
                    }
                };
                request.onsuccess = (e: any) => {
                    indexedDBStore.db = e.target.result;
                    resolve(indexedDBStore.db);
                };
                request.onerror = () => resolve(null);
            } catch (e) {
                resolve(null);
            }
        });
    },
    get: async (key: string): Promise<string | null> => {
        const db = await indexedDBStore.init();
        if (!db) return null;
        return new Promise((resolve) => {
            try {
                const tx = db.transaction('files', 'readonly');
                const store = tx.objectStore('files');
                const request = store.get(key);
                request.onsuccess = () => resolve(request.result || null);
                request.onerror = () => resolve(null);
            } catch (e) {
                resolve(null);
            }
        });
    },
    set: async (key: string, val: string): Promise<boolean> => {
        const db = await indexedDBStore.init();
        if (!db) return false;
        return new Promise((resolve) => {
            try {
                const tx = db.transaction('files', 'readwrite');
                const store = tx.objectStore('files');
                const request = store.put(val, key);
                request.onsuccess = () => resolve(true);
                request.onerror = () => resolve(false);
            } catch (e) {
                resolve(false);
            }
        });
    }
};

export const readAllTasksFromDisk = async (currentInMemory: Task[]): Promise<Task[]> => {
    if (typeof window === 'undefined') return currentInMemory;
    try {
        let dataStr: string | null = null;
        if (isNative) {
            try {
                const result = await Filesystem.readFile({
                    path: 'mynotes_full_tasks.json',
                    directory: Directory.Data,
                    encoding: Encoding.UTF8
                });
                dataStr = result.data as string;
            } catch (e) { }
        } else {
            // Web: Try IndexedDB first
            dataStr = await indexedDBStore.get('mynotes_full_tasks');
            // Migration fallback
            if (!dataStr) {
                dataStr = localStorage.getItem('mynotes_full_tasks');
                if (dataStr) {
                    await indexedDBStore.set('mynotes_full_tasks', dataStr);
                    try {
                        localStorage.removeItem('mynotes_full_tasks');
                    } catch (e) { }
                }
            }
        }
        if (dataStr) {
            const parsed = JSON.parse(dataStr);
            if (Array.isArray(parsed)) {
                if (Array.isArray(currentInMemory) && currentInMemory.length > 0) {
                    return mergeLists(currentInMemory, parsed, true, useStore.getState().deletedItems);
                }
                return parsed;
            }
        }
    } catch (err) {
        console.warn('Failed to read all tasks from disk', err);
    }
    return currentInMemory;
};

export const readAllNotesFromDisk = async (currentInMemory: Note[]): Promise<Note[]> => {
    if (typeof window === 'undefined') return currentInMemory;
    try {
        let dataStr: string | null = null;
        if (isNative) {
            try {
                const result = await Filesystem.readFile({
                    path: 'mynotes_full_notes.json',
                    directory: Directory.Data,
                    encoding: Encoding.UTF8
                });
                dataStr = result.data as string;
            } catch (e) { }
        } else {
            // Web: Try IndexedDB first
            dataStr = await indexedDBStore.get('mynotes_full_notes');
            // Migration fallback
            if (!dataStr) {
                dataStr = localStorage.getItem('mynotes_full_notes');
                if (dataStr) {
                    await indexedDBStore.set('mynotes_full_notes', dataStr);
                    try {
                        localStorage.removeItem('mynotes_full_notes');
                    } catch (e) { }
                }
            }
        }
        if (dataStr) {
            const parsed = JSON.parse(dataStr);
            if (Array.isArray(parsed)) {
                return mergeNotesLists(currentInMemory, parsed, false);
            }
        }
    } catch (err) {
        console.warn('Failed to read all notes from disk', err);
    }
    return currentInMemory;
};

export const saveAllTasksToDisk = async (tasks: Task[]) => {
    if (typeof window === 'undefined') return;
    try {
        const data = JSON.stringify(tasks);
        if (isNative) {
            await Filesystem.writeFile({
                path: 'mynotes_full_tasks.json',
                data,
                directory: Directory.Data,
                encoding: Encoding.UTF8
            });
        } else {
            // Web: save to IndexedDB
            const success = await indexedDBStore.set('mynotes_full_tasks', data);
            if (!success) {
                try {
                    localStorage.setItem('mynotes_full_tasks', data);
                } catch (err) {
                    console.warn('Failed to save to localStorage fallback', err);
                }
            }
        }
    } catch (err) {
        console.warn('Failed to save all tasks to disk', err);
    }
};

export const saveAllNotesToDisk = async (notes: Note[]) => {
    if (typeof window === 'undefined') return;
    try {
        hudRecordNotesDiskWrite();
        const data = JSON.stringify(notes);
        if (isNative) {
            await Filesystem.writeFile({
                path: 'mynotes_full_notes.json',
                data,
                directory: Directory.Data,
                encoding: Encoding.UTF8
            });
        } else {
            // Web: save to IndexedDB
            const success = await indexedDBStore.set('mynotes_full_notes', data);
            if (!success) {
                try {
                    localStorage.setItem('mynotes_full_notes', data);
                } catch (err) {
                    console.warn('Failed to save to localStorage fallback', err);
                }
            }
        }
    } catch (err) {
        console.warn('Failed to save all notes to disk', err);
    }
};

// AppStateChange listener is placed at the end of the file to ensure all store functions are fully hoisted and initialized

// Custom storage for Capacitor to avoid SharedPreferences size limits (1-2MB)
let isSyncing = false;
let syncQueued = false;
let activeSyncPromise: Promise<boolean> | null = null;
let syncWorker: Worker | null = null;
let workerReqId = 0;
const workerResolvers = new Map<number, { resolve: (serialized: string) => void; reject: (err: unknown) => void }>();

if (typeof window !== 'undefined') {
    syncWorker = new Worker(new URL('./sync-worker.ts', import.meta.url));
    syncWorker.addEventListener('message', (e: MessageEvent) => {
        const { id, serialized, error } = e.data || {};
        const entry = workerResolvers.get(id);
        if (!entry) return;
        workerResolvers.delete(id);
        if (error) {
            entry.reject(new Error(error));
        } else {
            entry.resolve(serialized);
        }
    });
    syncWorker.addEventListener('error', (err) => {
        for (const [id, entry] of workerResolvers.entries()) {
            workerResolvers.delete(id);
            entry.reject(err);
        }
    });
}

const lastPersistedState: Record<string, Record<string, unknown>> = {};
let pendingPersist: { name: string; value: any } | null = null;
let persistDebounceTimer: ReturnType<typeof setTimeout> | null = null;
let activePersistPromise: Promise<void> | null = null;

function isShallowEqualObj(a: any, b: any): boolean {
    if (a === b) return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    if (keysA.length !== keysB.length) return false;
    for (let i = 0; i < keysA.length; i++) {
        const k = keysA[i];
        if (a[k] !== b[k]) return false;
    }
    return true;
}

function serializeWithWorker(name: string, value: any): Promise<string> {
    if (!syncWorker) {
        const tStr0 = performance.now();
        const serialized = JSON.stringify(value);
        hudRecordPersistSend(0);
        hudRecordSerialized(performance.now() - tStr0, serialized.length / 1024);
        return Promise.resolve(serialized);
    }
    const id = ++workerReqId;
    return new Promise<string>((resolve, reject) => {
        workerResolvers.set(id, { resolve, reject });
        const tPost0 = performance.now();
        syncWorker!.postMessage({ id, name, state: value });
        const cloneMs = performance.now() - tPost0;
        hudRecordPersistSend(cloneMs);
    }).catch((err) => {
        console.error('[PERF][persist.setItem] Worker falló:', err);
        return JSON.stringify(value);
    });
}

async function dispatchPersistNow(item: { name: string; value: any }): Promise<void> {
    const { name, value } = item;
    if (value?.state) {
        lastPersistedState[name] = value.state;
    }
    const t0 = performance.now();
    const serialized = await serializeWithWorker(name, value);
    const dur = performance.now() - t0;
    const kb = serialized.length / 1024;
    hudRecordSerialized(dur, kb);
    console.log(`[PERF][persist.setItem] Serializó ${kb.toFixed(2)} KB en ${dur.toFixed(2)} ms`);
    await capacitorStorage.setItem(name, serialized);
}

export const flushPersistNow = async (): Promise<void> => {
    if (persistDebounceTimer) {
        clearTimeout(persistDebounceTimer);
        persistDebounceTimer = null;
    }
    const item = pendingPersist;
    pendingPersist = null;
    if (item) {
        const p = dispatchPersistNow(item).finally(() => {
            if (activePersistPromise === p) activePersistPromise = null;
        });
        activePersistPromise = p;
        await p;
    } else if (activePersistPromise) {
        await activePersistPromise;
    }
};

// Enhanced to include backup and recovery to prevent data loss
const capacitorStorage = {
    getItem: async (name: string): Promise<string | null> => {
        if (typeof window === 'undefined') return null;

        // Return pending in-memory write if it exists to keep reads consistent
        if (pendingWrites[name] !== undefined) {
            return pendingWrites[name];
        }

        const tryRead = async (suffix: string) => {
            if (!isNative) return null; // Web bypasses filesystem check
            try {
                const result = await Filesystem.readFile({
                    path: `${name}${suffix}.json`,
                    directory: Directory.Data,
                    encoding: Encoding.UTF8,
                });
                if (result.data && (result.data as string).trim() !== '' && result.data !== '{}') {
                    // Quick JSON validation to ensure it's not corrupted
                    JSON.parse(result.data as string);
                    return result.data as string;
                }
            } catch (e) {
                // Ignore read/parse errors
            }
            return null;
        };

        // 1. Try primary file
        let data = await tryRead('');
        if (data) {
            pendingWrites[name] = data; // Cache it
            return data;
        }

        // 2. Try backup file
        data = await tryRead('.bak');
        if (data) {
            console.warn("Recovered data from backup file");
            pendingWrites[name] = data; // Cache it
            return data;
        }

        // 3. Fallback to idb-keyval / Preferences (migration from older versions / Web support)
        try {
            const idbValue = await get(name);
            if (idbValue && idbValue !== '{}') {
                pendingWrites[name] = idbValue;
                return idbValue;
            }
            const { value } = await Preferences.get({ key: name });
            if (value && value !== '{}') {
                try {
                    JSON.parse(value); // Validate
                    if (isNative) {
                        await Filesystem.writeFile({
                            path: `${name}.json`,
                            data: value,
                            directory: Directory.Data,
                            encoding: Encoding.UTF8,
                        });
                        await Preferences.remove({ key: name });
                    } else {
                        await idbSet(name, value);
                        try { await Preferences.remove({ key: name }); } catch(e){}
                    }
                    pendingWrites[name] = value; // Cache it
                    return value;
                } catch (migrateErr) {
                    console.error("Migration parse/write failed", migrateErr);
                    // On web, if JSON is valid but filesystem operations failed/skipped, we still return the value
                    if (!isNative) {
                        pendingWrites[name] = value; // Cache it
                        return value;
                    }
                }
            }
        } catch (prefErr) { }

        return null;
    },
    setItem: async (name: string, value: string): Promise<void> => {
        if (typeof window === 'undefined') return;

        const tCall = performance.now();
        const kb = (value.length / 1024).toFixed(2);
        console.log(`[PERF][capacitorStorage.setItem] Llamada recibida para '${name}' (${kb} KB). Programando debounce.`);

        // Cache the latest value in-memory immediately
        pendingWrites[name] = value;

        if (writeDebounces[name]) {
            clearTimeout(writeDebounces[name]);
        }

        const performWrite = async () => {
            const dataToWrite = pendingWrites[name];
            if (!dataToWrite) return;
            const tStartWrite = performance.now();

            try {
                // Safety check to avoid writing corrupted/empty state if something went wrong
                if (dataToWrite === '{}') {
                    console.warn("Preventing write of empty state to protect data");
                    return;
                }

                if (isNative) {
                    // 1. Backup the current file before overwriting
                    const tBackup0 = performance.now();
                    try {
                        const existing = await Filesystem.readFile({
                            path: `${name}.json`,
                            directory: Directory.Data,
                            encoding: Encoding.UTF8,
                        });
                        if (existing.data) {
                            await Filesystem.writeFile({
                                path: `${name}.bak.json`,
                                data: existing.data,
                                directory: Directory.Data,
                                encoding: Encoding.UTF8,
                            });
                        }
                    } catch (e) { } // It's okay if backup fails (e.g. file doesn't exist yet)
                    const backupDuration = (performance.now() - tBackup0).toFixed(2);

                    // 2. Write the new data
                    const tPrimary0 = performance.now();
                    await Filesystem.writeFile({
                        path: `${name}.json`,
                        data: dataToWrite,
                        directory: Directory.Data,
                        encoding: Encoding.UTF8,
                    });
                    const primaryDuration = (performance.now() - tPrimary0).toFixed(2);
                    const totalDuration = (performance.now() - tStartWrite).toFixed(2);
                    console.log(`[PERF][capacitorStorage.setItem] DISCO '${name}': backup=${backupDuration}ms, write=${primaryDuration}ms, TOTAL I/O=${totalDuration}ms (esperó en debounce ${(tStartWrite - tCall).toFixed(2)}ms)`);
                } else {
                    // Web fallback using idb-keyval
                    const tIdb0 = performance.now();
                    await idbSet(name, dataToWrite);
                    console.log(`[PERF][capacitorStorage.setItem] IndexedDB '${name}': ${(performance.now() - tIdb0).toFixed(2)} ms (esperó en debounce ${(tStartWrite - tCall).toFixed(2)}ms)`);
                }
            } catch (e) {
                console.error('[PERF][capacitorStorage.setItem] Storage save error', e);
            }
        };

        // Debounce by 2000ms on both web and native to prevent UI stutter/disk thrashing (especially during Pomodoro ticks)
        writeDebounces[name] = setTimeout(performWrite, 2000);
    },
    removeItem: async (name: string): Promise<void> => {
        if (typeof window === 'undefined') return;
        delete pendingWrites[name];
        if (isNative) {
            try { await Filesystem.deleteFile({ path: `${name}.json`, directory: Directory.Data }); } catch (e) { }
            try { await Filesystem.deleteFile({ path: `${name}.bak.json`, directory: Directory.Data }); } catch (e) { }
        } else {
            try { await del(name); } catch (e) { }
            try { await Preferences.remove({ key: name }); } catch (e) { }
        }
    },
};

export const flushStorage = async () => {
    for (const name of Object.keys(pendingWrites)) {
        if (writeDebounces[name]) {
            clearTimeout(writeDebounces[name]);
            delete writeDebounces[name];
        }
        const dataToWrite = pendingWrites[name];
        if (dataToWrite && dataToWrite !== '{}') {
            try {
                if (isNative) {
                    try {
                        const existing = await Filesystem.readFile({
                            path: `${name}.json`,
                            directory: Directory.Data,
                            encoding: Encoding.UTF8,
                        });
                        if (existing.data) {
                            await Filesystem.writeFile({
                                path: `${name}.bak.json`,
                                data: existing.data,
                                directory: Directory.Data,
                                encoding: Encoding.UTF8,
                            });
                        }
                    } catch (e) { }

                    await Filesystem.writeFile({
                        path: `${name}.json`,
                        data: dataToWrite,
                        directory: Directory.Data,
                        encoding: Encoding.UTF8,
                    });
                } else {
                    await Preferences.set({
                        key: name,
                        value: dataToWrite
                    });
                }
            } catch (e) {
                console.error('flushStorage error', e);
            }
        }
    }
};

// Register beforeunload event on web to immediately flush any pending writes before tab/browser close
if (typeof window !== 'undefined') {
    window.addEventListener('beforeunload', () => {
        for (const name of Object.keys(pendingWrites)) {
            if (writeDebounces[name]) {
                clearTimeout(writeDebounces[name]);
                delete writeDebounces[name];
            }
            const dataToWrite = pendingWrites[name];
            if (dataToWrite && dataToWrite !== '{}') {
                try {
                    // Save to both standard key and _cap_ prefixed key to ensure compatibility with Preferences
                    localStorage.setItem(name, dataToWrite);
                    localStorage.setItem(`_cap_${name}`, dataToWrite);
                } catch (e) {
                    console.error('Failed to flush store to localStorage on beforeunload', e);
                }
            }
        }
    });
}

export const getLocalDateString = (d = new Date()) => {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
};

const getInitialLanguage = (): Language => {
    if (typeof window === 'undefined') return 'en'
    const browserLang = window.navigator.language.split('-')[0]
    return (Object.keys(translations).includes(browserLang)) ? browserLang as Language : 'en'
}

// Helper: check if an item has meaningful content (not empty)
const itemHasContent = (item: any): boolean => {
    if (!item) return false;
    // For notes: check blocks array
    if (Array.isArray(item.blocks)) {
        return item.blocks.some((b: any) => {
            if (!b) return false;
            const c = b.content;
            if (Array.isArray(c)) return c.length > 0;
            if (typeof c === 'string') return c.trim().length > 0;
            if (c && typeof c === 'object') return Object.keys(c).length > 0;
            return false;
        });
    }
    // For tasks/goals: has a title
    if (typeof item.title === 'string') return item.title.trim().length > 0;
    return true; // Unknown type, assume has content
};

const mergeLists = <T extends { id: string; lastUpdated?: number }>(
    localList: T[] | undefined,
    remoteList: T[] | undefined,
    useLocalForConflicts: boolean,
    deletedItems?: Record<string, number>
): T[] => {
    const local = localList || [];
    const remote = remoteList || [];
    const mergedMap = new Map<string, T>();
    const deletes = deletedItems || {};

    // First add all remote items
    for (const item of remote) {
        if (item && item.id) {
            const deletedTime = deletes[item.id];
            const itemTime = item.lastUpdated || 0;
            if (deletedTime && itemTime <= deletedTime) {
                continue; // Discard deleted item
            }
            mergedMap.set(item.id, item);
        }
    }

    // Merge local items, resolving conflicts based on individual item timestamps
    for (const item of local) {
        if (item && item.id) {
            const deletedTime = deletes[item.id];
            const itemTime = item.lastUpdated || 0;
            if (deletedTime && itemTime <= deletedTime) {
                continue; // Discard deleted item
            }

            const existing = mergedMap.get(item.id);
            if (existing) {
                const existingTime = existing.lastUpdated || 0;
                const localTime = itemTime;

                // SAFETY: Never overwrite an item that has content with one that is empty.
                // If remote is empty/blank but local has real content, local always wins.
                const remoteHasContent = itemHasContent(existing);
                const localHasContent = itemHasContent(item);
                if (localHasContent && !remoteHasContent) {
                    mergedMap.set(item.id, item);
                    continue;
                }
                // Conversely, if remote has content and local is empty, keep remote (do nothing).
                if (!localHasContent && remoteHasContent) {
                    continue;
                }

                if (localTime > existingTime) {
                    // Local is newer, overwrite remote
                    mergedMap.set(item.id, item);
                } else if (localTime === existingTime) {
                    // Equal or missing timestamps: use useLocalForConflicts fallback
                    if (useLocalForConflicts) {
                        mergedMap.set(item.id, item);
                    }
                }
                // Remote is newer, keep existing (do nothing)
            } else {
                // Not in remote, add it
                mergedMap.set(item.id, item);
            }
        }
    }

    return Array.from(mergedMap.values());
}

const mergeNotesLists = (
    localNotes: Note[] | undefined,
    remoteNotes: Note[] | undefined,
    useLocalForConflicts: boolean,
    deletedItems?: Record<string, number>
): Note[] => {
    const merged = mergeLists(localNotes, remoteNotes, useLocalForConflicts, deletedItems);

    const localMap = new Map((localNotes || []).map(n => [n.id, n]));
    const remoteMap = new Map((remoteNotes || []).map(n => [n.id, n]));

    return merged.map(note => {
        const local = localMap.get(note.id);
        const remote = remoteMap.get(note.id);

        const localBlocks = Array.isArray(local?.blocks) ? local!.blocks : [];
        const remoteBlocks = Array.isArray(remote?.blocks) ? remote!.blocks : [];
        const currentBlocks = Array.isArray(note.blocks) ? note.blocks : [];

        // Helper: does a blocks array contain real text/content?
        const blocksHaveContent = (blocks: any[]) => blocks.some(b => {
            if (!b) return false;
            const c = b.content;
            if (Array.isArray(c)) return c.length > 0;
            if (typeof c === 'string') return c.trim().length > 0;
            if (c && typeof c === 'object') return Object.keys(c).length > 0;
            return false;
        });

        const currentHasContent = blocksHaveContent(currentBlocks);
        const localHasContent = blocksHaveContent(localBlocks);
        const remoteHasContent = blocksHaveContent(remoteBlocks);

        // SAFETY: if the winning note has no content, check if local or remote have content to recover
        if (!currentHasContent) {
            // Prefer whichever has content — local takes priority on tie
            if (localHasContent) {
                return { ...note, blocks: localBlocks };
            }
            if (remoteHasContent) {
                return { ...note, blocks: remoteBlocks };
            }
        }

        // If current blocks are empty (zero length), also try to recover
        if (currentBlocks.length === 0) {
            if (localBlocks.length > 0) {
                return { ...note, blocks: localBlocks };
            }
            if (remoteBlocks.length > 0) {
                return { ...note, blocks: remoteBlocks };
            }
        }

        // PREVENT OVERWRITING LOCAL CACHE & NORMALIZE FOREIGN REMOTE PATHS:
        // Keep any URI that is valid on the current platform (whether from localBlocks or from finalNote itself),
        // and only normalize to `drive://<id>` when the URI is empty or belongs to a foreign platform.
        const isUsableOnCurrentPlatform = (u: any): boolean => {
            if (typeof u !== 'string' || !u || u.startsWith('drive://')) return false;
            if (isNative) {
                return u.startsWith('file://') || u.startsWith('/data/') || u.startsWith('content://') || u.startsWith('http://localhost') || u.startsWith('data:');
            }
            return u.startsWith('indexeddb://') || u.startsWith('data:') || u.startsWith('blob:');
        };

        let finalNote = note;
        if (Array.isArray(finalNote.blocks)) {
            const preservedBlocks = finalNote.blocks.map(b => {
                if (b && ['image', 'video', 'file', 'drawing'].includes(b.type) && b.driveFileId) {
                    const currentUrl = typeof b.content === 'string' ? b.content : b.content?.url;
                    if (isUsableOnCurrentPlatform(currentUrl)) {
                        return b;
                    }
                    const localB = localBlocks.find(lb => lb && (lb.id === b.id || lb.driveFileId === b.driveFileId));
                    if (localB && localB.content) {
                        const localUrl = typeof localB.content === 'string' ? localB.content : localB.content?.url;
                        if (isUsableOnCurrentPlatform(localUrl)) {
                            return typeof b.content === 'string' || b.content == null
                                ? { ...b, content: localUrl }
                                : { ...b, content: { ...b.content, url: localUrl } };
                        }
                    }
                    const remoteB = remoteBlocks.find(rb => rb && (rb.id === b.id || rb.driveFileId === b.driveFileId));
                    if (remoteB && remoteB.content) {
                        const remoteUrl = typeof remoteB.content === 'string' ? remoteB.content : remoteB.content?.url;
                        if (isUsableOnCurrentPlatform(remoteUrl)) {
                            return typeof b.content === 'string' || b.content == null
                                ? { ...b, content: remoteUrl }
                                : { ...b, content: { ...b.content, url: remoteUrl } };
                        }
                    }
                    const driveUri = `drive://${b.driveFileId}`;
                    return typeof b.content === 'string' || b.content == null
                        ? { ...b, content: driveUri }
                        : { ...b, content: { ...b.content, url: driveUri } };
                }
                return b;
            });
            finalNote = { ...finalNote, blocks: preservedBlocks };
        }

        return finalNote;
    });
};

const mergeDeletedItems = (
    localDeleted: Record<string, number> | undefined,
    remoteDeleted: Record<string, number> | undefined
): Record<string, number> => {
    const local = localDeleted || {};
    const remote = remoteDeleted || {};
    const merged: Record<string, number> = { ...remote };

    for (const key of Object.keys(local)) {
        merged[key] = Math.max(merged[key] || 0, local[key]);
    }

    // Prune deletedItems older than 30 days to keep the state small
    const pruneLimit = Date.now() - 30 * 24 * 60 * 60 * 1000;
    for (const key of Object.keys(merged)) {
        if (merged[key] < pruneLimit) {
            delete merged[key];
        }
    }

    return merged;
};


const mergeUser = (localUser: any, remoteUser: any): any => {
    if (!remoteUser) return localUser;
    if (!localUser) return remoteUser;
    return {
        xp: Math.max(localUser.xp || 0, remoteUser.xp || 0),
        level: Math.max(localUser.level || 1, remoteUser.level || 1),
        streak: Math.max(localUser.streak || 0, remoteUser.streak || 0),
        focusTimeMinutes: Math.max(localUser.focusTimeMinutes || 0, remoteUser.focusTimeMinutes || 0),
        dailyGoal: localUser.dailyGoal || remoteUser.dailyGoal || 5
    };
}

const mergeDailySnapshots = (localSnapshots: any, remoteSnapshots: any): any => {
    const local = localSnapshots || {};
    const remote = remoteSnapshots || {};
    const merged: any = { ...remote };

    for (const key of Object.keys(local)) {
        if (merged[key]) {
            merged[key] = {
                total: Math.max(merged[key].total || 0, local[key].total || 0),
                completed: Math.max(merged[key].completed || 0, local[key].completed || 0)
            };
        } else {
            merged[key] = local[key];
        }
    }
    return merged;
}


let syncTimeout: any;
let lastSyncedGoals: any = null;
let lastSyncedAppointments: any = null;
let lastSyncedNotes: any = null;
let lastSyncedTasks: any = null;
let lastSyncedSnapshots: any = null;
let lastSyncedNotificationsEnabled: string | null = null;
let lastSyncedIsDarkMode: string | null = null;
let lastSyncedPinnedNoteId: string | null = null;
let lastSyncedPriorityRemindersEnabled: boolean | null = null;
let lastSyncedPriorityReminderSlots: string | null = null;
let lastSyncedNoteFontFamily: string | null = null;
let lastSyncedLanguage: string | null = null;
let lastSyncedCurrency: string | null = null;

// Dedicated worker for widget payload building (separate from the persist worker).
let widgetWorker: Worker | null = null;
let widgetWorkerFailed = false;
let widgetJobId = 0;
const widgetPending = new Map<number, { resolve: (v: any) => void; reject: (e: any) => void; job: any }>();

const getWidgetWorker = (): Worker | null => {
    if (widgetWorker || widgetWorkerFailed || typeof window === 'undefined' || typeof Worker === 'undefined') return widgetWorker;
    try {
        widgetWorker = new Worker(new URL('./widget-sync-worker.ts', import.meta.url));
        widgetWorker.onmessage = (e: MessageEvent) => {
            const p = widgetPending.get(e.data?.id);
            if (!p) return;
            widgetPending.delete(e.data.id);
            if (e.data.error) p.reject(new Error(e.data.error)); else p.resolve(e.data.result);
        };
        widgetWorker.onerror = () => {
            widgetWorkerFailed = true;
            widgetWorker = null;
            // Resolve anything in flight via main-thread fallback
            widgetPending.forEach((p) => {
                import('./widget-payload').then(m => p.resolve(m.buildWidgetPayload(p.job))).catch(p.reject);
            });
            widgetPending.clear();
        };
    } catch (e) {
        widgetWorkerFailed = true;
        widgetWorker = null;
    }
    return widgetWorker;
};

const buildWidgetPayloadAsync = async (job: any): Promise<Record<string, string>> => {
    const worker = getWidgetWorker();
    if (!worker) {
        const { buildWidgetPayload } = await import('./widget-payload');
        return buildWidgetPayload(job);
    }
    return new Promise((resolve, reject) => {
        const id = ++widgetJobId;
        widgetPending.set(id, { resolve, reject, job });
        worker.postMessage({ id, ...job });
    });
};

export const syncWidgetData = async (goals?: any[], appointments?: any[], notes?: any[], tasks?: any[], immediate = false) => {
    if (!isNative) return;

    if (syncTimeout) clearTimeout(syncTimeout);

    const performSync = async () => {
        try {
            const state = useStore.getState();

            const currentGoals = goals || state.goals;
            const currentAppointments = appointments || state.appointments;
            const currentNotes = notes || state.notes;
            const currentTasks = tasks || state.tasks;
            const currentSnapshots = state.dailySnapshots;
            const currentNotificationsEnabled = state.notificationsEnabled ? "true" : "false";
            const isDark = typeof document !== 'undefined' ? document.documentElement.classList.contains('dark') : false;
            const currentIsDarkMode = isDark ? "true" : "false";
            const currentPinnedNoteId = state.pinnedNoteId;
            const currentNoteFontFamily = state.noteFontFamily || "default";

            const updatePayload: any = {};

            // Only collections whose reference changed are sent to the worker, which does the
            // heavy mapping + JSON.stringify off the main thread.
            const job: any = {};
            if (currentGoals !== lastSyncedGoals) { job.goals = currentGoals || []; lastSyncedGoals = currentGoals; }
            if (currentAppointments !== lastSyncedAppointments) { job.appointments = currentAppointments || []; lastSyncedAppointments = currentAppointments; }
            if (currentTasks !== lastSyncedTasks) { job.tasks = currentTasks || []; lastSyncedTasks = currentTasks; }
            if (currentNotes !== lastSyncedNotes) { job.notes = currentNotes || []; lastSyncedNotes = currentNotes; }
            if (currentSnapshots !== lastSyncedSnapshots) { job.snapshots = currentSnapshots || {}; lastSyncedSnapshots = currentSnapshots; }

            if (Object.keys(job).length > 0) {
                Object.assign(updatePayload, await buildWidgetPayloadAsync(job));
            }

            if (currentNotificationsEnabled !== lastSyncedNotificationsEnabled) {
                updatePayload.notificationsEnabled = currentNotificationsEnabled;
                lastSyncedNotificationsEnabled = currentNotificationsEnabled;
            }

            if (currentIsDarkMode !== lastSyncedIsDarkMode) {
                updatePayload.isDarkMode = currentIsDarkMode;
                lastSyncedIsDarkMode = currentIsDarkMode;
            }

            if (currentPinnedNoteId !== lastSyncedPinnedNoteId) {
                updatePayload.pinnedNoteId = currentPinnedNoteId || "";
                lastSyncedPinnedNoteId = currentPinnedNoteId;
            }

            if (currentNoteFontFamily !== lastSyncedNoteFontFamily) {
                updatePayload.noteFontFamily = currentNoteFontFamily;
                lastSyncedNoteFontFamily = currentNoteFontFamily;
            }

            const currentLanguage = state.language || "es";
            if (currentLanguage !== lastSyncedLanguage) {
                updatePayload.language = currentLanguage;
                lastSyncedLanguage = currentLanguage;
            }

            const currentCurrency = state.currency || (currentLanguage === "zh" ? "¥" : "$");
            if (currentCurrency !== lastSyncedCurrency) {
                updatePayload.currency = currentCurrency;
                lastSyncedCurrency = currentCurrency;
            }

            if (state.priorityReminderSettings) {
                if (state.priorityReminderSettings.enabled !== lastSyncedPriorityRemindersEnabled) {
                    updatePayload.priorityRemindersEnabled = state.priorityReminderSettings.enabled;
                    lastSyncedPriorityRemindersEnabled = state.priorityReminderSettings.enabled;
                }
                const slotsStr = JSON.stringify(state.priorityReminderSettings.slots);
                if (slotsStr !== lastSyncedPriorityReminderSlots) {
                    updatePayload.priorityReminderSlots = slotsStr;
                    lastSyncedPriorityReminderSlots = slotsStr;
                }
            }

            // Only update if there's actually something new
            if (Object.keys(updatePayload).length > 0) {
                await WidgetSync.updateWidgetData(updatePayload);
            }
        } catch (err) {
            console.error("Failed to sync widget data:", err);
        }
    };

    if (immediate) {
        await performSync();
    } else {
        // Debounce by 4000ms: home-screen widgets don't need to reflect every keystroke
        syncTimeout = setTimeout(performSync, 4000);
    }
};

const showNativeHabitNotification = async (tasks: any[]) => {
    // We now use local notifications to schedule them properly
    NotificationManager.scheduleDailyHabitReminders(tasks).catch(console.error);
};

export type EnergyLevel = 'High' | 'Medium' | 'Low'
export type RecurrenceType = 'None' | 'Daily' | 'Weekly' | 'Monthly' | 'Once'

export interface SubHabit {
    id: string
    title: string
    activeDays?: number[] // 0=Sun..6=Sat; empty/undefined = every day
    completedDates: string[] // YYYY-MM-DD
}

export interface Task {
    id: string
    title: string
    completed: boolean
    energyLevel: EnergyLevel
    projectId: string
    dueDate?: string // YYYY-MM-DD
    recurrence: RecurrenceType
    completedDates: string[] // ISO Date strings for recurring tasks history
    lastUpdated?: number

    // New Habit Fields
    isHabit?: boolean
    frequency?: number // Times per recurrence period (default 1)
    missed?: number
    missedUpdatedAt?: number
    streak?: number
    enabled?: boolean // New: enable/disable habit
    countLostDays?: boolean // Whether lost days should be tracked and counted
    createdAt?: string // YYYY-MM-DD when habit was created
    lastMissedCheckDate?: string // YYYY-MM-DD last date evaluated for missed days
    lostDaysResetDate?: string // YYYY-MM-DD last date when user reset lost days count
    shortcutKey?: number // 1-9
    photos: string[] // Base64 or local paths
    completionTimes: string[] // ISO timestamps for all completions
    activeDays?: number[] // Days of week (0-6, 0=Sun) when habit is active
    icon?: string // Lucide icon name
    habitType?: 'good' | 'bad'
    // Timed & Discipline Habit Fields
    timerMode?: 'none' | 'measured' | 'discipline'
    timerDurationMinutes?: number // Duration in minutes (e.g., 30)
    disciplineCheckInMinutes?: number | null // Interval in minutes for active tap check-in (null = disabled)
    partialCompletedDates?: string[] // YYYY-MM-DD dates with >=50% discipline progress (yellow, counts as 0.5)
    disciplineUnlockedDates?: string[] // YYYY-MM-DD dates where discipline habit already finished timer (allows manual re-check same day)
    timerProgressByDate?: Record<string, number> // YYYY-MM-DD -> elapsed seconds today
    subHabits?: SubHabit[]
}

export type ProjectStatus = 'Active' | 'Someday' | 'Completed'

export interface Project {
    id: string
    title: string
    color: string
    progress: number // 0-100
    status: ProjectStatus // New field
    startDate?: string // New field for Someday feature
    milestones: { id: string, title: string, date: string, completed: boolean }[]
}

export type BlockType = 'text' | 'task-list' | 'table' | 'image' | 'drawing' | 'separator' | 'file' | 'video' | 'audio'

export interface NoteBlock {
    id: string
    type: BlockType
    content: any
    driveFileId?: string
    driveSize?: number
    driveMd5?: string
    isDownloading?: boolean
    thumbnailPath?: string
    durationSeconds?: number
    imageWidth?: number
    imageLocked?: boolean
    lastUpdated?: number
}

export interface Note {
    id: string
    title: string
    blocks: NoteBlock[]
    createdAt: string
    tags: string[]
    folder?: string
    lastUpdated?: number
    isPinned?: boolean
    pinnedInFolders?: string[]
    isAiMemory?: boolean
}

export type GoalType =
    | 'general'
    | 'checklist'
    | 'numeric'
    | 'weight'
    | 'budget'
    | 'calendar'
    | 'checklist_calendar'
    | 'time'
    | 'streak'
    | 'milestone'
    | 'limit'
    | 'collection'
    | 'habit_linked';

export interface GoalObjective {
    id: string;
    title: string;
    completed: boolean;
    image?: string;
    dueDate?: string;
    current?: number;
    target?: number;
}
export interface GoalReport {
    id: string;
    date: string;
    note: string;
}
export interface Goal {
    id: string
    title: string
    description: string
    targetDate: string
    progress: number
    photos: string[]
    createdAt: string
    type?: GoalType
    objectives?: GoalObjective[]
    targetValue?: number
    currentValue?: number
    startValue?: number
    unit?: string
    syncWithBalance?: boolean
    reports?: GoalReport[]
    completedDates?: string[]
    totalDays?: number
    linkedHabitIds?: string[]
    pinned?: boolean
    lastUpdated?: number
}

export function computeNetBalance(transactions: Transaction[]): number {
    const raw = (transactions || []).reduce((sum, t) => {
        const amt = Number(t.amount) || 0;
        return sum + (t.type === 'expense' ? -amt : amt);
    }, 0);
    return Math.abs(raw) < 1e-9 ? 0 : Number(raw.toFixed(2));
}

export function computeStreakStats(completedDates?: string[], todayStr?: string): { current: number; best: number } {
    const valid = Array.from(new Set((completedDates || []).filter(Boolean))).sort();
    if (valid.length === 0) return { current: 0, best: 0 };

    const toDayNum = (iso: string) => {
        const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
        return Math.floor(Date.UTC(y || 2026, (m || 1) - 1, d || 1) / 86400000);
    };

    let best = 1;
    let run = 1;
    for (let i = 1; i < valid.length; i++) {
        if (toDayNum(valid[i]) - toDayNum(valid[i - 1]) === 1) {
            run += 1;
            if (run > best) best = run;
        } else {
            run = 1;
        }
    }

    const today = todayStr || (() => {
        const now = new Date();
        return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    })();
    const todayNum = toDayNum(today);
    const setNums = new Set(valid.map(toDayNum));
    let cursor = setNums.has(todayNum) ? todayNum : setNums.has(todayNum - 1) ? todayNum - 1 : -1;
    let current = 0;
    while (cursor >= 0 && setNums.has(cursor)) {
        current += 1;
        cursor -= 1;
    }

    return { current, best };
}

export function computeGoalProgress(params: {
    type?: GoalType;
    objectives?: GoalObjective[];
    targetValue?: number;
    currentValue?: number;
    manualProgress?: number;
    completedDates?: string[];
    totalDays?: number;
    linkedHabitCompletions?: number;
}): number {
    if (params.type === 'calendar') {
        const total = Math.max(1, params.totalDays || params.targetValue || 30);
        const done = Array.isArray(params.completedDates) ? params.completedDates.length : 0;
        return Math.min(100, Math.round((done / total) * 100));
    }
    if (params.type === 'streak') {
        const total = Math.max(1, params.totalDays || params.targetValue || 21);
        const { current } = computeStreakStats(params.completedDates);
        return Math.min(100, Math.round((current / total) * 100));
    }
    if (params.type === 'checklist_calendar') {
        const total = Math.max(1, params.totalDays || params.targetValue || 30);
        const done = Array.isArray(params.completedDates) ? params.completedDates.length : 0;
        const calRatio = Math.min(1, done / total);
        const objectives = params.objectives || [];
        if (objectives.length > 0) {
            const stepsRatio = objectives.filter(o => o.completed).length / objectives.length;
            return Math.min(100, Math.round(stepsRatio * 50 + calRatio * 50));
        }
        return Math.min(100, Math.round(calRatio * 100));
    }
    if (params.type === 'time' || params.type === 'limit') {
        const target = Math.max(1, params.targetValue || 1);
        const current = Math.max(0, params.currentValue || 0);
        return Math.min(100, Math.round((current / target) * 100));
    }
    if (params.type === 'habit_linked') {
        const target = Math.max(1, params.targetValue || 30);
        const done = Math.max(0, params.linkedHabitCompletions ?? params.currentValue ?? 0);
        return Math.min(100, Math.round((done / target) * 100));
    }
    if (params.type === 'collection') {
        const items = params.objectives || [];
        if (items.length === 0) return 0;
        const sum = items.reduce((acc, item) => {
            if (item.completed) return acc + 1;
            if (item.target && item.target > 0) {
                return acc + Math.min(1, Math.max(0, (item.current || 0) / item.target));
            }
            return acc;
        }, 0);
        return Math.min(100, Math.round((sum / items.length) * 100));
    }
    const hasSteps = params.type === 'checklist' || params.type === 'milestone';
    const hasBudget = params.targetValue !== undefined && params.targetValue > 0;
    const objectives = params.objectives || [];
    const stepsRatio = objectives.length > 0
        ? objectives.filter(o => o.completed).length / objectives.length
        : 0;
    const budgetRatio = hasBudget
        ? Math.min(1, Math.max(0, (params.currentValue || 0) / (params.targetValue || 1)))
        : 0;

    if (hasSteps && hasBudget) {
        return Math.min(100, Math.round(stepsRatio * 50 + budgetRatio * 50));
    }
    if (hasSteps) {
        return objectives.length > 0 ? Math.round(stepsRatio * 100) : 0;
    }
    if (hasBudget) {
        return Math.min(100, Math.round(budgetRatio * 100));
    }
    return Math.min(100, Math.max(0, params.manualProgress ?? 0));
}

export type ExpenseNote = {
    id: string;
    title: string;
    description: string;
    amount: number;
    imageBlock?: {
        localPath?: string;
        driveFileId?: string;
        thumbnailPath?: string;
    };
    confirmado?: boolean;
    createdAt: number;
    lastUpdated?: number;
};


export interface SalaryConfig {
    enabled: boolean
    amount: number
    frequency: 'biweekly' | 'monthly'
    lastCreditAt?: number
    nextCreditAt?: number
    pausedByInactivity?: boolean
}

export interface Transaction {
    id: string
    date: string // YYYY-MM-DD
    description: string
    amount: number
    type: 'income' | 'expense'
    currency?: string // '$' | '€' | '¥' | 'Pesos'
    recoveryDate?: string // YYYY-MM-DD
    conservationGoalDate?: string // YYYY-MM-DD
    conservationStartBalance?: number
    isRecovered?: boolean
    isSalary?: boolean
    lastUpdated?: number
}

export type EventPresetType = 'general' | 'birthday' | 'medical' | 'academic' | 'payment' | 'meeting'

export interface Appointment {
    id: string
    title: string
    date: string // YYYY-MM-DD
    time?: string
    notes?: string
    description?: string
    status?: 'pending' | 'completed' | 'failed' | 'attendance' | 'absence' | 'tardiness'
    color?: string
    image?: string
    widgetColor?: 'pink' | 'red' | 'yellow' | 'green' | 'purple' | 'blue' | 'turquoise' | 'orange'
    recurrence?: 'none' | 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'yearly'
    isSystemHoliday?: boolean
    presetType?: EventPresetType
    personName?: string
    academicKind?: string
    academicTopic?: string
    academicSubject?: string
    lastUpdated?: number
}

export interface TaskGroupTask {
    id: string;
    title: string;
    completed: boolean;
}

export interface TaskGroup {
    id: string;
    title: string;
    tasks: TaskGroupTask[];
    color: string;
    createdAt: string;
    isPinned?: boolean;
}

export interface UserState {
    xp: number
    level: number
    streak: number
    focusTimeMinutes: number
    dailyGoal: number // Number of tasks to complete daily
}

export interface GoogleUser {
    name: string;
    email: string;
    imageUrl: string;
    accessToken?: string;
    isDemo?: boolean;
}

interface AppState {
    tasks: Task[]
    projects: Project[]
    notes: Note[]
    appointments: Appointment[]
    calendarNotes: Record<string, { title: string; text: string }>
    goals: Goal[]
    transactions: Transaction[]
    expenseNotes: ExpenseNote[]
    salaryConfig?: SalaryConfig
    lastAppActiveAt?: number
    lastBalanceInteractionAt?: number
    salaryOnboardingShown?: boolean
    bossReturnedDismissedAt?: number
    user: UserState
    language: Language
    currency: string
    currencyManualOverride?: boolean
    pinnedNoteId: string | null
    lastPinnedGoalId: string | null
    appOpenCount: number
    notificationPromptStatus: 'pending' | 'rejected' | 'accepted'
    notificationPromptLastRejected?: number
    googleUser: GoogleUser | null
    googleSessionExpired?: boolean
    isHydrated: boolean
    deletedItems?: Record<string, number>
    isSyncingCloud: boolean
    syncError: string | null
    lastCloudSync?: string
    /** Epoch ms del último sync terminado. Usar ESTE para cooldown; lastCloudSync es solo para mostrar. */
    lastCloudSyncAt?: number
    /** md5Checksum del backup de Drive tras nuestra última subida/descarga. Solo para la salida temprana; NO es dato del usuario. */
    lastSyncedMd5?: string
    lastUpdated?: number
    restoreProgress?: string | null
    cloudRestoreProgress: { done: number; total: number } | null
    developerMode?: boolean
    setDeveloperMode?: (active: boolean) => void
    showPerfHud?: boolean
    setShowPerfHud?: (show: boolean) => void
    balanceSummaryPeriod?: 'week' | 'month' | 'day'
    setBalanceSummaryPeriod?: (period: 'week' | 'month' | 'day') => void
    toast: { message: string; type: 'success' | 'error' | 'info' | 'warning' } | null
    showToast: (message: string, type?: 'success' | 'error' | 'info' | 'warning') => void
    clearToast: () => void

    // Sync conflict resolution
    syncConflict: {
        localData: any,
        remoteData: any,
        fileId: string,
        localTimestamp: number,
        remoteTimestamp: number,
        conflictingTitles?: string[],
        conflictingCount?: number,
    } | null
    resolveSyncConflict: (resolution: boolean | 'local' | 'remote' | 'combine') => Promise<void>
    dismissSyncConflict: () => void

    isCloudSyncDirty: boolean
    scheduleSyncDebounced: () => void

    hasMigratedBase64?: boolean
    migrateBase64Images: () => Promise<void>

    areNotesLoaded: boolean
    areTasksLoaded: boolean

    loadAllNotes: () => Promise<void>
    unloadNotes: () => Promise<void>
    loadAllTasks: () => Promise<void>
    unloadTasks: () => Promise<void>
    loadAllTasksDirectly?: () => Promise<void> // Helper if needed
    unloadTasksDirectly?: () => Promise<void> // Helper if needed
    
    // Actions
    setGoogleUser: (user: GoogleUser | null) => void
    syncWithGoogleDrive: (isAuthRetry?: boolean) => Promise<boolean>
    syncCycle: (force?: boolean, isAuthRetry?: boolean) => Promise<boolean>
    restoreFromGoogleDrive: () => Promise<boolean>
    downloadAttachment: (noteId: string, blockId: string) => Promise<boolean>
    inAppNotificationDates: number[]
    notificationsEnabled: boolean
    philosophicalQuotesEnabled: boolean
    dailySnapshots: Record<string, { total: number, completed: number }> // Key: YYYY-MM-DD
    lastProcessedDate?: string // YYYY-MM-DD to avoid multi-processing day resets
    taskGroups: TaskGroup[]
    celebration: { groupId: string, title: string } | null
    focusEffectEnabled: boolean
    performanceMode: boolean
    setPerformanceMode: (enabled: boolean) => void
    noteFontFamily: string
    customFonts: Array<{ id?: string; name: string; dataUrl: string; format?: string }>
    setNoteFontFamily: (fontFamily: string) => void
    addCustomFont: (font: { id?: string; name: string; dataUrl: string; format?: string }) => void
    removeCustomFont: (fontName: string) => void
    priorityReminderSettings: {
        enabled: boolean
        slots: string[] // ["12:00", "19:00", "22:00"] in HH:mm 24h format
    }
    completedOnceHabits?: { id: string; title: string; completedAt: string }[]
    timer: {
        timeLeft: number,
        isActive: boolean,
        targetTimestamp?: number,
        isFloating: boolean,
        position: { x: number, y: number },
        size: { width: number, height: number }
    }
    tourStep: number | null
    tourCompleted: boolean
    isTourManuallyStarted: boolean
    startTour: () => void
    startTourManually: () => void
    nextTourStep: () => void
    endTour: () => void

    // Actions
    setLanguage: (lang: Language) => void
    setCurrency: (currency: string, manual?: boolean) => void
    setPinnedNoteId: (id: string | null) => void
    setTimer: (timer: Partial<{
        timeLeft: number,
        isActive: boolean,
        targetTimestamp: number | null,
        isFloating: boolean,
        position: { x: number, y: number },
        size: { width: number, height: number }
    }>) => void
    addTask: (task: Omit<Task, 'id' | 'completed' | 'completedDates' | 'missed' | 'streak'>) => void
    toggleTask: (taskId: string) => void
    toggleSubHabit: (taskId: string, subHabitId: string, dateStr?: string) => void
    completeHabitFromTimer: (taskId: string) => void
    recordHabitTimerProgress: (taskId: string, elapsedSeconds: number, markPartialIfHalf?: boolean) => void
    activeHabitTimerModalId: string | null
    openHabitTimerModal: (taskId: string) => void
    closeHabitTimerModal: () => void
    deleteTask: (taskId: string) => void
    updateTask: (taskId: string, updates: Partial<Task>) => void
    decrementLostDays: (taskId: string) => void
    resetLostDays: (taskId: string) => void
    addProject: (project: Omit<Project, 'id' | 'progress' | 'milestones'>) => void
    addXP: (amount: number) => void
    incrementFocusTime: (minutes: number) => void
    addNote: (note: Omit<Note, 'id' | 'createdAt' | 'lastUpdated'>) => Note
    updateNote: (id: string, title: string, blocks: NoteBlock[]) => void
    updateNoteBlockContent: (noteId: string, blockId: string, content: string) => void
    downloadingBlocks?: Record<string, boolean>
    setBlockDownloading: (noteId: string, blockId: string, isDownloading: boolean) => void
    toggleNotePin: (id: string, folderScope?: string) => void
    deleteNote: (id: string) => void
    addAppointment: (apt: Omit<Appointment, 'id'>) => void
    updateAppointment: (id: string, updates: Partial<Appointment>) => void
    deleteAppointment: (id: string) => void
    setCalendarNote: (date: string, title: string, text: string) => void

    addGoal: (goal: Omit<Goal, 'id' | 'createdAt' | 'progress'>) => void
    updateGoal: (id: string, updates: Partial<Goal>) => void
    deleteGoal: (id: string) => void
    addGoalPhoto: (id: string, photo: string) => void
    collapsedGoalReports: Record<string, boolean>
    setGoalReportsCollapsed: (goalId: string, collapsed: boolean) => void
    addTaskPhoto: (id: string, photo: string) => void

    addTaskGroup: (title: string, color: string) => void
    addTaskToGroup: (groupId: string, taskTitle: string) => void
    toggleTaskInGroup: (groupId: string, taskId: string) => void
    deleteTaskGroup: (groupId: string) => void
    deleteTaskFromGroup: (groupId: string, taskId: string) => void
    toggleTaskGroupPin: (groupId: string) => void
    clearCelebration: () => void

    setTaskShortcut: (taskId: string, key: number | undefined) => void
    checkHabitStreaks: () => void
    resetHabitStats: (taskId: string) => void
    setHabitEnabled: (taskId: string, enabled: boolean) => void
    startTaskGroupReminder: () => void
    stopTaskGroupReminder: () => void
    syncHabitsNotification: () => void
    pullOfflineCompletedTasks: () => Promise<void>
    pullOfflineNotes: (force?: boolean) => Promise<void>
    pullOfflineAppointments: () => Promise<void>
    incrementAppOpenCount: () => void
    handleNotificationPromptResponse: (response: 'accepted' | 'rejected') => void
    addInAppNotificationDate: () => void
    setNotificationsEnabled: (enabled: boolean) => void
    setPhilosophicalQuotesEnabled: (enabled: boolean) => void
    setFocusEffectEnabled: (enabled: boolean) => void
    setPriorityReminderSlot: (index: number, time: string) => void
    togglePriorityReminders: (enabled: boolean) => void
    resetPriorityReminderDefaults: () => void

    addTransaction: (tx: Omit<Transaction, 'id' | 'lastUpdated'>) => void
    setSalaryConfig: (cfg: Partial<SalaryConfig>) => void
    markBalanceInteraction: () => void
    markSalaryOnboardingShown: () => void
    dismissBossReturned: () => void
    reconcileBalanceToAmount: (newAmount: number) => void
    processSalaryAndInactivity: () => { purgedDays35: boolean; bossReturned: boolean; pausedByMonth: boolean }
    updateTransaction: (id: string, updates: Partial<Transaction>) => void
    deleteTransaction: (id: string) => void
    clearAllTransactions: () => void

    addExpenseNote: (note: ExpenseNote) => void
    updateExpenseNote: (id: string, noteData: Partial<ExpenseNote>) => void
    deleteExpenseNote: (id: string) => void
    appColor?: 'purple' | 'black'
    setAppColor: (color: 'purple' | 'black') => void
    savingsGoal: number
    setSavingsGoal: (goal: number) => void
    recoverImagesFromDriveRevisions?: () => Promise<{ recovered: number; failed: number; message: string }>
}

let lastLocalTasksUpdate = 0;
let lastLocalNotesUpdate = 0;

// ── Serialized save queues ─────────────────────────────────────────────────────
// Each write waits for the previous one to finish, using the latest in-memory
// snapshot. This eliminates the "lost update" race condition where two rapid
// async writes could each read a stale version of the file from disk.
let notesSaveQueue: Promise<void> = Promise.resolve();
let tasksSaveQueue: Promise<void> = Promise.resolve();

function queueNotesSave(notes: Note[]) {
    const tEnqueued = performance.now();
    const count = notes.length;
    notesSaveQueue = notesSaveQueue
        .then(async () => {
            const tStart = performance.now();
            await saveAllNotesToDisk(notes);
            if (useStore.getState().developerMode) {
                const duration = (performance.now() - tStart).toFixed(2);
                console.log(`[PERF][queueNotesSave] Guardadas ${count} notas. Duración I/O: ${duration} ms (tiempo total en cola: ${(performance.now() - tEnqueued).toFixed(2)} ms)`);
            }
        })
        .catch(err => console.error('[PERF][queueNotesSave] Error guardando notas:', err));
}

function queueTasksSave(tasks: Task[]) {
    tasksSaveQueue = tasksSaveQueue
        .then(() => saveAllTasksToDisk(tasks))
        .catch(err => console.error('[Store] Error guardando tareas:', err));
}

let taskSideEffectsTimer: ReturnType<typeof setTimeout> | null = null;
let pendingTaskSideEffects = false;
let pendingDailyHabitNotif = false;

export const flushTaskSideEffectsNow = async (): Promise<void> => {
    if (taskSideEffectsTimer) {
        clearTimeout(taskSideEffectsTimer);
        taskSideEffectsTimer = null;
    }
    if (!pendingTaskSideEffects) return;
    const shouldNotifyHabit = pendingDailyHabitNotif;
    pendingTaskSideEffects = false;
    pendingDailyHabitNotif = false;

    const s = useStore.getState();
    const currentTasks = s.tasks;
    queueTasksSave(currentTasks);
    await tasksSaveQueue;
    if (shouldNotifyHabit) {
        showNativeHabitNotification(currentTasks).catch(console.error);
    }
    syncWidgetData(s.goals, s.appointments, s.notes, currentTasks).catch(console.error);
};

function scheduleTaskSideEffects(isDailyHabit: boolean) {
    pendingTaskSideEffects = true;
    if (isDailyHabit) pendingDailyHabitNotif = true;
    if (taskSideEffectsTimer) {
        clearTimeout(taskSideEffectsTimer);
    }
    taskSideEffectsTimer = setTimeout(() => {
        taskSideEffectsTimer = null;
        flushTaskSideEffectsNow().catch(console.error);
    }, 600);
}

// Safe UUID generator: uses crypto.randomUUID when available (no collisions),
// falls back to a timestamp+random combo for older environments.
const generateId = (): string => {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID();
    }
    return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
};
// ──────────────────────────────────────────────────────────────────────────────

async function fetchWithTimeout(resource: string, options: any = {}, timeout = 60000) {
    const controller = new AbortController();
    const id = setTimeout(() => controller.abort('Timeout reached'), timeout);
    try {
        const response = await fetch(resource, {
            ...options,
            signal: controller.signal
        });
        clearTimeout(id);
        return response;
    } catch (error) {
        clearTimeout(id);
        throw error;
    }
}

// ── Subida del backup a Drive (contenido + appProperties.lastUpdated) ─────────────────────────
// Drive v3 (files.update): una subida `uploadType=media` NO toca los metadatos, por eso antes la
// salida temprana de syncCycle dejaba de funcionar tras la primera edición. Ahora el contenido y
// appProperties.lastUpdated viajan en UNA sola petición multipart (atómica: o se aplican ambos o ninguno).
// INVARIANTE CRÍTICA: `lastUpdated` debe ser el MISMO número que se escribe en el store local
// (originalSet) y en `data.lastUpdated`. Los llamadores calculan `newTimestamp` UNA vez y lo reutilizan.
// Los valores de appProperties deben ser strings (límite: clave+valor ≤ 124 bytes; sobra de largo).
const BACKUP_MULTIPART_LIMIT = 4.5 * 1024 * 1024; // Drive recomienda multipart para ≤ 5 MB

const repairBackupMetadata = async (token: string, fileId: string, lastUpdated: number) => {
    // Solo metadatos: PATCH /drive/v3/files/{id}. Se usa para reparar appProperties desfasadas.
    const res = await fetchWithTimeout(
        `https://www.googleapis.com/drive/v3/files/${fileId}`,
        {
            method: 'PATCH',
            headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ appProperties: { lastUpdated: String(lastUpdated) } })
        }
    );
    if (!res.ok) {
        const errBody = await res.text().catch(() => 'Unknown error');
        throw new Error(`Metadata repair failed (${res.status}): ${errBody}`);
    }
    console.log(`[PERF][sync] ${perfStamp()} phase=repairBackupMetadata lastUpdated=${lastUpdated}`);
};

/** Guarda el md5Checksum que Drive devuelve tras nuestra subida (solo estado de salida temprana; no marca sucio). */
const recordUploadedMd5 = async (res: Response) => {
    try {
        const md5 = (await res.clone().json())?.md5Checksum;
        if (typeof md5 === 'string' && md5) useStore.setState({ lastSyncedMd5: md5 });
    } catch (e) {
        console.warn('[Sync] No se pudo leer md5Checksum tras la subida; la salida temprana usará solo lastUpdated.', e);
    }
};

const patchBackupToDrive = async (token: string, fileId: string, data: any, lastUpdated: number) => {
    const json = JSON.stringify(data);
    if (json.length <= BACKUP_MULTIPART_LIMIT) {
        const boundary = 'mynotes_backup_boundary';
        const metadata = { appProperties: { lastUpdated: String(lastUpdated) } };
        const body = [
            `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n`,
            `--${boundary}\r\nContent-Type: application/json\r\n\r\n${json}\r\n`,
            `--${boundary}--`
        ].join('');
        const multipartRes = await fetchWithTimeout(
            `https://www.googleapis.com/upload/drive/v3/files/${fileId}?uploadType=multipart&fields=id,md5Checksum`,
            {
                method: 'PATCH',
                headers: {
                    Authorization: `Bearer ${token}`,
                    'Content-Type': `multipart/related; boundary=${boundary}`
                },
                body
            }
        );
        if (multipartRes.ok) await recordUploadedMd5(multipartRes);
        return multipartRes;
    }
    // Respaldo para JSON muy grande: dos pasos (NO atómico). Si falla el segundo, el contenido ya quedó
    // subido con data.lastUpdated == local; el siguiente ciclo lo detecta (appProps ≠ local) y repara
    // los metadatos en la rama "idénticos" sin perder datos.
    const res = await fetchWithTimeout(
        `https://www.googleapis.com/upload/drive/v3/files/${fileId}?uploadType=media&fields=id,md5Checksum`,
        {
            method: 'PATCH',
            headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: json
        }
    );
    if (!res.ok) return res;
    await recordUploadedMd5(res);
    try {
        await repairBackupMetadata(token, fileId, lastUpdated);
    } catch (e) {
        console.warn('[Sync] Metadatos no actualizados tras subida en 2 pasos; se repararán en el próximo ciclo.', e);
    }
    return res;
};

/** Cuenta bloques con driveFileId (incluyendo imágenes inline en bloques text): sirve para detectar si uploadMissingAttachments cambió notas en el sitio. */
const countAttachmentDriveIds = (notes: Note[] | undefined): number => {
    let n = 0;
    for (const note of notes || []) {
        for (const b of (note.blocks || [])) {
            if (b.driveFileId) n++;
            if (b.type === 'text' && typeof b.content === 'string' && b.content.includes('data-drive-file-id=')) {
                const matches = b.content.match(/data-drive-file-id=/g);
                if (matches) n += matches.length;
            }
        }
    }
    return n;
};

// Helper to strip massive base64 payloads to reduce JSON size
export const stripLargePayloads = (notes: Note[]): Note[] =>
    // isDownloading es estado local de UI (ya vive en useDownloadingStore): jamás debe subirse a Drive.
    stripLargePayloadsRaw(notes).map(note => ({
        ...note,
        blocks: note.blocks.map((b: any) => {
            if (b && 'isDownloading' in b) {
                const { isDownloading, ...rest } = b;
                return rest;
            }
            return b;
        })
    }));

const stripLargePayloadsRaw = (notes: Note[]): Note[] => {
    return notes.map(note => ({
        ...note,
        blocks: note.blocks.map(block => {
            if (['image', 'video', 'file', 'drawing'].includes(block.type) && block.driveFileId) {
                const driveUri = `drive://${block.driveFileId}`;
                const newContent = typeof block.content === 'string' || block.content == null
                    ? driveUri
                    : { ...block.content, url: driveUri };
                return {
                    ...block,
                    content: newContent
                };
            }
            // For inline images inside text blocks that already have data-drive-file-id,
            // normalize src to drive://<id> so Drive backup stays lightweight and cross-device portable.
            if (block.type === 'text' && typeof block.content === 'string' && block.content.includes('data-drive-file-id=')) {
                const cleanedHtml = block.content.replace(/<img\b[^>]*>/gi, (imgTag) => {
                    const idMatch = imgTag.match(/data-drive-file-id=["']([^"']+)["']/i);
                    if (!idMatch) return imgTag;
                    const driveUri = `drive://${idMatch[1]}`;
                    if (/\bsrc=["'][^"']*["']/i.test(imgTag)) {
                        return imgTag.replace(/\bsrc=["'][^"']*["']/i, `src="${driveUri}"`);
                    }
                    return imgTag.replace(/^<img\b/i, `<img src="${driveUri}"`);
                });
                if (cleanedHtml !== block.content) {
                    return { ...block, content: cleanedHtml };
                }
            }
            return block;
        })
    }));
};


// ─── Attachment Sync Manifest ─────────────────────────────────────────────────
export type AttachmentManifestEntry = {
    driveFileId: string;
    noteId: string;
    blockId: string;
    type: 'video' | 'image' | 'file';
    localPath: string;      // file:// path tras descarga exitosa
    sizeBytes: number;
    lastSyncedAt: number;   // epoch ms
};
export type AttachmentManifest = Record<string /*driveFileId*/, AttachmentManifestEntry>;

const MANIFEST_KEY = 'mynotes_attachment_manifest';
let cachedManifest: AttachmentManifest | null = null;

export const getAttachmentManifest = async (): Promise<AttachmentManifest> => {
    if (cachedManifest) return cachedManifest;
    try {
        if (isNative) {
            const { value } = await Preferences.get({ key: MANIFEST_KEY });
            cachedManifest = value ? JSON.parse(value) : {};
            return cachedManifest!;
        } else {
            const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(MANIFEST_KEY) : null;
            cachedManifest = raw ? JSON.parse(raw) : {};
            return cachedManifest!;
        }
    } catch { return {}; }
};

export const setAttachmentManifest = async (manifest: AttachmentManifest): Promise<void> => {
    cachedManifest = manifest;
    try {
        const str = JSON.stringify(manifest);
        if (isNative) {
            await Preferences.set({ key: MANIFEST_KEY, value: str });
        } else {
            if (typeof localStorage !== 'undefined') localStorage.setItem(MANIFEST_KEY, str);
        }
    } catch (e) { console.error('[Manifest] Error saving manifest', e); }
};

export const upsertManifestEntry = async (entry: AttachmentManifestEntry): Promise<void> => {
    const manifest = await getAttachmentManifest();
    manifest[entry.driveFileId] = entry;
    await setAttachmentManifest(manifest);
};

export const removeManifestEntry = async (driveFileId: string): Promise<void> => {
    const manifest = await getAttachmentManifest();
    delete manifest[driveFileId];
    await setAttachmentManifest(manifest);
};

// ─── Reconciliacion inteligente de 3 vias para adjuntos ──────────────────────
// Compara el estado remoto vs. manifest local vs. estado local actual para:
//   A) Descargar los adjuntos nuevos o localmente perdidos/corruptos.
//   B) Eliminar archivos locales cuyos driveFileIds ya no existen en la nube.
// Disenado para video, image y file. No toca bloques sin driveFileId.
export const reconcileCloudAttachments = async (
    remoteNotes: Note[],
    token: string,
    onProgress?: (done: number, total: number) => void
): Promise<Note[]> => {
    if (!isNative) return remoteNotes;

    const manifest = await getAttachmentManifest();
    const ATTACHMENT_TYPES = ['image', 'video', 'file'];
    const CONCURRENCY = 3;
    const MAX_RETRIES = 2;

    // Coleccionar todos los driveFileIds remotos
    const remoteIdSet = new Set<string>();
    for (const note of remoteNotes) {
        for (const block of note.blocks) {
            if (ATTACHMENT_TYPES.includes(block.type) && block.driveFileId) {
                remoteIdSet.add(block.driveFileId);
            }
        }
    }

    // A) Determinar que hay que descargar
    type DownloadJob = { driveFileId: string; noteId: string; blockId: string; fileName: string; motivo: string };
    const toDownload: DownloadJob[] = [];

    for (const note of remoteNotes) {
        for (const block of note.blocks) {
            if (!ATTACHMENT_TYPES.includes(block.type) || !block.driveFileId) continue;
            const entry = manifest[block.driveFileId];
            const fileName = (block.type === 'file' || block.type === 'video')
                ? (block.content?.name || 'file')
                : 'image.png';

            if (!entry) {
                toDownload.push({ driveFileId: block.driveFileId, noteId: note.id, blockId: block.id, fileName, motivo: 'nuevo' });
            } else {
                let needsRedownload = false;
                try {
                    const stat = await Filesystem.stat({ path: entry.localPath.replace('file://', '') });
                    if (!stat || stat.size === 0 || stat.type === 'directory') needsRedownload = true;
                } catch { needsRedownload = true; }

                if (needsRedownload) {
                    toDownload.push({ driveFileId: block.driveFileId, noteId: note.id, blockId: block.id, fileName, motivo: 'archivo local perdido/corrupto' });
                } else {
                    if (entry.noteId !== note.id || entry.blockId !== block.id) {
                        await upsertManifestEntry({ ...entry, noteId: note.id, blockId: block.id });
                    }
                    const noteToFix = remoteNotes.find(n => n.id === note.id);
                    if (noteToFix) {
                        const blockToFix = noteToFix.blocks.find(b => b.id === block.id);
                        if (blockToFix) {
                            if (blockToFix.type === 'file' || blockToFix.type === 'video') {
                                blockToFix.content = { ...blockToFix.content, url: entry.localPath };
                            } else {
                                blockToFix.content = entry.localPath;
                            }
                        }
                    }
                }
            }
        }
    }

    // B) Determinar que hay que eliminar
    const toDelete: string[] = [];
    for (const driveFileId of Object.keys(manifest)) {
        const entry = manifest[driveFileId];
        if (entry?.noteId === '__goal__' || entry?.noteId === '__task__') continue;
        if (!remoteIdSet.has(driveFileId)) {
            toDelete.push(driveFileId);
        }
    }

    // Ejecutar eliminaciones
    for (const driveFileId of toDelete) {
        const entry = manifest[driveFileId];
        try {
            if (entry?.localPath) {
                await Filesystem.deleteFile({ path: entry.localPath.replace('file://', '') });
            }
        } catch { /* Ignorar si ya no existe */ }
        await removeManifestEntry(driveFileId);
        console.log('[Manifest] Eliminado archivo local obsoleto: ' + driveFileId);
    }

    // Ejecutar descargas con concurrencia limitada
    const total = toDownload.length;
    let done = 0;
    onProgress?.(done, total);

    const downloadWithRetry = async (job: DownloadJob): Promise<void> => {
        for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
            if (attempt > 0) {
                await new Promise(r => setTimeout(r, attempt === 1 ? 1000 : 3000));
            }
            try {
                const safeFileName = job.fileName.replace(/[^a-zA-Z0-9.-]/g, '_');
                const localFileName = 'attachment_' + job.driveFileId + '_' + safeFileName;

                const dlResult = await Filesystem.downloadFile({
                    url: 'https://www.googleapis.com/drive/v3/files/' + job.driveFileId + '?alt=media',
                    path: localFileName,
                    directory: Directory.Data,
                    headers: { Authorization: 'Bearer ' + token }
                });

                if (!dlResult.path) throw new Error('No path returned from downloadFile');

                let fileUri = dlResult.path;
                if (!fileUri.startsWith('file://') && !fileUri.startsWith('/')) {
                    const uriRes = await Filesystem.getUri({ path: localFileName, directory: Directory.Data });
                    fileUri = uriRes.uri;
                } else if (fileUri.startsWith('/')) {
                    fileUri = 'file://' + fileUri;
                }

                let sizeBytes = 0;
                try {
                    const stat = await Filesystem.stat({ path: fileUri.replace('file://', '') });
                    sizeBytes = stat.size || 0;
                } catch {}

                const noteToUpdate = remoteNotes.find(n => n.id === job.noteId);
                let blockType: 'video' | 'image' | 'file' = 'file';
                if (noteToUpdate) {
                    const blockToUpdate = noteToUpdate.blocks.find(b => b.id === job.blockId);
                    if (blockToUpdate) {
                        blockType = blockToUpdate.type as 'video' | 'image' | 'file';
                        if (blockToUpdate.type === 'file' || blockToUpdate.type === 'video') {
                            blockToUpdate.content = { ...blockToUpdate.content, url: fileUri };
                        } else {
                            blockToUpdate.content = fileUri;
                        }
                    }
                }

                await upsertManifestEntry({
                    driveFileId: job.driveFileId,
                    noteId: job.noteId,
                    blockId: job.blockId,
                    type: blockType,
                    localPath: fileUri,
                    sizeBytes,
                    lastSyncedAt: Date.now()
                });

                console.log('[Manifest] Descargado (' + job.motivo + '): ' + job.driveFileId);
                return;
            } catch (e) {
                console.warn('[Manifest] Intento ' + (attempt + 1) + '/' + (MAX_RETRIES + 1) + ' fallido para ' + job.driveFileId + ':', e);
                if (attempt === MAX_RETRIES) {
                    console.error('[Manifest] Fallaron todos los reintentos para ' + job.driveFileId + '. El bloque quedara con drive:// para descarga manual.');
                }
            }
        }
    };

    const runWithConcurrency = async (jobs: DownloadJob[], concurrency: number): Promise<void> => {
        const queue = [...jobs];
        const workers = Array.from({ length: Math.min(concurrency, jobs.length) }, async () => {
            while (queue.length > 0) {
                const job = queue.shift()!;
                await downloadWithRetry(job);
                done++;
                onProgress?.(done, total);
            }
        });
        await Promise.all(workers);
    };

    if (toDownload.length > 0) {
        console.log('[Manifest] Reconciliacion: ' + toDownload.length + ' descarga(s) pendiente(s), ' + toDelete.length + ' eliminacion(es)');
        await runWithConcurrency(toDownload, CONCURRENCY);
    } else {
        console.log('[Manifest] Reconciliacion: nada que descargar, ' + toDelete.length + ' eliminacion(es)');
    }

    return remoteNotes;
};

import { getBlobFromIndexedDB } from './blob-storage';

// Helper to upload attachments that don't have a driveFileId yet
export const uploadMissingAttachments = async (token: string, notes: Note[]): Promise<Note[]> => {
    if (getPerfFlags().perfNoSync) { console.log(`[PERF][sync] ${perfStamp()} phase=uploadMissingAttachments:blocked(perf-no-sync)`); return notes; }
    const tUploadStart = typeof performance !== 'undefined' ? performance.now() : Date.now();
    console.log(`[PERF][sync] ${perfStamp()} phase=uploadMissingAttachments:start notes=${notes.length}`);

    const folders = await getOrCreateBackupFolderStructure(token).catch(err => {
        console.warn('[Sync] No se pudo obtener la estructura de carpetas de Drive:', err);
        return null;
    });

    let hasChanges = false;
    for (let i = 0; i < notes.length; i++) {
        const note = notes[i];
        for (let j = 0; j < note.blocks.length; j++) {
            const block = note.blocks[j];
            const targetUrl = typeof block.content === 'string' ? block.content : block.content?.url;
            if (['image', 'video', 'file', 'drawing'].includes(block.type) && !block.driveFileId && targetUrl) {
                const isData = targetUrl.startsWith('data:');
                const isIndexedDb = targetUrl.startsWith('indexeddb://');
                const isFile = targetUrl.startsWith('file://') || targetUrl.startsWith('/');
                
                if (isData || isIndexedDb || isFile) {
                    try {
                        console.log(`[Sync] Subiendo archivo faltante de bloque ${block.id}...`);
                        const fileName = (typeof block.content === 'object' && block.content?.name) ? block.content.name : `file_${Date.now()}`;
                        let fileBlob: Blob | null = null;
                        let mimeType = 'application/octet-stream';

                        if (isIndexedDb) {
                            const data = await getBlobFromIndexedDB(targetUrl);
                            if (!data) {
                                console.error(`[Sync] Blob no encontrado en IndexedDB: ${targetUrl}`);
                                continue;
                            }
                            if (data instanceof Blob) {
                                fileBlob = data;
                                mimeType = fileBlob.type || 'application/octet-stream';
                            } else if (typeof data === 'string' && data.startsWith('data:')) {
                                const pureBase64 = data.includes(',') ? data.split(',')[1] : data;
                                const byteCharacters = atob(pureBase64);
                                const byteArray = new Uint8Array(byteCharacters.length);
                                for (let k = 0; k < byteCharacters.length; k++) {
                                    byteArray[k] = byteCharacters.charCodeAt(k);
                                }
                                const match = data.match(/^data:([^;]+);/);
                                if (match) mimeType = match[1];
                                fileBlob = new Blob([byteArray], { type: mimeType });
                            }
                        } else if (isData) {
                            const pureBase64 = targetUrl.includes(',') ? targetUrl.split(',')[1] : targetUrl;
                            const byteCharacters = atob(pureBase64);
                            const byteArray = new Uint8Array(byteCharacters.length);
                            for (let k = 0; k < byteCharacters.length; k++) {
                                byteArray[k] = byteCharacters.charCodeAt(k);
                            }
                            const match = targetUrl.match(/^data:([^;]+);/);
                            if (match) mimeType = match[1];
                            fileBlob = new Blob([byteArray], { type: mimeType });
                        } else if (isFile) {
                            try {
                                const cleanPath = targetUrl.replace('file://', '');
                                const { Filesystem } = await import('@capacitor/filesystem');
                                const fileData = await Filesystem.readFile({ path: cleanPath });
                                const base64Str = typeof fileData.data === 'string' ? fileData.data : '';
                                if (base64Str) {
                                    const pureBase64 = base64Str.includes(',') ? base64Str.split(',')[1] : base64Str;
                                    const byteCharacters = atob(pureBase64);
                                    const byteArray = new Uint8Array(byteCharacters.length);
                                    for (let k = 0; k < byteCharacters.length; k++) {
                                        byteArray[k] = byteCharacters.charCodeAt(k);
                                    }
                                    fileBlob = new Blob([byteArray], { type: mimeType });
                                }
                            } catch (err) {
                                console.error('[Sync] Failed reading local file URI:', err);
                            }
                        }

                        if (!fileBlob) continue;

                        const fileSizeMB = fileBlob.size / (1024 * 1024);
                        if (mimeType === 'application/octet-stream') {
                            const ext = fileName.split('.').pop()?.toLowerCase() || '';
                            const mimeMap: Record<string, string> = {
                                mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime',
                                mp3: 'audio/mpeg', wav: 'audio/wav',
                                pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg',
                                jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
                            };
                            mimeType = mimeMap[ext] || 'application/octet-stream';
                        }

                        const targetFolderId = folders ? getTargetSubfolderId(folders, block.type, fileName, mimeType) : undefined;
                        const metadata: { name: string; mimeType: string; parents?: string[] } = { name: fileName, mimeType };
                        if (targetFolderId) {
                            metadata.parents = [targetFolderId];
                        }
                        let driveFileId: string | null = null;
                        let driveSize: number | undefined = fileBlob.size;
                        let driveMd5: string | undefined = undefined;

                        if (fileSizeMB < 4) {
                            const boundary = 'mynotes_upload_boundary';
                            const multipartBody =
                                `--${boundary}\r\n` +
                                `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
                                `${JSON.stringify(metadata)}\r\n` +
                                `--${boundary}\r\n` +
                                `Content-Type: ${mimeType}\r\n\r\n`;
                            const closing = `\r\n--${boundary}--`;
                            const fullBody = new Blob([multipartBody, fileBlob, closing]);

                            const uploadRes = await fetch(
                                'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,size,md5Checksum',
                                {
                                    method: 'POST',
                                    headers: {
                                        Authorization: `Bearer ${token}`,
                                        'Content-Type': `multipart/related; boundary=${boundary}`,
                                    },
                                    body: fullBody,
                                }
                            );

                            if (uploadRes.ok) {
                                const data = await uploadRes.json();
                                driveFileId = data.id || null;
                                if (data.size) driveSize = Number(data.size) || fileBlob.size;
                                if (data.md5Checksum) driveMd5 = data.md5Checksum;
                            } else {
                                console.error(`[Sync] Multipart upload failed: ${uploadRes.status}`);
                            }
                        } else {
                            console.log(`[Sync] Archivo grande (${fileSizeMB.toFixed(1)} MB) — usando Resumable Upload`);
                            const initiateRes = await fetch(
                                'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,size,md5Checksum',
                                {
                                    method: 'POST',
                                    headers: {
                                        Authorization: `Bearer ${token}`,
                                        'Content-Type': 'application/json; charset=UTF-8',
                                        'X-Upload-Content-Type': mimeType,
                                        'X-Upload-Content-Length': String(fileBlob.size),
                                    },
                                    body: JSON.stringify(metadata),
                                }
                            );

                            if (initiateRes.ok) {
                                const uploadUrl = initiateRes.headers.get('Location');
                                if (uploadUrl) {
                                    const putRes = await fetchWithTimeout(uploadUrl, {
                                        method: 'PUT',
                                        headers: {
                                            'Content-Type': mimeType,
                                            'Content-Length': String(fileBlob.size),
                                        },
                                        body: fileBlob,
                                    });
                                    if (putRes.ok) {
                                        const data = await putRes.json();
                                        driveFileId = data.id || null;
                                        if (data.size) driveSize = Number(data.size) || fileBlob.size;
                                        if (data.md5Checksum) driveMd5 = data.md5Checksum;
                                    } else {
                                        console.error(`[Sync] Resumable PUT failed: ${putRes.status}`);
                                    }
                                }
                            } else {
                                console.error(`[Sync] Resumable initiate failed: ${initiateRes.status}`);
                            }
                        }

                        if (driveFileId) {
                            block.driveFileId = driveFileId;
                            if (driveSize !== undefined) block.driveSize = driveSize;
                            if (driveMd5 !== undefined) block.driveMd5 = driveMd5;
                            hasChanges = true;
                            try {
                                const { cacheUploadedAttachmentUri } = await import('./attachment-store');
                                await cacheUploadedAttachmentUri(driveFileId, targetUrl, {
                                    noteId: note.id,
                                    blockId: block.id,
                                    type: block.type as any,
                                    sizeBytes: driveSize
                                });
                            } catch {}
                            console.log(`[Sync] Archivo subido exitosamente a Drive: ${driveFileId}`);
                        }
                    } catch (e) {
                        console.error('[Sync] Error subiendo archivo faltante:', e);
                    }
                }
            } else if (block.type === 'text' && typeof block.content === 'string' && block.content.includes('<img')) {
                // Upload inline images embedded inside text blocks that don't have a data-drive-file-id yet
                const imgTags = block.content.match(/<img\b[^>]*>/gi);
                if (imgTags && imgTags.length > 0) {
                    let updatedHtml = block.content;
                    let blockModified = false;
                    for (let k = 0; k < imgTags.length; k++) {
                        const tag = imgTags[k];
                        if (/data-drive-file-id=["'][^"']+["']/i.test(tag)) continue;

                        const localUriMatch = tag.match(/data-local-uri=["']([^"']+)["']/i);
                        const srcMatch = tag.match(/\bsrc=["']([^"']+)["']/i);
                        const localCand = localUriMatch?.[1] || '';
                        const srcCand = srcMatch?.[1] || '';
                        // Prefer platform-compatible URI (avoid indexeddb:// on native or file:// on web)
                        let candidateUri = '';
                        if (isNative) {
                            candidateUri = (localCand && !localCand.startsWith('indexeddb://')) ? localCand : srcCand;
                        } else {
                            candidateUri = (localCand && !localCand.startsWith('file://') && !localCand.startsWith('/')) ? localCand : srcCand;
                        }
                        if (!candidateUri || candidateUri.includes('/icons/') || candidateUri.startsWith('drive://') || candidateUri.startsWith('blob:')) continue;

                        const uploadedDriveUri = await uploadSingleLocalImageToDrive(token, candidateUri, folders, {
                            ownerKind: '__note_inline__',
                            ownerId: `${note.id}_${block.id}_${k}`
                        });

                        if (uploadedDriveUri && uploadedDriveUri.startsWith('drive://')) {
                            const driveFileId = uploadedDriveUri.replace('drive://', '').trim();
                            if (driveFileId) {
                                const newTag = tag.replace(/^<img\b/i, `<img data-drive-file-id="${driveFileId}"`);
                                updatedHtml = updatedHtml.replace(tag, newTag);
                                blockModified = true;
                                console.log(`[Sync] Imagen inline de texto subida a Drive: ${driveFileId}`);
                            }
                        }
                    }
                    if (blockModified) {
                        block.content = updatedHtml;
                        hasChanges = true;
                    }
                }
            }
        }
    }
    
    if (hasChanges) {
        const storeModule = await import('./store');
        await storeModule.saveAllNotesToDisk(notes);
    }
    
    return notes;
};

const uploadSingleLocalImageToDrive = async (
    token: string,
    targetUrl: string,
    folders: Awaited<ReturnType<typeof getOrCreateBackupFolderStructure>> | null,
    meta: { ownerKind: '__goal__' | '__task__' | '__expense__' | '__note_inline__'; ownerId: string }
): Promise<string | null> => {
    if (!targetUrl || typeof targetUrl !== 'string') return null;
    // Normalize Capacitor local file URLs (http://localhost/_capacitor_file_/...) to file:///...
    let resolvedUrl = targetUrl;
    if (resolvedUrl.includes('_capacitor_file_')) {
        const idx = resolvedUrl.indexOf('_capacitor_file_');
        let pathPart = resolvedUrl.substring(idx + '_capacitor_file_'.length);
        if (!pathPart.startsWith('/')) pathPart = '/' + pathPart;
        try { pathPart = decodeURIComponent(pathPart); } catch {}
        resolvedUrl = 'file://' + pathPart;
    }
    if (resolvedUrl.startsWith('drive://') || resolvedUrl.startsWith('http://') || resolvedUrl.startsWith('https://')) {
        return null;
    }

    const isData = resolvedUrl.startsWith('data:');
    const isIndexedDb = resolvedUrl.startsWith('indexeddb://');
    const isFile = resolvedUrl.startsWith('file://') || resolvedUrl.startsWith('/');
    if (!isData && !isIndexedDb && !isFile) return null;

    // On Web, an Android file:// path from another device doesn't exist locally — skip until that device uploads it
    if (!isNative && isFile) return null;
    // On Native, a Web indexeddb:// URI from another device doesn't exist in Capacitor Filesystem — skip
    if (isNative && isIndexedDb) return null;

    try {
        let fileBlob: Blob | null = null;
        let mimeType = 'image/jpeg';
        const fileName = `img_${meta.ownerKind.replace(/_/g, '')}_${meta.ownerId}_${Date.now()}.jpg`;

        if (isIndexedDb) {
            const data = await getBlobFromIndexedDB(resolvedUrl);
            if (!data) return null;
            if (data instanceof Blob) {
                fileBlob = data;
                if (fileBlob.type) mimeType = fileBlob.type;
            } else if (typeof data === 'string' && data.startsWith('data:')) {
                const pureBase64 = data.includes(',') ? data.split(',')[1] : data;
                const byteCharacters = atob(pureBase64);
                const byteArray = new Uint8Array(byteCharacters.length);
                for (let k = 0; k < byteCharacters.length; k++) byteArray[k] = byteCharacters.charCodeAt(k);
                const match = data.match(/^data:([^;]+);/);
                if (match) mimeType = match[1];
                fileBlob = new Blob([byteArray], { type: mimeType });
            }
        } else if (isData) {
            const pureBase64 = resolvedUrl.includes(',') ? resolvedUrl.split(',')[1] : resolvedUrl;
            const byteCharacters = atob(pureBase64);
            const byteArray = new Uint8Array(byteCharacters.length);
            for (let k = 0; k < byteCharacters.length; k++) byteArray[k] = byteCharacters.charCodeAt(k);
            const match = resolvedUrl.match(/^data:([^;]+);/);
            if (match) mimeType = match[1];
            fileBlob = new Blob([byteArray], { type: mimeType });
        } else if (isFile) {
            const { Filesystem, Directory } = await import('@capacitor/filesystem');
            let base64Str = '';
            try {
                const cleanPath = resolvedUrl.replace('file://', '');
                const fileData = await Filesystem.readFile({ path: cleanPath });
                base64Str = typeof fileData.data === 'string' ? fileData.data : '';
            } catch {
                try {
                    const fileNamePart = resolvedUrl.split('/').pop() || '';
                    if (fileNamePart) {
                        const fileData = await Filesystem.readFile({ path: fileNamePart, directory: Directory.Data });
                        base64Str = typeof fileData.data === 'string' ? fileData.data : '';
                    }
                } catch {}
            }
            if (base64Str) {
                const pureBase64 = base64Str.includes(',') ? base64Str.split(',')[1] : base64Str;
                const byteCharacters = atob(pureBase64);
                const byteArray = new Uint8Array(byteCharacters.length);
                for (let k = 0; k < byteCharacters.length; k++) byteArray[k] = byteCharacters.charCodeAt(k);
                fileBlob = new Blob([byteArray], { type: mimeType });
            }
        }

        if (!fileBlob || fileBlob.size === 0) return null;

        const targetFolderId = folders ? getTargetSubfolderId(folders, 'image', fileName, mimeType) : undefined;
        const metadata: { name: string; mimeType: string; parents?: string[] } = { name: fileName, mimeType };
        if (targetFolderId) metadata.parents = [targetFolderId];

        const boundary = 'mynotes_upload_boundary';
        const multipartBody =
            `--${boundary}\r\n` +
            `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
            `${JSON.stringify(metadata)}\r\n` +
            `--${boundary}\r\n` +
            `Content-Type: ${mimeType}\r\n\r\n`;
        const closing = `\r\n--${boundary}--`;
        const fullBody = new Blob([multipartBody, fileBlob, closing]);

        const uploadRes = await fetch(
            'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,size',
            {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${token}`,
                    'Content-Type': `multipart/related; boundary=${boundary}`,
                },
                body: fullBody,
            }
        );

        if (!uploadRes.ok) return null;
        const data = await uploadRes.json();
        const driveFileId: string | null = data.id || null;
        const driveSize = Number(data.size) || fileBlob.size;

        if (driveFileId) {
            try {
                const { cacheUploadedAttachmentUri } = await import('./attachment-store');
                await cacheUploadedAttachmentUri(driveFileId, targetUrl, {
                    noteId: meta.ownerKind,
                    blockId: meta.ownerId,
                    type: 'image',
                    sizeBytes: driveSize,
                });
            } catch {}
            return `drive://${driveFileId}`;
        }
    } catch (err) {
        console.error('[Sync] Error uploading goal/task image to Drive:', err);
    }
    return null;
};

export const uploadMissingGoalAndTaskImages = async (token: string): Promise<void> => {
    if (getPerfFlags().perfNoSync) return;
    const st = useStore.getState();
    const currentGoals = st.goals || [];
    const currentTasks = await readAllTasksFromDisk(st.tasks || []);
    const currentExpenseNotes = st.expenseNotes || [];

    const hasCandidateInGoals = currentGoals.some(g =>
        (g.photos || []).some(p => p && !p.startsWith('drive://') && !p.startsWith('http')) ||
        (g.objectives || []).some(o => o.image && !o.image.startsWith('drive://') && !o.image.startsWith('http'))
    );
    const hasCandidateInTasks = currentTasks.some(t =>
        (t.photos || []).some(p => p && !p.startsWith('drive://') && !p.startsWith('http'))
    );
    const hasCandidateInExpenses = currentExpenseNotes.some(e =>
        e?.imageBlock && !e.imageBlock.driveFileId && Boolean(e.imageBlock.localPath || e.imageBlock.thumbnailPath)
    );

    if (!hasCandidateInGoals && !hasCandidateInTasks && !hasCandidateInExpenses) return;

    const folders = await getOrCreateBackupFolderStructure(token).catch(() => null);
    let goalsChanged = false;
    let tasksChanged = false;
    let expensesChanged = false;
    const nowTs = Date.now();

    const updatedGoals = await Promise.all(currentGoals.map(async (goal) => {
        let thisGoalChanged = false;
        const newPhotos = await Promise.all((goal.photos || []).map(async (p) => {
            const uploaded = await uploadSingleLocalImageToDrive(token, p, folders, { ownerKind: '__goal__', ownerId: goal.id });
            if (uploaded) {
                thisGoalChanged = true;
                goalsChanged = true;
                return uploaded;
            }
            return p;
        }));
        const newObjectives = goal.objectives
            ? await Promise.all(goal.objectives.map(async (obj) => {
                if (!obj.image) return obj;
                const uploaded = await uploadSingleLocalImageToDrive(token, obj.image, folders, { ownerKind: '__goal__', ownerId: `${goal.id}_${obj.id}` });
                if (uploaded) {
                    thisGoalChanged = true;
                    goalsChanged = true;
                    return { ...obj, image: uploaded };
                }
                return obj;
            }))
            : goal.objectives;

        return thisGoalChanged
            ? { ...goal, photos: newPhotos, objectives: newObjectives, lastUpdated: nowTs }
            : goal;
    }));

    const updatedTasks = await Promise.all(currentTasks.map(async (task) => {
        if (!task.photos || task.photos.length === 0) return task;
        let thisTaskChanged = false;
        const newPhotos = await Promise.all(task.photos.map(async (p) => {
            const uploaded = await uploadSingleLocalImageToDrive(token, p, folders, { ownerKind: '__task__', ownerId: task.id });
            if (uploaded) {
                thisTaskChanged = true;
                tasksChanged = true;
                return uploaded;
            }
            return p;
        }));
        return thisTaskChanged ? { ...task, photos: newPhotos, lastUpdated: nowTs } : task;
    }));

    const updatedExpenseNotes = await Promise.all(currentExpenseNotes.map(async (exp) => {
        if (!exp?.imageBlock || exp.imageBlock.driveFileId) return exp;
        const localSrc = exp.imageBlock.localPath || exp.imageBlock.thumbnailPath;
        if (!localSrc || localSrc.startsWith('drive://') || localSrc.startsWith('http')) return exp;
        const uploaded = await uploadSingleLocalImageToDrive(token, localSrc, folders, { ownerKind: '__expense__', ownerId: exp.id });
        if (uploaded && uploaded.startsWith('drive://')) {
            const driveFileId = uploaded.replace('drive://', '').trim();
            expensesChanged = true;
            return {
                ...exp,
                imageBlock: {
                    ...exp.imageBlock,
                    driveFileId,
                },
                lastUpdated: nowTs,
            };
        }
        return exp;
    }));

    if (tasksChanged) {
        await saveAllTasksToDisk(updatedTasks);
    }
    if (goalsChanged || tasksChanged || expensesChanged) {
        useStore.setState({
            ...(goalsChanged ? { goals: updatedGoals } : {}),
            ...(tasksChanged ? { tasks: updatedTasks } : {}),
            ...(expensesChanged ? { expenseNotes: updatedExpenseNotes } : {}),
            lastUpdated: nowTs,
        });
    }
};

export const reconcileMediaManifest = async (token: string, notes: Note[]): Promise<void> => {
    try {
        console.log('[Sync] Reconciliando manifiesto de medios con Google Drive...');
        await uploadMissingAttachments(token, notes);
    } catch (e) {
        console.error('[Sync] Error en reconcileMediaManifest:', e);
    }
};


export let isCloudSyncDirty = false;
let syncConflictDismissedUntil = 0;
let cloudSyncDebounceTimeout: any = null;
let syncInProgress = false;

/** Contador de ediciones del usuario. Un syncCycle lo captura al empezar: si cambia mientras sincroniza,
 *  NO debe sobrescribir el estado local ni mover lastUpdated hacia atrás (la edición se subirá en el siguiente ciclo). */
let userEditVersion = 0;

export const markCloudSyncDirty = () => {
    userEditVersion++;
    isCloudSyncDirty = true;
    if (cloudSyncDebounceTimeout) clearTimeout(cloudSyncDebounceTimeout);
    cloudSyncDebounceTimeout = setTimeout(() => {
        triggerBackgroundSync();
    }, 2500);
};

export const triggerBackgroundSync = async () => {
    if (getPerfFlags().perfNoSync) { console.log(`[PERF][sync] ${perfStamp()} phase=triggerBackgroundSync:blocked(perf-no-sync)`); return; }
    if (!isCloudSyncDirty) return;
    
    // Obtenemos los datos actuales desde Zustand de forma segura (sin hooks)
    const state = useStore.getState();
    const user = state.googleUser;
    
    if (!user || state.googleSessionExpired) return;
    
    // En todas las plataformas, usamos el ciclo unificado de sincronización (3-way merge).
    // NO limpiamos isCloudSyncDirty aquí: solo syncCycle() lo limpia cuando termina con éxito.
    console.log("[Background Sync] Triggering unified syncCycle...");
    state.syncCycle().catch(console.error);
};

/**
 * Intenta renovar el accessToken de Google de forma silenciosa (sin interacción del usuario).
 * Usa GoogleAuth.refresh() para obtener un nuevo token cuando el actual expira (cada ~1 hora).
 * Actualiza el store con el nuevo token y devuelve el token renovado, o null si falla.
 */
export const silentRefreshGoogleToken = async (): Promise<string | null> => {
    // WEB: renovación por la sesión de servidor (/api/google/token), sin popup. Android: sin cambios.
    if (!isNative) {
        const r = await refreshWebSession({ force: true });
        if (!r.ok) return null;
        const currentUser = useStore.getState().googleUser;
        if (currentUser) {
            useStore.setState({
                googleUser: { ...currentUser, accessToken: r.token },
                googleSessionExpired: false
            });
        }
        return r.token;
    }
    try {
        const { GoogleAuth } = await import('@codetrix-studio/capacitor-google-auth');
        const result = await GoogleAuth.refresh();
        if (!result || !result.accessToken) return null;

        const newToken = result.accessToken;

        // Actualizar el store con el token renovado (sin disparar cloud sync)
        const currentUser = useStore.getState().googleUser;
        if (currentUser) {
            useStore.setState({
                googleUser: { ...currentUser, accessToken: newToken },
                googleSessionExpired: false
            });
        }
        console.log('[Auth] Token renovado silenciosamente con éxito.');
        return newToken;
    } catch (err) {
        console.warn('[Auth] No se pudo renovar el token silenciosamente:', err);
        return null;
    }
};

/**
 * ¿Debe marcarse la sesión de Google como expirada tras fallar la renovación?
 * - Android: sí (comportamiento previo, sin cambios).
 * - Web vinculada a la sesión de servidor: SOLO si el servidor respondió reauth_required
 *   (un error de red o 503 nunca cierra la sesión).
 * - Web con sesión GIS antigua (sin vincular): sí, para pedir reconectar UNA vez con el flujo nuevo.
 */
export const shouldMarkGoogleSessionExpired = (): boolean => {
    if (isNative) return true;
    if (!isWebLinked()) return true;
    return isWebReauthRequired();
};

/**
 * Obtiene un accessToken válido:
 * - Web vinculada: vive SOLO en memoria (`web-auth.ts`), renovándolo en segundo plano si falta o expira pronto.
 * - Web con sesión GIS heredada (no vinculada aún) o Android: lee `googleUser.accessToken`.
 */
const resolveGoogleAccessToken = async (): Promise<string | null> => {
    const st = useStore.getState();
    if (!st.googleUser || st.googleSessionExpired) return null;
    if (!isNative && isWebLinked()) {
        const tok = await getValidWebAccessToken();
        if (tok && st.googleUser.accessToken !== tok) {
            useStore.setState({ googleUser: { ...st.googleUser, accessToken: tok } });
        }
        return tok;
    }
    return st.googleUser.accessToken || null;
};

/**
 * Claves de estado que NO son datos del usuario: cambiarlas no debe marcar la nube como sucia
 * ni mover `lastUpdated`. IMPORTANTE para la salida temprana de syncCycle: `syncError` e
 * `isSyncingCloud` se escriben al inicio de CADA ciclo; si movieran `lastUpdated`, el valor local
 * nunca coincidiría con `appProperties.lastUpdated` de Drive y la salida temprana jamás ocurriría.
 */
const NON_DATA_KEYS = new Set<string>([
    'isSyncingCloud', 'syncError', 'lastCloudSync', 'lastCloudSyncAt', 'lastSyncedMd5',
    'timer', 'googleUser', 'googleSessionExpired', 'toast', 'priorityReminderSettings',
    'downloadingBlocks', 'collapsedGoalReports'
]);

/** Marca de fin de sync: texto para la UI + número para cooldown/comparaciones (nunca Date.parse(toLocaleString)). */
const syncStamp = () => ({ lastCloudSync: new Date().toLocaleString(), lastCloudSyncAt: Date.now() });

export const useStore = create<AppState>()(
    persist(
        (originalSet, get) => {
            const set: typeof originalSet = (nextStateOrUpdater, replace) => {
                hudRecordSet();
                if (typeof nextStateOrUpdater === 'function') {
                    (originalSet as any)((state: any) => {
                        const partialState = (nextStateOrUpdater as any)(state);
                        if (partialState) {
                            const keys = Object.keys(partialState);
                            const isTimerOnly = keys.length === 1 && keys[0] === 'timer';
                            const isSyncOnly = keys.every(k => NON_DATA_KEYS.has(k));
                            if (!isTimerOnly && !isSyncOnly) {
                                markCloudSyncDirty();
                                return { ...partialState, lastUpdated: Date.now() };
                            }
                        }
                        return partialState;
                    }, replace);
                } else {
                    const partialState = nextStateOrUpdater;
                    if (partialState) {
                        const keys = Object.keys(partialState);
                        const isTimerOnly = keys.length === 1 && keys[0] === 'timer';
                        const isSyncOnly = keys.every(k => NON_DATA_KEYS.has(k));
                        if (!isTimerOnly && !isSyncOnly) {
                            markCloudSyncDirty();
                            (originalSet as any)({ ...partialState, lastUpdated: Date.now() }, replace);
                            return;
                        }
                    }
                    (originalSet as any)(partialState, replace);
                }
            };

            return {
                tasks: [],
                projects: [],
                notes: [],
                appointments: [],
                calendarNotes: {},
                goals: [],
                transactions: [],
                expenseNotes: [],
                savingsGoal: 400,
                completedOnceHabits: [],
                user: {
                    xp: 0,
                    level: 1,
                    streak: 0,
                    focusTimeMinutes: 0,
                    dailyGoal: 5
                },
                language: 'en',
                currency: '$',
                currencyManualOverride: false,
                pinnedNoteId: null,
                lastPinnedGoalId: null,
                appOpenCount: 0,
                notificationPromptStatus: 'pending',
                inAppNotificationDates: [],
                notificationsEnabled: true,
                philosophicalQuotesEnabled: true,
                dailySnapshots: {},
                lastProcessedDate: undefined,
                taskGroups: [],
                celebration: null,
                focusEffectEnabled: true,
                performanceMode: false,
                setPerformanceMode: (enabled: boolean) => {
                    set({ performanceMode: enabled });
                    if (typeof document !== 'undefined') {
                        if (enabled) {
                            document.documentElement.classList.add('performance-mode');
                        } else {
                            document.documentElement.classList.remove('performance-mode');
                        }
                    }
                },
                developerMode: false,
                setDeveloperMode: (active: boolean) => set({ developerMode: active }),
                showPerfHud: true,
                setShowPerfHud: (show: boolean) => set({ showPerfHud: show }),
                balanceSummaryPeriod: 'week',
                setBalanceSummaryPeriod: (period: 'week' | 'month' | 'day') => set({ balanceSummaryPeriod: period }),
                noteFontFamily: 'default',
                customFonts: [],
                setNoteFontFamily: (fontFamily: string) => {
                    set({ noteFontFamily: fontFamily });
                    syncWidgetData(undefined, undefined, undefined, undefined, true).catch(console.error);
                },
                addCustomFont: (font: { name: string; dataUrl: string }) => {
                    set((state) => {
                        const exists = (state.customFonts || []).some(f => f.name === font.name);
                        const newFonts = exists ? state.customFonts : [...(state.customFonts || []), font];
                        return { customFonts: newFonts, noteFontFamily: font.name };
                    });
                    syncWidgetData(undefined, undefined, undefined, undefined, true).catch(console.error);
                },
                removeCustomFont: (fontName: string) => {
                    set((state) => {
                        const newFonts = (state.customFonts || []).filter(f => f.name !== fontName);
                        const newActiveFont = state.noteFontFamily === fontName ? 'default' : state.noteFontFamily;
                        return { customFonts: newFonts, noteFontFamily: newActiveFont };
                    });
                    syncWidgetData(undefined, undefined, undefined, undefined, true).catch(console.error);
                },
                appColor: 'black',
                setAppColor: (color) => {
                    set({ appColor: color });
                    if (typeof document !== 'undefined') {
                        if (color === 'black') {
                            document.documentElement.classList.add('theme-black');
                        } else {
                            document.documentElement.classList.remove('theme-black');
                        }
                    }
                },
                priorityReminderSettings: {
                    enabled: true,
                    slots: ['12:00', '19:00', '22:00'],
                },
                isHydrated: false,
                googleUser: null,
                googleSessionExpired: false,
                deletedItems: {},
                isSyncingCloud: false,
                syncError: null,
                lastCloudSync: undefined,
                lastCloudSyncAt: undefined,
                lastUpdated: 0,
                restoreProgress: null,
                cloudRestoreProgress: null,
                downloadingBlocks: {},
                toast: null,
                showToast: (message, type = 'info') => set({ toast: { message, type } }),
                clearToast: () => set({ toast: null }),
                syncConflict: null,
                isCloudSyncDirty: false,
                scheduleSyncDebounced: () => {},

                areNotesLoaded: false,
                areTasksLoaded: false,

                migrateBase64Images: async () => {
                    const state = get();
                    if (state.hasMigratedBase64 || typeof window === 'undefined') return;

                    let changed = false;
                    try {
                        const { saveBase64ImageToFile } = await import('./image-utils');

                        // 1. Migrate Notes
                        const newNotes = await Promise.all(state.notes.map(async (note) => {
                            let noteChanged = false;
                            const newBlocks = await Promise.all(note.blocks.map(async (block) => {
                                if ((block.type === 'image' || block.type === 'drawing') && typeof block.content === 'string' && block.content.startsWith('data:image')) {
                                    const uri = await saveBase64ImageToFile(block.content);
                                    if (uri) {
                                        noteChanged = true;
                                        changed = true;
                                        return { ...block, content: uri };
                                    }
                                }
                                return block;
                            }));
                            return noteChanged ? { ...note, blocks: newBlocks, lastUpdated: Date.now() } : note;
                        }));

                        // 2. Migrate Tasks
                        const newTasks = await Promise.all(state.tasks.map(async (task) => {
                            if (!task.photos || task.photos.length === 0) return task;
                            let taskChanged = false;
                            const newPhotos = await Promise.all(task.photos.map(async (photo) => {
                                if (photo.startsWith('data:image')) {
                                    const uri = await saveBase64ImageToFile(photo);
                                    if (uri) {
                                        taskChanged = true;
                                        changed = true;
                                        return uri;
                                    }
                                }
                                return photo;
                            }));
                            return taskChanged ? { ...task, photos: newPhotos, lastUpdated: Date.now() } : task;
                        }));

                        // 3. Migrate Goals
                        const newGoals = await Promise.all(state.goals.map(async (goal) => {
                            if (!goal.photos || goal.photos.length === 0) return goal;
                            let goalChanged = false;
                            const newPhotos = await Promise.all(goal.photos.map(async (photo) => {
                                if (photo.startsWith('data:image')) {
                                    const uri = await saveBase64ImageToFile(photo);
                                    if (uri) {
                                        goalChanged = true;
                                        changed = true;
                                        return uri;
                                    }
                                }
                                return photo;
                            }));
                            return goalChanged ? { ...goal, photos: newPhotos, lastUpdated: Date.now() } : goal;
                        }));

                        if (changed) {
                            console.log("[Migration] Successfully migrated Base64 images to Filesystem");
                            originalSet({
                                notes: newNotes,
                                tasks: newTasks,
                                goals: newGoals,
                                hasMigratedBase64: true,
                                lastUpdated: Date.now()
                            });
                        } else {
                            originalSet({ hasMigratedBase64: true });
                        }
                    } catch (e) {
                        console.error("[Migration] Error migrating base64 images:", e);
                    }
                },


                loadAllNotes: async (force?: boolean) => {
                    if (!force && get().areNotesLoaded && get().notes.length > 0) return;
                    const fullNotes = await readAllNotesFromDisk(get().notes);
                    originalSet({ notes: fullNotes, areNotesLoaded: true });
                },

                unloadNotes: async () => {
                    // Notes are automatically persisted via debounced queues on write.
                    // Avoid blocking disk I/O and state re-renders on route navigation.
                },

                loadAllTasks: async (force?: boolean) => {
                    if (!force && get().areTasksLoaded && get().tasks.length > 0) {
                        get().checkHabitStreaks();
                        return;
                    }
                    const fullTasks = await readAllTasksFromDisk(get().tasks);
                    originalSet({ tasks: fullTasks, areTasksLoaded: true });
                    get().checkHabitStreaks();
                },

                unloadTasks: async () => {
                    // Tasks are automatically persisted via debounced queues on write.
                    // Avoid blocking disk I/O and state re-renders on route navigation.
                },
                timer: {
                    timeLeft: 25 * 60,
                    isActive: false,
                    targetTimestamp: undefined,
                    isFloating: false,
                    position: { x: 0, y: 0 },
                    size: { width: 180, height: 180 }
                },

                tourStep: null,
                tourCompleted: false,
                isTourManuallyStarted: false,
                startTour: () => set({ tourStep: 0, tourCompleted: false, isTourManuallyStarted: false }),
                startTourManually: () => set({ tourStep: 0, tourCompleted: false, isTourManuallyStarted: true }),
                nextTourStep: () => set((state) => ({ tourStep: state.tourStep !== null ? state.tourStep + 1 : null })),
                endTour: () => {
                    if (typeof window !== 'undefined') {
                        localStorage.setItem('mynotes_tour_completed', 'true');
                    }
                    set({ tourStep: null, tourCompleted: true, isTourManuallyStarted: false });
                },

                setPinnedNoteId: (id) => set({ pinnedNoteId: id }),

                setLanguage: (lang) => set((state) => {
                    const nextCurrency = lang === 'zh'
                        ? '¥'
                        : (!state.currencyManualOverride && state.currency === '¥' ? '$' : (state.currency || '$'));
                    const nextManual = lang === 'zh' ? false : Boolean(state.currencyManualOverride);
                    if (typeof document !== 'undefined') {
                        document.documentElement.lang = lang;
                    }
                    const newState = {
                        language: lang,
                        currency: nextCurrency,
                        currencyManualOverride: nextManual,
                    };
                    setTimeout(() => {
                        const latestState = useStore.getState();
                        syncWidgetData(latestState.goals, latestState.appointments, latestState.notes, latestState.tasks, true).catch(console.error);
                        NotificationManager.schedulePriorityReminders(latestState.priorityReminderSettings, lang).catch(console.error);
                        NotificationManager.schedulePhilosophicalQuote(latestState.notificationsEnabled && latestState.philosophicalQuotesEnabled, lang).catch(console.error);
                    }, 0);
                    return newState;
                }),

                setCurrency: (curr, manual = true) => set(() => {
                    setTimeout(() => {
                        const latestState = useStore.getState();
                        syncWidgetData(latestState.goals, latestState.appointments, latestState.notes, latestState.tasks, true).catch(console.error);
                    }, 0);
                    return { currency: curr, currencyManualOverride: manual };
                }),

                setTimer: (timerUpdate) => {
                    try {
                        const { timerEngine } = require("./timer-engine");
                        if (timerUpdate.isActive === true) {
                            timerEngine.start(timerUpdate.timeLeft ? timerUpdate.timeLeft * 1000 : undefined);
                        } else if (timerUpdate.isActive === false) {
                            timerEngine.pause();
                        }
                        if (timerUpdate.isFloating !== undefined || timerUpdate.position || timerUpdate.size) {
                            timerEngine.setUIPreferences({
                                isFloating: timerUpdate.isFloating,
                                position: timerUpdate.position,
                                size: timerUpdate.size
                            });
                        }
                    } catch (e) {}

                    (originalSet as any)((state: any) => ({
                        timer: { ...(state.timer || {}), ...timerUpdate }
                    }));
                },

                addTask: (task: Omit<Task, 'id' | 'completed' | 'completedDates' | 'missed' | 'streak'>) => {
                    lastLocalTasksUpdate = Date.now();
                    const todayStr = getLocalDateString();
                    const newTask: Task = {
                        id: generateId(),
                        completed: false,
                        completedDates: [],
                        missed: 0,
                        streak: 0,
                        photos: [],
                        completionTimes: [],
                        subtasks: [],
                        projectId: task.projectId || 'p1',
                        isHabit: true, // Default to true if called from habits page
                        enabled: true,
                        createdAt: todayStr,
                        lastMissedCheckDate: todayStr,
                        lastUpdated: Date.now(),
                        ...task as any
                    };

                    // 1. Actualiza UI de inmediato (síncrono)
                    set((state) => {
                        const currentTasks = Array.isArray(state.tasks) ? state.tasks : [];
                        const newTasks = [...currentTasks, newTask];
                        syncWidgetData(state.goals, state.appointments, state.notes, newTasks);
                        return { tasks: newTasks };
                    });

                    // 2. Persiste a disco en segundo plano usando el estado ya actualizado
                    queueTasksSave(get().tasks);
                },



                addProject: (project) => set((state) => ({
                    projects: [...state.projects, {
                        ...project,
                        id: Math.random().toString(36).substring(7),
                        progress: 0,
                        milestones: []
                    }]
                })),

                activeHabitTimerModalId: null,
                openHabitTimerModal: (taskId) => set({ activeHabitTimerModalId: taskId }),
                closeHabitTimerModal: () => set({ activeHabitTimerModalId: null }),

                toggleSubHabit: (taskId, subHabitId, dateStr) => {
                    const today = dateStr || getLocalDateString();
                    const dayOfWeek = new Date(today + 'T12:00:00').getDay();
                    lastLocalTasksUpdate = Date.now();
                    set((state) => ({
                        tasks: state.tasks.map((task) => {
                            if (task.id !== taskId) return task;
                            const list = Array.isArray(task.subHabits) ? task.subHabits : [];
                            if (list.length === 0) return task;

                            const updatedSubs = list.map((sh) => {
                                if (sh.id !== subHabitId) return sh;
                                const dates = Array.isArray(sh.completedDates) ? sh.completedDates : [];
                                const exists = dates.includes(today);
                                return {
                                    ...sh,
                                    completedDates: exists ? dates.filter((d) => d !== today) : [...dates, today],
                                };
                            });

                            const activeToday = updatedSubs.filter(
                                (sh) => !sh.activeDays || sh.activeDays.length === 0 || sh.activeDays.includes(dayOfWeek)
                            );
                            const pool = activeToday.length > 0 ? activeToday : updatedSubs;
                            const doneCount = pool.filter((sh) => (sh.completedDates || []).includes(today)).length;
                            const totalCount = pool.length;

                            const prevCompleted = Array.isArray(task.completedDates) ? task.completedDates : [];
                            const prevPartial = Array.isArray(task.partialCompletedDates) ? task.partialCompletedDates : [];

                            let nextCompletedDates = prevCompleted.filter((d) => d !== today);
                            let nextPartialDates = prevPartial.filter((d) => d !== today);
                            let nextCompleted = task.completed;

                            if (totalCount > 0 && doneCount >= totalCount) {
                                // 100% completed -> green
                                nextCompletedDates = [...nextCompletedDates, today];
                                nextCompleted = true;
                            } else if (totalCount > 0 && doneCount > 0 && doneCount >= totalCount / 2) {
                                // >= 50% completed -> yellow partial
                                nextPartialDates = [...nextPartialDates, today];
                                nextCompleted = false;
                            } else {
                                nextCompleted = false;
                            }

                            return {
                                ...task,
                                subHabits: updatedSubs,
                                completed: task.recurrence === 'None' ? nextCompleted : task.completed,
                                completedDates: nextCompletedDates,
                                partialCompletedDates: nextPartialDates,
                                lastUpdated: Date.now(),
                            };
                        }),
                    }));
                },

                toggleTask: (taskId) => {
                    const currentTask = get().tasks.find(t => t.id === taskId);
                    if (currentTask && currentTask.timerMode === 'discipline') {
                        const today = getLocalDateString();
                        const isRecurring = currentTask.recurrence !== 'None';
                        const isCompletedToday = isRecurring
                            ? (currentTask.completedDates || []).includes(today)
                            : currentTask.completed;
                        const isUnlockedToday = (currentTask.disciplineUnlockedDates || []).includes(today);
                        if (!isCompletedToday && !isUnlockedToday) {
                            // Discipline habits cannot be manually completed unless already completed via timer today
                            set({ activeHabitTimerModalId: taskId });
                            return;
                        }
                    }

                    lastLocalTasksUpdate = Date.now();
                    let syncedTasks: Task[] | null = null;
                    let taskToSync: any = undefined;

                    set((state) => {
                        const task = state.tasks.find(t => t.id === taskId)
                        if (!task) return {}
                        taskToSync = task;

                        const today = getLocalDateString()
                        const isRecurring = task.recurrence !== 'None'

                        const completedDates = task.completedDates || []
                        const isCompletedToday = isRecurring ? completedDates.includes(today) : task.completed
                        const willBeCompleted = !isCompletedToday

                        let newCompleted = task.completed
                        let newCompletedDates = Array.isArray(task.completedDates) ? [...task.completedDates] : []
                        let newCompletionTimes = Array.isArray(task.completionTimes) ? [...task.completionTimes] : []
                        let newPartialDates = Array.isArray(task.partialCompletedDates) ? [...task.partialCompletedDates] : []
                        const newTimerProgress = { ...(task.timerProgressByDate || {}) }
                        let xpGain = 0
                        let newStreak = task.streak || 0

                        if (isRecurring) {
                            if (willBeCompleted) {
                                if (!newCompletedDates.includes(today)) {
                                    newCompletedDates.push(today)
                                    newCompletionTimes.push(new Date().toISOString())
                                    xpGain = task.energyLevel === 'High' ? 50 : task.energyLevel === 'Medium' ? 30 : 10
                                    newStreak += 1
                                }
                                newPartialDates = newPartialDates.filter(d => d !== today)
                                delete newTimerProgress[today]
                            } else {
                                newCompletedDates = newCompletedDates.filter(d => d !== today)
                                newCompletionTimes = newCompletionTimes.filter(t => !t.startsWith(today))
                                xpGain = -10
                                newStreak = Math.max(0, newStreak - 1)
                            }
                        } else {
                            newCompleted = !task.completed
                            if (newCompleted) {
                                newCompletionTimes.push(new Date().toISOString())
                                xpGain = task.energyLevel === 'High' ? 50 : task.energyLevel === 'Medium' ? 30 : 10
                                newPartialDates = newPartialDates.filter(d => d !== today)
                                delete newTimerProgress[today]
                            } else {
                                newCompletionTimes = newCompletionTimes.filter(t => !t.startsWith(today))
                                xpGain = -10
                            }
                        }

                        const newTasks = state.tasks.map((t) =>
                            t.id === taskId ? {
                                ...t,
                                completed: newCompleted,
                                completedDates: newCompletedDates,
                                completionTimes: newCompletionTimes,
                                partialCompletedDates: newPartialDates,
                                timerProgressByDate: newTimerProgress,
                                streak: newStreak,
                                lastUpdated: Date.now()
                            } : t
                        )

                        const finalTasks = (task.recurrence === 'Once' && willBeCompleted)
                            ? newTasks.filter(t => t.id !== taskId)
                            : newTasks;

                        let newCompletedOnceHabits = Array.isArray(state.completedOnceHabits) ? [...state.completedOnceHabits] : [];
                        let deletedItems = state.deletedItems || {};
                        if (task.recurrence === 'Once' && willBeCompleted) {
                            newCompletedOnceHabits.push({
                                id: task.id,
                                title: task.title,
                                completedAt: new Date().toISOString()
                            });

                            // Keep only completions in the last 8 days to prevent state bloat
                            const limitTime = Date.now() - 8 * 24 * 60 * 60 * 1000;
                            newCompletedOnceHabits = newCompletedOnceHabits.filter(h => new Date(h.completedAt).getTime() > limitTime);

                            deletedItems = { ...deletedItems, [taskId]: Date.now() };
                        }

                        // Update snapshots (completed = 1, partial >=50% = 0.5)
                        const getDayOfWeek = (dateStr: string) => {
                            const parts = dateStr.split('-');
                            const year = parseInt(parts[0], 10);
                            const month = parseInt(parts[1], 10) - 1;
                            const day = parseInt(parts[2], 10);
                            const dateObj = new Date(year, month, day);
                            return dateObj.getDay();
                        };
                        const dayOfWeek = getDayOfWeek(today);

                        const completedCount = newTasks.reduce((acc, t) => {
                            if (t.recurrence !== 'None') {
                                const isInactive = t.recurrence !== 'Once' && t.activeDays && !t.activeDays.includes(dayOfWeek);
                                if (isInactive) return acc;
                                if ((t.completedDates || []).includes(today)) return acc + 1;
                                if ((t.partialCompletedDates || []).includes(today)) return acc + 0.5;
                                return acc;
                            }
                            if (t.completed) return acc + 1;
                            if ((t.partialCompletedDates || []).includes(today)) return acc + 0.5;
                            return acc;
                        }, 0);

                        const totalCount = newTasks.filter(t => {
                            if (t.recurrence !== 'None') {
                                const isInactive = t.recurrence !== 'Once' && t.activeDays && !t.activeDays.includes(dayOfWeek);
                                if (isInactive) return false;
                                return true;
                            }
                            return t.dueDate === today || (t.completed && (t.completedDates || []).includes(today));
                        }).length;

                        syncedTasks = finalTasks;

                        return {
                            tasks: finalTasks,
                            completedOnceHabits: newCompletedOnceHabits,
                            user: {
                                ...state.user,
                                xp: Math.max(0, state.user.xp + xpGain)
                            },
                            dailySnapshots: {
                                ...state.dailySnapshots,
                                [today]: { total: totalCount, completed: completedCount }
                            },
                            deletedItems
                        }
                    });

                    // Agrupa escritura de tareas, notificación nativa y widgets en un único planificador trailing (600 ms)
                    scheduleTaskSideEffects(Boolean(taskToSync && taskToSync.recurrence === 'Daily'));
                },

                completeHabitFromTimer: (taskId) => {
                    lastLocalTasksUpdate = Date.now();
                    let taskToSync: Task | undefined;

                    set((state) => {
                        const task = state.tasks.find(t => t.id === taskId);
                        if (!task) return {};
                        taskToSync = task;

                        const today = getLocalDateString();
                        const isRecurring = task.recurrence !== 'None';
                        const completedDates = task.completedDates || [];
                        const isCompletedToday = isRecurring ? completedDates.includes(today) : task.completed;
                        if (isCompletedToday) return {};

                        const newCompletedDates = isRecurring
                            ? (completedDates.includes(today) ? completedDates : [...completedDates, today])
                            : completedDates;
                        const newCompletionTimes = [...(task.completionTimes || []), new Date().toISOString()];
                        const newPartialDates = (task.partialCompletedDates || []).filter(d => d !== today);
                        const prevUnlocked = Array.isArray(task.disciplineUnlockedDates) ? task.disciplineUnlockedDates : [];
                        const newUnlockedDates = prevUnlocked.includes(today) ? prevUnlocked : [...prevUnlocked, today];
                        const newTimerProgress = { ...(task.timerProgressByDate || {}) };
                        delete newTimerProgress[today];
                        const xpGain = task.energyLevel === 'High' ? 50 : task.energyLevel === 'Medium' ? 30 : 10;
                        const newStreak = isRecurring ? (task.streak || 0) + 1 : (task.streak || 0);

                        const newTasks = state.tasks.map((t) =>
                            t.id === taskId ? {
                                ...t,
                                completed: isRecurring ? t.completed : true,
                                completedDates: newCompletedDates,
                                completionTimes: newCompletionTimes,
                                partialCompletedDates: newPartialDates,
                                disciplineUnlockedDates: newUnlockedDates,
                                timerProgressByDate: newTimerProgress,
                                streak: newStreak,
                                lastUpdated: Date.now()
                            } : t
                        );

                        const finalTasks = task.recurrence === 'Once'
                            ? newTasks.filter(t => t.id !== taskId)
                            : newTasks;

                        let newCompletedOnceHabits = Array.isArray(state.completedOnceHabits) ? [...state.completedOnceHabits] : [];
                        let deletedItems = state.deletedItems || {};
                        if (task.recurrence === 'Once') {
                            newCompletedOnceHabits.push({
                                id: task.id,
                                title: task.title,
                                completedAt: new Date().toISOString()
                            });
                            const limitTime = Date.now() - 8 * 24 * 60 * 60 * 1000;
                            newCompletedOnceHabits = newCompletedOnceHabits.filter(h => new Date(h.completedAt).getTime() > limitTime);
                            deletedItems = { ...deletedItems, [taskId]: Date.now() };
                        }

                        const parts = today.split('-');
                        const dayOfWeek = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10)).getDay();

                        const completedCount = newTasks.reduce((acc, t) => {
                            if (t.recurrence !== 'None') {
                                const isInactive = t.recurrence !== 'Once' && t.activeDays && !t.activeDays.includes(dayOfWeek);
                                if (isInactive) return acc;
                                if ((t.completedDates || []).includes(today)) return acc + 1;
                                if ((t.partialCompletedDates || []).includes(today)) return acc + 0.5;
                                return acc;
                            }
                            if (t.completed) return acc + 1;
                            if ((t.partialCompletedDates || []).includes(today)) return acc + 0.5;
                            return acc;
                        }, 0);

                        const totalCount = newTasks.filter(t => {
                            if (t.recurrence !== 'None') {
                                const isInactive = t.recurrence !== 'Once' && t.activeDays && !t.activeDays.includes(dayOfWeek);
                                if (isInactive) return false;
                                return true;
                            }
                            return t.dueDate === today || (t.completed && (t.completedDates || []).includes(today));
                        }).length;

                        return {
                            tasks: finalTasks,
                            completedOnceHabits: newCompletedOnceHabits,
                            user: {
                                ...state.user,
                                xp: Math.max(0, state.user.xp + xpGain)
                            },
                            dailySnapshots: {
                                ...state.dailySnapshots,
                                [today]: { total: totalCount, completed: completedCount }
                            },
                            deletedItems
                        };
                    });

                    scheduleTaskSideEffects(Boolean(taskToSync && taskToSync.recurrence === 'Daily'));
                },

                recordHabitTimerProgress: (taskId, elapsedSeconds, markPartialIfHalf = true) => {
                    lastLocalTasksUpdate = Date.now();
                    let didChange = false;

                    set((state) => {
                        const task = state.tasks.find(t => t.id === taskId);
                        if (!task) return {};

                        const today = getLocalDateString();
                        const isRecurring = task.recurrence !== 'None';
                        const isCompletedToday = isRecurring ? (task.completedDates || []).includes(today) : task.completed;
                        if (isCompletedToday) return {};

                        const durationSeconds = Math.max(60, (task.timerDurationMinutes || 15) * 60);
                        const clampedElapsed = Math.max(0, Math.min(durationSeconds, Math.round(elapsedSeconds)));
                        const reachedHalf = markPartialIfHalf && task.timerMode === 'discipline' && clampedElapsed >= durationSeconds * 0.5;

                        const prevPartial = Array.isArray(task.partialCompletedDates) ? task.partialCompletedDates : [];
                        const newPartialDates = reachedHalf && !prevPartial.includes(today)
                            ? [...prevPartial, today]
                            : prevPartial;

                        const newTimerProgress = {
                            ...(task.timerProgressByDate || {}),
                            [today]: clampedElapsed
                        };

                        didChange = true;

                        const newTasks = state.tasks.map((t) =>
                            t.id === taskId ? {
                                ...t,
                                partialCompletedDates: newPartialDates,
                                timerProgressByDate: newTimerProgress,
                                lastUpdated: Date.now()
                            } : t
                        );

                        const parts = today.split('-');
                        const dayOfWeek = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10)).getDay();

                        const completedCount = newTasks.reduce((acc, t) => {
                            if (t.recurrence !== 'None') {
                                const isInactive = t.recurrence !== 'Once' && t.activeDays && !t.activeDays.includes(dayOfWeek);
                                if (isInactive) return acc;
                                if ((t.completedDates || []).includes(today)) return acc + 1;
                                if ((t.partialCompletedDates || []).includes(today)) return acc + 0.5;
                                return acc;
                            }
                            if (t.completed) return acc + 1;
                            if ((t.partialCompletedDates || []).includes(today)) return acc + 0.5;
                            return acc;
                        }, 0);

                        const totalCount = newTasks.filter(t => {
                            if (t.recurrence !== 'None') {
                                const isInactive = t.recurrence !== 'Once' && t.activeDays && !t.activeDays.includes(dayOfWeek);
                                if (isInactive) return false;
                                return true;
                            }
                            return t.dueDate === today || (t.completed && (t.completedDates || []).includes(today));
                        }).length;

                        return {
                            tasks: newTasks,
                            dailySnapshots: {
                                ...state.dailySnapshots,
                                [today]: { total: totalCount, completed: completedCount }
                            }
                        };
                    });

                    if (didChange) {
                        scheduleTaskSideEffects(false);
                    }
                },

                deleteTask: (taskId) => {
                    lastLocalTasksUpdate = Date.now();
                    // set() primero para respuesta inmediata en UI
                    set((state) => {
                        const newTasks = state.tasks.filter(t => t.id !== taskId)
                        const today = getLocalDateString()
                        const deletedItems = { ...(state.deletedItems || {}), [taskId]: Date.now() };

                        // Update Snapshot for today after deletion
                        const getDayOfWeek = (dateStr: string) => {
                            const parts = dateStr.split('-');
                            const year = parseInt(parts[0], 10);
                            const month = parseInt(parts[1], 10) - 1;
                            const day = parseInt(parts[2], 10);
                            const dateObj = new Date(year, month, day);
                            return dateObj.getDay(); // 0=Sunday, 1=Monday, ..., 6=Saturday
                        };
                        const dayOfWeek = getDayOfWeek(today);

                        const completedCount = newTasks.filter(t => {
                            if (t.recurrence !== 'None') {
                                const isInactive = t.recurrence !== 'Once' && t.activeDays && !t.activeDays.includes(dayOfWeek);
                                if (isInactive) return false;
                                return (t.completedDates || []).includes(today);
                            }
                            return t.completed;
                        }).length;

                        const totalCount = newTasks.filter(t => {
                            if (t.recurrence !== 'None') {
                                const isInactive = t.recurrence !== 'Once' && t.activeDays && !t.activeDays.includes(dayOfWeek);
                                if (isInactive) return false;
                                return true;
                            }
                            return t.dueDate === today || (t.completed && (t.completedDates || []).includes(today));
                        }).length;

                        syncWidgetData(state.goals, state.appointments, state.notes, newTasks);

                        return {
                            tasks: newTasks,
                            dailySnapshots: {
                                ...state.dailySnapshots,
                                [today]: { total: totalCount, completed: completedCount }
                            },
                            deletedItems
                        };
                    });
                    // Persiste a disco con el estado ya actualizado
                    queueTasksSave(get().tasks);
                },

                addXP: (amount) => set((state) => ({
                    user: { ...state.user, xp: state.user.xp + amount }
                })),

                incrementFocusTime: (minutes) => set((state) => ({
                    user: { ...state.user, focusTimeMinutes: state.user.focusTimeMinutes + minutes }
                })),

                addNote: (note) => {
                    lastLocalNotesUpdate = Date.now();
                    const newNote = { ...note, id: generateId(), createdAt: new Date().toISOString(), lastUpdated: Date.now() }
                    
                    // 1. UI inmediata
                    set((state) => {
                        const newNotes = [...state.notes, newNote]
                        syncWidgetData(state.goals, state.appointments, newNotes)
                        return { notes: newNotes }
                    });

                    // 2. Persiste con snapshot ya actualizado
                    queueNotesSave(get().notes);

                    return newNote
                },

                updateNote: async (id, title, blocks) => {
                    const now = Date.now();
                    lastLocalNotesUpdate = now;
                    
                    // 1. UI inmediata
                    set((state) => {
                        const newNotes = state.notes.map(n => n.id === id ? { ...n, title, blocks, lastUpdated: now } : n)
                        syncWidgetData(state.goals, state.appointments, newNotes)
                        return { notes: newNotes }
                    });

                    // 2. Persiste con snapshot ya actualizado
                    queueNotesSave(get().notes);
                },

                toggleNotePin: async (id, folderScope) => {
                    const now = Date.now();
                    lastLocalNotesUpdate = now;
                    const scope = folderScope && folderScope !== 'all' ? folderScope : 'all';
                    
                    // 1. UI inmediata
                    set((state) => {
                        const newNotes = state.notes.map(n => {
                            if (n.id !== id) return n;
                            if (scope === 'all') {
                                return { ...n, isPinned: !n.isPinned, lastUpdated: now };
                            }
                            const prev = Array.isArray(n.pinnedInFolders) ? n.pinnedInFolders : [];
                            const nextFolders = prev.includes(scope)
                                ? prev.filter(f => f !== scope)
                                : [...prev, scope];
                            return { ...n, pinnedInFolders: nextFolders, lastUpdated: now };
                        })
                        syncWidgetData(state.goals, state.appointments, newNotes)
                        return { notes: newNotes }
                    });

                    // 2. Persiste con snapshot ya actualizado
                    queueNotesSave(get().notes);
                },

                updateNoteBlockContent: (noteId, blockId, content) => {
                    queueAttachmentResult(noteId, blockId, content);
                },

                setBlockDownloading: (noteId, blockId, isDownloading) => {
                    // Estado transitorio fuera de `notes` y excluido de `partialize`:
                    // no dispara persist.setItem ni re-renderiza la lista completa de notas.
                    const key = `${noteId}:${blockId}`;
                    originalSet((state) => {
                        const prev = state.downloadingBlocks || {};
                        if (Boolean(prev[key]) === isDownloading) return {};
                        const next = { ...prev };
                        if (isDownloading) next[key] = true;
                        else delete next[key];
                        return { downloadingBlocks: next };
                    });
                },

                deleteNote: (id) => {
                    lastLocalNotesUpdate = Date.now();

                    // 1. UI inmediata
                    set((state) => {
                        const newNotes = state.notes.filter(n => n.id !== id)
                        const deletedItems = { ...(state.deletedItems || {}), [id]: Date.now() };
                        syncWidgetData(state.goals, state.appointments, newNotes)
                        return { notes: newNotes, deletedItems }
                    });

                    // 2. Persiste con snapshot ya actualizado
                    queueNotesSave(get().notes);
                },

                addAppointment: (apt) => set((state) => {
                    const newAppointments = [...state.appointments, {
                        ...apt,
                        id: Math.random().toString(36).substring(7),
                        status: apt.status || 'pending',
                        lastUpdated: Date.now()
                    }]
                    syncWidgetData(state.goals, newAppointments, state.notes, state.tasks, true)
                    if (!isNative && state.notificationsEnabled) {
                        import('./web-notifications').then(({ checkAppointmentReminders }) => {
                            checkAppointmentReminders(newAppointments, state.language);
                        }).catch(console.error);
                    }
                    return { appointments: newAppointments }
                }),

                updateAppointment: (id: string, updates: Partial<Appointment>) => set((state) => {
                    const newAppointments = state.appointments.map(a => a.id === id ? { ...a, ...updates, lastUpdated: Date.now() } : a)
                    syncWidgetData(state.goals, newAppointments, state.notes, state.tasks, true)
                    if (!isNative && state.notificationsEnabled) {
                        import('./web-notifications').then(({ checkAppointmentReminders }) => {
                            checkAppointmentReminders(newAppointments, state.language);
                        }).catch(console.error);
                    }
                    return { appointments: newAppointments }
                }),

                deleteAppointment: (id: string) => set((state) => {
                    const newAppointments = state.appointments.filter(a => a.id !== id)
                    const deletedItems = { ...(state.deletedItems || {}), [id]: Date.now() };
                    syncWidgetData(state.goals, newAppointments, state.notes, state.tasks, true)
                    return { appointments: newAppointments, deletedItems }
                }),

                setCalendarNote: (date: string, title: string, text: string) => set((state) => ({
                    calendarNotes: { ...state.calendarNotes, [date]: { title, text } }
                })),

                addGoal: (goal) => set((state) => {
                    let initialProgress = 0;

                    // Calculate initial progress based on type
                    if (goal.type === 'checklist') {
                        if (goal.objectives && goal.objectives.length > 0) {
                            const completed = goal.objectives.filter(o => o.completed).length;
                            initialProgress = Math.round((completed / goal.objectives.length) * 100);
                        } else {
                            initialProgress = 0;
                        }
                    } else if ((goal.type === 'numeric' || goal.type === 'weight') && goal.targetValue !== undefined && goal.currentValue !== undefined) {
                        if (goal.type === 'weight' && goal.startValue !== undefined) {
                            // Formula: (start - current) / (start - target) * 100
                            const totalToLose = goal.startValue - goal.targetValue;
                            const lostSoFar = goal.startValue - goal.currentValue;
                            if (totalToLose > 0) {
                                // Handle edge cases where current goes below target or above start
                                const rawProgress = (lostSoFar / totalToLose) * 100;
                                initialProgress = Math.max(0, Math.min(100, Math.round(rawProgress)));
                            } else if (totalToLose < 0) {
                                // Weight gain goal
                                const totalToGain = goal.targetValue - goal.startValue;
                                const gainedSoFar = goal.currentValue - goal.startValue;
                                const rawProgress = (gainedSoFar / totalToGain) * 100;
                                initialProgress = Math.max(0, Math.min(100, Math.round(rawProgress)));
                            }
                        } else if (goal.targetValue > 0) {
                            const rawProgress = (goal.currentValue / goal.targetValue) * 100;
                            initialProgress = Math.min(100, Math.max(0, Math.round(rawProgress)));
                        }
                    }

                    const newGoal = {
                        ...goal,
                        id: Math.random().toString(36).substring(7),
                        createdAt: new Date().toISOString(),
                        progress: initialProgress,
                        type: goal.type || 'general',
                        objectives: goal.objectives || [],
                        photos: goal.photos || [],
                        reports: goal.reports || [],
                        lastUpdated: Date.now()
                    }
                    const newGoals = [...state.goals, newGoal]
                    syncWidgetData(newGoals)
                    return { goals: newGoals }
                }),

                updateGoal: (id, updates) => set((state) => {
                    const isPinning = updates.pinned === true;
                    const newGoals = state.goals.map(g => {
                        if (g.id !== id) {
                            return isPinning ? { ...g, pinned: false } : g;
                        }

                        const updatedGoal = { ...g, ...updates, lastUpdated: Date.now() };

                        // Recalculate progress if modifying relevant fields
                        if (updatedGoal.type === 'checklist') {
                            updatedGoal.progress = computeGoalProgress({
                                type: updatedGoal.type,
                                objectives: updatedGoal.objectives,
                                targetValue: updatedGoal.targetValue,
                                currentValue: updatedGoal.currentValue,
                                manualProgress: updatedGoal.progress,
                            });
                        } else if (updatedGoal.type === 'numeric' && updatedGoal.targetValue && updatedGoal.targetValue > 0) {
                            const val = updatedGoal.currentValue || 0;
                            const rawProgress = (val / updatedGoal.targetValue) * 100;
                            updatedGoal.progress = Math.min(100, Math.max(0, Math.round(rawProgress)));
                        } else if (updatedGoal.type === 'weight' && updatedGoal.startValue !== undefined && updatedGoal.targetValue !== undefined && updatedGoal.currentValue !== undefined) {
                            const totalDifference = updatedGoal.targetValue - updatedGoal.startValue;

                            if (totalDifference !== 0) {
                                const currentDifference = updatedGoal.currentValue - updatedGoal.startValue;
                                // Progress is ratio of current difference to total desired difference
                                const rawProgress = (currentDifference / totalDifference) * 100;
                                updatedGoal.progress = Math.max(0, Math.min(100, Math.round(rawProgress)));
                            }
                        }

                        return updatedGoal;
                    })
                    syncWidgetData(newGoals)
                    return {
                        goals: newGoals,
                        ...(isPinning ? { lastPinnedGoalId: id } : {})
                    }
                }),

                deleteGoal: (id) => set((state) => {
                    const newGoals = state.goals.filter(g => g.id !== id)
                    const deletedItems = { ...(state.deletedItems || {}), [id]: Date.now() };
                    syncWidgetData(newGoals)
                    return {
                        goals: newGoals,
                        deletedItems,
                        ...(state.lastPinnedGoalId === id ? { lastPinnedGoalId: null } : {})
                    }
                }),

                addGoalPhoto: (id, photo) => set((state) => ({
                    goals: state.goals.map(g => g.id === id ? { ...g, photos: [...g.photos, photo], lastUpdated: Date.now() } : g)
                })),

                collapsedGoalReports: {},
                setGoalReportsCollapsed: (goalId, collapsed) => set((state) => ({
                    collapsedGoalReports: {
                        ...(state.collapsedGoalReports || {}),
                        [goalId]: collapsed,
                    }
                })),

                addTaskPhoto: (id, photo) => {
                    readAllTasksFromDisk(get().tasks).then(allTasks => {
                        const finalTasks = allTasks.map(t => t.id === id ? { ...t, photos: [...(t.photos || []), photo], lastUpdated: Date.now() } : t);
                        saveAllTasksToDisk(finalTasks);
                    });
                    set((state) => ({
                        tasks: state.tasks.map(t => t.id === id ? { ...t, photos: [...t.photos, photo], lastUpdated: Date.now() } : t)
                    }));
                },

                setTaskShortcut: (taskId, key) => {
                    readAllTasksFromDisk(get().tasks).then(allTasks => {
                        const finalTasks = allTasks.map(t => {
                            if (key && t.shortcutKey === key) return { ...t, shortcutKey: undefined, lastUpdated: Date.now() }
                            if (t.id === taskId) return { ...t, shortcutKey: key, lastUpdated: Date.now() }
                            return t
                        });
                        saveAllTasksToDisk(finalTasks);
                    });
                    set((state) => ({
                        tasks: state.tasks.map(t => {
                            // Clear same shortcut from other tasks if assigned
                            if (key && t.shortcutKey === key) return { ...t, shortcutKey: undefined, lastUpdated: Date.now() }
                            if (t.id === taskId) return { ...t, shortcutKey: key, lastUpdated: Date.now() }
                            return t
                        })
                    }));
                },

                checkHabitStreaks: () => {
                    const today = getLocalDateString();
                    const parseYmd = (ymd: string): Date => {
                        const parts = ymd.slice(0, 10).split('-');
                        return new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
                    };
                    const todayDate = parseYmd(today);
                    const yesterdayDate = new Date(todayDate);
                    yesterdayDate.setDate(yesterdayDate.getDate() - 1);
                    const yesterday = getLocalDateString(yesterdayDate);

                    const currentState = get();
                    const needsAnyTaskCheck = (currentState.tasks || []).some(
                        t => t.recurrence !== 'None' && t.enabled !== false && t.lastMissedCheckDate !== today
                    );
                    if (currentState.lastProcessedDate === today && !needsAnyTaskCheck) {
                        return;
                    }

                    let didMutateTasks = false;
                    let totalXpLoss = 0;

                    set((state) => {
                        const nowTs = Date.now();
                        const newTasks = state.tasks.map(task => {
                            if (task.recurrence === 'None' || task.enabled === false) return task;
                            if (task.lastMissedCheckDate === today) return task;

                            const completedDates = Array.isArray(task.completedDates) ? task.completedDates : [];
                            let newMissed = task.countLostDays ? (task.missed || 0) : 0;
                            let newStreak = task.streak || 0;

                            // Determinar desde qué fecha evaluar días perdidos para este hábito (hasta ayer inclusive)
                            // Nota: lastMissedCheckDate y lastProcessedDate guardan el `today` en que se corrió el check
                            // (cuando solo se había evaluado hasta `today - 1`), por lo que en la siguiente corrida
                            // se debe empezar a evaluar DESDE esa misma fecha sin sumarle +1 día.
                            let anchorDate: Date | null = null;
                            if (task.lastMissedCheckDate) {
                                anchorDate = parseYmd(task.lastMissedCheckDate);
                            } else if (task.lostDaysResetDate) {
                                anchorDate = parseYmd(task.lostDaysResetDate);
                                anchorDate.setDate(anchorDate.getDate() + 1);
                            } else if (state.lastProcessedDate && state.lastProcessedDate < today) {
                                anchorDate = parseYmd(state.lastProcessedDate);
                            } else {
                                // Hábito sin lastMissedCheckDate previo (ej. recién restaurado o afectado por el bug anterior)
                                const pastCompleted = completedDates.filter(d => typeof d === 'string' && d <= yesterday).sort();
                                if (pastCompleted.length > 0) {
                                    const lastDone = pastCompleted[pastCompleted.length - 1];
                                    if (newMissed === 0) {
                                        anchorDate = parseYmd(lastDone);
                                        anchorDate.setDate(anchorDate.getDate() + 1);
                                    } else {
                                        anchorDate = new Date(yesterdayDate);
                                    }
                                } else if (task.createdAt && task.createdAt.slice(0, 10) <= yesterday) {
                                    anchorDate = parseYmd(task.createdAt);
                                } else if (task.lastUpdated) {
                                    const luStr = getLocalDateString(new Date(task.lastUpdated));
                                    if (luStr <= yesterday) {
                                        anchorDate = parseYmd(luStr);
                                    } else if (task.countLostDays && newMissed === 0 && !task.createdAt) {
                                        anchorDate = new Date(yesterdayDate);
                                    }
                                } else if (task.countLostDays && newMissed === 0) {
                                    anchorDate = new Date(yesterdayDate);
                                }
                            }

                            // Limitar ventana máxima a 60 días hacia atrás por seguridad
                            const minAllowedDate = new Date(yesterdayDate);
                            minAllowedDate.setDate(minAllowedDate.getDate() - 60);
                            if (anchorDate && anchorDate < minAllowedDate) {
                                anchorDate = minAllowedDate;
                            }

                            if (anchorDate && anchorDate <= yesterdayDate && (task.recurrence === 'Daily' || task.recurrence === 'Weekly' || task.recurrence === 'Monthly')) {
                                const cursor = new Date(anchorDate);
                                while (cursor <= yesterdayDate) {
                                    const checkDateString = getLocalDateString(cursor);
                                    const isActiveDay = task.recurrence === 'Monthly'
                                        ? (!task.activeDays || task.activeDays.includes(cursor.getDate()))
                                        : (!task.activeDays || task.activeDays.includes(cursor.getDay()));
                                    const completedThisDate = completedDates.includes(checkDateString);

                                    if (!completedThisDate && isActiveDay) {
                                        if (task.countLostDays) {
                                            newMissed += 1;
                                        }
                                        newStreak = 0;
                                        if (task.habitType === 'bad') {
                                            const xpLoss = task.energyLevel === 'High' ? 50 : task.energyLevel === 'Medium' ? 30 : 10;
                                            totalXpLoss += xpLoss;
                                        }
                                    }
                                    cursor.setDate(cursor.getDate() + 1);
                                }
                            }

                            const missedOrStreakChanged =
                                newMissed !== (task.missed || 0) ||
                                newStreak !== (task.streak || 0);
                            const checkDateChanged = task.lastMissedCheckDate !== today;

                            if (!missedOrStreakChanged && !checkDateChanged) return task;
                            if (missedOrStreakChanged) {
                                didMutateTasks = true;
                            }
                            return {
                                ...task,
                                completedDates,
                                missed: newMissed,
                                streak: newStreak,
                                lastMissedCheckDate: today,
                                ...(missedOrStreakChanged ? { lastUpdated: nowTs } : {})
                            };
                        });

                        syncWidgetData(state.goals, state.appointments, state.notes, newTasks);

                        return {
                            tasks: newTasks,
                            user: {
                                ...state.user,
                                xp: Math.max(0, state.user.xp - totalXpLoss)
                            },
                            lastProcessedDate: today
                        };
                    });

                    if (didMutateTasks) {
                        lastLocalTasksUpdate = Date.now();
                        queueTasksSave(get().tasks);
                    }
                },

                resetHabitStats: (taskId) => {
                    const now = Date.now();
                    lastLocalTasksUpdate = now;
                    const today = getLocalDateString();
                    set((state) => {
                        const newTasks = state.tasks.map(t => t.id === taskId ? { ...t, missed: 0, missedUpdatedAt: now, streak: 0, lostDaysResetDate: today, lastMissedCheckDate: today, lastUpdated: now } : t);
                        syncWidgetData(state.goals, state.appointments, state.notes, newTasks);
                        return { tasks: newTasks };
                    });
                    queueTasksSave(get().tasks);
                },

                decrementLostDays: (taskId) => {
                    lastLocalTasksUpdate = Date.now();
                    const today = getLocalDateString();
                    const parts = today.split('-');
                    const todayDate = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));

                    set((state) => {
                        let xpGain = 0;
                        const newTasks = state.tasks.map(t => {
                            if (t.id !== taskId) return t;
                            const currentMissed = t.missed || 0;
                            if (currentMissed <= 0) return t;

                            const completedDates = Array.isArray(t.completedDates) ? [...t.completedDates] : [];
                            const completionTimes = Array.isArray(t.completionTimes) ? [...t.completionTimes] : [];

                            // Encontrar el día activo más reciente (<= ayer) que no esté en completedDates para registrarlo como cumplido
                            const cursor = new Date(todayDate);
                            cursor.setDate(cursor.getDate() - 1);
                            for (let i = 0; i < 60; i++) {
                                const dStr = getLocalDateString(cursor);
                                const isActiveDay = t.recurrence === 'Monthly'
                                    ? (!t.activeDays || t.activeDays.includes(cursor.getDate()))
                                    : (!t.activeDays || t.activeDays.includes(cursor.getDay()));
                                if (isActiveDay && !completedDates.includes(dStr)) {
                                    completedDates.push(dStr);
                                    completionTimes.push(new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate(), 12, 0, 0).toISOString());
                                    break;
                                }
                                cursor.setDate(cursor.getDate() - 1);
                            }

                            xpGain = t.energyLevel === 'High' ? 50 : t.energyLevel === 'Medium' ? 30 : 10;

                            const now = Date.now();
                            return {
                                ...t,
                                missed: Math.max(0, currentMissed - 1),
                                missedUpdatedAt: now,
                                completedDates,
                                completionTimes,
                                streak: (t.streak || 0) + 1,
                                lastMissedCheckDate: today,
                                lastUpdated: now
                            };
                        });
                        syncWidgetData(state.goals, state.appointments, state.notes, newTasks);
                        return {
                            tasks: newTasks,
                            user: xpGain > 0 ? { ...state.user, xp: Math.max(0, state.user.xp + xpGain) } : state.user
                        };
                    });
                    queueTasksSave(get().tasks);
                },

                resetLostDays: (taskId) => {
                    const now = Date.now();
                    lastLocalTasksUpdate = now;
                    const today = getLocalDateString();
                    set((state) => {
                        const newTasks = state.tasks.map(t => t.id === taskId ? {
                            ...t,
                            missed: 0,
                            missedUpdatedAt: now,
                            lostDaysResetDate: today,
                            lastMissedCheckDate: today,
                            lastUpdated: now
                        } : t);
                        syncWidgetData(state.goals, state.appointments, state.notes, newTasks);
                        return { tasks: newTasks };
                    });
                    queueTasksSave(get().tasks);
                },

                setHabitEnabled: (taskId, enabled) => {
                    lastLocalTasksUpdate = Date.now();
                    set((state) => {
                        const newTasks = state.tasks.map(t => t.id === taskId ? { ...t, enabled, lastUpdated: Date.now() } : t);
                        showNativeHabitNotification(newTasks);
                        syncWidgetData(state.goals, state.appointments, state.notes, newTasks);
                        return { tasks: newTasks };
                    });
                    queueTasksSave(get().tasks);
                },

                addExpenseNote: (note) => {
                    set((state) => {
                        const newNotes = [...(state.expenseNotes || []), note];
                        return { expenseNotes: newNotes };
                    });
                },

                updateExpenseNote: (id, noteData) => {
                    set((state) => {
                        const newNotes = (state.expenseNotes || []).map(n => 
                            n.id === id ? { ...n, ...noteData, lastUpdated: Date.now() } : n
                        );
                        return { expenseNotes: newNotes };
                    });
                },

                deleteExpenseNote: (id) => {
                    set((state) => {
                        const newNotes = (state.expenseNotes || []).filter(n => n.id !== id);
                        
                        const deletedItems = { ...(state.deletedItems || {}) };
                        // FIX: Use plain id (not prefixed) so mergeLists can match it via deletes[item.id]
                        deletedItems[id] = Date.now();
                        
                        return { expenseNotes: newNotes, deletedItems };
                    });
                },

                setSavingsGoal: (goal) => set({ savingsGoal: goal }),

                addTransaction: (tx) => {
                    set((state) => {
                        const newTx: Transaction = {
                            ...tx,
                            id: Math.random().toString(36).substring(7),
                            lastUpdated: Date.now()
                        };
                        const newTransactions = [newTx, ...(state.transactions || [])];
                        const patchInteraction = { lastBalanceInteractionAt: Date.now() };
                        if (tx.conservationGoalDate) {
                            const newBalance = newTransactions.reduce((sum, t) => {
                                const amt = Number(t.amount) || 0;
                                const delta = t.type === 'expense' ? -amt : amt;
                                return sum + delta;
                            }, 0);
                            newTx.conservationStartBalance = Math.round(newBalance * 100) / 100;
                        }

                        const newAppointments = [...state.appointments];
                        const defaultCurr = state.currency || (state.language === 'zh' ? '¥' : '$');
                        if (tx.recoveryDate) {
                            newAppointments.push({
                                id: Math.random().toString(36).substring(7),
                                title: state.language === 'es'
                                    ? `Recuperar capital: ${tx.amount}${tx.currency || defaultCurr} (${tx.description})`
                                    : state.language === 'zh'
                                        ? `收回资金: ${tx.amount}${tx.currency || defaultCurr} (${tx.description})`
                                        : `Recover capital: ${tx.amount}${tx.currency || defaultCurr} (${tx.description})`,
                                date: tx.recoveryDate,
                                notes: `recovery_reminder:${newTx.id}`,
                                description: tx.description,
                                status: 'pending',
                                color: '#ef4444',
                                lastUpdated: Date.now()
                            });
                        }
                        if (tx.conservationGoalDate) {
                            newAppointments.push({
                                id: Math.random().toString(36).substring(7),
                                title: state.language === 'es'
                                    ? `Meta de conservación: ${tx.amount}${tx.currency || defaultCurr} (${tx.description})`
                                    : state.language === 'zh'
                                        ? `资金保留目标: ${tx.amount}${tx.currency || defaultCurr} (${tx.description})`
                                        : `Conservation Goal: ${tx.amount}${tx.currency || defaultCurr} (${tx.description})`,
                                date: tx.conservationGoalDate,
                                notes: `conservation_goal:${newTx.id}`,
                                description: tx.description,
                                status: 'pending',
                                color: '#8b5cf6',
                                lastUpdated: Date.now()
                            });
                        }

                        if (newAppointments.length !== state.appointments.length) {
                            syncWidgetData(state.goals, newAppointments, state.notes, state.tasks, true);
                        }

                        return {
                            transactions: newTransactions,
                            appointments: newAppointments
                        };
                    });
                    flushStorage().catch(console.error);
                },

                updateTransaction: (id, updates) => {
                    set((state) => {
                        const newTransactions = (state.transactions || []).map(t =>
                            t.id === id ? { ...t, ...updates, lastUpdated: Date.now() } : t
                        );
                        return { transactions: newTransactions };
                    });
                    flushStorage().catch(console.error);
                },

                deleteTransaction: (id) => {
                    set((state) => {
                        const txToDelete = (state.transactions || []).find(t => t.id === id);
                        if (!txToDelete) return {};
                        const newTransactions = (state.transactions || []).filter(t => t.id !== id);

                        const newAppointments = state.appointments.filter(a =>
                            a.notes !== `recovery_reminder:${id}` &&
                            a.notes !== `conservation_goal:${id}`
                        );

                        const deletedItems = { ...(state.deletedItems || {}), [id]: Date.now() };
                        return {
                            transactions: newTransactions,
                            appointments: newAppointments,
                            deletedItems
                        };
                    });
                    flushStorage().catch(console.error);
                },

                setSalaryConfig: (cfg) => {
                    const now = Date.now();
                    set((state) => {
                        const prev: SalaryConfig = state.salaryConfig || { enabled: false, amount: 0, frequency: 'biweekly' };
                        const nextFreq = cfg.frequency ?? prev.frequency ?? 'biweekly';
                        const intervalMs = (nextFreq === 'monthly' ? 30 : 15) * 24 * 60 * 60 * 1000;
                        const nextEnabled = cfg.enabled ?? prev.enabled;
                        const nextAmount = cfg.amount ?? prev.amount;
                        const nextCreditAt = nextEnabled && nextAmount > 0
                            ? (cfg.nextCreditAt ?? prev.nextCreditAt ?? (now + intervalMs))
                            : undefined;
                        return {
                            salaryConfig: {
                                ...prev,
                                ...cfg,
                                frequency: nextFreq,
                                enabled: nextEnabled && nextAmount > 0,
                                amount: nextAmount,
                                nextCreditAt,
                                pausedByInactivity: false,
                            },
                            lastBalanceInteractionAt: now,
                        };
                    });
                    flushStorage().catch(console.error);
                },

                markBalanceInteraction: () => {
                    set({ lastBalanceInteractionAt: Date.now() });
                },

                markSalaryOnboardingShown: () => {
                    set({ salaryOnboardingShown: true });
                },

                dismissBossReturned: () => {
                    const now = Date.now();
                    set({ bossReturnedDismissedAt: now, lastBalanceInteractionAt: now });
                },

                reconcileBalanceToAmount: (newAmount) => {
                    const now = Date.now();
                    const cleanAmt = Math.round((Number(newAmount) || 0) * 100) / 100;
                    const todayStr = new Date().toISOString().split('T')[0];
                    set((state) => {
                        const newAppointments = state.appointments.filter(a =>
                            !a.notes?.startsWith('recovery_reminder:') &&
                            !a.notes?.startsWith('conservation_goal:')
                        );
                        const newDeletedItems = { ...(state.deletedItems || {}) };
                        (state.transactions || []).forEach(tx => {
                            newDeletedItems[tx.id] = now;
                        });
                        const nextTransactions: Transaction[] = cleanAmt > 0 ? [{
                            id: Math.random().toString(36).substring(7),
                            date: todayStr,
                            description: state.language === 'es'
                                ? 'Balance ajustado'
                                : state.language === 'zh'
                                    ? '已调整余额'
                                    : 'Adjusted balance',
                            amount: cleanAmt,
                            type: 'income',
                            lastUpdated: now,
                        }] : [];
                        return {
                            transactions: nextTransactions,
                            appointments: newAppointments,
                            deletedItems: newDeletedItems,
                            lastBalanceInteractionAt: now,
                            bossReturnedDismissedAt: now,
                            salaryConfig: state.salaryConfig
                                ? { ...state.salaryConfig, pausedByInactivity: false }
                                : undefined,
                        };
                    });
                    flushStorage().catch(console.error);
                },

                processSalaryAndInactivity: () => {
                    const now = Date.now();
                    const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
                    const THIRTY_FIVE_DAYS_MS = 35 * 24 * 60 * 60 * 1000;
                    const THIRTEEN_DAYS_MS = 13 * 24 * 60 * 60 * 1000;

                    const st = get();
                    const sal = st.salaryConfig;
                    const hasUsedBalance =
                        (st.transactions?.length ?? 0) > 0 ||
                        Boolean(sal?.enabled) ||
                        Boolean(st.lastBalanceInteractionAt);

                    let purgedDays35 = false;
                    let pausedByMonth = false;
                    let nextTransactions = [...(st.transactions || [])];
                    let nextDeleted = { ...(st.deletedItems || {}) };
                    let nextSal = sal ? { ...sal } : undefined;

                    // 1. Si no interactuó con Balance durante 35 días: eliminar salario acumulado en los últimos 35 días
                    if (nextSal?.enabled && st.lastBalanceInteractionAt && (now - st.lastBalanceInteractionAt >= THIRTY_FIVE_DAYS_MS)) {
                        const cutoff = now - THIRTY_FIVE_DAYS_MS;
                        const kept: Transaction[] = [];
                        for (const tx of nextTransactions) {
                            const txTime = tx.lastUpdated || new Date(tx.date).getTime() || 0;
                            if (tx.isSalary && txTime >= cutoff) {
                                nextDeleted[tx.id] = now;
                                purgedDays35 = true;
                            } else {
                                kept.push(tx);
                            }
                        }
                        nextTransactions = kept;
                        nextSal.pausedByInactivity = true;
                    }

                    // 2. Si no entró a la app durante un mes (30 días): dejar de acumular salario
                    if (nextSal?.enabled && st.lastAppActiveAt && (now - st.lastAppActiveAt >= THIRTY_DAYS_MS)) {
                        nextSal.pausedByInactivity = true;
                        pausedByMonth = true;
                    }

                    // 3. Acreditar salario automático si corresponde y no está pausado por inactividad
                    if (nextSal?.enabled && nextSal.amount > 0 && !nextSal.pausedByInactivity) {
                        const intervalMs = (nextSal.frequency === 'monthly' ? 30 : 15) * 24 * 60 * 60 * 1000;
                        let nextAt = nextSal.nextCreditAt ?? ((nextSal.lastCreditAt ?? now) + intervalMs);
                        let guard = 0;
                        while (nextAt <= now && guard < 2) {
                            guard++;
                            const dStr = new Date(nextAt).toISOString().split('T')[0];
                            nextTransactions.unshift({
                                id: Math.random().toString(36).substring(7),
                                date: dStr,
                                description: st.language === 'es' ? 'Salario' : st.language === 'zh' ? '薪资' : 'Salary',
                                amount: nextSal.amount,
                                type: 'income',
                                isSalary: true,
                                lastUpdated: nextAt,
                            });
                            nextSal.lastCreditAt = nextAt;
                            nextAt += intervalMs;
                        }
                        nextSal.nextCreditAt = nextAt;
                    }

                    const inactive13Days =
                        hasUsedBalance &&
                        Boolean(st.lastBalanceInteractionAt) &&
                        (now - (st.lastBalanceInteractionAt || 0) >= THIRTEEN_DAYS_MS);
                    const alreadyDismissed =
                        Boolean(st.bossReturnedDismissedAt) &&
                        (st.bossReturnedDismissedAt || 0) >= (st.lastBalanceInteractionAt || 0);

                    const bossReturned = (purgedDays35 || inactive13Days) && !alreadyDismissed;

                    set({
                        transactions: nextTransactions,
                        deletedItems: nextDeleted,
                        salaryConfig: nextSal,
                        lastAppActiveAt: now,
                    });

                    return { purgedDays35, bossReturned, pausedByMonth };
                },

                clearAllTransactions: () => {
                    set((state) => {
                        const newAppointments = state.appointments.filter(a =>
                            !a.notes?.startsWith('recovery_reminder:') &&
                            !a.notes?.startsWith('conservation_goal:')
                        );
                        const newDeletedItems = { ...(state.deletedItems || {}) };
                        (state.transactions || []).forEach(tx => {
                            newDeletedItems[tx.id] = Date.now();
                        });
                        return {
                            transactions: [],
                            appointments: newAppointments,
                            deletedItems: newDeletedItems
                        };
                    });
                    flushStorage().catch(console.error);
                },

                syncHabitsNotification: () => {
                    const state = get();
                    showNativeHabitNotification(state.tasks);
                    syncWidgetData(state.goals, state.appointments, state.notes, state.tasks, true);
                    if (!isNative && state.notificationsEnabled) {
                        import('./web-notifications').then(({ checkAppointmentReminders }) => {
                            checkAppointmentReminders(state.appointments, state.language);
                        }).catch(console.error);
                    }
                },

                syncWidget: () => {
                    syncWidgetData(get().goals, get().appointments, get().notes, get().tasks)
                },

                pullOfflineAppointments: async () => {
                    if (!isNative) return;
                    try {
                        const result = await WidgetSync.getAppointments();
                        if (result && result.appointments) {
                            const nativeAppts: any[] = JSON.parse(result.appointments);
                            const state = get();
                            let hasChanges = false;

                            const newAppts = state.appointments.map(storeApt => {
                                const nativeApt = nativeAppts.find(a => a.id === storeApt.id);
                                if (nativeApt && nativeApt.status !== storeApt.status) {
                                    hasChanges = true;
                                    return { ...storeApt, status: nativeApt.status };
                                }
                                return storeApt;
                            });

                            if (hasChanges) {
                                console.log("Syncing appointment changes from native notification/widget to app store");
                                set({ appointments: newAppts });
                                syncWidgetData(state.goals, newAppts, state.notes, state.tasks).catch(console.error);
                            }
                        }
                    } catch (err) {
                        console.error("Failed to pull offline appointments:", err);
                    }
                },

                pullOfflineCompletedTasks: async () => {
                    if (!isNative) return;
                    if (Date.now() - lastLocalTasksUpdate < 2500) {
                        console.log("Skipping pullOfflineCompletedTasks: recently updated tasks locally.");
                        return;
                    }
                    try {
                        const result = await WidgetSync.getTasks();
                        if (result && result.tasks) {
                            const nativeTasks: any[] = JSON.parse(result.tasks);
                            const state = get();
                            let hasChanges = false;

                            nativeTasks.forEach((nativeTask) => {
                                const storeTask = state.tasks.find(t => t.id === nativeTask.id || t.title === nativeTask.title);
                                if (storeTask) {
                                    const today = getLocalDateString();
                                    const isRecurring = storeTask.recurrence !== 'None';
                                    const storeCompleted = isRecurring
                                        ? (storeTask.completedDates || []).includes(today)
                                        : storeTask.completed;

                                    const nativeCompleted = isRecurring
                                        ? (nativeTask.completedDates || []).includes(today)
                                        : nativeTask.completed;

                                    // Only sync if native is completed and store is not completed
                                    // Widgets/notifications only allow completing tasks, never uncompleting them
                                    if (nativeCompleted && !storeCompleted) {
                                        console.log(`Syncing task completion: ${storeTask.title} (native: true, store: false)`);
                                        state.toggleTask(storeTask.id);
                                        hasChanges = true;
                                    }
                                }
                            });

                            if (hasChanges) {
                                // After toggling all, the state is already updated via 'set' in toggleTask
                                // No need to set again here
                            }
                        }
                    } catch (err) {
                        console.error("Failed to pull offline tasks:", err);
                    }
                },

                pullOfflineNotes: async (force = false) => {
                    if (!isNative) return;
                    if (!force && Date.now() - lastLocalNotesUpdate < 1500) {
                        console.log("Skipping pullOfflineNotes: recently updated notes locally.");
                        return;
                    }
                    try {
                        const result = await WidgetSync.getNotes();
                        if (result && result.notes) {
                            const nativeNotes: any[] = JSON.parse(result.notes);
                            const state = get();
                            let hasChanges = false;

                            const newNotes = state.notes.map((storeNote) => {
                                const nativeNote = nativeNotes.find(n => n.id === storeNote.id);
                                if (!nativeNote) return storeNote;

                                let noteChanged = false;
                                const newBlocks = storeNote.blocks.map((storeBlock) => {
                                    if (storeBlock.type !== 'task-list') return storeBlock;

                                    const nativeBlock = nativeNote.blocks?.find((b: any) => b.id === storeBlock.id);
                                    if (!nativeBlock || nativeBlock.type !== 'task-list') return storeBlock;

                                    const nativeContent = nativeBlock.content;
                                    const nativeItems = Array.isArray(nativeContent)
                                        ? nativeContent
                                        : (nativeContent && typeof nativeContent === 'object' && Array.isArray(nativeContent.items) ? nativeContent.items : []);

                                    const storeContent = storeBlock.content;
                                    const storeItems = Array.isArray(storeContent)
                                        ? storeContent
                                        : (storeContent && typeof storeContent === 'object' && Array.isArray(storeContent.items) ? storeContent.items : []);

                                    let itemsChanged = false;
                                    const newItems = storeItems.map((storeItem: any) => {
                                        if (!storeItem || typeof storeItem !== 'object') return storeItem;
                                        const nativeItem = storeItem.id ? nativeItems.find((ni: any) => ni && typeof ni === 'object' && ni.id === storeItem.id) : null;
                                        if (nativeItem && nativeItem.checked !== storeItem.checked) {
                                            noteChanged = true;
                                            itemsChanged = true;
                                            hasChanges = true;
                                            return { ...storeItem, checked: nativeItem.checked };
                                        }
                                        return storeItem;
                                    });

                                    if (itemsChanged) {
                                        if (Array.isArray(storeContent)) {
                                            return { ...storeBlock, content: newItems };
                                        } else {
                                            return { ...storeBlock, content: { ...storeContent, items: newItems } };
                                        }
                                    }
                                    return storeBlock;
                                });

                                return noteChanged ? { ...storeNote, blocks: newBlocks, lastUpdated: Date.now() } : storeNote;
                            });

                            if (hasChanges) {
                                console.log("Syncing checklist item changes from widget to app store and saving to disk");
                                set({ notes: newNotes });
                                saveAllNotesToDisk(newNotes).catch(console.error);
                                syncWidgetData(state.goals, state.appointments, newNotes, state.tasks).catch(console.error);
                            }
                        }
                    } catch (err) {
                        console.error("Failed to pull offline notes:", err);
                    }
                },

                incrementAppOpenCount: () => set((state) => ({
                    appOpenCount: (state.appOpenCount || 0) + 1
                })),

                handleNotificationPromptResponse: (response) => set(() => {
                    if (response === 'rejected') {
                        return { notificationPromptStatus: 'rejected', notificationPromptLastRejected: Date.now() }
                    }
                    return { notificationPromptStatus: 'accepted' }
                }),

                addInAppNotificationDate: () => set((state) => {
                    const now = Date.now();
                    const oneWeekAgo = now - 7 * 24 * 60 * 60 * 1000;
                    // Keep only dates from the last 7 days and add the new one
                    const recentDates = (state.inAppNotificationDates || []).filter(d => d > oneWeekAgo);
                    return { inAppNotificationDates: [...recentDates, now] };
                }),

                updateTask: (taskId, updates) => {
                    lastLocalTasksUpdate = Date.now();
                    const today = getLocalDateString();
                    // 1. UI inmediata
                    set((state) => {
                        const newTasks = state.tasks.map(t => {
                            if (t.id !== taskId) return t;
                            const extra: Partial<Task> = {};
                            if (updates.countLostDays === true && !t.countLostDays) {
                                extra.missed = 0;
                                extra.lostDaysResetDate = today;
                                extra.lastMissedCheckDate = today;
                            } else if (updates.countLostDays === false && t.countLostDays) {
                                extra.missed = 0;
                            }
                            return { ...t, ...updates, ...extra, lastUpdated: Date.now() };
                        });
                        syncWidgetData(state.goals, state.appointments, state.notes, newTasks);
                        return { tasks: newTasks };
                    });
                    // 2. Persiste con snapshot ya actualizado
                    queueTasksSave(get().tasks);
                },


                addTaskGroup: (title, color) => set((state) => ({
                    taskGroups: [...(state.taskGroups || []), {
                        id: Math.random().toString(36).substring(7),
                        title,
                        color,
                        tasks: [],
                        createdAt: new Date().toISOString(),
                        lastUpdated: Date.now()
                    }]
                })),

                addTaskToGroup: (groupId, taskTitle) => set((state) => ({
                    taskGroups: (state.taskGroups || []).map(g => g.id === groupId ? {
                        ...g,
                        tasks: [...g.tasks, { id: Math.random().toString(36).substring(7), title: taskTitle, completed: false }],
                        lastUpdated: Date.now()
                    } : g)
                })),

                toggleTaskInGroup: (groupId, taskId) => set((state) => {
                    let celebrationToSet: { groupId: string, title: string } | null = null;
                    let autoDeleteGroup = false;
                    let taskTitle = "";
                    let wasChecked = false;

                    const group = (state.taskGroups || []).find(g => g.id === groupId);
                    if (!group) return {};

                    const task = group.tasks.find(t => t.id === taskId);
                    if (!task) return {};

                    const nextCompleted = !task.completed;
                    wasChecked = nextCompleted;
                    taskTitle = task.title;

                    let newCompletedOnceHabits = Array.isArray(state.completedOnceHabits) ? [...state.completedOnceHabits] : [];
                    if (wasChecked) {
                        newCompletedOnceHabits.push({
                            id: task.id,
                            title: taskTitle,
                            completedAt: new Date().toISOString()
                        });
                        const limitTime = Date.now() - 8 * 24 * 60 * 60 * 1000;
                        newCompletedOnceHabits = newCompletedOnceHabits.filter(h => new Date(h.completedAt).getTime() > limitTime);
                    }

                    let newGroups = (state.taskGroups || []).map(g => {
                        if (g.id !== groupId) return g;

                        if (g.isPinned) {
                            // If pinned and task is completed, delete the task immediately
                            const filteredTasks = wasChecked
                                ? g.tasks.filter(t => t.id !== taskId)
                                : g.tasks.map(t => t.id === taskId ? { ...t, completed: nextCompleted } : t);
                            return { ...g, tasks: filteredTasks, lastUpdated: Date.now() };
                        } else {
                            // If not pinned, toggle normally
                            const updatedTasks = g.tasks.map(t => t.id === taskId ? { ...t, completed: nextCompleted } : t);
                            const allCompleted = updatedTasks.length > 0 && updatedTasks.every(t => t.completed);

                            if (allCompleted) {
                                autoDeleteGroup = true;
                                celebrationToSet = { groupId: g.id, title: g.title };
                            }
                            return { ...g, tasks: updatedTasks, lastUpdated: Date.now() };
                        }
                    });

                    let deletedItems = state.deletedItems || {};
                    if (autoDeleteGroup) {
                        newGroups = newGroups.filter(g => g.id !== groupId);
                        deletedItems = { ...deletedItems, [groupId]: Date.now() };
                    }

                    return {
                        taskGroups: newGroups,
                        completedOnceHabits: newCompletedOnceHabits,
                        celebration: celebrationToSet,
                        deletedItems
                    };
                }),

                toggleTaskGroupPin: (groupId) => set((state) => ({
                    taskGroups: (state.taskGroups || []).map(g => g.id === groupId ? {
                        ...g,
                        isPinned: !g.isPinned,
                        lastUpdated: Date.now()
                    } : g)
                })),

                clearCelebration: () => set({ celebration: null }),

                deleteTaskGroup: (groupId) => set((state) => {
                    const newGroups = (state.taskGroups || []).filter(g => g.id !== groupId)
                    const deletedItems = { ...(state.deletedItems || {}), [groupId]: Date.now() };
                    return { taskGroups: newGroups, deletedItems }
                }),

                deleteTaskFromGroup: (groupId, taskId) => set((state) => ({
                    taskGroups: (state.taskGroups || []).map(g => g.id === groupId ? {
                        ...g,
                        tasks: g.tasks.filter(t => t.id !== taskId),
                        lastUpdated: Date.now()
                    } : g)
                })),

                setNotificationsEnabled: (enabled) => set({ notificationsEnabled: enabled }),
                setPhilosophicalQuotesEnabled: (enabled) => {
                    set({ philosophicalQuotesEnabled: enabled });
                    const lang = get().language;
                    NotificationManager.schedulePhilosophicalQuote(enabled, lang).catch(console.error);
                },
                setFocusEffectEnabled: (enabled) => set({ focusEffectEnabled: enabled }),

                setPriorityReminderSlot: (index, time) => set((state) => {
                    const slots = [...state.priorityReminderSettings.slots];
                    slots[index] = time;
                    return { priorityReminderSettings: { ...state.priorityReminderSettings, slots } };
                }),

                togglePriorityReminders: (enabled) => set((state) => ({
                    priorityReminderSettings: { ...state.priorityReminderSettings, enabled }
                })),

                resetPriorityReminderDefaults: () => set((state) => ({
                    priorityReminderSettings: { ...state.priorityReminderSettings, slots: ['12:00', '19:00', '22:00'] }
                })),

                startTaskGroupReminder: () => {
                    if (isNative) WidgetSync.startTaskGroupReminder().catch(console.error);
                },

                stopTaskGroupReminder: () => {
                    if (isNative) WidgetSync.stopTaskGroupReminder().catch(console.error);
                },

                setGoogleUser: (user) => set(
                    user
                        ? { googleUser: user, googleSessionExpired: false }
                        : { googleUser: null, googleSessionExpired: false, lastCloudSync: undefined, lastCloudSyncAt: undefined, lastSyncedMd5: undefined, syncConflict: null }
                ),

                downloadAttachment: async (noteId: string, blockId: string) => {
                    const state = get();
                    const note = state.notes.find(n => n.id === noteId);
                    if (!note) return false;
                    const block = note.blocks.find(b => b.id === blockId);
                    if (!block || !block.driveFileId) return false;

                    const { ensureAttachment, getFailureMessage } = await import('./attachment-store');
                    const fileName = (block.type === 'file' || block.type === 'video') && block.content?.name
                        ? block.content.name
                        : (block.type === 'image' || block.type === 'drawing' ? 'image.png' : 'attachment');

                    const res = await ensureAttachment({
                        driveFileId: block.driveFileId,
                        noteId,
                        blockId,
                        type: (['image', 'video', 'file', 'drawing'].includes(block.type) ? block.type : 'file') as 'image' | 'video' | 'file' | 'drawing',
                        name: fileName,
                        driveSize: block.driveSize,
                        confirmLarge: true
                    });

                    if (!res.ok) {
                        const msg = getFailureMessage(res.reason, get().language);
                        get().showToast(`${msg.title}: ${msg.subtitle}`, 'error');
                        return false;
                    }
                    return true;
                },

                dismissSyncConflict: () => {
                    syncConflictDismissedUntil = Date.now() + 60_000;
                    set({ syncConflict: null });
                },

                resolveSyncConflict: async (resolution: boolean | 'local' | 'remote' | 'combine') => {
                    const conflict = get().syncConflict;
                    if (!conflict) return;

                    const mode: 'local' | 'remote' | 'combine' =
                        resolution === true ? 'local' : resolution === false ? 'remote' : resolution;

                    const isDemoConflict = conflict.fileId === 'demo-conflict';
                    const user = get().googleUser;
                    const conflictToken = isDemoConflict
                        ? 'demo-token'
                        : user?.isDemo
                            ? 'demo-token'
                            : await resolveGoogleAccessToken();
                    if (!isDemoConflict && (!user || !conflictToken)) {
                        set({ syncConflict: null });
                        return;
                    }

                    set({ isSyncingCloud: true, syncConflict: null });

                    try {
                        const chosenData =
                            mode === 'combine'
                                ? combineBackupData(conflict.localData, conflict.remoteData)
                                : mode === 'local'
                                    ? conflict.localData
                                    : conflict.remoteData;
                        const newTimestamp =
                            mode === 'remote'
                                ? (conflict.remoteTimestamp || Date.now())
                                : Math.max(Date.now(), (conflict.remoteTimestamp || 0) + 1);

                        // Apply chosen data to local state
                        await saveAllNotesToDisk(chosenData.notes || []);
                        await saveAllTasksToDisk(chosenData.tasks || []);

                        originalSet({
                            notes: chosenData.notes || [],
                            tasks: chosenData.tasks || [],
                            goals: chosenData.goals || [],
                            appointments: chosenData.appointments || [],
                            projects: chosenData.projects || [],
                            taskGroups: chosenData.taskGroups || [],
                            completedOnceHabits: chosenData.completedOnceHabits || [],
                            transactions: chosenData.transactions || [],
                            expenseNotes: chosenData.expenseNotes || [],
                            savingsGoal: chosenData.savingsGoal ?? 400,
                            dailySnapshots: chosenData.dailySnapshots || {},
                            user: chosenData.user || get().user,
                            deletedItems: chosenData.deletedItems || {},
                            lastUpdated: newTimestamp,
                            areNotesLoaded: true,
                            areTasksLoaded: true
                        });

                        if (!isDemoConflict && (mode === 'local' || mode === 'combine')) {
                            const sanitizedUpload = sanitizeDataForDriveUpload({
                                ...chosenData,
                                notes: stripLargePayloads(chosenData.notes || []),
                                lastUpdated: newTimestamp
                            });
                            const updateRes = await patchBackupToDrive(conflictToken!, conflict.fileId, sanitizedUpload, newTimestamp);
                            if (!updateRes.ok) {
                                const errBody = await updateRes.text().catch(() => 'Unknown error');
                                throw new Error(`Conflict resolve upload failed (${updateRes.status}): ${errBody}`);
                            }
                        }

                        isCloudSyncDirty = false;
                        syncConflictDismissedUntil = Date.now() + 15_000;
                        const resolvedSyncAt = Math.max(Date.now(), newTimestamp) + 1000;
                        set({
                            isSyncingCloud: false,
                            ...syncStamp(),
                            lastCloudSyncAt: resolvedSyncAt,
                        });

                        setTimeout(() => {
                            const s = get();
                            syncWidgetData(s.goals, s.appointments, s.notes, s.tasks).catch(console.error);
                        }, 0);

                        get().showToast(
                            get().language === 'es'
                                ? 'Conflicto resuelto con éxito ✓'
                                : get().language === 'zh'
                                    ? '冲突已成功解决 ✓'
                                    : 'Conflict resolved successfully ✓',
                            'success'
                        );
                    } catch (err: any) {
                        console.error('resolveSyncConflict error', err);
                        set({ isSyncingCloud: false, syncError: err?.message || String(err) });
                    }
                },

                syncWithGoogleDrive: async (isAuthRetry: boolean = false): Promise<boolean> => {
                    // Si ya hay un ciclo ejecutándose, esperamos a que finalice en vez de fallar con "ya en curso"
                    if (isSyncing && activeSyncPromise) {
                        console.log("[Sync] Esperando a que termine el ciclo actual de sincronización...");
                        try {
                            await Promise.race([
                                activeSyncPromise,
                                new Promise<boolean>(res => setTimeout(() => res(false), 12000))
                            ]);
                        } catch (_) {}
                    }
                    return get().syncCycle(true, isAuthRetry);
                },

                restoreFromGoogleDrive: async (): Promise<boolean> => {
                    if (getPerfFlags().perfNoSync) {
                        console.log(`[PERF][sync] ${perfStamp()} phase=restoreFromGoogleDrive:blocked(perf-no-sync)`);
                        return false;
                    }
                    if (isSyncing && activeSyncPromise) {
                        console.log("[Restore] Esperando a que termine la sincronización activa antes de restaurar...");
                        try {
                            await Promise.race([
                                activeSyncPromise,
                                new Promise<boolean>(res => setTimeout(() => res(false), 12000))
                            ]);
                        } catch (_) {}
                    }

                    const user = get().googleUser;
                    if (!user) {
                        set({
                            syncError: get().language === 'es'
                                ? "No hay cuenta de Google conectada"
                                : get().language === 'zh'
                                    ? "未连接 Google 账号"
                                    : "No Google account connected"
                        });
                        return false;
                    }

                    isSyncing = true;
                    set({ isSyncingCloud: true, syncError: null });

                    try {
                        let token = await resolveGoogleAccessToken();
                        if (!token) throw new Error("auth_error: no access token");

                        console.log('[Restore] Buscando archivo de sincronización en Google Drive...');
                        const syncQuery = encodeURIComponent(`(name='mynotes_sync.json' or name='mynotes_backup.json') and trashed=false`);
                        let searchRes = await fetchWithTimeout(
                            `https://www.googleapis.com/drive/v3/files?q=${syncQuery}&fields=files(id,name,appProperties,md5Checksum,parents)`,
                            { headers: { Authorization: `Bearer ${token}` } }
                        );
                        if (searchRes.status === 401) {
                            const refreshed = await silentRefreshGoogleToken();
                            if (refreshed) {
                                token = refreshed;
                                searchRes = await fetchWithTimeout(
                                    `https://www.googleapis.com/drive/v3/files?q=${syncQuery}&fields=files(id,name,appProperties,md5Checksum,parents)`,
                                    { headers: { Authorization: `Bearer ${token}` } }
                                );
                            }
                        }
                        if (!searchRes.ok) {
                            const errBody = await searchRes.text().catch(() => "Unknown error");
                            throw new Error(`Search failed (${searchRes.status}): ${errBody}`);
                        }
                        const searchData = await searchRes.json();
                        const existingFile = searchData.files?.[0];

                        if (!existingFile) {
                            const msg = get().language === 'es' 
                                ? "No se encontró ningún archivo de respaldo en Google Drive" 
                                : get().language === 'zh'
                                    ? "在 Google 云端硬盘中未找到备份文件"
                                    : "No backup file found in Google Drive";
                            set({ isSyncingCloud: false, syncError: msg });
                            return false;
                        }

                        console.log(`[Restore] Descargando respaldo ${existingFile.id} desde Google Drive...`);
                        const downloadRes = await fetchWithTimeout(
                            `https://www.googleapis.com/drive/v3/files/${existingFile.id}?alt=media`,
                            { headers: { Authorization: `Bearer ${token}` } }
                        );
                        if (!downloadRes.ok) {
                            const errBody = await downloadRes.text().catch(() => "Unknown error");
                            throw new Error(`Download failed (${downloadRes.status}): ${errBody}`);
                        }

                        const driveData = await downloadRes.json();
                        if (!driveData || typeof driveData !== 'object') {
                            throw new Error("El archivo de respaldo está vacío o corrupto");
                        }

                        console.log(`[Restore] Restaurando datos: notas=${(driveData.notes||[]).length}, tareas=${(driveData.tasks||[]).length}`);

                        const normalizedRestoredNotes = (driveData.notes || []).map((n: Note) => ({
                            ...n,
                            blocks: (n.blocks || []).map((b: NoteBlock) => {
                                if (!b || !b.driveFileId) return b;
                                if ((b.type === 'image' || b.type === 'drawing') && typeof b.content === 'string') {
                                    if (!b.content || b.content.startsWith('file://') || b.content.startsWith('/data/') || b.content.startsWith('indexeddb://') || b.content.startsWith('content://')) {
                                        return { ...b, content: `drive://${b.driveFileId}` };
                                    }
                                } else if ((b.type === 'video' || b.type === 'file') && b.content && typeof b.content === 'object') {
                                    const u = b.content.url || '';
                                    if (!u || u.startsWith('file://') || u.startsWith('/data/') || u.startsWith('indexeddb://') || u.startsWith('content://')) {
                                        return { ...b, content: { ...b.content, url: `drive://${b.driveFileId}` } };
                                    }
                                }
                                return b;
                            }),
                        }));

                        await saveAllNotesToDisk(normalizedRestoredNotes);
                        await saveAllTasksToDisk(driveData.tasks || []);

                        const restoreTimestamp = driveData.lastUpdated || Date.now();
                        const remoteMd5 = existingFile.md5Checksum;

                        originalSet({
                            notes: normalizedRestoredNotes,
                            tasks: driveData.tasks || [],
                            goals: driveData.goals || [],
                            appointments: driveData.appointments || [],
                            projects: driveData.projects || [],
                            taskGroups: driveData.taskGroups || [],
                            completedOnceHabits: driveData.completedOnceHabits || [],
                            transactions: driveData.transactions || [],
                            expenseNotes: driveData.expenseNotes || [],
                            savingsGoal: driveData.savingsGoal ?? 400,
                            dailySnapshots: driveData.dailySnapshots || {},
                            user: driveData.user ? mergeUser(get().user, driveData.user) : get().user,
                            deletedItems: driveData.deletedItems || {},
                            lastUpdated: restoreTimestamp,
                            isSyncingCloud: false,
                            ...syncStamp(),
                            areNotesLoaded: true,
                            areTasksLoaded: true,
                            ...(remoteMd5 ? { lastSyncedMd5: remoteMd5 } : {})
                        });

                        isCloudSyncDirty = false;

                        setTimeout(() => {
                            const s = get();
                            syncWidgetData(s.goals, s.appointments, s.notes, s.tasks).catch(console.error);
                            checkAndEnqueueMissingImages().catch(console.error);
                        }, 0);

                        const folders = await getOrCreateBackupFolderStructure(token).catch(() => null);
                        if (existingFile && folders) {
                            const parents = existingFile.parents || [];
                            if (!parents.includes(folders.backupFolderId)) {
                                moveDriveFile(token, existingFile.id, folders.backupFolderId, parents).catch(console.warn);
                            }
                        }

                        return true;
                    } catch (err: any) {
                        console.error("[Restore] Error al restaurar desde Google Drive:", err);
                        const msg = String(err).toLowerCase();
                        if (msg.includes("401") || msg.includes("auth_error")) {
                            if (shouldMarkGoogleSessionExpired()) {
                                set({ googleSessionExpired: true, isSyncingCloud: false, syncError: err?.message || String(err) });
                            } else {
                                set({ isSyncingCloud: false, syncError: get().language === 'es' ? "Sin conexión con Google. Inténtalo de nuevo." : "Can't reach Google. Please try again." });
                            }
                        } else {
                            set({ isSyncingCloud: false, syncError: err?.message || String(err) });
                        }
                        return false;
                    } finally {
                        isSyncing = false;
                    }
                },

                syncCycle: async (force: boolean = false, isAuthRetry: boolean = false) => {
                    if (getPerfFlags().perfNoSync) { console.log(`[PERF][sync] ${perfStamp()} phase=syncCycle:blocked(perf-no-sync)`); return false; }
                    const tSyncCycleStart = typeof performance !== 'undefined' ? performance.now() : Date.now();
                    console.log(`[PERF][sync] ${perfStamp()} phase=syncCycle:start force=${force} dirty=${isCloudSyncDirty}`);
                    if (isSyncing) {
                        console.log("[Sync] Ya hay una sincronización en curso, se encola (queued).");
                        syncQueued = true;
                        if (force && activeSyncPromise) {
                            console.log("[Sync] Sincronización manual: esperando a que finalice el ciclo activo...");
                            try {
                                return await Promise.race([
                                    activeSyncPromise,
                                    new Promise<boolean>(res => setTimeout(() => res(false), 12000))
                                ]);
                            } catch (_) { return false; }
                        }
                        return false;
                    }
                    
                    const state = get();
                    const now = Date.now();
                    
                    // Parse lastCloudSync
                    let lastSyncTime = 0;
                    if (state.lastCloudSyncAt) {
                        // Cooldown basado en lastCloudSyncAt (epoch ms numérico). Nunca parsear lastCloudSync:
                        // (lastCloudSync es texto localizado: Date.parse da NaN o invierte día/mes en es-*)
                        // (el campo numérico lastCloudSyncAt reemplaza al parseo anterior).
                        const parsed = state.lastCloudSyncAt as number;
                        if (!isNaN(parsed)) lastSyncTime = parsed;
                    }
                    const timeSinceLastSync = now - lastSyncTime;

                    if (!force && !isCloudSyncDirty && timeSinceLastSync < 25000 && !state.syncError) {
                        console.log("[Sync] Saltando ciclo de red: sin cambios locales y sincronizado recientemente.");
                        return true;
                    }

                    if (!force && !isIdle()) {
                        console.log("[Sync] Usuario interactuando. Posponiendo syncCycle...");
                        if (isCloudSyncDirty) {
                            if (cloudSyncDebounceTimeout) clearTimeout(cloudSyncDebounceTimeout);
                            cloudSyncDebounceTimeout = setTimeout(() => {
                                triggerBackgroundSync();
                            }, 3000);
                        }
                        return false;
                    }

                    isSyncing = true;
                    syncQueued = false;
                    let syncOutcome = false;
                    let syncResolve: (val: boolean) => void = () => {};
                    activeSyncPromise = new Promise<boolean>(r => { syncResolve = r; });
                    try {
                        if (get().isSyncingCloud) {
                            console.log("Cloud sync already in progress (zustand lock).");
                            return false;
                        }
                    const user = get().googleUser;
                    if (!user) return false;

                    set({ isSyncingCloud: true, syncError: null });

                    if (user.isDemo) {
                        await new Promise(resolve => setTimeout(resolve, 1000));
                        set({ isSyncingCloud: false, ...syncStamp() });
                        syncOutcome = true;
                        return true;
                    }

                    try {
                        const token = await resolveGoogleAccessToken();
                        if (!token) throw new Error("auth_error: no access token");
                        await uploadMissingAttachments(token, get().notes);
                        await uploadMissingGoalAndTaskImages(token);

                        const syncQuery = encodeURIComponent(`(name='mynotes_sync.json' or name='mynotes_backup.json') and trashed=false`);
                        const searchRes = await fetchWithTimeout(
                            `https://www.googleapis.com/drive/v3/files?q=${syncQuery}&fields=files(id,name,appProperties,md5Checksum,parents)`,
                            {
                                headers: { Authorization: `Bearer ${token}` }
                            }
                        );
                        if (!searchRes.ok) {
                            const errBody = await searchRes.text().catch(() => "Unknown error");
                            throw new Error(`Search failed (${searchRes.status}): ${errBody}`);
                        }
                        const searchData = await searchRes.json();
                        const existingFile = searchData.files?.[0];

                        // Estructura de carpetas organizadas en Google Drive (MyNotes Backup / Images / Videos / Audio / Documents)
                        const folders = await getOrCreateBackupFolderStructure(token).catch(err => {
                            console.warn('[DriveFolders] Error obteniendo carpetas de Drive:', err);
                            return null;
                        });

                        // Si mynotes_backup.json ya existía en la raíz (subido antes de esta actualización), moverlo dentro de MyNotes Backup
                        if (existingFile && folders) {
                            const parents = existingFile.parents || [];
                            if (!parents.includes(folders.backupFolderId)) {
                                console.log('[DriveFolders] Moviendo mynotes_backup.json existente dentro de MyNotes Backup...');
                                await moveDriveFile(token, existingFile.id, folders.backupFolderId, parents);
                            }
                        }

                        // Reorganizar en segundo plano los archivos sueltos que el usuario tenía en su raíz
                        if (folders) {
                            organizeLooseDriveFiles(token, folders).catch(err => {
                                console.warn('[DriveFolders] Reorganización en segundo plano de archivos sueltos:', err);
                            });
                        }

                        if (!existingFile) {
                            console.log("No backup file found in Drive. Uploading local state as first sync...");
                            const freshState = get();
                            const fullNotes = await readAllNotesFromDisk(freshState.notes);
                            const fullTasks = await readAllTasksFromDisk(freshState.tasks);
                            const rawData = {
                                notes: stripLargePayloads(fullNotes),
                                tasks: fullTasks,
                                goals: freshState.goals,
                                appointments: freshState.appointments,
                                projects: freshState.projects,
                                taskGroups: freshState.taskGroups,
                                completedOnceHabits: freshState.completedOnceHabits || [],
                                transactions: freshState.transactions || [],
                                expenseNotes: freshState.expenseNotes || [],
                                savingsGoal: freshState.savingsGoal || 400,
                                dailySnapshots: freshState.dailySnapshots,
                                user: freshState.user,
                                deletedItems: freshState.deletedItems || {},
                                lastUpdated: Date.now()
                            };
                            const dataToSync = sanitizeDataForDriveUpload(rawData);
                            const jsonStr = JSON.stringify(dataToSync);

                            const metadata: any = {
                                name: 'mynotes_sync.json',
                                mimeType: 'application/json',
                                appProperties: {
                                    lastUpdated: dataToSync.lastUpdated.toString()
                                }
                            };
                            if (folders?.backupFolderId) {
                                metadata.parents = [folders.backupFolderId];
                            }
                            const boundary = 'foo_bar_baz';
                            const body = [
                                `\r\n--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}`,
                                `\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n${jsonStr}`,
                                `\r\n--${boundary}--`
                            ].join('');

                            const createRes = await fetchWithTimeout(
                                'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,md5Checksum',
                                {
                                    method: 'POST',
                                    headers: {
                                        Authorization: `Bearer ${token}`,
                                        'Content-Type': `multipart/related; boundary=${boundary}`
                                    },
                                    body
                                }
                            );
                            if (!createRes.ok) {
                                const errBody = await createRes.text().catch(() => "Unknown error");
                                throw new Error(`Create failed (${createRes.status}): ${errBody}`);
                            }
                            await recordUploadedMd5(createRes);

                            set({ isSyncingCloud: false, ...syncStamp() });
                            isCloudSyncDirty = false;
                            set({ ...syncStamp() });
                            return true;
                        }

                        const freshState = get();
                        const versionAtStart = userEditVersion;
                        // Si el usuario edita mientras sincronizamos, no pisamos su edición ni retrocedemos lastUpdated:
                        // abortamos antes de aplicar el merge y dejamos la nube marcada como sucia para el siguiente ciclo.
                        const abortIfUserEdited = (): boolean => {
                            const recentNoteTyping =
                                typeof window !== 'undefined' &&
                                typeof (window as any).__mynotesLastNoteKeystrokeAt === 'number' &&
                                Date.now() - (window as any).__mynotesLastNoteKeystrokeAt < 8000;
                            if (userEditVersion === versionAtStart && !recentNoteTyping) return false;
                            console.log('[Sync] Edición del usuario durante el ciclo: se aborta la aplicación del merge y se reintenta.');
                            set({ isSyncingCloud: false });
                            markCloudSyncDirty();
                            return true;
                        };
                        const localLastUpdated = freshState.lastUpdated || 0;
                        const remoteLastUpdatedStr = existingFile.appProperties?.lastUpdated;
                        const remoteLastUpdated = remoteLastUpdatedStr ? parseInt(remoteLastUpdatedStr, 10) : 0;

                        const remoteMd5: string | undefined = existingFile.md5Checksum;

                        // EARLY EXIT: timestamps iguales Y (si Drive informa md5) contenido igual al que dejamos nosotros.
                        // Si un cliente antiguo subió solo contenido, el md5 cambia aunque appProperties no: se descarga y mergea.
                        const md5Matches = !remoteMd5 || remoteMd5 === freshState.lastSyncedMd5;
                        if (remoteLastUpdated > 0 && localLastUpdated === remoteLastUpdated && md5Matches) {
                            console.log(`[PERF][sync] ${perfStamp()} phase=syncCycle:earlyExit localTS=${localLastUpdated} remoteTS=${remoteLastUpdated}`);
                            recordSyncMetric('earlyExit', 0);
                            set({ isSyncingCloud: false, ...syncStamp() });
                            return true;
                        }

                        console.log(`[PERF][sync] ${perfStamp()} phase=syncCycle:downloadBackup:start fileId=${existingFile.id} localTS=${localLastUpdated} remoteAppPropTS=${remoteLastUpdated}`);
                        const downloadRes = await fetchWithTimeout(
                            `https://www.googleapis.com/drive/v3/files/${existingFile.id}?alt=media`,
                            {
                                headers: { Authorization: `Bearer ${token}` }
                            }
                        );
                        if (!downloadRes.ok) {
                            const errBody = await downloadRes.text().catch(() => "Unknown error");
                            throw new Error(`Download failed (${downloadRes.status}): ${errBody}`);
                        }

                        const driveData = await downloadRes.json();
                        const responseBytes = parseInt(downloadRes.headers.get('content-length') || '0', 10) || (get().developerMode ? JSON.stringify(driveData).length : 0);
                        recordSyncMetric('fullSync', responseBytes);
                        const driveLastUpdated = (driveData && driveData.lastUpdated) || 0;

                        console.log(`[PERF][sync] ${perfStamp()} phase=syncCycle:downloadBackup:end bytes=${responseBytes} localTS=${localLastUpdated} driveTS=${driveLastUpdated}`);
                        // DIAG: Log counts to identify which branch executes on mobile
                        console.log(`[Sync][DIAG] Drive counts — notes:${(driveData.notes||[]).length} tasks:${(driveData.tasks||[]).length} goals:${(driveData.goals||[]).length} appointments:${(driveData.appointments||[]).length} expenseNotes:${(driveData.expenseNotes||[]).length} transactions:${(driveData.transactions||[]).length}`);

                        // ── Fusión pura de datos y decisión de convergencia (sync-logic) ──────
                        const diskNotes = await readAllNotesFromDisk(freshState.notes);
                        const diskTasks = await readAllTasksFromDisk(freshState.tasks);

                        const localDataToMerge = {
                            notes: diskNotes,
                            tasks: diskTasks,
                            goals: freshState.goals || [],
                            appointments: freshState.appointments || [],
                            projects: freshState.projects || [],
                            taskGroups: freshState.taskGroups || [],
                            completedOnceHabits: freshState.completedOnceHabits || [],
                            transactions: freshState.transactions || [],
                            expenseNotes: freshState.expenseNotes || [],
                            savingsGoal: freshState.savingsGoal ?? 400,
                            dailySnapshots: freshState.dailySnapshots || {},
                            user: freshState.user,
                            deletedItems: freshState.deletedItems || {},
                            lastUpdated: localLastUpdated
                        };

                        const collectDriveIds = (notesArr: any[], goalsArr: any[], tasksArr: any[], out: Set<string>) => {
                            for (const n of notesArr || []) {
                                for (const b of n?.blocks || []) {
                                    if (b?.driveFileId) out.add(b.driveFileId);
                                }
                            }
                            for (const g of goalsArr || []) {
                                for (const p of g?.photos || []) {
                                    if (typeof p === 'string' && p.startsWith('drive://')) out.add(p.replace('drive://', '').trim());
                                }
                                for (const o of g?.objectives || []) {
                                    if (typeof o?.image === 'string' && o.image.startsWith('drive://')) out.add(o.image.replace('drive://', '').trim());
                                }
                            }
                            for (const t of tasksArr || []) {
                                for (const p of t?.photos || []) {
                                    if (typeof p === 'string' && p.startsWith('drive://')) out.add(p.replace('drive://', '').trim());
                                }
                            }
                        };

                        const prevDriveIds = new Set<string>();
                        collectDriveIds(diskNotes, freshState.goals || [], diskTasks, prevDriveIds);

                        const lastSyncedAtMs = freshState.lastCloudSyncAt || 0;
                        const conflictInfo = detectSyncConflicts(localDataToMerge, driveData, lastSyncedAtMs);

                        // Comparar primero las marcas REALES de modificación de contenido (ignorando una versión
                        // con timestamp de sync más reciente pero sin cambios reales, ej. abrir la PC a la 1:30 PM
                        // cuando la última edición real se hizo en el teléfono a las 12:30 PM).
                        const hasRealTimestamps = conflictInfo.latestLocalModified > 0 || conflictInfo.latestRemoteModified > 0;
                        const useLocalForConflicts = hasRealTimestamps
                            ? conflictInfo.latestLocalModified > conflictInfo.latestRemoteModified
                            : localLastUpdated > driveLastUpdated;

                        if (conflictInfo.hasConflict && Date.now() >= syncConflictDismissedUntil) {
                            console.log(`[Sync] Conflicto real detectado (${conflictInfo.conflictingCount} elementos modificados en ambos lados) -> solicitando decisión al usuario.`);
                            set({
                                isSyncingCloud: false,
                                syncConflict: {
                                    localData: localDataToMerge,
                                    remoteData: driveData,
                                    fileId: existingFile.id,
                                    localTimestamp: conflictInfo.latestLocalModified || localLastUpdated,
                                    remoteTimestamp: conflictInfo.latestRemoteModified || driveLastUpdated,
                                    conflictingTitles: conflictInfo.conflictingTitles,
                                    conflictingCount: conflictInfo.conflictingCount
                                }
                            });
                            return false;
                        }

                        const baseMerge = mergeBackupData(localDataToMerge, driveData, useLocalForConflicts);
                        const { merged, changedLocal, changedRemote } = baseMerge;

                        const currentMergedDriveIds = new Set<string>();
                        collectDriveIds(merged.notes || [], merged.goals || [], merged.tasks || [], currentMergedDriveIds);
                        const newlyAddedDriveIds = new Set<string>();
                        currentMergedDriveIds.forEach(id => {
                            if (id && !prevDriveIds.has(id)) newlyAddedDriveIds.add(id);
                        });

                        if (abortIfUserEdited()) return false;

                        // Rama A: Drive necesita actualización (local tenía cambios o merge conjunto con novedades)
                        if (changedRemote) {
                            console.log(`[Sync] Local tiene cambios más recientes o merge conjunto -> guardando en disco y subiendo a Drive.`);
                            const uploadTimestamp = Math.max(localLastUpdated, driveLastUpdated, Date.now());

                            await saveAllNotesToDisk(merged.notes);
                            await saveAllTasksToDisk(merged.tasks);
                            if (abortIfUserEdited()) return false;

                            originalSet({
                                notes: merged.notes,
                                tasks: merged.tasks,
                                goals: merged.goals,
                                appointments: merged.appointments,
                                projects: merged.projects,
                                taskGroups: merged.taskGroups,
                                completedOnceHabits: merged.completedOnceHabits,
                                transactions: merged.transactions,
                                expenseNotes: merged.expenseNotes,
                                savingsGoal: merged.savingsGoal,
                                dailySnapshots: merged.dailySnapshots,
                                user: merged.user,
                                deletedItems: merged.deletedItems,
                                lastUpdated: uploadTimestamp,
                                isSyncingCloud: false,
                                ...syncStamp(),
                                areNotesLoaded: true,
                                areTasksLoaded: true
                            });

                            setTimeout(() => {
                                syncWidgetData(merged.goals, merged.appointments, merged.notes, merged.tasks).catch(console.error);
                                if (changedLocal && newlyAddedDriveIds.size > 0) {
                                    checkAndEnqueueMissingImages(newlyAddedDriveIds).catch(console.error);
                                }
                            }, 0);

                            const sanitizedUpload = sanitizeDataForDriveUpload({
                                ...merged,
                                notes: stripLargePayloads(merged.notes),
                                lastUpdated: uploadTimestamp
                            });

                            const updateRes = await patchBackupToDrive(token, existingFile.id, sanitizedUpload, uploadTimestamp);
                            if (!updateRes.ok) {
                                const errBody = await updateRes.text().catch(() => "Unknown error");
                                throw new Error(`Update failed (${updateRes.status}): ${errBody}`);
                            }
                            isCloudSyncDirty = false;
                            set({ ...syncStamp() });
                            return true;
                        }

                        // Rama B: Drive tenía cambios más nuevos y local no tenía nada pendiente -> adopción de Drive (0 ping-pong)
                        if (changedLocal && !changedRemote) {
                            console.log(`[Sync] Remoto tiene cambios y local no tenía nada nuevo -> adoptando remoto (convergencia sin ping-pong).`);
                            const finalTs = driveLastUpdated;

                            await saveAllNotesToDisk(merged.notes);
                            await saveAllTasksToDisk(merged.tasks);
                            if (abortIfUserEdited()) return false;

                            originalSet({
                                notes: merged.notes,
                                tasks: merged.tasks,
                                goals: merged.goals,
                                appointments: merged.appointments,
                                projects: merged.projects,
                                taskGroups: merged.taskGroups,
                                completedOnceHabits: merged.completedOnceHabits,
                                transactions: merged.transactions,
                                expenseNotes: merged.expenseNotes,
                                savingsGoal: merged.savingsGoal,
                                dailySnapshots: merged.dailySnapshots,
                                user: merged.user,
                                deletedItems: merged.deletedItems,
                                lastUpdated: finalTs,
                                isSyncingCloud: false,
                                ...syncStamp(),
                                areNotesLoaded: true,
                                areTasksLoaded: true,
                                ...(remoteMd5 ? { lastSyncedMd5: remoteMd5 } : {})
                            });

                            setTimeout(() => {
                                syncWidgetData(merged.goals, merged.appointments, merged.notes, merged.tasks).catch(console.error);
                                if (newlyAddedDriveIds.size > 0) {
                                    checkAndEnqueueMissingImages(newlyAddedDriveIds).catch(console.error);
                                }
                            }, 0);

                            if (!remoteLastUpdated || remoteLastUpdated !== finalTs) {
                                try {
                                    await repairBackupMetadata(token, existingFile.id, finalTs);
                                } catch (e) {
                                    console.warn('[Sync] Fallo reparando metadatos tras adopción remota', e);
                                }
                            }
                            isCloudSyncDirty = false;
                            set({ ...syncStamp() });
                            return true;
                        }

                        // Rama C: Local y Remoto 100% idénticos comprobados campo a campo
                        console.log('[Sync] Contenido idéntico comprobado campo por campo. No se requiere acción.');
                        if (!remoteLastUpdated || remoteLastUpdated !== localLastUpdated) {
                            try {
                                await repairBackupMetadata(token, existingFile.id, localLastUpdated);
                            } catch (e) {
                                console.warn('[Sync] Fallo reparando metadatos en estado idéntico', e);
                            }
                        }
                        set({
                            isSyncingCloud: false,
                            ...syncStamp(),
                            ...(remoteMd5 ? { lastSyncedMd5: remoteMd5 } : {})
                        });
                        isCloudSyncDirty = false;
                        return true;

                    } catch (err: any) {
                        console.error("Google Drive autoSync error", err);
                        const msg = String(err).toLowerCase();
                        const isAuthError = msg.includes("401") || msg.includes("unauthenticated") || msg.includes("invalid credentials") || msg.includes("autherror") || msg.includes("auth_error");
                        if (isAuthError) {
                            if (isAuthRetry) {
                                console.warn("[Sync] Reintento de autenticación en syncCycle ya realizado; abortando sin bucle.");
                                set({ isSyncingCloud: false });
                                return false;
                            }
                            // Intentar renovar el token silenciosamente antes de mostrar error al usuario
                            const newToken = await silentRefreshGoogleToken();
                            if (newToken) {
                                set({ isSyncingCloud: false });
                                return get().syncCycle(force, true);
                            }
                            if (!shouldMarkGoogleSessionExpired()) {
                                // Web: fallo transitorio (sin red / 503). No se cierra la sesión; se reintenta luego.
                                set({
                                    isSyncingCloud: false,
                                    syncError: get().language === 'es'
                                        ? "Sin conexión con Google. Se reintentará automáticamente."
                                        : get().language === 'zh'
                                            ? "无法连接 Google，稍后将自动重试。"
                                            : "Can't reach Google. Will retry automatically."
                                });
                                return false;
                            }
                            const errMsg = get().language === 'es'
                                ? "Sesión de Google expirada. Por favor, inicia sesión nuevamente."
                                : get().language === 'zh'
                                    ? "Google 会话已过期，请重新登录。"
                                    : "Google session expired. Please sign in again.";
                            set({ googleSessionExpired: true, isSyncingCloud: false, syncError: errMsg });
                            get().showToast(
                                get().language === 'es'
                                    ? "Debe reconectar su cuenta"
                                    : get().language === 'zh'
                                        ? "请重新连接您的账号"
                                        : "Please reconnect your account",
                                "error"
                            );
                        } else {
                            set({ isSyncingCloud: false, syncError: err?.message || String(err) });
                        }
                        return false;
                    }
                    } finally {
                        const shouldDrainQueue = syncQueued;
                        syncQueued = false;
                        isSyncing = false;
                        if (syncResolve) {
                            try { syncResolve(syncOutcome); } catch (_) {}
                        }
                        activeSyncPromise = null;
                        const tSyncCycleDur = ((typeof performance !== 'undefined' ? performance.now() : Date.now()) - tSyncCycleStart).toFixed(1);
                        console.log(`[PERF][sync] ${perfStamp()} phase=syncCycle:end totalDuration=${tSyncCycleDur}ms outcome=${syncOutcome} queued=${shouldDrainQueue}`);
                        if (shouldDrainQueue && isCloudSyncDirty) {
                            setTimeout(() => {
                                const st = useStore.getState();
                                if (st.googleUser && !st.googleSessionExpired) {
                                    console.log("[Sync] Ejecutando ciclo encolado pendiente...");
                                    st.syncCycle(true).catch(console.error);
                                }
                            }, 250);
                        }
                    }
                }
            };
        },
        {
            name: 'mynotes-storage-v1',
            storage: {
                getItem: async (name: string) => {
                    const tHyd0 = performance.now();
                    const str = await capacitorStorage.getItem(name);
                    if (!str) return null;
                    try {
                        const parsed = JSON.parse(str);
                        hudRecordHydration(performance.now() - tHyd0, str.length / 1024);
                        return parsed;
                    } catch (e) {
                        console.error('Failed to parse state', e);
                        return null;
                    }
                },
                setItem: (name: string, value: any) => {
                    if (value?.state?.isHydrated === false) {
                        return;
                    }
                    const prev = pendingPersist?.name === name ? pendingPersist.value?.state : lastPersistedState[name];
                    if (prev && isShallowEqualObj(value?.state, prev)) {
                        return;
                    }
                    pendingPersist = { name, value };
                    if (persistDebounceTimer) {
                        clearTimeout(persistDebounceTimer);
                    }
                    persistDebounceTimer = setTimeout(() => {
                        persistDebounceTimer = null;
                        const item = pendingPersist;
                        pendingPersist = null;
                        if (item) {
                            const p = dispatchPersistNow(item).finally(() => {
                                if (activePersistPromise === p) activePersistPromise = null;
                            });
                            activePersistPromise = p;
                        }
                    }, 1500);
                },
                removeItem: async (name: string) => {
                    await capacitorStorage.removeItem(name);
                }
            },
            onRehydrateStorage: (state) => {
                return (rehydratedState, error) => {
                    if (error) {
                        console.error("Hydration error:", error);
                    }
                    // Limpiar isDownloading de cualquier bloque que hubiera quedado colgado
                    if (rehydratedState && Array.isArray(rehydratedState.notes)) {
                        let hadStuckDownloading = false;
                        const cleanedNotes = rehydratedState.notes.map(note => {
                            if (!note.blocks) return note;
                            let blockChanged = false;
                            const cleanedBlocks = note.blocks.map(b => {
                                if (b && b.isDownloading) {
                                    blockChanged = true;
                                    hadStuckDownloading = true;
                                    const { isDownloading, ...clean } = b;
                                    return clean;
                                }
                                return b;
                            });
                            return blockChanged ? { ...note, blocks: cleanedBlocks } : note;
                        });
                        if (hadStuckDownloading) {
                            useStore.setState({ notes: cleanedNotes });
                        }
                    }
                    if (rehydratedState && (rehydratedState as any).timer) {
                        try {
                            const { migrateLegacyTimerState } = require('./timer-engine');
                            migrateLegacyTimerState((rehydratedState as any).timer);
                        } catch (e) {
                            console.error("[Migration] Legacy timer migration failed:", e);
                        }
                    }

                    // Ensure language & currency match when hydrating (detect browser language only after mount/rehydrate to prevent SSR hydration mismatch #418)
                    if (rehydratedState) {
                        const effectiveLang = rehydratedState.language || getInitialLanguage();
                        if (!rehydratedState.language) {
                            useStore.setState({ language: effectiveLang });
                        }
                        if (typeof document !== 'undefined') {
                            document.documentElement.lang = effectiveLang;
                        }
                        if (effectiveLang === 'zh' && !rehydratedState.currencyManualOverride && (!rehydratedState.currency || rehydratedState.currency === '$')) {
                            useStore.setState({ currency: '¥' });
                        } else if (!rehydratedState.currency) {
                            useStore.setState({ currency: '$' });
                        }
                    } else {
                        const detectedLang = getInitialLanguage();
                        useStore.setState({
                            language: detectedLang,
                            currency: detectedLang === 'zh' ? '¥' : '$',
                        });
                        if (typeof document !== 'undefined') {
                            document.documentElement.lang = detectedLang;
                        }
                    }

                    // Set isHydrated to true when hydration finishes
                    useStore.setState({ isHydrated: true });
                    
                    // Run legacy base64 migration asynchronously
                    setTimeout(() => {
                        migrateLegacyBase64Attachments().catch(console.error);
                    }, 1000);
                };
            },
            partialize: (state) => {
                const serializableState: any = {};
                for (const key in state) {
                    if (typeof state[key as keyof AppState] !== 'function') {
                        serializableState[key] = state[key as keyof AppState];
                    }
                }
                const {
                    isSyncingCloud,
                    syncError,
                    tourStep,
                    isTourManuallyStarted,
                    timer,
                    toast,
                    celebration,
                    cloudRestoreProgress,
                    restoreProgress,
                    syncConflict,
                    isCloudSyncDirty,
                    downloadingBlocks,
                    activeHabitTimerModalId,
                    ...rest
                } = serializableState;
                const result = {
                    ...rest,
                    areNotesLoaded: true,
                    areTasksLoaded: true
                };
                // WEB vinculada a la sesión de servidor: el access token vive SOLO en memoria.
                // (Las sesiones GIS antiguas sin vincular conservan su token hasta que caduque.)
                if (!isNative && result.googleUser?.accessToken && isWebLinked()) {
                    const { accessToken: _omit, ...userWithoutToken } = result.googleUser;
                    result.googleUser = userWithoutToken;
                }
                return result;
            }
        }
    )
)

if (isNative) {
    App.addListener('appStateChange', async (state) => {
        if (!state.isActive) {
            console.log("[AppState] App is going to background. Starting BackgroundTask for sync...");
            const taskId = await BackgroundTask.beforeExit(async () => {
                // Flush pending task side effects and persist serialization before flushing disk writes
                await flushTaskSideEffectsNow();
                await flushPersistNow();

                // Flush local writes
                for (const name of Object.keys(pendingWrites)) {
                    if (writeDebounces[name]) {
                        clearTimeout(writeDebounces[name]);
                        delete writeDebounces[name];
                    }
                    const dataToWrite = pendingWrites[name];
                    if (dataToWrite && dataToWrite !== '{}') {
                        try {
                            const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem');
                            await Filesystem.writeFile({
                                path: `${name}.json`,
                                directory: Directory.Data,
                                data: dataToWrite,
                                encoding: Encoding.UTF8,
                            });
                            delete pendingWrites[name];
                        } catch (e) {
                            console.error(`Flush write failed for ${name}:`, e);
                        }
                    }
                }
                
                // Flush widget
                try {
                    await syncWidgetData(undefined, undefined, undefined, undefined, true);
                } catch (e) {}

                // Trigger cloud sync
                const storeState = useStore.getState();
                if (storeState.googleUser && !storeState.googleSessionExpired) {
                    console.log("[AppState] Running syncCycle in background...");
                    await storeState.syncCycle();
                }
                
                BackgroundTask.finish({ taskId });
            });
        }
    });;
}

if (typeof window !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') {
            Promise.all([flushTaskSideEffectsNow(), flushPersistNow()]).then(() => {
                if (!isNative) flushStorage();
                const st = useStore.getState();
                if (isCloudSyncDirty && st.googleUser && !st.googleSessionExpired) {
                    console.log("[Visibility] Forzando syncCycle al ocultar pestaña/app...");
                    st.syncCycle(true).catch(console.error);
                }
            });
        }
    });
    window.addEventListener('pagehide', () => {
        Promise.all([flushTaskSideEffectsNow(), flushPersistNow()]).then(() => {
            if (!isNative) flushStorage();
        });
    });
}

// ── Escrituras en lote para resultados de descargas de adjuntos ──────────────────────────
const pendingAttachmentResults = new Map<string, { noteId: string; blockId: string; uri: string }>();
let attachmentBatchTimer: ReturnType<typeof setTimeout> | null = null;
let attachmentNotesSaveTimer: ReturnType<typeof setTimeout> | null = null;

export const flushAttachmentResultsNow = () => {
    if (attachmentBatchTimer) {
        clearTimeout(attachmentBatchTimer);
        attachmentBatchTimer = null;
    }
    if (pendingAttachmentResults.size === 0) return;

    const batch = Array.from(pendingAttachmentResults.values());
    pendingAttachmentResults.clear();

    const byNote = new Map<string, Map<string, string>>();
    for (const item of batch) {
        let m = byNote.get(item.noteId);
        if (!m) {
            m = new Map();
            byNote.set(item.noteId, m);
        }
        m.set(item.blockId, item.uri);
    }

    let anyChanged = false;
    useStore.setState((state) => {
        const nextNotes = state.notes.map((n) => {
            const blockUpdates = byNote.get(n.id);
            if (!blockUpdates) return n;
            let noteChanged = false;
            const nextBlocks = (n.blocks || []).map((b) => {
                const newUri = blockUpdates.get(b.id);
                if (!newUri) return b;
                if (b.type === 'file' || b.type === 'video') {
                    const currentUrl = typeof b.content === 'object' ? b.content?.url : '';
                    if (currentUrl === newUri && !b.isDownloading) return b;
                    noteChanged = true;
                    anyChanged = true;
                    return {
                        ...b,
                        content: typeof b.content === 'object' ? { ...b.content, url: newUri } : { url: newUri },
                        isDownloading: false
                    };
                }
                if (b.content === newUri && !b.isDownloading) return b;
                noteChanged = true;
                anyChanged = true;
                return { ...b, content: newUri, isDownloading: false };
            });
            return noteChanged ? { ...n, blocks: nextBlocks } : n;
        });

        const nextDownloading = { ...(state.downloadingBlocks || {}) };
        for (const item of batch) {
            delete nextDownloading[`${item.noteId}:${item.blockId}`];
        }

        return anyChanged
            ? { notes: nextNotes, downloadingBlocks: nextDownloading }
            : { downloadingBlocks: nextDownloading };
    });

    if (anyChanged) {
        if (attachmentNotesSaveTimer) clearTimeout(attachmentNotesSaveTimer);
        attachmentNotesSaveTimer = setTimeout(() => {
            attachmentNotesSaveTimer = null;
            queueNotesSave(useStore.getState().notes);
        }, 1500);
    }
};

function queueAttachmentResult(noteId: string, blockId: string, uri: string) {
    if (!noteId || !blockId || !uri) return;
    pendingAttachmentResults.set(`${noteId}:${blockId}`, { noteId, blockId, uri });
    if (attachmentBatchTimer) clearTimeout(attachmentBatchTimer);
    attachmentBatchTimer = setTimeout(flushAttachmentResultsNow, 250);
}

export const applyAttachmentResults = (results: Array<{ noteId: string; blockId: string; uri: string }>) => {
    for (const r of results) {
        if (r.noteId && r.blockId && r.uri) {
            pendingAttachmentResults.set(`${r.noteId}:${r.blockId}`, r);
        }
    }
    flushAttachmentResultsNow();
};

export const applyDownloadedAttachmentToStore = async (
    noteId: string,
    blockId: string,
    _driveFileId: string,
    uri: string
): Promise<void> => {
    queueAttachmentResult(noteId, blockId, uri);
};

import('./attachment-store').then(({ registerAttachmentStoreBridge }) => {
    registerAttachmentStoreBridge({
        getAccessToken: () => {
            const st = useStore.getState();
            if (st.googleSessionExpired) return null;
            if (!isNative && isWebLinked()) {
                return getWebAccessToken() || st.googleUser?.accessToken || null;
            }
            return st.googleUser?.accessToken || null;
        },
        refreshAccessToken: () => silentRefreshGoogleToken(),
        markSessionExpired: () => { if (shouldMarkGoogleSessionExpired()) useStore.setState({ googleSessionExpired: true }); },
        applyBlockUri: (noteId, blockId, driveFileId, uri) => applyDownloadedAttachmentToStore(noteId, blockId, driveFileId, uri),
        getAttachmentManifest: () => getAttachmentManifest(),
        upsertManifestEntry: (entry) => upsertManifestEntry(entry)
    });
}).catch(() => {});

const BACKGROUND_DOWNLOAD_RATE_LIMIT_PER_MIN = 8;
const backgroundDownloadTimestamps: number[] = [];

export const checkAndEnqueueMissingImages = async (onlyDriveIds?: Set<string>) => {
    if (getPerfFlags().perfNoSync) { console.log(`[PERF][sync] ${perfStamp()} phase=checkAndEnqueueMissingImages:blocked(perf-no-sync)`); return; }
    console.log(`[PERF][sync] ${perfStamp()} phase=checkAndEnqueueMissingImages:start`);
    const state = useStore.getState();
    const token = state.googleUser?.accessToken;
    if (!token || state.googleSessionExpired) return;

    // Solo precargar 'image' y 'drawing'. 'video' y 'file' quedan estrictamente bajo demanda.
    const pendingItems: Array<{ noteId?: string; blockId?: string; driveFileId: string; type: 'image' | 'drawing'; driveSize?: number }> = [];

    for (const note of state.notes) {
        if (!note.blocks) continue;
        for (const block of note.blocks) {
            if ((block.type === 'image' || block.type === 'drawing') && block.driveFileId && !block.isDownloading) {
                if (onlyDriveIds && !onlyDriveIds.has(block.driveFileId)) continue;
                let needsDownload = false;
                const fileUri = typeof block.content === 'string' ? block.content : '';

                if (!fileUri || fileUri.startsWith('drive://')) {
                    needsDownload = true;
                } else if (isNative) {
                    if (fileUri.startsWith('indexeddb://')) {
                        needsDownload = true;
                    } else if (fileUri.startsWith('file://')) {
                        try {
                            const localSrc = Capacitor.convertFileSrc(fileUri);
                            const res = await fetch(localSrc, { method: 'HEAD' });
                            if (!res.ok) needsDownload = true;
                        } catch {
                            needsDownload = true;
                        }
                    }
                } else {
                    if (fileUri.startsWith('file://') || fileUri.startsWith('/data/') || fileUri.startsWith('content://')) {
                        needsDownload = true;
                    }
                }

                if (needsDownload) {
                    pendingItems.push({
                        noteId: note.id,
                        blockId: block.id,
                        driveFileId: block.driveFileId,
                        type: block.type,
                        driveSize: block.driveSize,
                    });
                }
            }
        }
    }

    // También encolar imágenes drive://<id> de Metas (goals.photos + goals.objectives[].image) y Hábitos (tasks.photos)
    const { getCachedUri } = await import('./attachment-store');
    const seenGoalTaskDriveIds = new Set<string>(pendingItems.map(i => i.driveFileId));
    const enqueueStandaloneDriveUri = async (uri: string | undefined) => {
        if (!uri || typeof uri !== 'string' || !uri.startsWith('drive://')) return;
        const driveFileId = uri.replace('drive://', '').trim();
        if (!driveFileId || seenGoalTaskDriveIds.has(driveFileId)) return;
        if (onlyDriveIds && !onlyDriveIds.has(driveFileId)) return;
        seenGoalTaskDriveIds.add(driveFileId);
        const cached = await getCachedUri(driveFileId);
        if (!cached) {
            pendingItems.push({ driveFileId, type: 'image' });
        }
    };

    for (const goal of state.goals || []) {
        for (const p of goal.photos || []) await enqueueStandaloneDriveUri(p);
        for (const o of goal.objectives || []) await enqueueStandaloneDriveUri(o.image);
    }
    for (const task of state.tasks || []) {
        for (const p of task.photos || []) await enqueueStandaloneDriveUri(p);
    }
    for (const exp of state.expenseNotes || []) {
        if (exp?.imageBlock?.driveFileId) {
            await enqueueStandaloneDriveUri(`drive://${exp.imageBlock.driveFileId}`);
        } else if (exp?.imageBlock?.localPath?.startsWith('drive://')) {
            await enqueueStandaloneDriveUri(exp.imageBlock.localPath);
        }
    }

    if (pendingItems.length === 0) return;

    // Límite por minuto para evitar ráfagas masivas en segundo plano
    const now = Date.now();
    while (backgroundDownloadTimestamps.length && now - backgroundDownloadTimestamps[0] > 60_000) {
        backgroundDownloadTimestamps.shift();
    }
    const remainingBudget = Math.max(0, BACKGROUND_DOWNLOAD_RATE_LIMIT_PER_MIN - backgroundDownloadTimestamps.length);
    const itemsToProcess = pendingItems.slice(0, remainingBudget);
    if (itemsToProcess.length === 0) return;

    const total = itemsToProcess.length;
    let done = 0;
    useStore.setState({ cloudRestoreProgress: { done: 0, total } });

    const { ensureAttachment } = await import('./attachment-store');
    const queue = [...itemsToProcess];
    const CONCURRENCY = 2;

    const worker = async () => {
        while (queue.length > 0) {
            // Pausar si el usuario está interactuando (scroll/toque)
            if (!isIdle(1200)) {
                await new Promise<void>((resolve) => whenIdle(resolve, 1500));
            }
            const item = queue.shift();
            if (!item) break;
            backgroundDownloadTimestamps.push(Date.now());
            try {
                await ensureAttachment({
                    driveFileId: item.driveFileId,
                    noteId: item.noteId,
                    blockId: item.blockId,
                    type: item.type,
                    driveSize: item.driveSize,
                });
            } catch (e) {
                console.error('[checkAndEnqueueMissingImages] Error:', e);
            } finally {
                done++;
                useStore.setState({ cloudRestoreProgress: done < total ? { done, total } : null });
            }
        }
    };

    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, itemsToProcess.length) }, worker));
    flushAttachmentResultsNow();
    useStore.setState({ cloudRestoreProgress: null });
};

/**
 * Scans the revision history of mynotes_backup.json in Google Drive looking for
 * revisions that contain base64 image data for blocks whose current content is broken
 * (empty string or a non-existent file path).
 *
 * For each recovered block it:
 *   1. Saves the base64 as a local file (native) or keeps it as base64 (web)
 *   2. Updates the block content in the current Zustand state
 *   3. Triggers an autosave
 *
 * Returns a summary of { recovered, failed, message }.
 */
export const recoverImagesFromDriveRevisions = async (): Promise<{ recovered: number; failed: number; message: string }> => {
    const state = useStore.getState();
    let token = await resolveGoogleAccessToken();

    if (!token) {
        return {
            recovered: 0,
            failed: 0,
            message: state.language === 'es'
                ? 'No hay sesión de Google activa. Por favor, inicia sesión.'
                : state.language === 'zh'
                    ? '当前没有登录 Google 账号，请先登录。'
                    : 'No Google session active. Please sign in first.'
        };
    }

    const fetchWithTokenRetry = async (url: string, options: RequestInit = {}, timeoutMs?: number) => {
        let currentToken = useStore.getState().googleUser?.accessToken;
        if (!currentToken) throw new Error("No access token");

        const makeRequest = (t: string) => fetchWithTimeout(url, {
            ...options,
            headers: {
                ...(options.headers || {}),
                Authorization: `Bearer ${t}`
            }
        }, timeoutMs);

        let res = await makeRequest(currentToken);
        if (res.status === 401) {
            console.warn('[Recovery] Got 401. Attempting silent token refresh...');
            const newToken = await silentRefreshGoogleToken();
            if (newToken) {
                res = await makeRequest(newToken);
            } else {
                if (shouldMarkGoogleSessionExpired()) useStore.setState({ googleSessionExpired: true });
                throw new Error(useStore.getState().language === 'es'
                    ? "Sesión de Google expirada. Por favor, re-conecta tu cuenta de Google."
                    : useStore.getState().language === 'zh'
                        ? "Google 会话已过期，请重新连接您的 Google 账号。"
                        : "Google session expired. Please re-connect your Google account.");
            }
        }
        return res;
    };

    // 1. Find the backup file in Drive
    console.log('[Recovery] Searching for sync file in Drive...');
    let fileId: string | null = null;
    try {
        const recoveryQuery = encodeURIComponent(`(name='mynotes_sync.json' or name='mynotes_backup.json') and trashed=false`);
        const searchRes = await fetchWithTokenRetry(
            `https://www.googleapis.com/drive/v3/files?q=${recoveryQuery}&fields=files(id,name)`
        );
        if (!searchRes.ok) throw new Error(`Drive search failed: ${searchRes.status}`);
        const searchData = await searchRes.json();
        fileId = searchData.files?.[0]?.id ?? null;
    } catch (e) {
        console.error('[Recovery] Could not find backup file:', e);
        return { recovered: 0, failed: 0, message: `Could not reach Drive: ${String(e)}` };
    }

    if (!fileId) {
        return { recovered: 0, failed: 0, message: 'No backup file found in Drive. Sync at least once first.' };
    }

    // 2. List revisions (newest first)
    console.log(`[Recovery] Listing revisions for file ${fileId}...`);
    let revisions: any[] = [];
    try {
        const revRes = await fetchWithTokenRetry(
            `https://www.googleapis.com/drive/v3/files/${fileId}/revisions?fields=revisions(id,modifiedTime)`
        );
        if (!revRes.ok) throw new Error(`Revisions fetch failed: ${revRes.status}`);
        const revData = await revRes.json();
        // Reverse so we iterate from most recent to oldest
        revisions = (revData.revisions || []).slice().reverse();
    } catch (e) {
        console.error('[Recovery] Could not list revisions:', e);
        return { recovered: 0, failed: 0, message: `Could not list Drive revisions: ${String(e)}` };
    }

    if (revisions.length === 0) {
        return { recovered: 0, failed: 0, message: 'Drive has no revision history for the backup file.' };
    }

    console.log(`[Recovery] Found ${revisions.length} revisions. Scanning for lost base64 images...`);

    // 3. Identify blocks that need recovery (empty or non-file content in image blocks)
    const brokenBlocks: Array<{ noteId: string; blockId: string }> = [];
    for (const note of state.notes) {
        if (!note.blocks) continue;
        for (const block of note.blocks) {
            if (block.type !== 'image' && block.type !== 'drawing') continue;
            const content = typeof block.content === 'string' ? block.content : '';
            // Broken = empty, or a file:// path that might no longer exist
            const isBroken = !content || (content.startsWith('file://') && !content.startsWith('data:'));
            if (isBroken) {
                brokenBlocks.push({ noteId: note.id, blockId: block.id });
            }
        }
    }

    if (brokenBlocks.length === 0) {
        return { recovered: 0, failed: 0, message: 'No broken image blocks detected. All images look healthy!' };
    }

    console.log(`[Recovery] ${brokenBlocks.length} broken block(s) to recover:`, brokenBlocks);

    let recovered = 0;
    let failed = 0;
    // Track which blocks we already recovered so we stop scanning older revisions for them
    const recoveredSet = new Set<string>();

    // 4. For each revision, download the JSON and try to fill broken blocks
    for (const revision of revisions) {
        // Stop early if everything is recovered
        const remaining = brokenBlocks.filter(b => !recoveredSet.has(`${b.noteId}/${b.blockId}`));
        if (remaining.length === 0) break;

        console.log(`[Recovery] Checking revision ${revision.id} (${revision.modifiedTime})...`);
        let revisionData: any = null;

        try {
            const dlRes = await fetchWithTokenRetry(
                `https://www.googleapis.com/drive/v3/files/${fileId}/revisions/${revision.id}?alt=media`,
                {},
                30000 // Larger timeout for potentially big files
            );
            if (!dlRes.ok) {
                console.warn(`[Recovery] Revision ${revision.id} download failed: ${dlRes.status}`);
                continue;
            }
            revisionData = await dlRes.json();
        } catch (e) {
            console.warn(`[Recovery] Revision ${revision.id} error:`, e);
            continue;
        }

        if (!revisionData?.notes || !Array.isArray(revisionData.notes)) continue;

        // 5. Look for each broken block in this revision's notes
        for (const { noteId, blockId } of remaining) {
            const key = `${noteId}/${blockId}`;
            const revNote = revisionData.notes.find((n: any) => n.id === noteId);
            if (!revNote?.blocks) continue;

            const revBlock = revNote.blocks.find((b: any) => b.id === blockId);
            if (!revBlock) continue;

            const content = typeof revBlock.content === 'string' ? revBlock.content : '';
            if (!content.startsWith('data:image')) continue; // Not base64, skip

            console.log(`[Recovery] Found base64 for block ${blockId} in note ${noteId} (revision ${revision.id}). Restoring...`);

            try {
                const { saveBase64ImageToFile } = await import('./image-utils');
                const uri = await saveBase64ImageToFile(content);
                const finalContent = uri || content; // uri on native, base64 on web

                console.log(`[Recovery] Saved as: ${finalContent.substring(0, 80)}...`);
                state.updateNoteBlockContent(noteId, blockId, finalContent);
                recoveredSet.add(key);
                recovered++;
            } catch (e) {
                console.error(`[Recovery] Failed to save block ${blockId}:`, e);
                failed++;
            }
        }
    }

    // 6. Persist recovered state
    if (recovered > 0) {
        const latestState = useStore.getState();
        await latestState.syncCycle();
    }

    const message = recovered > 0
        ? `Recovered ${recovered} image(s) from Drive history${failed > 0 ? `, ${failed} could not be restored` : ''}.`
        : `No base64 found in ${revisions.length} revision(s). Images may be permanently lost.`;

    console.log(`[Recovery] Done. ${message}`);
    return { recovered, failed, message };
};

// Also expose the recovery function through the store for component access
useStore.setState(s => ({ ...s, recoverImagesFromDriveRevisions }));

/**
 * Migrates any legacy Base64 attachments currently residing in Zustand 
 * into IndexedDB to free up memory (Web only).
 */
export const migrateLegacyBase64Attachments = async () => {
    if (isNative) return; // Native already uses file:// paths
    const state = useStore.getState();
    let hasChanges = false;
    const newNotes = [...state.notes];
    
    for (let i = 0; i < newNotes.length; i++) {
        const note = { ...newNotes[i], blocks: [...(newNotes[i].blocks || [])] };
        let noteChanged = false;
        
        for (let j = 0; j < note.blocks.length; j++) {
            const block = { ...note.blocks[j] };
            
            // 1. File / Video block format { url: 'data:...', name: '...' }
            if (block.content && typeof block.content === 'object' && block.content.url && typeof block.content.url === 'string' && block.content.url.startsWith('data:')) {
                try {
                    const ext = block.content.name ? block.content.name.split('.').pop() : 'bin';
                    const uri = await saveBlobToIndexedDB(block.content.url, ext);
                    block.content = { ...block.content, url: uri };
                    note.blocks[j] = block;
                    noteChanged = true;
                    hasChanges = true;
                } catch (e) {
                    console.error('[Migration] Failed for object block', block.id, e);
                }
            } 
            // 2. Image block format (string content)
            else if (typeof block.content === 'string' && block.content.startsWith('data:')) {
                try {
                    const uri = await saveBlobToIndexedDB(block.content, 'jpg');
                    block.content = uri;
                    note.blocks[j] = block;
                    noteChanged = true;
                    hasChanges = true;
                } catch (e) {
                    console.error('[Migration] Failed for string block', block.id, e);
                }
            }
        }
        
        if (noteChanged) {
            newNotes[i] = note;
        }
    }
    
    if (hasChanges) {
        console.log('[Migration] Migrated legacy Base64 attachments to IndexedDB.');
        useStore.setState({ notes: newNotes });
        await saveAllNotesToDisk(newNotes);
    }
};

export const AUTO_BACKUP_2DAYS_FILENAME = 'MyNotesBackup2days.json';
export const AUTO_BACKUP_2DAYS_KEY = 'MyNotesBackup2days';
export const AUTO_BACKUP_2DAYS_TS_KEY = 'mynotes_last_auto_backup_2days_ts';
export const AUTO_BACKUP_INTERVAL_MS = 2 * 24 * 60 * 60 * 1000; // 2 days in ms

let isRunningAutoBackup = false;

/**
 * Automatically creates/replaces the single local backup file `MyNotesBackup2days.json`
 * every 2 days (48 hours). Never creates more than one file, and only runs automatically.
 */
export const checkAndRunAutoBackup2Days = async (): Promise<boolean> => {
    if (typeof window === 'undefined' || isRunningAutoBackup) return false;
    const state = useStore.getState();
    if (!state.isHydrated) return false;

    // Do not overwrite an existing backup with an empty state
    const hasUserData =
        (state.notes && state.notes.length > 0) ||
        (state.tasks && state.tasks.length > 0) ||
        (state.goals && state.goals.length > 0) ||
        (state.appointments && state.appointments.length > 0) ||
        (state.projects && state.projects.length > 0) ||
        (state.transactions && state.transactions.length > 0) ||
        (state.expenseNotes && state.expenseNotes.length > 0);

    if (!hasUserData) return false;

    isRunningAutoBackup = true;
    try {
        const now = Date.now();
        let lastBackupTs = Number(localStorage.getItem(AUTO_BACKUP_2DAYS_TS_KEY) || '0');

        // On native, if localStorage timestamp was cleared (e.g. reinstall), check existing file mtime first
        if (isNative && lastBackupTs === 0) {
            try {
                const stat = await Filesystem.stat({
                    path: `MyNotesData/${AUTO_BACKUP_2DAYS_FILENAME}`,
                    directory: Directory.Documents
                });
                if (stat && stat.mtime && now - stat.mtime < AUTO_BACKUP_INTERVAL_MS) {
                    localStorage.setItem(AUTO_BACKUP_2DAYS_TS_KEY, String(stat.mtime));
                    return false;
                }
            } catch {
                // File doesn't exist yet in Documents/MyNotesData
            }
        }

        if (lastBackupTs > 0 && now - lastBackupTs < AUTO_BACKUP_INTERVAL_MS) {
            return false;
        }

        const fullNotes = await readAllNotesFromDisk(state.notes);
        const fullTasks = await readAllTasksFromDisk(state.tasks);
        const dataToExport = {
            notes: fullNotes,
            tasks: fullTasks,
            goals: state.goals,
            appointments: state.appointments,
            projects: state.projects,
            taskGroups: state.taskGroups,
            dailySnapshots: state.dailySnapshots,
            completedOnceHabits: state.completedOnceHabits || [],
            transactions: state.transactions || [],
            expenseNotes: state.expenseNotes || [],
            savingsGoal: state.savingsGoal || 0,
            user: state.user,
            backupType: 'auto_2days',
            createdAt: now
        };
        const jsonStr = JSON.stringify(dataToExport, null, 2);

        if (isNative) {
            // 1. Always save/replace in internal app data directory
            try {
                await Filesystem.writeFile({
                    path: AUTO_BACKUP_2DAYS_FILENAME,
                    data: jsonStr,
                    directory: Directory.Data,
                    encoding: Encoding.UTF8
                });
            } catch (e) {
                console.warn('[AutoBackup2Days] Could not write to Directory.Data', e);
            }

            // 2. Save/replace single file in Documents/MyNotesData/MyNotesBackup2days.json
            try {
                try {
                    await Filesystem.mkdir({
                        path: 'MyNotesData',
                        directory: Directory.Documents,
                        recursive: true
                    });
                } catch {
                    // Directory already exists
                }

                // Remove any legacy root copy so there is strictly only 1 file
                try {
                    await Filesystem.deleteFile({
                        path: AUTO_BACKUP_2DAYS_FILENAME,
                        directory: Directory.Documents
                    });
                } catch {
                    // Ignore if not present
                }

                await Filesystem.writeFile({
                    path: `MyNotesData/${AUTO_BACKUP_2DAYS_FILENAME}`,
                    data: jsonStr,
                    directory: Directory.Documents,
                    encoding: Encoding.UTF8
                });
            } catch (e) {
                console.warn('[AutoBackup2Days] Could not write to Directory.Documents', e);
            }
        } else {
            // Web: store/replace single entry in IndexedDB and localStorage fallback
            const savedIdb = await indexedDBStore.set(AUTO_BACKUP_2DAYS_KEY, jsonStr);
            if (!savedIdb) {
                try {
                    localStorage.setItem(AUTO_BACKUP_2DAYS_KEY, jsonStr);
                } catch (e) {
                    console.warn('[AutoBackup2Days] Could not write to localStorage', e);
                }
            }
        }

        localStorage.setItem(AUTO_BACKUP_2DAYS_TS_KEY, String(now));
        return true;
    } catch (err) {
        console.error('[AutoBackup2Days] Error creating automatic 2-day backup:', err);
        return false;
    } finally {
        isRunningAutoBackup = false;
    }
};

/**
 * Reads the automatic 2-day local backup (`MyNotesBackup2days.json`) from disk or IndexedDB/localStorage.
 */
export const readAutoBackup2DaysFromDisk = async (): Promise<any | null> => {
    if (typeof window === 'undefined') return null;

    if (isNative) {
        // 1. Check Documents/MyNotesData/MyNotesBackup2days.json
        try {
            const res = await Filesystem.readFile({
                path: `MyNotesData/${AUTO_BACKUP_2DAYS_FILENAME}`,
                directory: Directory.Documents,
                encoding: Encoding.UTF8
            });
            if (res.data) return JSON.parse(res.data as string);
        } catch {}

        // 2. Check root Documents/MyNotesBackup2days.json
        try {
            const res = await Filesystem.readFile({
                path: AUTO_BACKUP_2DAYS_FILENAME,
                directory: Directory.Documents,
                encoding: Encoding.UTF8
            });
            if (res.data) return JSON.parse(res.data as string);
        } catch {}

        // 3. Check internal Directory.Data/MyNotesBackup2days.json
        try {
            const res = await Filesystem.readFile({
                path: AUTO_BACKUP_2DAYS_FILENAME,
                directory: Directory.Data,
                encoding: Encoding.UTF8
            });
            if (res.data) return JSON.parse(res.data as string);
        } catch {}

        return null;
    } else {
        try {
            const idbStr = await indexedDBStore.get(AUTO_BACKUP_2DAYS_KEY);
            if (idbStr) return JSON.parse(idbStr);
        } catch {}
        try {
            const lsStr = localStorage.getItem(AUTO_BACKUP_2DAYS_KEY);
            if (lsStr) return JSON.parse(lsStr);
        } catch {}
        return null;
    }
};

/**
 * Restores a parsed backup JSON object into the Zustand store and persists full notes/tasks to disk.
 */
export const applyBackupDataToStore = async (data: any): Promise<boolean> => {
    if (!data || typeof data !== 'object') return false;
    const state = useStore.getState();
    const restoredNotes = Array.isArray(data.notes) ? data.notes : state.notes;
    const restoredTasks = Array.isArray(data.tasks) ? data.tasks : state.tasks;

    await saveAllNotesToDisk(restoredNotes);
    await saveAllTasksToDisk(restoredTasks);

    useStore.setState((prev) => ({
        ...prev,
        notes: restoredNotes,
        tasks: restoredTasks,
        goals: Array.isArray(data.goals) ? data.goals : prev.goals,
        appointments: Array.isArray(data.appointments) ? data.appointments : prev.appointments,
        projects: Array.isArray(data.projects) ? data.projects : prev.projects,
        taskGroups: Array.isArray(data.taskGroups) ? data.taskGroups : prev.taskGroups,
        dailySnapshots: data.dailySnapshots || prev.dailySnapshots,
        completedOnceHabits: Array.isArray(data.completedOnceHabits) ? data.completedOnceHabits : prev.completedOnceHabits,
        transactions: Array.isArray(data.transactions) ? data.transactions : prev.transactions,
        expenseNotes: Array.isArray(data.expenseNotes) ? data.expenseNotes : prev.expenseNotes,
        savingsGoal: typeof data.savingsGoal === 'number' ? data.savingsGoal : prev.savingsGoal,
        user: data.user || prev.user,
        areNotesLoaded: true,
        areTasksLoaded: true,
        lastUpdated: Date.now()
    }));
    markCloudSyncDirty();
    return true;
};


