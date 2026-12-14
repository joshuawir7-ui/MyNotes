"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import { Cloud, Smartphone, Plus, X } from "lucide-react";
import { useStore } from "@/lib/store";
import { useDeferredBlur } from "@/hooks/use-deferred-blur";
import { pick } from "@/lib/i18n-inline";

export function SyncConflictDialog() {
    const language = useStore((state) => state.language);
    const syncConflict = useStore((state) => state.syncConflict);
    const resolveSyncConflict = useStore((state) => state.resolveSyncConflict);
    const dismissSyncConflict = useStore((state) => state.dismissSyncConflict);
    const [mounted, setMounted] = useState(false);
    const [isResolving, setIsResolving] = useState(false);
    const lastOutsideClickRef = useRef<number>(0);
    const scrimBlur = useDeferredBlur(Boolean(mounted && syncConflict));

    useEffect(() => {
        setMounted(true);
    }, []);

    if (!mounted || !syncConflict) return null;

    const handleResolve = async (mode: "local" | "remote" | "combine") => {
        if (isResolving) return;
        setIsResolving(true);
        await resolveSyncConflict(mode);
        setIsResolving(false);
    };

    const handleOutsideClick = () => {
        if (isResolving) return;
        const now = Date.now();
        if (now - lastOutsideClickRef.current <= 1000) {
            lastOutsideClickRef.current = 0;
            handleResolve("combine");
        } else {
            lastOutsideClickRef.current = now;
        }
    };

    const formatDate = (timestamp: number) => {
        if (!timestamp) return pick(language, { es: "Desconocida", en: "Unknown", zh: "未知" });
        const loc = language === "es" ? "es-ES" : language === "zh" ? "zh-CN" : "en-US";
        return new Date(timestamp).toLocaleString(loc, {
            dateStyle: "medium",
            timeStyle: "short",
        });
    };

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
                onClick={handleOutsideClick}
                className={`fixed inset-0 bg-black/40 z-[99998] ${scrimBlur ? "backdrop-blur-md" : ""}`}
            />
            <div className="fixed inset-0 z-[99999] flex items-center justify-center p-4 pointer-events-none">
                <motion.div
                    initial={{ opacity: 0, scale: 0.96, y: 16 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.96, y: 16 }}
                    transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                    className="pointer-events-auto w-full max-w-md rounded-[2rem] bg-white dark:bg-zinc-900 shadow-2xl border border-black/10 dark:border-white/10 p-6 flex flex-col overflow-hidden relative"
                >
                    {/* Botón X minimalista sin fondo para cerrar */}
                    <button
                        type="button"
                        onClick={() => {
                            if (!isResolving) dismissSyncConflict();
                        }}
                        aria-label={pick(language, { es: "Cerrar", en: "Close", zh: "关闭" })}
                        className="absolute top-5 right-5 p-1 text-zinc-900 dark:text-white hover:opacity-65 active:scale-90 transition-opacity cursor-pointer"
                    >
                        <X className="w-4 h-4 stroke-[2.75]" />
                    </button>

                    {/* Header: ? | Conflicto en la Sincronización */}
                    <div className="flex items-center justify-center gap-4 pb-3 border-b border-zinc-200 dark:border-zinc-800">
                        <span className="text-3xl font-black text-zinc-900 dark:text-white leading-none select-none">?</span>
                        <div className="w-px h-7 bg-zinc-300 dark:bg-zinc-700" />
                        <h2 className="text-base sm:text-lg font-bold text-zinc-900 dark:text-white leading-tight">
                            {pick(language, {
                                es: "Conflicto en la Sincronización",
                                en: "Sync Conflict",
                                zh: "同步冲突"
                            })}
                        </h2>
                    </div>

                    <p className="text-sm text-zinc-700 dark:text-zinc-300 mt-4 mb-3 leading-relaxed text-center">
                        {pick(language, {
                            es: "“Se detectaron cambios en uno o varios elementos tanto de forma online y local, elige qué versión conservar”",
                            en: "“Changes were detected in one or more items both online and locally, choose which version to keep”",
                            zh: "“检测到在线和本地的一个或多个项目存在更改，请选择要保留的版本”"
                        })}
                    </p>

                    {syncConflict.conflictingTitles && syncConflict.conflictingTitles.length > 0 && (
                        <p className="text-xs text-zinc-800 dark:text-zinc-200 mb-4 leading-snug">
                            <span className="font-extrabold text-red-600 dark:text-red-400">
                                {pick(language, { es: "Elementos en Conflicto: ", en: "Conflicting Items: ", zh: "冲突项目：" })}
                            </span>
                            {syncConflict.conflictingTitles.join(", ")}
                            {(syncConflict.conflictingCount || 0) > syncConflict.conflictingTitles.length
                                ? ` (+${(syncConflict.conflictingCount || 0) - syncConflict.conflictingTitles.length})`
                                : ""}
                        </p>
                    )}

                    <div className="flex flex-col gap-3">
                        {/* Local Option */}
                        <button
                            onClick={() => handleResolve("local")}
                            disabled={isResolving}
                            className="relative w-full p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 hover:border-zinc-400 dark:hover:border-zinc-600 hover:bg-zinc-50 dark:hover:bg-white/5 transition-all text-left group disabled:opacity-50 disabled:pointer-events-none cursor-pointer"
                        >
                            <div className="flex items-start gap-4">
                                <div className="mt-0.5 shrink-0 p-2.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300">
                                    <Smartphone className="w-5 h-5" />
                                </div>
                                <div className="flex-1 min-w-0">
                                    <div className="flex items-center justify-between gap-2">
                                        <h3 className="font-bold text-sm text-zinc-900 dark:text-white truncate">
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
                                        <span className="font-semibold text-zinc-700 dark:text-zinc-300">
                                            {formatDate(syncConflict.localTimestamp)}
                                        </span>
                                    </p>
                                    <div className="flex gap-2 mt-2 text-xs font-medium">
                                        <span className="px-2.5 py-0.5 bg-zinc-100 dark:bg-zinc-800 rounded-full text-zinc-600 dark:text-zinc-400">
                                            {localNotesCount} {pick(language, { es: "notas", en: "notes", zh: "笔记" })}
                                        </span>
                                        <span className="px-2.5 py-0.5 bg-zinc-100 dark:bg-zinc-800 rounded-full text-zinc-600 dark:text-zinc-400">
                                            {localTasksCount} {pick(language, { es: "tareas", en: "tasks", zh: "任务" })}
                                        </span>
                                    </div>
                                </div>
                            </div>
                        </button>

                        {/* Remote Option */}
                        <button
                            onClick={() => handleResolve("remote")}
                            disabled={isResolving}
                            className="relative w-full p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 hover:border-zinc-400 dark:hover:border-zinc-600 hover:bg-zinc-50 dark:hover:bg-white/5 transition-all text-left group disabled:opacity-50 disabled:pointer-events-none cursor-pointer"
                        >
                            <div className="flex items-start gap-4">
                                <div className="mt-0.5 shrink-0 p-2.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300">
                                    <Cloud className="w-5 h-5" />
                                </div>
                                <div className="flex-1 min-w-0">
                                    <div className="flex items-center justify-between gap-2">
                                        <h3 className="font-bold text-sm text-zinc-900 dark:text-white truncate">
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
                                        <span className="font-semibold text-zinc-700 dark:text-zinc-300">
                                            {formatDate(syncConflict.remoteTimestamp)}
                                        </span>
                                    </p>
                                    <div className="flex gap-2 mt-2 text-xs font-medium">
                                        <span className="px-2.5 py-0.5 bg-zinc-100 dark:bg-zinc-800 rounded-full text-zinc-600 dark:text-zinc-400">
                                            {remoteNotesCount} {pick(language, { es: "notas", en: "notes", zh: "笔记" })}
                                        </span>
                                        <span className="px-2.5 py-0.5 bg-zinc-100 dark:bg-zinc-800 rounded-full text-zinc-600 dark:text-zinc-400">
                                            {remoteTasksCount} {pick(language, { es: "tareas", en: "tasks", zh: "任务" })}
                                        </span>
                                    </div>
                                </div>
                            </div>
                        </button>

                        {/* Combine Option */}
                        <button
                            onClick={() => handleResolve("combine")}
                            disabled={isResolving}
                            className="relative w-full p-4 rounded-2xl border-2 border-zinc-300 dark:border-zinc-700 hover:border-zinc-900 dark:hover:border-white hover:bg-zinc-50 dark:hover:bg-white/5 transition-all text-left group disabled:opacity-50 disabled:pointer-events-none cursor-pointer"
                        >
                            <div className="flex items-center gap-4">
                                <div className="shrink-0 p-2 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-900 dark:text-white">
                                    <Plus className="w-6 h-6 stroke-[2.5]" />
                                </div>
                                <div className="flex-1 min-w-0">
                                    <h3 className="font-bold text-sm text-zinc-900 dark:text-white">
                                        {pick(language, { es: "Combinar versiones (Nube y Local)", en: "Combine versions (Cloud & Local)", zh: "合并版本（云端与本地）" })}
                                    </h3>
                                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 leading-snug">
                                        {pick(language, {
                                            es: "Conserva los cambios de ambos dispositivos en orden cronológico.",
                                            en: "Keeps changes from both devices in chronological order.",
                                            zh: "按时间顺序保留两个设备的更改。"
                                        })}
                                    </p>
                                </div>
                            </div>
                        </button>
                    </div>
                </motion.div>
            </div>
        </>,
        document.body
    );
}
