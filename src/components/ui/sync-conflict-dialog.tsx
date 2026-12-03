"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "framer-motion";
import { AlertCircle, Cloud, Smartphone, Check } from "lucide-react";
import { useStore } from "@/lib/store";
import { useDeferredBlur } from "@/hooks/use-deferred-blur";
import { pick } from "@/lib/i18n-inline";

export function SyncConflictDialog() {
    const language = useStore((state) => state.language);
    const syncConflict = useStore((state) => state.syncConflict);
    const resolveSyncConflict = useStore((state) => state.resolveSyncConflict);
    const [mounted, setMounted] = useState(false);
    const [isResolving, setIsResolving] = useState(false);
    const scrimBlur = useDeferredBlur(Boolean(mounted && syncConflict));

    useEffect(() => {
        setMounted(true);
    }, []);

    if (!mounted || !syncConflict) return null;

    const handleResolve = async (keepLocal: boolean) => {
        setIsResolving(true);
        await resolveSyncConflict(keepLocal);
        setIsResolving(false);
    };

    const formatDate = (timestamp: number) => {
        if (!timestamp) return pick(language, { es: "Desconocida", en: "Unknown", zh: "未知" });
        const loc = language === "es" ? "es-ES" : language === "zh" ? "zh-CN" : "en-US";
        return new Date(timestamp).toLocaleString(loc, {
            dateStyle: "medium",
            timeStyle: "short",
        });
    };

    // Calculate summaries
    const localNotesCount = (syncConflict.localData.notes || []).length;
    const localTasksCount = (syncConflict.localData.tasks || []).length;
    
    const remoteNotesCount = (syncConflict.remoteData.notes || []).length;
    const remoteTasksCount = (syncConflict.remoteData.tasks || []).length;

    return createPortal(
        <>
            <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className={`fixed inset-0 bg-black/40 z-[99998] ${scrimBlur ? "backdrop-blur-md" : ""}`}
            />
            <div className="fixed inset-0 z-[99999] flex items-center justify-center p-4 pointer-events-none">
                <motion.div
                    initial={{ opacity: 0, scale: 0.95, y: 20 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.95, y: 20 }}
                    transition={{ type: "spring", damping: 25, stiffness: 300 }}
                    className="pointer-events-auto w-full max-w-md rounded-[2rem] bg-white dark:bg-zinc-900 shadow-2xl border border-black/10 dark:border-white/10 p-6 flex flex-col overflow-hidden relative"
                >
                    <div className="absolute top-0 left-0 w-full h-1.5 bg-gradient-to-r from-amber-400 to-orange-500" />
                    
                    <div className="flex items-center gap-3 mb-2 mt-2">
                        <div className="w-10 h-10 rounded-full bg-amber-100 dark:bg-amber-500/20 flex items-center justify-center text-amber-600 dark:text-amber-400 shrink-0">
                            <AlertCircle className="w-5 h-5" />
                        </div>
                        <h2 className="text-xl font-bold text-zinc-900 dark:text-white leading-tight">
                            {pick(language, { es: "Conflicto de sincronización", en: "Sync Conflict", zh: "同步冲突" })}
                        </h2>
                    </div>

                    <p className="text-sm text-zinc-600 dark:text-zinc-400 mb-4 mt-2 leading-relaxed">
                        {pick(language, {
                            es: "Se detectaron cambios diferentes entre tu dispositivo (Offline) y Google Drive (Nube). Elige con qué versión deseas quedarte:",
                            en: "Different changes were detected between this device (Offline) and Google Drive (Cloud). Choose which version to keep:",
                            zh: "检测到此设备（离线）与 Google 云端硬盘（云端）存在不同更改。请选择要保留的版本："
                        })}
                    </p>

                    {syncConflict.conflictingTitles && syncConflict.conflictingTitles.length > 0 && (
                        <div className="mb-4 px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200/80 dark:border-amber-500/20 text-xs text-amber-800 dark:text-amber-300">
                            <span className="font-bold">
                                {pick(language, { es: "Elementos en conflicto: ", en: "Conflicting items: ", zh: "冲突项目：" })}
                            </span>
                            {syncConflict.conflictingTitles.join(", ")}
                            {(syncConflict.conflictingCount || 0) > syncConflict.conflictingTitles.length
                                ? ` (+${(syncConflict.conflictingCount || 0) - syncConflict.conflictingTitles.length})`
                                : ""}
                        </div>
                    )}

                    <div className="flex flex-col gap-3">
                        {/* Local Option */}
                        <button
                            onClick={() => handleResolve(true)}
                            disabled={isResolving}
                            className="relative w-full p-4 rounded-2xl border-2 border-zinc-200 dark:border-zinc-800 hover:border-violet-500 hover:bg-violet-50 dark:hover:bg-violet-500/10 transition-all text-left group disabled:opacity-50 disabled:pointer-events-none"
                        >
                            <div className="flex items-start gap-4">
                                <div className="mt-1 shrink-0 p-2 rounded-full bg-zinc-100 dark:bg-zinc-800 group-hover:bg-violet-100 dark:group-hover:bg-violet-500/20 text-zinc-600 dark:text-zinc-400 group-hover:text-violet-600 dark:group-hover:text-violet-400 transition-colors">
                                    <Smartphone className="w-5 h-5" />
                                </div>
                                <div className="flex-1">
                                    <div className="flex items-center justify-between gap-2">
                                        <h3 className="font-semibold text-zinc-900 dark:text-white group-hover:text-violet-700 dark:group-hover:text-violet-300 transition-colors">
                                            {pick(language, { es: "Offline / Local (Subir a la nube)", en: "Offline / Local (Upload to Cloud)", zh: "离线 / 本地（上传到云端）" })}
                                        </h3>
                                        {syncConflict.localTimestamp > syncConflict.remoteTimestamp && (
                                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300 shrink-0">
                                                {pick(language, { es: "Más reciente", en: "Newer", zh: "最新" })}
                                            </span>
                                        )}
                                    </div>
                                    <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                                        {pick(language, { es: "Modificado: ", en: "Modified: ", zh: "修改时间：" })} 
                                        <span className="font-medium text-zinc-700 dark:text-zinc-300">
                                            {formatDate(syncConflict.localTimestamp)}
                                        </span>
                                    </p>
                                    <div className="flex gap-3 mt-2 text-xs font-medium">
                                        <span className="px-2 py-1 bg-zinc-100 dark:bg-zinc-800 rounded-lg text-zinc-600 dark:text-zinc-400">
                                            {localNotesCount} {pick(language, { es: "notas", en: "notes", zh: "笔记" })}
                                        </span>
                                        <span className="px-2 py-1 bg-zinc-100 dark:bg-zinc-800 rounded-lg text-zinc-600 dark:text-zinc-400">
                                            {localTasksCount} {pick(language, { es: "tareas", en: "tasks", zh: "任务" })}
                                        </span>
                                    </div>
                                </div>
                            </div>
                        </button>

                        {/* Remote Option */}
                        <button
                            onClick={() => handleResolve(false)}
                            disabled={isResolving}
                            className="relative w-full p-4 rounded-2xl border-2 border-zinc-200 dark:border-zinc-800 hover:border-blue-500 hover:bg-blue-50 dark:hover:bg-blue-500/10 transition-all text-left group disabled:opacity-50 disabled:pointer-events-none"
                        >
                            <div className="flex items-start gap-4">
                                <div className="mt-1 shrink-0 p-2 rounded-full bg-zinc-100 dark:bg-zinc-800 group-hover:bg-blue-100 dark:group-hover:bg-blue-500/20 text-zinc-600 dark:text-zinc-400 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                                    <Cloud className="w-5 h-5" />
                                </div>
                                <div className="flex-1">
                                    <div className="flex items-center justify-between gap-2">
                                        <h3 className="font-semibold text-zinc-900 dark:text-white group-hover:text-blue-700 dark:group-hover:text-blue-300 transition-colors">
                                            {pick(language, { es: "Google Drive (Restaurar Nube)", en: "Google Drive (Restore Cloud)", zh: "Google 云端硬盘（恢复云端）" })}
                                        </h3>
                                        {syncConflict.remoteTimestamp > syncConflict.localTimestamp && (
                                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300 shrink-0">
                                                {pick(language, { es: "Más reciente", en: "Newer", zh: "最新" })}
                                            </span>
                                        )}
                                    </div>
                                    <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                                        {pick(language, { es: "Modificado: ", en: "Modified: ", zh: "修改时间：" })}
                                        <span className="font-medium text-zinc-700 dark:text-zinc-300">
                                            {formatDate(syncConflict.remoteTimestamp)}
                                        </span>
                                    </p>
                                    <div className="flex gap-3 mt-2 text-xs font-medium">
                                        <span className="px-2 py-1 bg-zinc-100 dark:bg-zinc-800 rounded-lg text-zinc-600 dark:text-zinc-400">
                                            {remoteNotesCount} {pick(language, { es: "notas", en: "notes", zh: "笔记" })}
                                        </span>
                                        <span className="px-2 py-1 bg-zinc-100 dark:bg-zinc-800 rounded-lg text-zinc-600 dark:text-zinc-400">
                                            {remoteTasksCount} {pick(language, { es: "tareas", en: "tasks", zh: "任务" })}
                                        </span>
                                    </div>
                                </div>
                            </div>
                        </button>
                    </div>

                    <div className="mt-5 text-center px-4">
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-500 uppercase tracking-wider font-bold">
                            {pick(language, {
                                es: "Advertencia: La versión no seleccionada se perderá.",
                                en: "Warning: The unselected version will be lost.",
                                zh: "警告：未选择的版本将会丢失。"
                            })}
                        </p>
                    </div>
                </motion.div>
            </div>
        </>,
        document.body
    );
}
