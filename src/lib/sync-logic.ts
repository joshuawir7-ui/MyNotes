/**
 * sync-logic.ts
 * Lógica pura de sincronización, fusión (3-way merge) y decisiones de red de MyNotes.
 * NO depende de React, Zustand, Capacitor ni APIs del navegador.
 * 100% testeable en Node/navegador sin mocks de red complejos.
 */

export interface SyncableItem {
    id: string;
    lastUpdated?: number;
    [key: string]: any;
}

export interface SyncBackupData {
    notes: any[];
    tasks: any[];
    goals: any[];
    appointments: any[];
    projects: any[];
    taskGroups: any[];
    completedOnceHabits: any[];
    transactions: any[];
    expenseNotes: any[];
    savingsGoal: number;
    dailySnapshots: Record<string, { total: number; completed: number }>;
    user: any;
    deletedItems: Record<string, number>;
    lastUpdated?: number;
}

export interface CollectionDiffResult<T> {
    merged: T[];
    changedLocal: boolean;
    changedRemote: boolean;
}

export interface MergeDataResult {
    merged: SyncBackupData;
    changedLocal: boolean;
    changedRemote: boolean;
}

/** Comprueba si un elemento tiene contenido sustancial para no sobreescribir datos con plantillas vacías. */
export const itemHasContent = (item: any): boolean => {
    if (!item) return false;
    // Si tiene título sustancial, tiene contenido
    if (typeof item.title === 'string' && item.title.trim().length > 0) return true;
    // Si tiene bloques con texto/datos, tiene contenido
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
    return true;
};

