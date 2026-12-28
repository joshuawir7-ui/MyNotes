"use client"

import { motion, AnimatePresence } from "framer-motion"
import { TypewriterText } from "@/components/ui/typewriter-text"
import { useStore, Note, markCloudSyncDirty } from "@/lib/store"
import { useShallow } from "zustand/react/shallow"
import React, { useState, useEffect, useMemo, useRef, memo } from "react"
import { useSearchParams } from "next/navigation"
import { Plus, StickyNote, Trash2, Calendar, ArrowUpAZ, ArrowDownAZ, Pin, Image as ImageIcon, Film, Folder, FolderPlus, X } from "lucide-react"
import { getFileIcon } from "@/lib/file-icons"
import { WelcomeNotesModal } from "@/components/ui/welcome-notes-modal"
import { isNoteEmpty } from "@/lib/note-utils"
import dynamic from "next/dynamic"

const NoteEditor = dynamic(() => import("@/components/notes/note-editor").then(m => m.NoteEditor), { ssr: false })
import { Reveal } from "@/components/ui/reveal"
import { translations } from "@/lib/translations"
import { PageDescription } from "@/components/ui/page-description"
import { ConfirmationDialog } from "@/components/ui/confirmation-dialog"
import { MobileContextMenu } from "@/components/ui/mobile-context-menu"
import { getLocalImageSrc } from "@/lib/image-utils"
import { useLocalUrl } from "@/hooks/use-local-url"
import { lt } from "@/lib/i18n-inline"