/** Obtiene la marca de tiempo más fiable de modificación de un ítem (lastUpdated o createdAt). */
export const getItemModifiedTime = (item: any): number => {
    if (!item) return 0;
    const lu = Number(item.lastUpdated);
    if (Number.isFinite(lu) && lu > 0) return lu;
    if (item.createdAt) {
        const parsed = typeof item.createdAt === 'number' ? item.createdAt : Date.parse(String(item.createdAt));
        if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
    return 0;
};

const resolveHabitMissedProgress = (lt: any, rt: any, baseTask: any) => {
    if (!lt || !rt) {
        return {
            missed: baseTask?.missed ?? 0,
            ...(baseTask?.missedUpdatedAt ? { missedUpdatedAt: baseTask.missedUpdatedAt } : {}),
            ...(baseTask?.lostDaysResetDate ? { lostDaysResetDate: baseTask.lostDaysResetDate } : {}),
            ...(baseTask?.lastMissedCheckDate ? { lastMissedCheckDate: baseTask.lastMissedCheckDate } : {}),
        };
    }

    const ltDates: string[] = Array.isArray(lt.completedDates) ? lt.completedDates : [];
    const rtDates: string[] = Array.isArray(rt.completedDates) ? rt.completedDates : [];
    const ltSet = new Set(ltDates);
    const rtSet = new Set(rtDates);
    const extraInRt = rtDates.filter(d => !ltSet.has(d)).length;
    const extraInLt = ltDates.filter(d => !rtSet.has(d)).length;

    const lMissedTs = typeof lt.missedUpdatedAt === 'number' ? lt.missedUpdatedAt : 0;
    const rMissedTs = typeof rt.missedUpdatedAt === 'number' ? rt.missedUpdatedAt : 0;
    const lReset = typeof lt.lostDaysResetDate === 'string' ? lt.lostDaysResetDate : '';
    const rReset = typeof rt.lostDaysResetDate === 'string' ? rt.lostDaysResetDate : '';
    const lCheck = typeof lt.lastMissedCheckDate === 'string' ? lt.lastMissedCheckDate : '';
    const rCheck = typeof rt.lastMissedCheckDate === 'string' ? rt.lastMissedCheckDate : '';

    let resolvedMissed = baseTask?.missed ?? 0;
    let resolvedReset = lReset >= rReset ? lReset : rReset;
    const resolvedCheck = lCheck >= rCheck ? lCheck : rCheck;
    const resolvedMissedTs = Math.max(lMissedTs, rMissedTs);

    if (lMissedTs !== rMissedTs) {
        // Explicit user action (recovering or resetting lost days) always wins over stale automatic checks
        const winner = lMissedTs > rMissedTs ? lt : rt;
        const extraFromLoser = winner === lt ? extraInRt : extraInLt;
        const wMissed = winner.missed ?? 0;
        resolvedMissed = wMissed > 0 ? Math.max(0, wMissed - extraFromLoser) : 0;
        resolvedReset = typeof winner.lostDaysResetDate === 'string' ? winner.lostDaysResetDate : resolvedReset;
    } else if (lReset !== rReset) {
        const winner = lReset > rReset ? lt : rt;
        resolvedMissed = winner.missed ?? 0;
    } else if (lCheck === rCheck) {
        const ltAdjusted = Math.max(0, (lt.missed ?? 0) - extraInRt);
        const rtAdjusted = Math.max(0, (rt.missed ?? 0) - extraInLt);
        resolvedMissed = Math.min(ltAdjusted, rtAdjusted);
    } else {
        const newerCheckSide = lCheck > rCheck ? lt : rt;
        const extraFromOlder = newerCheckSide === lt ? extraInRt : extraInLt;
        resolvedMissed = Math.max(0, (newerCheckSide.missed ?? 0) - extraFromOlder);
    }

    return {
        missed: resolvedMissed,
        ...(resolvedMissedTs > 0 ? { missedUpdatedAt: resolvedMissedTs } : {}),
        ...(resolvedReset ? { lostDaysResetDate: resolvedReset } : {}),
        ...(resolvedCheck ? { lastMissedCheckDate: resolvedCheck } : {}),
    };
};

/**
 * Fusiona dos listas de elementos (tasks, goals, etc.) calculando si hubo cambios
 * locales (remoto aportó algo más nuevo) o remotos (local tiene algo más nuevo que subir).
 */
export const mergeListsWithDiff = <T extends SyncableItem>(
    localList: T[] | undefined,
    remoteList: T[] | undefined,
    useLocalForConflicts: boolean = false,
    deletedItems?: Record<string, number>
): CollectionDiffResult<T> => {
    const local = localList || [];
    const remote = remoteList || [];
    const deletes = deletedItems || {};

    const localMap = new Map<string, T>();
    for (const item of local) if (item && item.id) localMap.set(item.id, item);

    const remoteMap = new Map<string, T>();
    for (const item of remote) if (item && item.id) remoteMap.set(item.id, item);

    const allIds = new Set<string>();
    localMap.forEach((_, k) => allIds.add(k));
    remoteMap.forEach((_, k) => allIds.add(k));
    const mergedMap = new Map<string, T>();

    let changedLocal = false;
    let changedRemote = false;

    allIds.forEach(id => {
        const localItem = localMap.get(id);
        const remoteItem = remoteMap.get(id);
        const delTime = deletes[id] || 0;

        const localTime = getItemModifiedTime(localItem);
        const remoteTime = getItemModifiedTime(remoteItem);

        const localTombstoned = localItem ? (delTime > 0 && localTime <= delTime) : true;
        const remoteTombstoned = remoteItem ? (delTime > 0 && remoteTime <= delTime) : true;

        // Caso 1: Borrado en ambos lados
        if (localTombstoned && remoteTombstoned) {
            if (localItem && delTime > localTime) {
                changedLocal = true; // El remoto nos informó que este ítem local ya fue borrado
            }
            return;
        }

        // Caso 2: Activo solo en local
        if (localItem && !localTombstoned && (!remoteItem || remoteTombstoned)) {
            mergedMap.set(id, localItem);
            changedRemote = true; // El remoto no lo tiene o lo tenía borrado con fecha vieja
            return;
        }

        // Caso 3: Activo solo en remoto
        if (remoteItem && !remoteTombstoned && (!localItem || localTombstoned)) {
            mergedMap.set(id, remoteItem);
            changedLocal = true; // El local no lo tiene o lo tenía borrado con fecha vieja
            return;
        }

        // Caso 4: Activo en ambos
        if (localItem && remoteItem) {
            const localHas = itemHasContent(localItem);
            const remoteHas = itemHasContent(remoteItem);

            // Protección de contenido vacío
            if (localHas && !remoteHas) {
                mergedMap.set(id, localItem);
                changedRemote = true;
                return;
            }
            if (!localHas && remoteHas) {
                mergedMap.set(id, remoteItem);
                changedLocal = true;
                return;
            }

            if (localTime > remoteTime) {
                mergedMap.set(id, localItem);
                changedRemote = true;
            } else if (remoteTime > localTime) {
                mergedMap.set(id, remoteItem);
                changedLocal = true;
            } else {
                // Tiempos iguales: si el contenido difiere, aplicar desempate y marcar la diferencia
                const contentDiffers = JSON.stringify(localItem) !== JSON.stringify(remoteItem);
                if (contentDiffers) {
                    if (useLocalForConflicts) {
                        mergedMap.set(id, localItem);
                        changedRemote = true;
                    } else {
                        mergedMap.set(id, remoteItem);
                        changedLocal = true;
                    }
                } else {
                    mergedMap.set(id, remoteItem);
                }
            }
        }
    });

    const merged: T[] = [];
    mergedMap.forEach(v => merged.push(v));
    return {
        merged,
        changedLocal,
        changedRemote
    };
};

const ATTACHMENT_BLOCK_TYPES = new Set(['image', 'video', 'file', 'drawing']);

export const isLocalAttachmentUri = (u: any): boolean => {
    if (typeof u !== 'string' || !u) return false;
    return (
        u.startsWith('file://') ||
        u.startsWith('/data/') ||
        u.startsWith('capacitor://') ||
        u.startsWith('content://') ||
        u.startsWith('indexeddb://') ||
        u.startsWith('idb://') ||
        u.startsWith('http://localhost') ||
        u.startsWith('https://localhost') ||
        u.startsWith('blob:') ||
        u.startsWith('data:')
    );
};

const normalizeInlineImagesHtmlForDrive = (html: string): string => {
    if (!html || !html.includes('<img')) return html;
    return html.replace(/<img\b[^>]*>/gi, (imgTag) => {
        const idMatch = imgTag.match(/data-drive-file-id=["']([^"']+)["']/i);
        if (!idMatch) return imgTag;
        const driveUri = `drive://${idMatch[1]}`;
        let updated = imgTag;
        if (/\bsrc=["'][^"']*["']/i.test(updated)) {
            updated = updated.replace(/\bsrc=["'][^"']*["']/i, `src="${driveUri}"`);
        } else {
            updated = updated.replace(/^<img\b/i, `<img src="${driveUri}"`);
        }
        // Strip device-specific data-local-uri when comparing/uploading to Drive
        updated = updated.replace(/\s*data-local-uri=["'][^"']*["']/gi, '');
        return updated;
    });
};

export const normalizeBlockForDrive = (b: any): any => {
    if (!b || typeof b !== 'object') return b;
    const { isDownloading, localPath, thumbnailPath, ...cleanBlock } = b;
    if (ATTACHMENT_BLOCK_TYPES.has(cleanBlock.type) && cleanBlock.driveFileId) {
        const cleanUrl = `drive://${cleanBlock.driveFileId}`;
        if (typeof cleanBlock.content === 'string' || cleanBlock.content == null) {
            return { ...cleanBlock, content: cleanUrl };
        }
        if (typeof cleanBlock.content === 'object') {
            return { ...cleanBlock, content: { ...cleanBlock.content, url: cleanUrl } };
        }
    }
    if (cleanBlock.type === 'text' && typeof cleanBlock.content === 'string' && cleanBlock.content.includes('<img')) {
        return { ...cleanBlock, content: normalizeInlineImagesHtmlForDrive(cleanBlock.content) };
    }
    return cleanBlock;
};

/**
 * Fusión de notas preservando URIs locales de imágenes descargadas
 * y normalizando cualquier ruta local ajena proveniente del remoto a drive://<id>.
 */
export const mergeNotesWithDiff = (
    localNotes: any[] | undefined,
    remoteNotes: any[] | undefined,
    useLocalForConflicts: boolean = false,
    deletedItems?: Record<string, number>
): CollectionDiffResult<any> => {
    // 1. Normalizar bloques remotos que traigan rutas locales de otro dispositivo (ej. file:///data/...)
    const sanitizedRemoteNotes = (remoteNotes || []).map(note => {
        if (!note || !Array.isArray(note.blocks)) return note;
        return {
            ...note,
            blocks: note.blocks.map((b: any) => {
                if (!b || !ATTACHMENT_BLOCK_TYPES.has(b.type) || !b.driveFileId) return b;
                const url = typeof b.content === 'string' ? b.content : b.content?.url;
                if (!url || isLocalAttachmentUri(url) || url.startsWith('drive://')) {
                    const driveUri = `drive://${b.driveFileId}`;
                    return typeof b.content === 'string' || b.content == null
                        ? { ...b, content: driveUri }
                        : { ...b, content: { ...b.content, url: driveUri } };
                }
                return b;
            })
        };
    });

    // Para comparar igualdad de contenido cuando localTime === remoteTime sin falsos conflictos por caché local vs drive://
    const normalizedLocalForDiff = (localNotes || []).map(note => {
        if (!note || !Array.isArray(note.blocks)) return note;
        return {
            ...note,
            blocks: note.blocks.map(normalizeBlockForDrive)
        };
    });
    const normalizedRemoteForDiff = sanitizedRemoteNotes.map(note => {
        if (!note || !Array.isArray(note.blocks)) return note;
        return {
            ...note,
            blocks: note.blocks.map(normalizeBlockForDrive)
        };
    });

    const listRes = mergeListsWithDiff(normalizedLocalForDiff, normalizedRemoteForDiff, useLocalForConflicts, deletedItems);
    const localMap = new Map((localNotes || []).map(n => [n.id, n]));

    const finalNotes = listRes.merged.map(note => {
        const local = localMap.get(note.id);
        const localBlocks = Array.isArray(local?.blocks) ? local.blocks : [];

        // Si el bloque ganador tiene drive:// pero en local ya teníamos una URI local válida para el mismo driveFileId,
        // preservamos la URI local de este dispositivo para no forzar una redescarga ni perder la copia local.
        if (Array.isArray(note.blocks)) {
            const preservedBlocks = note.blocks.map((b: any) => {
                if (b && ATTACHMENT_BLOCK_TYPES.has(b.type) && b.driveFileId) {
                    const localB = localBlocks.find((lb: any) => lb && lb.id === b.id && lb.driveFileId === b.driveFileId);
                    if (localB && localB.content) {
                        const localUrl = typeof localB.content === 'string' ? localB.content : localB.content?.url;
                        if (localUrl && !localUrl.startsWith('drive://')) {
                            return typeof b.content === 'string' || b.content == null
                                ? { ...b, content: localUrl }
                                : { ...b, content: { ...b.content, url: localUrl } };
                        }
                    }
                    // Si no hay copia local, garantizar que quede como drive://<driveFileId> (nunca ruta local remota)
                    const driveUri = `drive://${b.driveFileId}`;
                    return typeof b.content === 'string' || b.content == null
                        ? { ...b, content: driveUri }
                        : { ...b, content: { ...b.content, url: driveUri } };
                }
                return b;
            });
            return { ...note, blocks: preservedBlocks };
        }
        return note;
    });

    return {
        merged: finalNotes,
        changedLocal: listRes.changedLocal,
        changedRemote: listRes.changedRemote
    };
};

/**
 * Fusión de deletedItems (tombstones) con cálculo de diferencias.
 */
export const mergeDeletedItemsWithDiff = (
    localDeleted: Record<string, number> | undefined,
    remoteDeleted: Record<string, number> | undefined
): { merged: Record<string, number>; changedLocal: boolean; changedRemote: boolean } => {
    const local = localDeleted || {};
    const remote = remoteDeleted || {};
    const merged: Record<string, number> = { ...remote };

    let changedLocal = false;
    let changedRemote = false;

    for (const key of Object.keys(local)) {
        const lTime = local[key] || 0;
        const rTime = remote[key] || 0;
        if (lTime > rTime) {
            merged[key] = lTime;
            changedRemote = true;
        }
    }

    for (const key of Object.keys(remote)) {
        const lTime = local[key] || 0;
        const rTime = remote[key] || 0;
        if (rTime > lTime) {
            changedLocal = true;
        }
    }

    // Podar elementos de más de 30 días (solo si son timestamps reales > año 2001)
    const pruneLimit = Date.now() - 30 * 24 * 60 * 60 * 1000;
    for (const key of Object.keys(merged)) {
        if (merged[key] > 1000000000000 && merged[key] < pruneLimit) {
            delete merged[key];
        }
    }

    return { merged, changedLocal, changedRemote };
};

/**
 * Fusión de UserState.
 */
export const mergeUserWithDiff = (localUser: any, remoteUser: any): { merged: any; changedLocal: boolean; changedRemote: boolean } => {
    if (!remoteUser && !localUser) return { merged: {}, changedLocal: false, changedRemote: false };
    if (!remoteUser) return { merged: localUser, changedLocal: false, changedRemote: true };
    if (!localUser) return { merged: remoteUser, changedLocal: true, changedRemote: false };

    const merged: any = {
        xp: Math.max(localUser.xp || 0, remoteUser.xp || 0),
        level: Math.max(localUser.level || 1, remoteUser.level || 1),
        streak: Math.max(localUser.streak || 0, remoteUser.streak || 0),
        focusTimeMinutes: Math.max(localUser.focusTimeMinutes || 0, remoteUser.focusTimeMinutes || 0)
    };
    if (localUser.dailyGoal || remoteUser.dailyGoal) {
        merged.dailyGoal = Math.max(localUser.dailyGoal || 0, remoteUser.dailyGoal || 0);
    }

    let changedLocal = false;
    let changedRemote = false;

    for (const k of ['xp', 'level', 'streak', 'focusTimeMinutes', 'dailyGoal'] as const) {
        const lVal = localUser[k] || 0;
        const rVal = remoteUser[k] || 0;
        const mVal = merged[k] || 0;
        if (lVal < mVal) changedLocal = true;
        if (rVal < mVal) changedRemote = true;
    }

    return { merged, changedLocal, changedRemote };
};

/**
 * Fusión de DailySnapshots.
 */
export const mergeSnapshotsWithDiff = (localSnapshots: any, remoteSnapshots: any): { merged: any; changedLocal: boolean; changedRemote: boolean } => {
    const local = localSnapshots || {};
    const remote = remoteSnapshots || {};
    const merged: any = { ...remote };

    let changedLocal = false;
    let changedRemote = false;

    const allKeys = new Set([...Object.keys(local), ...Object.keys(remote)]);
    for (const key of allKeys) {
        const l = local[key];
        const r = remote[key];
        if (l && !r) {
            merged[key] = l;
            changedRemote = true;
        } else if (!l && r) {
            merged[key] = r;
            changedLocal = true;
        } else if (l && r) {
            const tot = Math.max(l.total || 0, r.total || 0);
            const comp = Math.max(l.completed || 0, r.completed || 0);
            merged[key] = { total: tot, completed: comp };
            if ((l.total || 0) < tot || (l.completed || 0) < comp) changedLocal = true;
            if ((r.total || 0) < tot || (r.completed || 0) < comp) changedRemote = true;
        }
    }

    return { merged, changedLocal, changedRemote };
};

/**
 * Fusión global de los 11 conjuntos de datos.
 * Devuelve `changedLocal` (si local debe actualizarse) y `changedRemote` (si remoto debe actualizarse).
 */
export const mergeBackupData = (
    local: SyncBackupData,
    remote: SyncBackupData,
    useLocalForConflicts: boolean = false
): MergeDataResult => {
    const delRes = mergeDeletedItemsWithDiff(local.deletedItems, remote.deletedItems);

    const notesRes = mergeNotesWithDiff(local.notes, remote.notes, useLocalForConflicts, delRes.merged);
    const tasksResRaw = mergeListsWithDiff(local.tasks, remote.tasks, useLocalForConflicts, delRes.merged);
    const goalsResRaw = mergeListsWithDiff(local.goals, remote.goals, useLocalForConflicts, delRes.merged);

    // Preserve cloud drive://<id> references over foreign/un-uploaded local URIs when merging tasks and goals
    const localTaskMap = new Map((local.tasks || []).filter(Boolean).map((t: any) => [t.id, t]));
    const remoteTaskMap = new Map((remote.tasks || []).filter(Boolean).map((t: any) => [t.id, t]));
    const tasksRes = {
        ...tasksResRaw,
        merged: tasksResRaw.merged.map((task: any) => {
            if (!task) return task;
            const lt = localTaskMap.get(task.id);
            const rt = remoteTaskMap.get(task.id);
            const missedFields = (lt && rt) ? resolveHabitMissedProgress(lt, rt, task) : {};
            if (!Array.isArray(task.photos)) {
                return (lt && rt) ? { ...task, ...missedFields } : task;
            }
            const photos = task.photos.map((p: string, idx: number) => {
                if (typeof p === 'string' && p.startsWith('drive://')) return p;
                const lp = lt?.photos?.[idx];
                const rp = rt?.photos?.[idx];
                if (typeof lp === 'string' && lp.startsWith('drive://')) return lp;
                if (typeof rp === 'string' && rp.startsWith('drive://')) return rp;
                return p;
            });
            return { ...task, ...missedFields, photos };
        })
    };

    const localGoalMap = new Map((local.goals || []).filter(Boolean).map((g: any) => [g.id, g]));
    const remoteGoalMap = new Map((remote.goals || []).filter(Boolean).map((g: any) => [g.id, g]));
    const goalsRes = {
        ...goalsResRaw,
        merged: goalsResRaw.merged.map((goal: any) => {
            if (!goal) return goal;
            const lg = localGoalMap.get(goal.id);
            const rg = remoteGoalMap.get(goal.id);
            const photos = Array.isArray(goal.photos)
                ? goal.photos.map((p: string, idx: number) => {
                    if (typeof p === 'string' && p.startsWith('drive://')) return p;
                    const lp = lg?.photos?.[idx];
                    const rp = rg?.photos?.[idx];
                    if (typeof lp === 'string' && lp.startsWith('drive://')) return lp;
                    if (typeof rp === 'string' && rp.startsWith('drive://')) return rp;
                    return p;
                })
                : goal.photos;
            const objectives = Array.isArray(goal.objectives)
                ? goal.objectives.map((obj: any) => {
                    if (!obj || !obj.image || (typeof obj.image === 'string' && obj.image.startsWith('drive://'))) return obj;
                    const lo = Array.isArray(lg?.objectives) ? lg.objectives.find((o: any) => o && o.id === obj.id) : null;
                    const ro = Array.isArray(rg?.objectives) ? rg.objectives.find((o: any) => o && o.id === obj.id) : null;
                    if (typeof lo?.image === 'string' && lo.image.startsWith('drive://')) return { ...obj, image: lo.image };
                    if (typeof ro?.image === 'string' && ro.image.startsWith('drive://')) return { ...obj, image: ro.image };
                    return obj;
                })
                : goal.objectives;
            return { ...goal, photos, objectives };
        })
    };
    const apptsRes = mergeListsWithDiff(local.appointments, remote.appointments, useLocalForConflicts, delRes.merged);
    const projsRes = mergeListsWithDiff(local.projects, remote.projects, useLocalForConflicts, delRes.merged);
    const groupsRes = mergeListsWithDiff(local.taskGroups, remote.taskGroups, useLocalForConflicts, delRes.merged);
    const habitsRes = mergeListsWithDiff(local.completedOnceHabits || [], remote.completedOnceHabits || [], useLocalForConflicts, delRes.merged);
    const txRes = mergeListsWithDiff(local.transactions || [], remote.transactions || [], useLocalForConflicts, delRes.merged);
    const expRes = mergeListsWithDiff(local.expenseNotes || [], remote.expenseNotes || [], useLocalForConflicts, delRes.merged);

    const userRes = mergeUserWithDiff(local.user, remote.user);
    const snapRes = mergeSnapshotsWithDiff(local.dailySnapshots, remote.dailySnapshots);

    let changedLocal = delRes.changedLocal || notesRes.changedLocal || tasksRes.changedLocal ||
        goalsRes.changedLocal || apptsRes.changedLocal || projsRes.changedLocal ||
        groupsRes.changedLocal || habitsRes.changedLocal || txRes.changedLocal ||
        expRes.changedLocal || userRes.changedLocal || snapRes.changedLocal;

    let changedRemote = delRes.changedRemote || notesRes.changedRemote || tasksRes.changedRemote ||
        goalsRes.changedRemote || apptsRes.changedRemote || projsRes.changedRemote ||
        groupsRes.changedRemote || habitsRes.changedRemote || txRes.changedRemote ||
        expRes.changedRemote || userRes.changedRemote || snapRes.changedRemote;

    // Savings Goal
    const localGoal = local.savingsGoal ?? 400;
    const remoteGoal = remote.savingsGoal ?? 400;
    let mergedSavingsGoal = remoteGoal;
    if (localGoal !== remoteGoal) {
        if ((local.lastUpdated || 0) > (remote.lastUpdated || 0)) {
            mergedSavingsGoal = localGoal;
            changedRemote = true;
        } else {
            mergedSavingsGoal = remoteGoal;
            changedLocal = true;
        }
    }

    return {
        merged: {
            notes: notesRes.merged,
            tasks: tasksRes.merged,
            goals: goalsRes.merged,
            appointments: apptsRes.merged,
            projects: projsRes.merged,
            taskGroups: groupsRes.merged,
            completedOnceHabits: habitsRes.merged,
            transactions: txRes.merged,
            expenseNotes: expRes.merged,
            savingsGoal: mergedSavingsGoal,
            dailySnapshots: snapRes.merged,
            user: userRes.merged,
            deletedItems: delRes.merged,
            lastUpdated: remote.lastUpdated || 0
        },
        changedLocal,
        changedRemote
    };
};

/**
 * Sanea y filtra la información antes de subir a Google Drive:
 * - NUNCA sube `isDownloading`.
 * - NUNCA sube `localPath` ni `thumbnailPath` ni URLs locales (`file://`, `capacitor://`, `content://`, `http://localhost`, `data:`).
 * - Si un bloque tiene `driveFileId`, su URL se normaliza a `drive://${driveFileId}`.
 */
export const sanitizeDataForDriveUpload = (data: SyncBackupData): any => {
    const cleanNotes = (data.notes || []).map(note => ({
        ...note,
        blocks: (note.blocks || []).map(normalizeBlockForDrive)
    }));

    const cleanExpenseNotes = (data.expenseNotes || []).map(exp => {
        if (!exp) return exp;
        if (exp.imageBlock) {
            const { localPath, thumbnailPath, ...cleanImg } = exp.imageBlock;
            return {
                ...exp,
                imageBlock: cleanImg
            };
        }
        return exp;
    });

    return {
        ...data,
        notes: cleanNotes,
        expenseNotes: cleanExpenseNotes
    };
};

/** Decisión pura de salida temprana. */
export const shouldEarlyExit = (input: {
    localLastUpdated: number;
    remoteLastUpdated: number;
    localMd5?: string;
    remoteMd5?: string;
}): boolean => {
    const { localLastUpdated, remoteLastUpdated, localMd5, remoteMd5 } = input;
    if (remoteLastUpdated <= 0) return false;
    if (localLastUpdated !== remoteLastUpdated) return false;
    if (remoteMd5 && localMd5 && remoteMd5 !== localMd5) return false;
    return true;
};

export interface SyncConflictDetection {
    hasConflict: boolean;
    conflictingTitles: string[];
    conflictingCount: number;
    latestLocalModified: number;
    latestRemoteModified: number;
}

const normalizeMediaRef = (val: any): any => {
    if (typeof val !== 'string') return val;
    if (val.startsWith('drive://') || isLocalAttachmentUri(val)) return '__media__';
    return val;
};

const stripVolatileForCompare = (item: any, kind: 'note' | 'task' | 'goal' | 'expense'): any => {
    if (!item || typeof item !== 'object') return item;
    const { lastUpdated, lastMissedCheckDate, ...rest } = item;
    if (kind === 'task') {
        // Progress fields on habits are always auto-combinable (union of dates / max streak)
        // and must NEVER trigger a blocking conflict modal.
        const {
            completed,
            completedDates,
            partialCompletedDates,
            streak,
            missed,
            missedUpdatedAt,
            lostDaysResetDate,
            missedDaysCount,
            timerProgressByDate,
            ...taskCore
        } = rest;
        if (Array.isArray(taskCore.photos)) {
            taskCore.photos = taskCore.photos.map(normalizeMediaRef);
        }
        if (Array.isArray(taskCore.subHabits)) {
            taskCore.subHabits = taskCore.subHabits.map((sh: any) =>
                sh && typeof sh === 'object' ? { id: sh.id, title: sh.title, recurrence: sh.recurrence } : sh
            );
        }
        return taskCore;
    }
    if (kind === 'note' && Array.isArray(rest.blocks)) {
        return {
            ...rest,
            blocks: rest.blocks.map((b: any) => {
                const norm = normalizeBlockForDrive(b);
                if (norm && typeof norm === 'object') {
                    const { lastUpdated: _lu, ...bRest } = norm;
                    // Also normalize volatile inline image src/local-uri attrs without driveFileId so device URLs never trigger false conflicts
                    if (bRest.type === 'text' && typeof bRest.content === 'string' && bRest.content.includes('<img')) {
                        bRest.content = bRest.content.replace(/<img\b[^>]*>/gi, (tag: string) =>
                            tag
                                .replace(/\bsrc=["'](?:blob:|capacitor:\/\/|ionic:\/\/|https?:\/\/localhost\/_capacitor_file_|file:\/\/|indexeddb:\/\/)[^"']*["']/gi, 'src="__media__"')
                                .replace(/\s*data-local-uri=["'][^"']*["']/gi, '')
                        );
                    }
                    return bRest;
                }
                return norm;
            })
        };
    }
    if (kind === 'goal' && Array.isArray(rest.photos)) {
        rest.photos = rest.photos.map(normalizeMediaRef);
    }
    if (kind === 'goal' && Array.isArray(rest.objectives)) {
        rest.objectives = rest.objectives.map((o: any) =>
            o && typeof o === 'object' && o.image ? { ...o, image: normalizeMediaRef(o.image) } : o
        );
    }
    if (kind === 'expense' && rest.imageBlock && typeof rest.imageBlock === 'object') {
        const { localPath, thumbnailPath, isDownloading, ...cleanImg } = rest.imageBlock;
        if (cleanImg.url) cleanImg.url = normalizeMediaRef(cleanImg.url);
        if (cleanImg.src) cleanImg.src = normalizeMediaRef(cleanImg.src);
        rest.imageBlock = cleanImg;
    }
    return rest;
};

/**
 * Detecta conflictos reales antes de sobrescribir datos:
 * - Si un mismo ítem difiere en contenido entre Local y Nube:
 *   1) Ambos fueron modificados independientemente tras el último sync (`localTime > lastSyncedAt && remoteTime > lastSyncedAt`), O
 *   2) Tienen la misma marca de tiempo (empate / sin timestamp), O
 *   3) Es una reconexión sin sync previo (`lastSyncedAt === 0`) donde la versión local sobrescribiría una versión diferente en la nube (`localTime >= remoteTime`).
 * Si solo la nube es más reciente (`remoteTime > localTime` y local no fue modificado tras el último sync), NO hay conflicto y se restaura la versión más reciente automáticamente.
 */
export const detectSyncConflicts = (
    local: SyncBackupData,
    remote: SyncBackupData,
    lastSyncedAt: number = 0
): SyncConflictDetection => {
    const deletes = mergeDeletedItemsWithDiff(local.deletedItems, remote.deletedItems).merged;
    const conflictingTitles: string[] = [];
    let conflictingCount = 0;
    let latestLocalModified = local.lastUpdated || 0;
    let latestRemoteModified = remote.lastUpdated || 0;

    const inspectCollection = (
        localArr: any[] | undefined,
        remoteArr: any[] | undefined,
        kind: 'note' | 'task' | 'goal' | 'expense'
    ) => {
        const localMap = new Map<string, any>();
        for (const it of localArr || []) if (it && it.id) localMap.set(it.id, it);
        const remoteMap = new Map<string, any>();
        for (const it of remoteArr || []) if (it && it.id) remoteMap.set(it.id, it);

        localMap.forEach((localItem, id) => {
            const remoteItem = remoteMap.get(id);
            if (!remoteItem) return;

            const delTime = deletes[id] || 0;
            const localTime = getItemModifiedTime(localItem);
            const remoteTime = getItemModifiedTime(remoteItem);

            if (localTime > latestLocalModified) latestLocalModified = localTime;
            if (remoteTime > latestRemoteModified) latestRemoteModified = remoteTime;

            if (delTime > 0 && (localTime <= delTime || remoteTime <= delTime)) return;
            if (!itemHasContent(localItem) || !itemHasContent(remoteItem)) return;

            const localNorm = stripVolatileForCompare(localItem, kind);
            const remoteNorm = stripVolatileForCompare(remoteItem, kind);
            if (JSON.stringify(localNorm) === JSON.stringify(remoteNorm)) return;

            const bothModifiedSinceSync = lastSyncedAt > 0 && localTime > lastSyncedAt + 5000 && remoteTime > lastSyncedAt + 5000;
            const tiedTimestamps = localTime > 0 && localTime === remoteTime;
            const reconnectTie = lastSyncedAt === 0 && localTime > 0 && remoteTime > 0 && Math.abs(localTime - remoteTime) <= 5000;

            if (bothModifiedSinceSync || tiedTimestamps || reconnectTie) {
                // If it's a note and one version is a clean superset of the other, auto-combine without modal
                if (kind === 'note') {
                    const lText = (localItem.blocks || []).map((b: any) => typeof b?.content === 'string' ? stripHtmlText(b.content) : '').join(' ').trim();
                    const rText = (remoteItem.blocks || []).map((b: any) => typeof b?.content === 'string' ? stripHtmlText(b.content) : '').join(' ').trim();
                    if (!lText || !rText || lText === rText || lText.includes(rText) || rText.includes(lText)) {
                        return;
                    }
                }
                conflictingCount += 1;
                const label = typeof localItem.title === 'string' && localItem.title.trim()
                    ? localItem.title.trim()
                    : typeof remoteItem.title === 'string' && remoteItem.title.trim()
                        ? remoteItem.title.trim()
                        : '';
                if (label && conflictingTitles.length < 5 && !conflictingTitles.includes(label)) {
                    conflictingTitles.push(label);
                }
            }
        });
    };

    inspectCollection(local.notes, remote.notes, 'note');
    inspectCollection(local.tasks, remote.tasks, 'task');
    inspectCollection(local.goals, remote.goals, 'goal');
    inspectCollection(local.expenseNotes, remote.expenseNotes, 'expense');

    return {
        hasConflict: conflictingCount > 0,
        conflictingTitles,
        conflictingCount,
        latestLocalModified,
        latestRemoteModified
    };
};

const stripHtmlText = (html: string): string =>
    html
        .replace(/&nbsp;/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

const mergeTextContent = (olderRaw: any, newerRaw: any): string => {
    const older = typeof olderRaw === 'string' ? olderRaw : '';
    const newer = typeof newerRaw === 'string' ? newerRaw : '';
    const olderPlain = stripHtmlText(older);
    const newerPlain = stripHtmlText(newer);
    if (!olderPlain) return newer;
    if (!newerPlain) return older;
    if (olderPlain === newerPlain) return newer;
    if (newerPlain.includes(olderPlain)) return newer;
    if (olderPlain.includes(newerPlain)) return older;
    // Never concatenate edited blocks together (avoids duplicating paragraphs and inline images)
    return newer;
};

const mergeTaskListContent = (olderContent: any, newerContent: any): any => {
    const olderArr = Array.isArray(olderContent)
        ? olderContent
        : Array.isArray(olderContent?.items)
            ? olderContent.items
            : [];
    const newerArr = Array.isArray(newerContent)
        ? newerContent
        : Array.isArray(newerContent?.items)
            ? newerContent.items
            : [];

    const byId = new Map<string, any>();
    const seenText = new Set<string>();
    const mergedItems: any[] = [];

    for (const item of olderArr) {
        if (!item) continue;
        const copy = { ...item };
        if (copy.id) byId.set(copy.id, copy);
        if (typeof copy.text === 'string') seenText.add(copy.text.trim().toLowerCase());
        mergedItems.push(copy);
    }

    for (const item of newerArr) {
        if (!item) continue;
        const normText = typeof item.text === 'string' ? item.text.trim().toLowerCase() : '';
        if (item.id && byId.has(item.id)) {
            const existing = byId.get(item.id);
            existing.checked = Boolean(existing.checked || item.checked);
            if (item.text && item.text.length >= (existing.text || '').length) {
                existing.text = item.text;
            }
        } else if (normText && seenText.has(normText)) {
            const existing = mergedItems.find(
                m => typeof m.text === 'string' && m.text.trim().toLowerCase() === normText
            );
            if (existing) existing.checked = Boolean(existing.checked || item.checked);
        } else {
            const copy = { ...item };
            if (copy.id) byId.set(copy.id, copy);
            if (normText) seenText.add(normText);
            mergedItems.push(copy);
        }
    }

    if (Array.isArray(newerContent) || Array.isArray(olderContent)) {
        return mergedItems;
    }
    return {
        ...(olderContent && typeof olderContent === 'object' ? olderContent : {}),
        ...(newerContent && typeof newerContent === 'object' ? newerContent : {}),
        items: mergedItems
    };
};

const combineSingleNote = (localNote: any, remoteNote: any): any => {
    const localTime = getItemModifiedTime(localNote);
    const remoteTime = getItemModifiedTime(remoteNote);
    const [olderNote, newerNote] = localTime <= remoteTime ? [localNote, remoteNote] : [remoteNote, localNote];
    const olderTime = Math.min(localTime, remoteTime);
    const newerTime = Math.max(localTime, remoteTime);

    const olderBlocks: any[] = Array.isArray(olderNote?.blocks) ? olderNote.blocks : [];
    const newerBlocks: any[] = Array.isArray(newerNote?.blocks) ? newerNote.blocks : [];

    const olderMap = new Map<string, any>();
    for (const b of olderBlocks) if (b?.id) olderMap.set(b.id, b);

    // Follow the exact block order of the newer note so moved images/blocks stay where the user put them,
    // and deleted blocks in the newer note are NOT resurrected from the older note.
    const mergedBlocks: any[] = [];
    for (const nb of newerBlocks) {
        if (!nb) continue;
        const ob = nb.id ? olderMap.get(nb.id) : null;
        if (ob && ob.type === 'task-list' && nb.type === 'task-list') {
            const obTime = Number(ob.lastUpdated) || olderTime;
            const nbTime = Number(nb.lastUpdated) || newerTime;
            const [firstB, secondB] = obTime <= nbTime ? [ob, nb] : [nb, ob];
            mergedBlocks.push({
                ...secondB,
                content: mergeTaskListContent(firstB.content, secondB.content),
                lastUpdated: Math.max(obTime, nbTime)
            });
        } else {
            mergedBlocks.push(nb);
        }
    }

    const combinedTitle = (() => {
        const ot = typeof olderNote?.title === 'string' ? olderNote.title.trim() : '';
        const nt = typeof newerNote?.title === 'string' ? newerNote.title.trim() : '';
        if (!nt) return ot;
        return newerNote.title;
    })();

    const combinedPinnedFolders = Array.from(new Set([
        ...(Array.isArray(localNote?.pinnedInFolders) ? localNote.pinnedInFolders : []),
        ...(Array.isArray(remoteNote?.pinnedInFolders) ? remoteNote.pinnedInFolders : [])
    ]));

    return {
        ...newerNote,
        title: combinedTitle,
        isPinned: Boolean(localNote?.isPinned || remoteNote?.isPinned),
        ...(combinedPinnedFolders.length > 0 ? { pinnedInFolders: combinedPinnedFolders } : {}),
        blocks: mergedBlocks,
        lastUpdated: Math.max(Date.now(), localTime, remoteTime)
    };
};

/**
 * Combina cambios de Offline/Local y Nube sin descartar el trabajo de ninguno de los dos dispositivos.
 */
export const combineBackupData = (local: SyncBackupData, remote: SyncBackupData): SyncBackupData => {
    const localTime = local.lastUpdated || 0;
    const remoteTime = remote.lastUpdated || 0;
    const baseMerged = mergeBackupData(local, remote, localTime >= remoteTime).merged;

    const localNoteMap = new Map((local.notes || []).filter(Boolean).map(n => [n.id, n]));
    const remoteNoteMap = new Map((remote.notes || []).filter(Boolean).map(n => [n.id, n]));
    const combinedNotes = (baseMerged.notes || []).map((n: any) => {
        const ln = localNoteMap.get(n.id);
        const rn = remoteNoteMap.get(n.id);
        if (ln && rn) {
            const lnNorm = stripVolatileForCompare(ln, 'note');
            const rnNorm = stripVolatileForCompare(rn, 'note');
            if (JSON.stringify(lnNorm) !== JSON.stringify(rnNorm)) {
                return combineSingleNote(ln, rn);
            }
        }
        return n;
    });

    const localTaskMap = new Map((local.tasks || []).filter(Boolean).map(t => [t.id, t]));
    const remoteTaskMap = new Map((remote.tasks || []).filter(Boolean).map(t => [t.id, t]));
    const combinedTasks = (baseMerged.tasks || []).map((t: any) => {
        const lt = localTaskMap.get(t.id);
        const rt = remoteTaskMap.get(t.id);
        if (lt && rt) {
            const dates = Array.from(
                new Set([
                    ...(Array.isArray(lt.completedDates) ? lt.completedDates : []),
                    ...(Array.isArray(rt.completedDates) ? rt.completedDates : [])
                ])
            ).sort();
            const partialDates = Array.from(
                new Set([
                    ...(Array.isArray(lt.partialCompletedDates) ? lt.partialCompletedDates : []),
                    ...(Array.isArray(rt.partialCompletedDates) ? rt.partialCompletedDates : [])
                ])
            ).sort();
            // Combine subHabits without duplicating by id
            const subMap = new Map<string, any>();
            for (const sh of Array.isArray(lt.subHabits) ? lt.subHabits : []) {
                if (sh?.id) subMap.set(sh.id, { ...sh });
            }
            for (const sh of Array.isArray(rt.subHabits) ? rt.subHabits : []) {
                if (!sh?.id) continue;
                const prev = subMap.get(sh.id);
                if (prev) {
                    const shDates = Array.from(new Set([
                        ...(Array.isArray(prev.completedDates) ? prev.completedDates : []),
                        ...(Array.isArray(sh.completedDates) ? sh.completedDates : [])
                    ])).sort();
                    subMap.set(sh.id, {
                        ...prev,
                        ...sh,
                        completed: Boolean(prev.completed || sh.completed),
                        completedDates: shDates,
                    });
                } else {
                    subMap.set(sh.id, { ...sh });
                }
            }
            const missedFields = resolveHabitMissedProgress(lt, rt, t);
            return {
                ...t,
                ...missedFields,
                completed: Boolean(lt.completed || rt.completed),
                completedDates: dates,
                ...(partialDates.length > 0 ? { partialCompletedDates: partialDates } : {}),
                ...(subMap.size > 0 ? { subHabits: Array.from(subMap.values()) } : {}),
                streak: Math.max(lt.streak || 0, rt.streak || 0),
                lastUpdated: Math.max(Date.now(), getItemModifiedTime(lt), getItemModifiedTime(rt))
            };
        }
        return t;
    });

    const localGoalMap = new Map((local.goals || []).filter(Boolean).map(g => [g.id, g]));
    const remoteGoalMap = new Map((remote.goals || []).filter(Boolean).map(g => [g.id, g]));
    const combinedGoals = (baseMerged.goals || []).map((g: any) => {
        const lg = localGoalMap.get(g.id);
        const rg = remoteGoalMap.get(g.id);
        if (lg && rg) {
            const objMap = new Map<string, any>();
            for (const o of Array.isArray(lg.objectives) ? lg.objectives : []) {
                if (o?.id) objMap.set(o.id, { ...o });
            }
            for (const o of Array.isArray(rg.objectives) ? rg.objectives : []) {
                if (!o?.id) continue;
                const prev = objMap.get(o.id);
                if (prev) {
                    objMap.set(o.id, { ...prev, ...o, completed: Boolean(prev.completed || o.completed) });
                } else {
                    objMap.set(o.id, { ...o });
                }
            }
            const photos = Array.from(
                new Set([
                    ...(Array.isArray(lg.photos) ? lg.photos : []),
                    ...(Array.isArray(rg.photos) ? rg.photos : [])
                ])
            );
            return {
                ...g,
                objectives: Array.from(objMap.values()),
                photos,
                lastUpdated: Math.max(Date.now(), getItemModifiedTime(lg), getItemModifiedTime(rg))
            };
        }
        return g;
    });

    return {
        ...baseMerged,
        notes: combinedNotes,
        tasks: combinedTasks,
        goals: combinedGoals,
        lastUpdated: Math.max(Date.now(), localTime, remoteTime)
    };
};