export default function NotesPage() {
    const notes = useStore(useShallow(state => state.notes))
    const addNote = useStore(state => state.addNote)
    const deleteNote = useStore(state => state.deleteNote)
    const toggleNotePin = useStore(state => state.toggleNotePin)
    const loadAllNotes = useStore(state => state.loadAllNotes)
    const unloadNotes = useStore(state => state.unloadNotes)
    const [aiCreatedNoteIds, setAiCreatedNoteIds] = useState<Set<string>>(new Set())

    useEffect(() => {
        const triggerNoteChoreo = (detail: any) => {
            const created = Array.isArray(detail?.createdNoteIds) ? detail.createdNoteIds : []
            if (created.length > 0) {
                setAiCreatedNoteIds(new Set(created))
                setTimeout(() => {
                    const targetId = created.find((id: string) => id && id !== "__pending_note__")
                    const targetEl = (targetId ? document.querySelector(`[data-note-id="${targetId}"]`) : null) as HTMLElement | null
                    if (targetEl) {
                        targetEl.scrollIntoView({ behavior: "smooth", block: "center" })
                        targetEl.animate(
                            [
                                { transform: "scale(1)", boxShadow: "0 0 0 0 rgba(79, 70, 229, 0)" },
                                { transform: "scale(1.03)", boxShadow: "0 14px 32px rgba(79, 70, 229, 0.28)", offset: 0.45 },
                                { transform: "scale(1)", boxShadow: "0 0 0 0 rgba(79, 70, 229, 0)" },
                            ],
                            { duration: 680, easing: "cubic-bezier(0.22, 1, 0.36, 1)" }
                        )
                    }
                }, 160)
                setTimeout(() => {
                    setAiCreatedNoteIds(new Set())
                }, 2800)
            }
        }
        const handler = (e: Event) => {
            triggerNoteChoreo((e as CustomEvent)?.detail || {})
        }
        window.addEventListener("mynotes:ai-choreography", handler)
        const pending = (window as any).__mynotesPendingChoreo
        if (pending && Date.now() - pending.ts < 4500 && pending.meta?.createdNoteIds?.length > 0) {
            triggerNoteChoreo(pending.meta)
        }
        return () => window.removeEventListener("mynotes:ai-choreography", handler)
    }, [])
    const language = useStore(state => state.language)
    const appColor = useStore(state => state.appColor ?? 'black')
    const showToast = useStore(state => state.showToast)
    const t = translations[language].pages.notes
    const common = translations[language].common
    const [editingNote, setEditingNote] = useState<Note | null>(null)
    const [mounted, setMounted] = useState(false)
    const [shouldCascadeNotes] = useState(() => {
        if (typeof window === "undefined") return false
        const w = window as Window & { __mynotesNotesCascadeDone?: boolean }
        if (w.__mynotesNotesCascadeDone) return false
        w.__mynotesNotesCascadeDone = true
        return true
    })
    const [isDeleting, setIsDeleting] = useState<string | null>(null)
    const [sortBy, setSortBy] = useState<'recent' | 'oldest' | 'az' | 'za'>('recent')
    const [isSortOpen, setIsSortOpen] = useState(false)
    const [activeFolder, setActiveFolder] = useState<string>('all')
    const [customFolders, setCustomFolders] = useState<string[]>(() => {
        if (typeof window === 'undefined') return []
        try {
            const raw = localStorage.getItem('mynotes:note-folders')
            const parsed = raw ? JSON.parse(raw) : []
            return Array.isArray(parsed) ? parsed.filter((f): f is string => typeof f === 'string' && f.trim().length > 0) : []
        } catch {
            return []
        }
    })
    const [showNewFolderInput, setShowNewFolderInput] = useState(false)
    const [newFolderName, setNewFolderName] = useState('')
    const [movingNote, setMovingNote] = useState<Note | null>(null)
    const searchParams = useSearchParams()

    useEffect(() => {
        try {
            localStorage.setItem('mynotes:note-folders', JSON.stringify(customFolders))
        } catch { }
    }, [customFolders])

    const allFolders = useMemo(() => {
        const set = new Set<string>(customFolders)
        for (const n of notes || []) {
            if (n?.folder && n.folder.trim()) set.add(n.folder.trim())
        }
        return Array.from(set).sort((a, b) => a.localeCompare(b))
    }, [customFolders, notes])

    const handleCreateFolder = () => {
        const trimmed = newFolderName.trim()
        if (!trimmed) return
        if (!allFolders.includes(trimmed)) {
            setCustomFolders(prev => [...prev, trimmed])
        }
        setActiveFolder(trimmed)
        setNewFolderName('')
        setShowNewFolderInput(false)
    }

    const handleDeleteFolder = (folderName: string) => {
        setCustomFolders(prev => prev.filter(f => f !== folderName))
        useStore.setState(s => ({
            notes: (s.notes || []).map(n => n?.folder === folderName ? { ...n, folder: undefined, lastUpdated: Date.now() } : n)
        }))
        markCloudSyncDirty()
        if (activeFolder === folderName) setActiveFolder('all')
    }

    const handleMoveNoteToFolder = (noteId: string, folderName?: string) => {
        useStore.setState(s => ({
            notes: (s.notes || []).map(n => n?.id === noteId ? { ...n, folder: folderName, lastUpdated: Date.now() } : n)
        }))
        markCloudSyncDirty()
        setMovingNote(null)
        showToast(
            folderName
                ? lt(language, `Movida a "${folderName}"`, `Moved to "${folderName}"`)
                : lt(language, "Sacada de la carpeta", "Removed from folder"),
            "success"
        )
    }

    const isNotePinnedInScope = React.useCallback((note: Note, scope: string) => {
        if (scope === 'all') return !!note.isPinned
        return Array.isArray(note.pinnedInFolders) && note.pinnedInFolders.includes(scope)
    }, [])

    const sortedNotes = useMemo(() => {
        if (!notes) return []
        return [...notes.filter(n => n && typeof n === 'object' && n.id && (activeFolder === 'all' || n.folder === activeFolder))].sort((a, b) => {
            const aPinned = isNotePinnedInScope(a, activeFolder);
            const bPinned = isNotePinnedInScope(b, activeFolder);
            if (aPinned !== bPinned) {
                return aPinned ? -1 : 1;
            }
            if (sortBy === 'recent') {
                const timeA = typeof a.lastUpdated === 'number' ? a.lastUpdated : (a.createdAt ? new Date(a.createdAt).getTime() : 0)
                const timeB = typeof b.lastUpdated === 'number' ? b.lastUpdated : (b.createdAt ? new Date(b.createdAt).getTime() : 0)
                return timeB - timeA
            }
            if (sortBy === 'oldest') {
                const timeA = typeof a.lastUpdated === 'number' ? a.lastUpdated : (a.createdAt ? new Date(a.createdAt).getTime() : 0)
                const timeB = typeof b.lastUpdated === 'number' ? b.lastUpdated : (b.createdAt ? new Date(b.createdAt).getTime() : 0)
                return timeA - timeB
            }
            if (sortBy === 'az') {
                const titleA = (a.title || t.untitled || "Untitled Note").trim().toLowerCase()
                const titleB = (b.title || t.untitled || "Untitled Note").trim().toLowerCase()
                return titleA.localeCompare(titleB)
            }
            if (sortBy === 'za') {
                const titleA = (a.title || t.untitled || "Untitled Note").trim().toLowerCase()
                const titleB = (b.title || t.untitled || "Untitled Note").trim().toLowerCase()
                return titleB.localeCompare(titleA)
            }
            return 0
        })
    }, [notes, sortBy, t.untitled, activeFolder, isNotePinnedInScope])


    useEffect(() => {
        loadAllNotes()
        try {
            const alreadyShown = localStorage.getItem('mynotes_widgets_promo_shown') === 'true'
            if (!alreadyShown) {
                const count = parseInt(localStorage.getItem('mynotes_notes_visits_count') || '0', 10) + 1
                localStorage.setItem('mynotes_notes_visits_count', String(count))
                if (count >= 5) {
                    localStorage.setItem('mynotes_widgets_promo_shown', 'true')
                    setTimeout(() => {
                        window.dispatchEvent(new Event('openWidgetsPromoModal'))
                    }, 350)
                }
            }
        } catch { }
        return () => {
            unloadNotes()
        }
    }, [loadAllNotes, unloadNotes])

    useEffect(() => {
        setMounted(true)
        // Check for noteId in URL to auto-open
        const noteId = searchParams.get('noteId')
        if (noteId && notes) {
            const noteToOpen = notes.find(n => n.id === noteId)
            if (noteToOpen) {
                setEditingNote(noteToOpen)
                window.history.replaceState({}, '', '/notes')
            }
        }
    }, [notes, searchParams])

    const hasCleanedUp = React.useRef(false)
    useEffect(() => {
        if (!notes || hasCleanedUp.current) return;
        hasCleanedUp.current = true;

        notes.forEach(note => {
            if (isNoteEmpty(note.title || '', note.blocks || [])) {
                deleteNote(note.id);
            }
        });
    }, [notes, deleteNote]);

    const handleCreateNote = () => {
        const newNote = {
            title: "Untitled Note",
            blocks: [], // Empty blocks
            tags: []
        }
        addNote(newNote)
        // We need to find the newly created note to edit it. 
        // Since addNote is sync but generates ID inside, we might need to rely on it being the last one or return ID.
        // For now, we'll just open the editor after a brief delay or Refactor store to return ID.
        // Optimization: Let's just grab the last one from store update or handle it better.
        // A quick hack for this demo:
        setTimeout(() => {
            // This assumes the store updates and we can get the new note. 
            // Better way: Generate ID here.
        }, 100)
    }

    // Revised Create Handler
    const handleCreateAndEdit = () => {
        const id = Math.random().toString(36).substring(7)
        const newNote = {
            id, // Override random ID generation in store if possible, or just accept store generates it. 
            // Actually store ignores ID passed in Omit<Note,'id'>, so we must rely on store.
            // Let's modify store logic slightly in mind, or just filter.
            // Correct approach with current store:
            title: "",
            blocks: [],
            tags: []
        }

        addNote(newNote)

        // Auto-open last note (Naive but works for single user local)
        // effectively we need to wait for re-render.
        // Ideally we create ID here and pass it.
    }

    // Effect to open last created note? No, that's annoying.
    // Let's simple create a "ghost" note in the editor and save it when verified? 
    // Or just iterate notes to find the one with title "Untitled Note" and recent date.

    const handleEditNote = React.useCallback((note: Note) => {
        setEditingNote(note)
    }, [])

    const handleDeleteNote = React.useCallback((id: string) => {
        setIsDeleting(id)
    }, [])

    const handleTogglePin = React.useCallback((id: string) => {
        toggleNotePin(id, activeFolder)
    }, [toggleNotePin, activeFolder])

    return (
        <div className="p-6 h-full container mx-auto max-w-5xl">
            <WelcomeNotesModal />
            <Reveal margin="0px" duration={0.4} className="relative z-30">
                <header className="flex flex-col md:flex-row md:items-center justify-between gap-2 mb-8">
                    <div>
                        <h1 className="text-3xl font-bold tracking-tight">{t.title}</h1>
                        <PageDescription size="xl" dancing="all">{t.description}</PageDescription>
                    </div>

                    {/* Premium Sorting Dropdown Menu */}
                    <div className="relative self-end md:self-auto">
                        <button
                            onClick={() => setIsSortOpen(!isSortOpen)}
                            className="p-2 text-zinc-400 dark:text-zinc-500 hover:text-zinc-600 dark:hover:text-zinc-300 transition-all duration-300 active:scale-95 cursor-pointer rounded-lg hover:bg-black/5 dark:hover:bg-white/5 flex items-center justify-center"
                            aria-label="Sort Notes"
                        >
                            <svg width="20" height="20" viewBox="0 0 20 20" fill="none" className="w-5 h-5">
                                <path d="M4 7H16" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
                                <path d="M8 13H16" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
                            </svg>
                        </button>
                        <AnimatePresence>
                            {isSortOpen && (
                                <>
                                    <div className="fixed inset-0 z-10" onClick={() => setIsSortOpen(false)} />
                                    <motion.div
                                        initial={{ opacity: 0, scale: 0.86, y: -8 }}
                                        animate={{ opacity: 1, scale: 1, y: 0 }}
                                        exit={{ opacity: 0, scale: 0.9, y: -6 }}
                                        transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                                        style={{ transformOrigin: "top right" }}
                                        className="absolute right-0 mt-2 w-48 bg-white/95 dark:bg-zinc-900/95 border border-zinc-200 dark:border-white/10 rounded-xl shadow-xl dark:shadow-2xl p-1.5 z-20 flex flex-col gap-0.5"
                                    >
                                        {[
                                            { key: 'recent' as const, label: lt(language, 'Más reciente primero', 'Most recent first'), Icon: Calendar },
                                            { key: 'oldest' as const, label: lt(language, 'Más antiguo primero', 'Oldest first'), Icon: Calendar },
                                            { key: 'az' as const, label: 'A-Z', Icon: ArrowUpAZ },
                                            { key: 'za' as const, label: 'Z-A', Icon: ArrowDownAZ },
                                        ].map((opt, idx) => {
                                            const Icon = opt.Icon
                                            return (
                                                <motion.button
                                                    key={opt.key}
                                                    initial={{ opacity: 0, y: 6 }}
                                                    animate={{ opacity: 1, y: 0 }}
                                                    transition={{ duration: 0.22, delay: idx * 0.035, ease: [0.22, 1, 0.36, 1] }}
                                                    onClick={() => { setSortBy(opt.key); setIsSortOpen(false); }}
                                                    className={`flex items-center gap-2 w-full px-3 py-2 text-left text-xs font-bold rounded-lg transition-colors cursor-pointer ${sortBy === opt.key
                                                        ? 'bg-zinc-200 text-zinc-900 dark:bg-primary dark:text-primary-foreground font-semibold'
                                                        : 'text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-white/5'
                                                        }`}
                                                >
                                                    <Icon className="w-3.5 h-3.5" />
                                                    {opt.label}
                                                </motion.button>
                                            )
                                        })}
                                    </motion.div>
                                </>
                            )}
                        </AnimatePresence>
                    </div>
                </header>
            </Reveal>

            {/* Folders bar */}
            <div className="flex items-center gap-2 overflow-x-auto -mx-10 px-10 md:-mx-6 md:px-6 py-1.5 mb-5 [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
                <button
                    type="button"
                    onClick={() => setActiveFolder('all')}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition-all cursor-pointer border shrink-0 ${
                        activeFolder === 'all'
                            ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-white dark:text-zinc-900 dark:border-white'
                            : 'bg-black/[0.03] dark:bg-white/[0.04] text-muted-foreground border-black/10 dark:border-white/10 hover:text-foreground'
                    }`}
                >
                    {lt(language, 'Todas', 'All')} ({(notes || []).length})
                </button>
                {allFolders.map((folderName) => {
                    const count = (notes || []).filter(n => n?.folder === folderName).length
                    const isActive = activeFolder === folderName
                    return (
                        <div
                            key={folderName}
                            className={`flex items-center gap-1.5 pl-3 pr-2 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition-all border shrink-0 ${
                                isActive
                                    ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-white dark:text-zinc-900 dark:border-white'
                                    : 'bg-black/[0.03] dark:bg-white/[0.04] text-muted-foreground border-black/10 dark:border-white/10 hover:text-foreground'
                            }`}
                        >
                            <button
                                type="button"
                                onClick={() => setActiveFolder(folderName)}
                                className="flex items-center gap-1.5 cursor-pointer"
                            >
                                <Folder className="w-3.5 h-3.5 shrink-0" />
                                <span>{folderName}</span>
                                <span className="opacity-65">({count})</span>
                            </button>
                            {isActive && (
                                <button
                                    type="button"
                                    onClick={() => handleDeleteFolder(folderName)}
                                    className="p-0.5 rounded-full hover:bg-red-500/25 cursor-pointer"
                                    title={lt(language, 'Eliminar carpeta (las notas se conservan)', 'Delete folder (notes are kept)')}
                                >
                                    <X className="w-3 h-3" />
                                </button>
                            )}
                        </div>
                    )
                })}
                {!showNewFolderInput ? (
                    <button
                        type="button"
                        onClick={() => setShowNewFolderInput(true)}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap border border-dashed border-black/20 dark:border-white/20 text-muted-foreground hover:text-foreground hover:border-primary/50 transition-all cursor-pointer shrink-0"
                    >
                        <FolderPlus className="w-3.5 h-3.5" />
                        <span>{lt(language, 'Carpeta', 'Folder')}</span>
                    </button>
                ) : (
                    <form
                        onSubmit={(e) => { e.preventDefault(); handleCreateFolder() }}
                        className="flex items-center gap-1.5 shrink-0"
                    >
                        <input
                            autoFocus
                            type="text"
                            value={newFolderName}
                            onChange={(e) => setNewFolderName(e.target.value)}
                            placeholder={lt(language, 'Ej: Negocios', 'Ex: Business')}
                            className="h-8 px-3 rounded-full text-xs font-medium bg-black/[0.04] dark:bg-white/[0.06] border border-zinc-900/60 dark:border-white/50 outline-none focus:border-zinc-900 dark:focus:border-white w-36"
                        />
                        <button
                            type="submit"
                            className="h-8 px-3 rounded-full text-xs font-bold bg-zinc-900 text-white dark:bg-white dark:text-zinc-900 cursor-pointer"
                        >
                            {lt(language, 'Crear', 'Add')}
                        </button>
                        <button
                            type="button"
                            onClick={() => { setShowNewFolderInput(false); setNewFolderName('') }}
                            className="p-1.5 rounded-full text-muted-foreground hover:text-foreground cursor-pointer"
                        >
                            <X className="w-3.5 h-3.5" />
                        </button>
                    </form>
                )}
            </div>

            <div className="relative z-10">
                {!mounted ? (
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-6 w-full">
                        <div className="glass-panel p-6 rounded-2xl border-dashed border-white/20 flex flex-col items-center justify-center min-h-[200px]" />
                        <NoteCardSkeleton />
                        <NoteCardSkeleton />
                    </div>
                ) : (
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-6 w-full">
                        {/* Create new note button */}
                        <div
                            onClick={() => {
                                const newNote = addNote({
                                    title: "",
                                    blocks: [{ id: Math.random().toString(36).substring(7), type: 'text', content: '' }],
                                    tags: [],
                                    ...(activeFolder !== 'all' ? { folder: activeFolder } : {})
                                })
                                setEditingNote(newNote)
                                showToast(lt(language, "Nota creada", "Note created"), "success")
                            }}
                            className="glass-panel p-6 rounded-2xl border-dashed border-white/20 hover:border-primary/50 hover:scale-[1.02] active:scale-[0.98] transition-all duration-150 flex flex-col items-center justify-center text-center cursor-pointer min-h-[200px] group relative overflow-hidden"
                        >
                            <div className="absolute inset-0 bg-primary/5 opacity-0 group-hover:opacity-100 transition-opacity" />
                            <div className={`w-12 h-12 rounded-full ${appColor === 'black' ? 'bg-transparent text-foreground' : 'bg-white/5 group-hover:bg-primary/20 group-hover:text-primary'} flex items-center justify-center mb-4 mx-auto transition-all`}>
                                <Plus className="w-6 h-6" />
                            </div>
                            <span className="font-medium">{t.create}</span>
                        </div>

                        {sortedNotes.map((note, idx) => (
                            <div
                                key={note.id}
                                className={shouldCascadeNotes && idx < 8 ? "animate-note-card-cascade" : undefined}
                                style={shouldCascadeNotes && idx < 8 ? { animationDelay: `${idx * 45}ms` } : undefined}
                            >
                                <NoteCard
                                    note={note}
                                    isPinnedInScope={isNotePinnedInScope(note, activeFolder)}
                                    onEdit={handleEditNote}
                                    onDelete={handleDeleteNote}
                                    onTogglePin={handleTogglePin}
                                    onMoveFolder={setMovingNote}
                                    isAiCreated={aiCreatedNoteIds.has(note.id)}
                                    t={t}
                                />
                            </div>
                        ))}
                    </div>
                )}
            </div>

            {/* Editor Modal */}
            {movingNote && (
                <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/50" onClick={() => setMovingNote(null)}>
                    <div
                        onClick={(e) => e.stopPropagation()}
                        className="w-full max-w-xs rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-4 shadow-2xl space-y-2"
                    >
                        <div className="flex items-center justify-between mb-1">
                            <h3 className="text-sm font-bold flex items-center gap-2">
                                <Folder className="w-4 h-4" />
                                {lt(language, 'Mover a carpeta', 'Move to folder')}
                            </h3>
                            <button type="button" onClick={() => setMovingNote(null)} className="p-1 rounded-full hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer">
                                <X className="w-4 h-4" />
                            </button>
                        </div>
                        <button
                            type="button"
                            onClick={() => handleMoveNoteToFolder(movingNote.id, undefined)}
                            className={`w-full text-left px-3 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                                !movingNote.folder ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-900' : 'hover:bg-black/5 dark:hover:bg-white/5'
                            }`}
                        >
                            {lt(language, 'Sin carpeta', 'No folder')}
                        </button>
                        {allFolders.map((fn) => (
                            <button
                                key={fn}
                                type="button"
                                onClick={() => handleMoveNoteToFolder(movingNote.id, fn)}
                                className={`w-full text-left px-3 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer ${
                                    movingNote.folder === fn ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-900' : 'hover:bg-black/5 dark:hover:bg-white/5'
                                }`}
                            >
                                <Folder className="w-3.5 h-3.5" />
                                <span className="truncate">{fn}</span>
                            </button>
                        ))}
                        {allFolders.length === 0 && (
                            <p className="text-[11px] text-muted-foreground px-1 py-2">
                                {lt(language, 'Crea una carpeta con "+ Carpeta" en la parte superior.', 'Create a folder using "+ Folder" at the top.')}
                            </p>
                        )}
                    </div>
                </div>
            )}

            {editingNote && (
                <NoteEditor
                    note={editingNote}
                    onClose={() => setEditingNote(null)}
                />
            )}

            <ConfirmationDialog
                isOpen={!!isDeleting}
                onClose={() => setIsDeleting(null)}
                onConfirm={() => {
                    if (isDeleting) {
                        deleteNote(isDeleting)
                        showToast(lt(language, "Nota eliminada", "Note deleted"), "info")
                    }
                }}
                title={t.confirmDelete || "¿Eliminar esta nota?"}
                message={lt(language, "Esta nota se eliminará permanentemente.", "This note will be permanently deleted.")}
            />
        </div>
    )
}

// GridContainer and ItemContainer were Virtuoso-specific wrappers — removed along with VirtuosoGrid.

const NoteCardSkeleton = () => (
    <div className="animate-pulse glass-panel p-6 rounded-2xl border border-white/5 flex flex-col justify-between min-h-[200px]">
        <div>
            <div className="h-6 bg-zinc-300 dark:bg-zinc-800 rounded w-3/4 mb-4" />
            <div className="space-y-2">
                <div className="h-3 bg-zinc-300 dark:bg-zinc-800 rounded w-full" />
                <div className="h-3 bg-zinc-300 dark:bg-zinc-800 rounded w-5/6" />
                <div className="h-3 bg-zinc-300 dark:bg-zinc-800 rounded w-2/3" />
            </div>
        </div>
        <div className="h-3 bg-zinc-300 dark:bg-zinc-800 rounded w-1/3 mt-4" />
    </div>
)

type NotePreviewMedia =
    | { kind: 'image'; src: string; driveFileId?: string; blockId?: string }
    | { kind: 'video'; thumbSrc: string | null; videoSrc: string | null; name?: string }
    | { kind: 'file'; fileName: string; fileType: string };

const sessionThumbnailFetchedIds = new Set<string>();

function getRawNoteThumbnail(blocks: any[] | undefined): NotePreviewMedia | null {
    if (!blocks || !Array.isArray(blocks)) return null;
    const candidates: NotePreviewMedia[] = [];

    for (const b of blocks) {
        if (!b || typeof b !== 'object') continue;
        if (b.type === 'image' || b.type === 'drawing') {
            if (typeof b.content === 'string' && b.content.trim() !== '') {
                candidates.push({
                    kind: 'image',
                    src: b.content === 'drive://' && b.driveFileId ? `drive://${b.driveFileId}` : b.content,
                    driveFileId: b.driveFileId,
                    blockId: b.id,
                });
            } else if (b.content && typeof b.content === 'object' && typeof b.content.url === 'string' && b.content.url.trim() !== '') {
                candidates.push({ kind: 'image', src: b.content.url, driveFileId: b.driveFileId, blockId: b.id });
            } else if (b.driveFileId && typeof b.driveFileId === 'string' && b.driveFileId.trim() !== '') {
                candidates.push({ kind: 'image', src: `drive://${b.driveFileId}`, driveFileId: b.driveFileId, blockId: b.id });
            }
        } else if (b.type === 'expense-note') {
            const expImg = typeof b.content === 'object' && b.content ? (b.content.imageUrl || b.content.image) : null;
            if (typeof expImg === 'string' && expImg.trim() !== '') {
                candidates.push({ kind: 'image', src: expImg });
            }
        } else if (b.type === 'video') {
            const thumbSrc = typeof b.thumbnailPath === 'string' && b.thumbnailPath.trim() !== '' ? b.thumbnailPath : null;
            const videoSrc = b.content && typeof b.content === 'object' && typeof b.content.url === 'string' && b.content.url.trim() !== '' ? b.content.url : null;
            const name = b.content && typeof b.content === 'object' ? b.content.name : undefined;
            if (thumbSrc || videoSrc || b.driveFileId) {
                candidates.push({ kind: 'video', thumbSrc, videoSrc, name });
            }
        } else if (b.type === 'file') {
            const fileName = (b.content && typeof b.content === 'object' && b.content.name) ? String(b.content.name) : '';
            const fileType = (b.content && typeof b.content === 'object' && b.content.type) ? String(b.content.type) : '';
            if (fileName || fileType || b.driveFileId) {
                candidates.push({ kind: 'file', fileName: fileName || 'Archivo', fileType });
            }
        } else if (b.type === 'text' && typeof b.content === 'string' && (b.content.includes('<img') || b.content.includes('data-inline-file') || b.content.includes('data-file-card'))) {
            // Scan both <img> and inline file cards in document order so the last added item wins
            const tokenRegex = /<div\b[^>]*\b(?:data-inline-file|data-file-card)\b[^>]*>|<img\b([^>]*?)(?:\/>|>)/gi;
            let match;
            while ((match = tokenRegex.exec(b.content)) !== null) {
                const full = match[0];
                if (full.toLowerCase().startsWith('<div')) {
                    const nameMatch = /\bdata-file-name=(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i.exec(full);
                    const fileName = nameMatch?.[1] || nameMatch?.[2] || nameMatch?.[3];
                    if (fileName) {
                        candidates.push({ kind: 'file', fileName, fileType: '' });
                    }
                } else {
                    const attrs = match[1] || '';
                    const localUriMatch = /\bdata-local-uri=(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i.exec(attrs);
                    const srcMatch = /\bsrc=(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i.exec(attrs);
                    const candidate = localUriMatch?.[1] || localUriMatch?.[2] || localUriMatch?.[3] || srcMatch?.[1] || srcMatch?.[2] || srcMatch?.[3];
                    if (
                        candidate &&
                        !candidate.startsWith('blob:') &&
                        !candidate.includes('/icons/') &&
                        !candidate.includes('icons/')
                    ) {
                        candidates.push({ kind: 'image', src: candidate });
                    }
                }
            }
        }
    }

    if (candidates.length === 0) return null;
    return candidates[candidates.length - 1];
}

const NoteThumbnail = memo(({ media, noteId }: { media: NotePreviewMedia | null; noteId: string }) => {
    const rawImageUrl = media?.kind === 'image' ? media.src : (media?.kind === 'video' ? media.thumbSrc : null);
    const rawVideoUrl = media?.kind === 'video' && !media.thumbSrc ? media.videoSrc : null;
    const resolvedImageUrl = useLocalUrl(rawImageUrl);
    const resolvedVideoUrl = useLocalUrl(rawVideoUrl);
    const [hasError, setHasError] = useState(false);
    const [viewportFetchedUri, setViewportFetchedUri] = useState<string | null>(null);
    const resolvedFetchedUrl = useLocalUrl(viewportFetchedUri);
    const placeholderRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        setHasError(false);
        setViewportFetchedUri(null);
    }, [rawImageUrl, resolvedImageUrl, rawVideoUrl, resolvedVideoUrl]);

    const effectiveImageUrl = resolvedFetchedUrl || resolvedImageUrl;
    const driveIdToLazyLoad =
        media?.kind === 'image' &&
            !effectiveImageUrl &&
            (media.driveFileId || (media.src.startsWith('drive://') ? media.src.replace('drive://', '') : ''))
            ? (media.driveFileId || media.src.replace('drive://', ''))
            : '';

    useEffect(() => {
        if (!driveIdToLazyLoad || sessionThumbnailFetchedIds.has(driveIdToLazyLoad)) return;
        const el = placeholderRef.current;
        if (!el || typeof IntersectionObserver === 'undefined') return;

        const observer = new IntersectionObserver(
            (entries) => {
                if (entries.some((e) => e.isIntersecting)) {
                    observer.disconnect();
                    if (sessionThumbnailFetchedIds.has(driveIdToLazyLoad)) return;
                    sessionThumbnailFetchedIds.add(driveIdToLazyLoad);
                    import('@/lib/attachment-store')
                        .then(({ ensureAttachment }) =>
                            ensureAttachment({
                                driveFileId: driveIdToLazyLoad,
                                noteId,
                                blockId: media?.kind === 'image' ? media.blockId : undefined,
                                type: 'image',
                            })
                        )
                        .then((res) => {
                            if (res.ok && res.uri) {
                                setViewportFetchedUri(res.uri);
                            }
                        })
                        .catch(() => { });
                }
            },
            { rootMargin: '120px' }
        );
        observer.observe(el);
        return () => observer.disconnect();
    }, [driveIdToLazyLoad, noteId, media]);

    if (!media) return null;

    if (media.kind === 'file') {
        const { Icon, imageSrc, color, bg } = getFileIcon(media.fileType, media.fileName);
        const ext = (media.fileName.split('.').pop() || media.fileType || 'FILE').toUpperCase();
        const isAudio = ['MP3', 'WAV', 'OGG', 'M4A', 'AUDIO', 'MPEG'].includes(ext);
        return (
            <div className="w-full mt-3 shrink-0 flex items-center gap-3 px-3 py-2.5 rounded-xl bg-black/[0.03] dark:bg-white/[0.04] border border-black/5 dark:border-white/10">
                {imageSrc ? (
                    <img
                        src={imageSrc}
                        alt={ext}
                        className={`w-8 h-8 object-contain shrink-0 ${isAudio ? 'dark:invert' : ''}`}
                    />
                ) : (
                    <div className={`w-8 h-8 rounded-lg ${bg} ${color} flex items-center justify-center shrink-0`}>
                        <Icon className="w-4 h-4" />
                    </div>
                )}
                <div className="flex flex-col min-w-0 flex-1">
                    <span className="text-xs font-bold text-foreground truncate">{media.fileName}</span>
                    <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">{ext}</span>
                </div>
            </div>
        );
    }

    if (media.kind === 'video') {
        const validThumb = !!resolvedImageUrl && !hasError && !resolvedImageUrl.startsWith('indexeddb://') && !resolvedImageUrl.startsWith('drive://');
        if (validThumb) {
            return (
                <div className="w-full mt-3 shrink-0 flex justify-center relative">
                    <img
                        src={resolvedImageUrl}
                        alt={media.name || "Video preview"}
                        className="max-w-full max-h-48 w-auto h-auto rounded-xl"
                        style={{ borderRadius: '12px', display: 'block' }}
                        decoding="async"
                        onError={() => setHasError(true)}
                    />
                    <div className="absolute bottom-2 right-2 bg-black/65 text-white rounded-full p-1 pointer-events-none">
                        <Film className="w-3.5 h-3.5" />
                    </div>
                </div>
            );
        }
        const validVideo = !!resolvedVideoUrl && !hasError && !resolvedVideoUrl.startsWith('indexeddb://') && !resolvedVideoUrl.startsWith('drive://');
        if (validVideo) {
            return (
                <div className="w-full mt-3 shrink-0 flex justify-center relative">
                    <video
                        src={`${resolvedVideoUrl}#t=0.1`}
                        preload="metadata"
                        muted
                        playsInline
                        className="max-w-full max-h-48 w-auto h-auto rounded-xl pointer-events-none"
                        onError={() => setHasError(true)}
                    />
                    <div className="absolute bottom-2 right-2 bg-black/65 text-white rounded-full p-1 pointer-events-none">
                        <Film className="w-3.5 h-3.5" />
                    </div>
                </div>
            );
        }
        return (
            <div className="w-full mt-3 shrink-0 flex items-center gap-3 px-3 py-2.5 rounded-xl bg-black/[0.03] dark:bg-white/[0.04] border border-black/5 dark:border-white/10">
                <div className="w-8 h-8 rounded-lg bg-primary/15 text-primary flex items-center justify-center shrink-0">
                    <Film className="w-4 h-4" />
                </div>
                <div className="flex flex-col min-w-0 flex-1">
                    <span className="text-xs font-bold text-foreground truncate">{media.name || 'Video'}</span>
                    <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">VIDEO</span>
                </div>
            </div>
        );
    }

    const validSrc = !!effectiveImageUrl && !hasError && !effectiveImageUrl.startsWith('indexeddb://') && !effectiveImageUrl.startsWith('drive://');

    if (!validSrc) {
        return (
            <div ref={placeholderRef} className="w-full mt-3 shrink-0 flex justify-center">
                <div className="w-full h-24 rounded-xl bg-black/[0.04] dark:bg-white/[0.04] border border-black/5 dark:border-white/5 flex items-center justify-center">
                    <ImageIcon className="w-6 h-6 text-muted-foreground/30" />
                </div>
            </div>
        );
    }

    return (
        <div className="w-full mt-3 shrink-0 flex justify-center">
            <img
                src={effectiveImageUrl}
                alt="Note thumbnail"
                className="max-w-full max-h-48 w-auto h-auto rounded-xl"
                style={{ borderRadius: '12px', display: 'block' }}
                decoding="async"
                onError={() => setHasError(true)}
            />
        </div>
    );
});
NoteThumbnail.displayName = "NoteThumbnail";

const NoteCard = memo(({ note, isPinnedInScope, onEdit, onDelete, onTogglePin, onMoveFolder, isAiCreated, t }: { note: Note; isPinnedInScope: boolean; onEdit: (note: Note) => void; onDelete: (id: string) => void; onTogglePin: (id: string) => void; onMoveFolder: (note: Note) => void; isAiCreated?: boolean; t: any }) => {
    const rawThumb = useMemo(() => getRawNoteThumbnail(note.blocks), [note.blocks]);

    const previewText = useMemo(() => {
        try {
            if (!note.blocks || !Array.isArray(note.blocks) || note.blocks.length === 0) return t.empty;
            const firstBlock = note.blocks[0];
            if (firstBlock && typeof firstBlock === 'object' && firstBlock.type === 'text' && typeof firstBlock.content === 'string') {
                const cleanText = firstBlock.content
                    .replace(/<style[\s\S]*?<\/style>/gi, '')
                    .replace(/<script[\s\S]*?<\/script>/gi, '')
                    .replace(/<[^>]*>/g, ' ')
                    .replace(/&nbsp;/g, ' ')
                    .replace(/\s+/g, ' ')
                    .trim()
                    .slice(0, 160);
                return cleanText || t.empty;
            }
            return `[${note.blocks?.length || 0} Blocks]`;
        } catch (e) {
            return "...";
        }
    }, [note.blocks, t.empty]);

    const handleCardClick = React.useCallback(() => {
        onEdit(note);
    }, [note, onEdit]);

    const handlePinClick = React.useCallback((e: React.MouseEvent) => {
        e.stopPropagation();
        onTogglePin(note.id);
    }, [note.id, onTogglePin]);

    const handleDeleteClick = React.useCallback((e: React.MouseEvent) => {
        e.stopPropagation();
        onDelete(note.id);
    }, [note.id, onDelete]);

    return (
        <MobileContextMenu
            title={note.title || t.untitled}
            onEdit={handleCardClick}
            onDelete={() => onDelete(note.id)}
            onTogglePin={() => onTogglePin(note.id)}
            onCategorize={() => onMoveFolder(note)}
            isPinned={isPinnedInScope}
        >
            <div
                data-note-id={note.id}
                onClick={handleCardClick}
                className={`glass-panel p-5 sm:p-6 rounded-2xl hover:scale-[1.02] transition-all duration-150 cursor-pointer group flex flex-col justify-between min-h-[160px] gap-2 relative w-full ${isAiCreated ? 'ring-2 ring-indigo-500/60 shadow-lg' : ''}`}
            >
                {/* Pin button */}
                <button
                    onClick={handlePinClick}
                    className={`absolute top-3 right-3 p-1.5 rounded-full transition-all z-10 bg-white dark:bg-zinc-900 shadow-md border border-black/5 dark:border-white/10 ${isPinnedInScope ? 'text-zinc-700 dark:text-zinc-200 hover:text-zinc-900 dark:hover:text-white' : 'text-zinc-400 dark:text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-200 opacity-0 group-hover:opacity-100'}`}
                    title={isPinnedInScope ? "Desfijar nota" : "Fijar nota"}
                >
                    <Pin className={`w-4 h-4 ${isPinnedInScope ? 'fill-current' : ''}`} />
                </button>
                <div className="flex flex-col justify-between flex-1 min-w-0 pr-8">
                    <div>
                        <h3 className={`text-lg sm:text-xl font-bold mb-2 group-hover:text-primary transition-colors truncate ${!note.title ? 'text-muted-foreground italic' : ''}`}>
                            <TypewriterText
                                text={typeof note.title === 'string' ? (note.title || t.untitled) : t.untitled}
                                active={!!isAiCreated}
                            />
                        </h3>
                        {/* Preview content */}
                        <div className="text-sm text-muted-foreground overflow-hidden" style={{ display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', textOverflow: 'ellipsis' }}>
                            {previewText}
                        </div>
                    </div>
                </div>

                <NoteThumbnail media={rawThumb} noteId={note.id} />

                <div className="flex items-center justify-between mt-3 pt-2 border-t border-white/5">
                    <div className="flex items-center gap-2 text-xs text-muted-foreground min-w-0">
                        <StickyNote className="w-3 h-3 shrink-0" />
                        <span className="shrink-0">{note.createdAt ? new Date(note.createdAt).toLocaleDateString() : 'No date'}</span>
                        {note.folder && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-black/[0.05] dark:bg-white/[0.08] text-[10px] font-semibold truncate max-w-[90px]">
                                <Folder className="w-2.5 h-2.5 shrink-0" />
                                <span className="truncate">{note.folder}</span>
                            </span>
                        )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                        <button
                            onClick={(e) => { e.stopPropagation(); onMoveFolder(note); }}
                            className="p-2 rounded-lg hover:bg-black/10 dark:hover:bg-white/10 text-muted-foreground hover:text-foreground transition-all opacity-0 group-hover:opacity-100 active:scale-90"
                            title="Mover a carpeta"
                        >
                            <Folder className="w-4 h-4" />
                        </button>
                        <button
                            onClick={handleDeleteClick}
                            className="p-2 rounded-lg hover:bg-red-500/20 text-muted-foreground hover:text-red-500 transition-all opacity-0 group-hover:opacity-100 active:scale-90"
                            title="Delete Note"
                        >
                            <Trash2 className="w-4 h-4" />
                        </button>
                        {note.isAiMemory && (
                            <span
                                className="inline-flex items-center justify-center p-1 text-zinc-700 dark:text-zinc-300 opacity-85"
                                title="Nota de memoria de la IA"
                                aria-label="Nota de memoria de la IA"
                            >
                                <svg
                                    viewBox="0 0 24 24"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="1.5"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    className="w-4 h-4"
                                >
                                    <ellipse cx="12" cy="5.5" rx="7.5" ry="2.8" />
                                    <path d="M4.5 5.5v4.3c0 1.55 3.36 2.8 7.5 2.8s7.5-1.25 7.5-2.8V5.5" />
                                    <path d="M4.5 9.8v4.3c0 1.55 3.36 2.8 7.5 2.8s7.5-1.25 7.5-2.8V9.8" />
                                    <path d="M4.5 14.1v4.4c0 1.55 3.36 2.8 7.5 2.8s7.5-1.25 7.5-2.8v-4.4" />
                                </svg>
                            </span>
                        )}
                    </div>
                </div>
            </div>
        </MobileContextMenu>
    );
}, (prev, next) => {
    return prev.note.id === next.note.id &&
        prev.note.title === next.note.title &&
        prev.isPinnedInScope === next.isPinnedInScope &&
        prev.note.folder === next.note.folder &&
        prev.note.isAiMemory === next.note.isAiMemory &&
        prev.note.lastUpdated === next.note.lastUpdated &&
        prev.note.blocks === next.note.blocks &&
        prev.isAiCreated === next.isAiCreated &&
        prev.t === next.t &&
        prev.onEdit === next.onEdit &&
        prev.onDelete === next.onDelete &&
        prev.onTogglePin === next.onTogglePin;
});
NoteCard.displayName = "NoteCard";

