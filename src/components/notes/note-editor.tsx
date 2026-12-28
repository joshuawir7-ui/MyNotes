"use client"

import { getLocalImageSrc } from "@/lib/image-utils"
import { getBlobFromIndexedDB } from "@/lib/blob-storage"
import { useLocalUrl } from "@/hooks/use-local-url"
import { getEditorThumbUri } from "@/lib/image-utils"
import { getFileIcon } from "@/lib/file-icons"
import React, { useState, useRef, useEffect, useCallback } from "react"
import { createPortal } from "react-dom"
import { useStore, Note, NoteBlock, BlockType } from "@/lib/store"
import { shareNoteAsFile, shareNoteAsJpg } from "@/lib/share-package"
import { shareNoteToWhatsApp } from "@/lib/whatsapp-share"
import { WhatsAppIcon } from "@/components/ui/whatsapp-icon"
import { translations } from "@/lib/translations"
import { motion, AnimatePresence } from "framer-motion"
import { App as CapacitorApp } from "@capacitor/app"
import { Capacitor } from "@capacitor/core"
import { X, Type, CheckSquare, Table as TableIcon, Image as ImageIcon, PenTool, Share2, Trash2, StickyNote, Bold, Italic, Underline, AlignLeft, AlignCenter, AlignRight, List, ListOrdered, Eraser, ChevronUp, ChevronDown, Check, Plus, Minus, SeparatorHorizontal, Cloud, CheckCircle2, AlertCircle, Paperclip, FileIcon, FileText, FileSpreadsheet, FileAudio, Presentation, Film, PictureInPicture, Download, Loader2, Move, Maximize2, Undo2, Redo2, Lock, Unlock, Mic, Square, Pilcrow } from "lucide-react"
import { VoiceNotePlayer, VoiceRecorderBlockCard, FloatingLiveDictationButton, formatAudioDuration, getSpeechRecognitionLang, pickSupportedAudioMimeType, saveRecordedAudioBlob } from "./voice-note"
import { ConfirmationDialog } from "@/components/ui/confirmation-dialog"
import { GlassSurface } from "@/components/ui/glass-surface"
import { getOrCreateBackupFolderStructure, getTargetSubfolderId } from "@/lib/drive-folder-manager"
import { isNoteEmpty } from "@/lib/note-utils"
import { useDeferredBlur } from "@/hooks/use-deferred-blur"
import { lt } from "@/lib/i18n-inline"
export { isNoteEmpty }

function detectLightImageEdges(img: HTMLImageElement | null): boolean {
    if (!img || !img.complete || img.naturalWidth === 0 || img.naturalHeight === 0) return false
    try {
        const size = 24
        const canvas = document.createElement('canvas')
        canvas.width = size
        canvas.height = size
        const ctx = canvas.getContext('2d', { willReadFrequently: true })
        if (!ctx) return false
        ctx.drawImage(img, 0, 0, size, size)
        const data = ctx.getImageData(0, 0, size, size).data
        let sumLum = 0
        let count = 0
        // Sample the outer 2px border (where the resize dots sit)
        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                if (x < 2 || x >= size - 2 || y < 2 || y >= size - 2) {
                    const idx = (y * size + x) * 4
                    const a = data[idx + 3] / 255
                    // Composite over white page if transparent
                    const r = data[idx] * a + 255 * (1 - a)
                    const g = data[idx + 1] * a + 255 * (1 - a)
                    const b = data[idx + 2] * a + 255 * (1 - a)
                    sumLum += 0.299 * r + 0.587 * g + 0.114 * b
                    count++
                }
            }
        }
        return count > 0 ? (sumLum / count) >= 215 : false
    } catch {
        return false
    }
}

interface NoteEditorProps {
    note: Note
    onClose: () => void
}

export function NoteEditor({ note, onClose }: NoteEditorProps) {
    const scrimBlur = useDeferredBlur(true)
    const updateNote = useStore(state => state.updateNote)
    const deleteNote = useStore(state => state.deleteNote)
    const language = useStore(state => state.language)
    const showToast = useStore(state => state.showToast)
    const storeNote = useStore(state => state.notes.find(n => n.id === note.id))
    const [title, setTitle] = useState(note.title)
    const [blocks, setBlocks] = useState<NoteBlock[]>(note.blocks || [])

    // Sync hydrated attachment URIs from storeNote into local blocks without overwriting user edits
    useEffect(() => {
        if (!storeNote?.blocks) return;
        setBlocks(prevBlocks => {
            let changed = false;
            const next = prevBlocks.map(pb => {
                const sb = storeNote.blocks.find(b => b.id === pb.id);
                if (!sb || !sb.driveFileId) return pb;
                if (pb.type === 'image' || pb.type === 'drawing') {
                    const pStr = typeof pb.content === 'string' ? pb.content : '';
                    const sStr = typeof sb.content === 'string' ? sb.content : '';
                    if (sStr && !sStr.startsWith('drive://') && (!pStr || pStr.startsWith('drive://') || (!Capacitor.isNativePlatform() && (pStr.startsWith('file://') || pStr.startsWith('/data/'))))) {
                        changed = true;
                        return { ...pb, content: sStr };
                    }
                } else if (pb.type === 'file' || pb.type === 'video') {
                    const pUrl = typeof pb.content === 'object' ? pb.content?.url : '';
                    const sUrl = typeof sb.content === 'object' ? sb.content?.url : '';
                    if (sUrl && !sUrl.startsWith('drive://') && (!pUrl || pUrl.startsWith('drive://') || (!Capacitor.isNativePlatform() && (pUrl.startsWith('file://') || pUrl.startsWith('/data/'))))) {
                        changed = true;
                        return { ...pb, content: { ...(typeof pb.content === 'object' ? pb.content : {}), url: sUrl } };
                    }
                }
                return pb;
            });
            return changed ? next : prevBlocks;
        });
    }, [storeNote]);

    // â”€â”€─ Undo / Redo History Stack â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€─
    const historyRef = useRef<{ title: string; blocks: NoteBlock[] }[]>([
        { title: note.title || '', blocks: JSON.parse(JSON.stringify(note.blocks || [])) }
    ])
    const historyIndexRef = useRef<number>(0)
    const isApplyingHistoryRef = useRef<boolean>(false)
    const [canUndo, setCanUndo] = useState(false)
    const [canRedo, setCanRedo] = useState(false)

    const recordHistorySnapshot = useCallback((nextTitle: string, nextBlocks: NoteBlock[]) => {
        if (isApplyingHistoryRef.current) return;
        const currentSnap = historyRef.current[historyIndexRef.current];
        if (
            currentSnap &&
            currentSnap.title === nextTitle &&
            JSON.stringify(currentSnap.blocks) === JSON.stringify(nextBlocks)
        ) {
            return;
        }
        const nextStack = historyRef.current.slice(0, historyIndexRef.current + 1);
        nextStack.push({
            title: nextTitle,
            blocks: JSON.parse(JSON.stringify(nextBlocks))
        });
        if (nextStack.length > 60) {
            nextStack.shift();
        }
        historyRef.current = nextStack;
        historyIndexRef.current = nextStack.length - 1;
        setCanUndo(historyIndexRef.current > 0);
        setCanRedo(false);
    }, []);

    useEffect(() => {
        if (isApplyingHistoryRef.current) {
            isApplyingHistoryRef.current = false;
            return;
        }
        recordHistorySnapshot(title, blocks);
    }, [title, blocks, recordHistorySnapshot]);

    const [compactParagraphs, setCompactParagraphs] = useState<boolean>(() => {
        if (typeof window === 'undefined') return false;
        try {
            return localStorage.getItem('mynotes:compact-paragraphs') === '1';
        } catch {
            return false;
        }
    });

    useEffect(() => {
        if (typeof document !== 'undefined') {
            document.documentElement.dataset.compactParagraphs = compactParagraphs ? 'true' : 'false';
        }
        try {
            localStorage.setItem('mynotes:compact-paragraphs', compactParagraphs ? '1' : '0');
        } catch { }
    }, [compactParagraphs]);

    const handleUndo = useCallback(() => {
        // Flush any uncommitted RichTextEditor DOM input first
        if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('mynotes:flush-active-editor'));
        }
        if (historyIndexRef.current <= 0) return;
        isApplyingHistoryRef.current = true;
        historyIndexRef.current -= 1;
        const snap = historyRef.current[historyIndexRef.current];
        if (snap) {
            setTitle(snap.title);
            setBlocks(JSON.parse(JSON.stringify(snap.blocks)));
        }
        setCanUndo(historyIndexRef.current > 0);
        setCanRedo(historyIndexRef.current < historyRef.current.length - 1);
    }, []);

    const handleRedo = useCallback(() => {
        if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('mynotes:flush-active-editor'));
        }
        if (historyIndexRef.current >= historyRef.current.length - 1) return;
        isApplyingHistoryRef.current = true;
        historyIndexRef.current += 1;
        const snap = historyRef.current[historyIndexRef.current];
        if (snap) {
            setTitle(snap.title);
            setBlocks(JSON.parse(JSON.stringify(snap.blocks)));
        }
        setCanUndo(historyIndexRef.current > 0);
        setCanRedo(historyIndexRef.current < historyRef.current.length - 1);
    }, []);

    const lastOwnSaveTsRef = useRef<number>(0);
    const lastLocalEditTsRef = useRef<number>(0);

    useEffect(() => {
        if (typeof window !== 'undefined') {
            (window as any).__mynotesActiveNoteId = note.id;
        }
        return () => {
            if (typeof window !== 'undefined' && (window as any).__mynotesActiveNoteId === note.id) {
                (window as any).__mynotesActiveNoteId = null;
            }
        };
    }, [note.id]);

    useEffect(() => {
        if (!storeNote) return;
        const now = Date.now();
        // Never overwrite local editor state from our own save or while the user has active/recent edits
        if (now - lastOwnSaveTsRef.current < 2500) return;
        if (now - lastLocalEditTsRef.current < 6000) return;
        if (typeof document !== 'undefined' && contentContainerRef.current?.contains(document.activeElement)) return;
        const hasLocalUnsaved =
            titleRef.current !== lastSavedValuesRef.current.title ||
            JSON.stringify(blocksRef.current) !== JSON.stringify(lastSavedValuesRef.current.blocks);
        if (hasLocalUnsaved) return;

        setBlocks(storeNote.blocks || []);
        setTitle(storeNote.title || '');
        lastSavedValuesRef.current = { title: storeNote.title, blocks: storeNote.blocks || [] };
    }, [storeNote?.lastUpdated])
    const [isSaving, setIsSaving] = useState(false)
    const [lastSaved, setLastSaved] = useState<string | null>(null)
    const [isDeleting, setIsDeleting] = useState(false)
    const [showShareModal, setShowShareModal] = useState(false)
    const [isSharing, setIsSharing] = useState(false)
    const [isKeyboardToolbarVisible, setIsKeyboardToolbarVisible] = useState(false)
    const [activeBlockId, setActiveBlockId] = useState<string | null>(null)
    const savedCaretRangeRef = useRef<Range | null>(null)
    const savedCaretBlockIdRef = useRef<string | null>(null)

    useEffect(() => {
        const handleSelectionSave = () => {
            const sel = window.getSelection()
            if (!sel || sel.rangeCount === 0) return
            const range = sel.getRangeAt(0)
            const container = range.commonAncestorContainer
            const el = container.nodeType === Node.ELEMENT_NODE
                ? (container as HTMLElement)
                : container.parentElement
            if (!el) return
            const editable = el.closest('[contenteditable="true"]') as HTMLElement | null
            if (!editable || (contentContainerRef.current && !contentContainerRef.current.contains(editable))) return
            const blockWrapper = editable.closest('[id^="block-"]') as HTMLElement | null
            if (blockWrapper) {
                savedCaretBlockIdRef.current = blockWrapper.id.replace(/^block-/, '')
            }
            savedCaretRangeRef.current = range.cloneRange()
        }
        document.addEventListener('selectionchange', handleSelectionSave)
        return () => document.removeEventListener('selectionchange', handleSelectionSave)
    }, [])
    const [viewportOffset, setViewportOffset] = useState(0)
    const [fullscreenImageUrl, setFullscreenImageUrl] = useState<string | null>(null)
    const fullscreenResolvedSrc = useLocalUrl(fullscreenImageUrl)

    const [isLandscape, setIsLandscape] = useState(false)
    const [showHeader, setShowHeader] = useState(true)
    const [mounted, setMounted] = useState(false)
    useEffect(() => setMounted(true), [])
    const contentContainerRef = useRef<HTMLDivElement>(null)
    const headerGlassRef = useRef<HTMLDivElement>(null)
    const contentScrollRafRef = useRef<number | null>(null)

    // Dead-zone guard: when content scrolls underneath the top header/toolbar, deactivate any active editing/selection inside that zone
    const handleContentScroll = useCallback(() => {
        if (typeof document === 'undefined') return;
        const container = contentContainerRef.current;
        const activeEl = document.activeElement as HTMLElement | null;
        if (!container || !activeEl || !container.contains(activeEl)) return;
        if (contentScrollRafRef.current !== null) return;
        contentScrollRafRef.current = requestAnimationFrame(() => {
            contentScrollRafRef.current = null;
            if (!headerGlassRef.current || !contentContainerRef.current) return;
            const headerBottom = headerGlassRef.current.getBoundingClientRect().bottom - 6;
            const currentActive = document.activeElement as HTMLElement | null;
            if (!currentActive || !contentContainerRef.current.contains(currentActive)) return;
            const elRect = currentActive.getBoundingClientRect();
            if (elRect.bottom < headerBottom && elRect.top < 0) {
                currentActive.blur();
            }
        });
    }, []);

    useEffect(() => {
        if (typeof window === 'undefined') return
        const checkOrientation = () => {
            setIsLandscape(window.innerWidth > window.innerHeight)
        }
        checkOrientation()
        window.addEventListener('resize', checkOrientation)
        return () => window.removeEventListener('resize', checkOrientation)
    }, [])

    useEffect(() => {
        let backListener: any;
        const setupBackListener = async () => {
            try {
                backListener = await CapacitorApp.addListener('backButton', () => {
                    handleCloseRef.current?.();
                });
            } catch (e) {
                console.error("Back button listener failed", e);
            }
        };
        setupBackListener();

        const handleEscape = (e: KeyboardEvent) => {
            if (e.key === 'Escape') handleCloseRef.current?.();
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
                e.preventDefault();
                if (e.shiftKey) {
                    handleRedo();
                } else {
                    handleUndo();
                }
            } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
                e.preventDefault();
                handleRedo();
            }
        }
        window.addEventListener('keydown', handleEscape)

        if (typeof window === 'undefined') return

        const updateViewportOffset = () => {
            const vv = window.visualViewport
            if (!vv) {
                setViewportOffset(prev => prev === 0 ? 0 : 0)
                return
            }
            const winH = window.innerHeight
            const vvH = vv.height
            const vvTop = vv.offsetTop || 0

            let nextOffset = 0
            if (Math.abs(winH - vvH) >= 20) {
                const diff = Math.round(winH - vvH - vvTop)
                nextOffset = diff > 0 ? diff : 0
            }
            setViewportOffset(prev => (prev === nextOffset ? prev : nextOffset))
        }

        window.visualViewport?.addEventListener('resize', updateViewportOffset)
        window.addEventListener('resize', updateViewportOffset)
        updateViewportOffset()

        let kShowListener: any = null
        let kHideListener: any = null
        if (typeof window !== 'undefined' && (window as any).Capacitor?.Plugins?.Keyboard) {
            try {
                const Keyboard = (window as any).Capacitor.Plugins.Keyboard
                Keyboard.addListener('keyboardDidShow', () => {
                    setTimeout(updateViewportOffset, 50)
                }).then((l: any) => { kShowListener = l })
                Keyboard.addListener('keyboardDidHide', () => {
                    setTimeout(updateViewportOffset, 50)
                }).then((l: any) => { kHideListener = l })
            } catch (e) { }
        }

        return () => {
            window.removeEventListener('keydown', handleEscape)
            window.visualViewport?.removeEventListener('resize', updateViewportOffset)
            window.removeEventListener('resize', updateViewportOffset)
            if (kShowListener) kShowListener.remove?.()
            if (kHideListener) kHideListener.remove?.()
        }
    }, [])

    const [formatStates, setFormatStates] = useState({
        bold: false,
        italic: false,
        underline: false,
        justifyLeft: false,
        justifyCenter: false,
        justifyRight: false,
        insertUnorderedList: false,
        insertOrderedList: false,
        h1: false,
        h2: false,
        h3: false,
    })

    const formatStatesRef = useRef(formatStates)
    useEffect(() => {
        formatStatesRef.current = formatStates
    }, [formatStates])

    const updateFormatStates = useCallback(() => {
        if (typeof document === 'undefined') return

        let isH1 = false;
        let isH2 = false;
        let isH3 = false;

        const selection = window.getSelection();
        if (selection && selection.rangeCount > 0) {
            let node = selection.getRangeAt(0).startContainer;
            while (node && node !== document.body) {
                const nodeName = node.nodeName.toLowerCase();
                if (nodeName === 'h1') isH1 = true;
                if (nodeName === 'h2') isH2 = true;
                if (nodeName === 'h3') isH3 = true;
                node = node.parentNode as Node;
            }
        }

        const nextStates = {
            bold: document.queryCommandState('bold'),
            italic: document.queryCommandState('italic'),
            underline: document.queryCommandState('underline'),
            justifyLeft: document.queryCommandState('justifyLeft'),
            justifyCenter: document.queryCommandState('justifyCenter'),
            justifyRight: document.queryCommandState('justifyRight'),
            insertUnorderedList: document.queryCommandState('insertUnorderedList'),
            insertOrderedList: document.queryCommandState('insertOrderedList'),
            h1: isH1,
            h2: isH2,
            h3: isH3,
        };

        const currentStates = formatStatesRef.current;
        const hasChanged =
            nextStates.bold !== currentStates.bold ||
            nextStates.italic !== currentStates.italic ||
            nextStates.underline !== currentStates.underline ||
            nextStates.justifyLeft !== currentStates.justifyLeft ||
            nextStates.justifyCenter !== currentStates.justifyCenter ||
            nextStates.justifyRight !== currentStates.justifyRight ||
            nextStates.insertUnorderedList !== currentStates.insertUnorderedList ||
            nextStates.insertOrderedList !== currentStates.insertOrderedList ||
            nextStates.h1 !== currentStates.h1 ||
            nextStates.h2 !== currentStates.h2 ||
            nextStates.h3 !== currentStates.h3;

        if (hasChanged) {
            setFormatStates(nextStates);
        }
    }, [])

    const applyHeading = (tag: 'h1' | 'h2' | 'h3') => {
        if (typeof document === 'undefined') return
        const selection = window.getSelection()
        if (!selection || selection.rangeCount === 0) return

        let isCurrentHeadingActive = false
        let node = selection.getRangeAt(0).startContainer
        while (node && node !== document.body) {
            if (node.nodeName.toLowerCase() === tag) {
                isCurrentHeadingActive = true
                break
            }
            node = node.parentNode as Node
        }

        if (isCurrentHeadingActive) {
            document.execCommand('formatBlock', false, '<p>')
        } else {
            document.execCommand('formatBlock', false, `<${tag}>`)
        }
        updateFormatStates()
    }

    const applyFormat = (command: string, value: string = '') => {
        document.execCommand(command, false, value)
        updateFormatStates()
    }

    // Register selection change listener to update format toolbar buttons state
    useEffect(() => {
        let frameId: number;
        const handler = () => {
            if (!isKeyboardToolbarVisible) return;
            cancelAnimationFrame(frameId);
            frameId = requestAnimationFrame(() => {
                updateFormatStates();
            });
        }
        document.addEventListener('selectionchange', handler)
        return () => {
            cancelAnimationFrame(frameId);
            document.removeEventListener('selectionchange', handler);
        }
    }, [isKeyboardToolbarVisible, updateFormatStates])

    const moveBlock = useCallback((index: number, direction: 'up' | 'down') => {
        setBlocks(prev => {
            const newIndex = direction === 'up' ? index - 1 : index + 1
            if (newIndex < 0 || newIndex >= prev.length) return prev

            const newBlocks = [...prev]
            const temp = newBlocks[index]
            newBlocks[index] = newBlocks[newIndex]
            newBlocks[newIndex] = temp
            return newBlocks
        })
    }, [])

    // Safety check for translations
    const langSection = translations[language] || translations.en
    const t = langSection.common || translations.en.common
    const noteTranslations = langSection.pages?.notes || translations.en.pages.notes

    const titleInputRef = useRef<HTMLInputElement>(null)

    useEffect(() => {
        // We will autofocus the text body instead of the title based on the user's request.
        // The title auto-focus effect has been removed.
    }, [])

    useEffect(() => {
        console.log("NoteEditor mounted for note:", note.id)
    }, [note.id])

    const titleRef = useRef(title)
    const blocksRef = useRef(blocks)
    titleRef.current = title
    blocksRef.current = blocks
    const skipSaveRef = useRef(false)
    const lastSavedValuesRef = useRef({ title: note.title, blocks: note.blocks || [] })

    const handleCloseRef = useRef<() => void>(undefined)
    handleCloseRef.current = () => {
        const initialHadContent = (note.blocks && note.blocks.length > 0) || (typeof note.title === 'string' && note.title.trim() !== '');
        if (isNoteEmpty(titleRef.current, blocksRef.current) && !initialHadContent) {
            skipSaveRef.current = true
            deleteNote(note.id)
            showToast(lt(language, "Nota vacía eliminada", "Empty note deleted"), "info")
        }
        onClose()
    }

    // Save on unmount or when the window/app is closed (unload/beforeunload)
    useEffect(() => {
        const hasUnsavedChanges = () => {
            return titleRef.current !== lastSavedValuesRef.current.title ||
                JSON.stringify(blocksRef.current) !== JSON.stringify(lastSavedValuesRef.current.blocks)
        }

        const handleUnload = () => {
            if (skipSaveRef.current) return
            if (hasUnsavedChanges()) {
                const initialHadContent = (note.blocks && note.blocks.length > 0) || (typeof note.title === 'string' && note.title.trim() !== '');
                if (isNoteEmpty(titleRef.current, blocksRef.current) && !initialHadContent) {
                    deleteNote(note.id)
                } else {
                    updateNote(note.id, titleRef.current, blocksRef.current)
                }
                lastSavedValuesRef.current = { title: titleRef.current, blocks: blocksRef.current }
            }
        }

        window.addEventListener('beforeunload', handleUnload)
        window.addEventListener('pagehide', handleUnload)

        return () => {
            handleUnload()
            window.removeEventListener('beforeunload', handleUnload)
            window.removeEventListener('pagehide', handleUnload)
        }
    }, [note.id])

    // Debounce save (Auto-save) after 1 second of inactivity so Zustand/sync always sees fresh edits
    useEffect(() => {
        lastLocalEditTsRef.current = Date.now();
        if (typeof window !== 'undefined') {
            (window as any).__mynotesLastNoteKeystrokeAt = Date.now();
        }
        const timeout = setTimeout(() => {
            handleSave(true)
        }, 1000)
        return () => clearTimeout(timeout)
    }, [blocks, title, note.id])

    const handleSave = async (isAuto = false) => {
        if (isAuto) {
            const changed =
                title !== lastSavedValuesRef.current.title ||
                JSON.stringify(blocks) !== JSON.stringify(lastSavedValuesRef.current.blocks)
            if (!changed) return
        }
        if (!isAuto) setIsSaving(true)

        lastOwnSaveTsRef.current = Date.now()
        updateNote(note.id, title, blocks)
        lastSavedValuesRef.current = { title, blocks }

        if (!isAuto) {
            // Artificial delay for feedback if manual
            await new Promise(r => setTimeout(r, 500))
            setIsSaving(false)
            setLastSaved(new Date().toLocaleTimeString())
            showToast(lt(language, "Nota guardada", "Note saved"), "success")

            // Clear "Saved" feedback after 3s
            setTimeout(() => setLastSaved(null), 3000)
        }
    }

    const scrollToBlock = (blockId: string) => {
        setTimeout(() => {
            const element = document.getElementById(`block-${blockId}`);
            if (element) {
                element.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
        }, 150);
    }

    const addBlock = (type: BlockType, afterBlockId?: string | null) => {
        const newBlock: NoteBlock = {
            id: Math.random().toString(36).substring(7),
            type,
            content: getDefaultContent(type),
            lastUpdated: Date.now()
        }

        const currentActiveId = afterBlockId || activeBlockId
        if (currentActiveId) {
            const index = blocks.findIndex(b => b.id === currentActiveId)
            if (index !== -1) {
                const newBlocks = [...blocks]
                const insertIndex = type === 'separator' ? index : index + 1
                newBlocks.splice(insertIndex, 0, newBlock)
                setBlocks(newBlocks)
                scrollToBlock(newBlock.id)
                return
            }
        }

        setBlocks([...blocks, newBlock])
        scrollToBlock(newBlock.id)
    }

    const updateBlock = useCallback((id: string, content: any, extraProps?: any) => {
        const now = Date.now();
        const next = blocksRef.current.map(b => b.id === id ? { ...b, content, ...extraProps, lastUpdated: now } : b);
        blocksRef.current = next;
        recordHistorySnapshot(titleRef.current, next);
        setBlocks(next);
    }, [recordHistorySnapshot])

    const [blockToDelete, setBlockToDelete] = useState<string | null>(null)

    const confirmRemoveBlock = useCallback((id: string) => {
        const next = blocksRef.current.filter(b => b.id !== id);
        blocksRef.current = next;
        recordHistorySnapshot(titleRef.current, next);
        setBlocks(next);
    }, [recordHistorySnapshot])

    const removeBlock = useCallback((id: string) => {
        setBlockToDelete(id)
    }, [])

    const handleWrapperFocus = useCallback((id: string, type: BlockType) => {
        setActiveBlockId(id);
        if (type === 'text' || type === 'task-list' || type === 'table') {
            setIsKeyboardToolbarVisible(true);
            setTimeout(updateFormatStates, 50);
        } else {
            setIsKeyboardToolbarVisible(false);
        }
    }, [updateFormatStates]);

    const handleWrapperBlur = useCallback((_currentTarget: HTMLElement) => {
        // Mobile soft keyboards (Gboard/Samsung), autocorrect suggestion taps, and scroll gestures
        // trigger transient blur events. We keep the toolbar visible while editing to prevent it from disappearing.
    }, []);

    const handleImageClick = useCallback((url: string) => {
        setFullscreenImageUrl(url);
    }, [])

    const getDefaultContent = (type: BlockType) => {
        switch (type) {
            case 'text': return ''
            case 'task-list': return [{ id: '1', text: 'New Item', checked: false }]
            case 'table': return { headers: ['Col 1', 'Col 2'], rows: [['', '']] }
            case 'image': return '' // URL
            case 'drawing': return '' // Data URL
            case 'file': return { url: '', name: '', type: '' }
            case 'video': return { url: '', name: '', type: '' }
            case 'audio': return { url: '', name: '', type: '', duration: 0 }
            default: return ''
        }
    }

    if (!mounted || typeof document === "undefined") return null;

    return createPortal(
        <div
            className={`fixed inset-0 z-[99999] bg-black/60 ${scrimBlur ? "backdrop-blur-xl" : ""} flex items-center justify-center p-4 animate-in fade-in duration-200`}
            style={scrimBlur ? {
                backdropFilter: 'blur(20px) saturate(1.2)',
                WebkitBackdropFilter: 'blur(20px) saturate(1.2)'
            } : undefined}
        >
            <div className="w-full max-w-4xl h-[90vh] bg-white dark:bg-[#0c0c0e] border border-zinc-200 dark:border-white/10 rounded-2xl flex flex-col relative overflow-hidden shadow-2xl animate-note-expand-in">

                {/* PREMIUM GLASS HEADER - Floating above content with bar-top progressive blur & dead zone */}
                <GlassSurface
                    ref={headerGlassRef}
                    variant="bar-top"
                    className="absolute top-0 inset-x-0 z-40 select-none"
                    style={{ position: "absolute", top: 0, left: 0, right: 0, zIndex: 40 }}
                    onPointerDown={(e: React.PointerEvent) => e.stopPropagation()}
                    onClick={(e: React.MouseEvent) => e.stopPropagation()}
                >
                    <div className={`transition-all duration-300 ease-in-out overflow-hidden ${showHeader
                        ? (isLandscape ? 'max-h-16 opacity-100 py-2 px-6' : 'max-h-48 opacity-100 px-6 py-3 md:px-8 md:py-5')
                        : 'max-h-0 opacity-0 py-0 border-none pointer-events-none'
                        }`}>
                        {isLandscape ? (
                            /* Landscape Combined Header */
                            <div className="flex items-center justify-between gap-3 h-10">
                                <div className="flex items-center gap-2 overflow-hidden flex-1">
                                    <StickyNote className="w-5 h-5 text-primary shrink-0" />
                                    <span className="hidden sm:inline text-[10px] md:text-xs font-bold uppercase tracking-widest text-muted-foreground shrink-0">{lt(language, 'Nota:', 'Note:')}</span>
                                    <input
                                        ref={titleInputRef}
                                        className="text-base md:text-lg font-bold bg-transparent border-none outline-none placeholder:text-muted-foreground/30 dark:placeholder:text-white/40 flex-1 min-w-[85px] tracking-tight text-foreground"
                                        value={title}
                                        onChange={(e) => setTitle(e.target.value)}
                                        placeholder={noteTranslations.untitled || "Untitled Note"}
                                    />
                                </div>

                                {/* Toolbar Buttons Embedded in Landscape Header */}
                                <div className="flex items-center gap-1 px-2 bg-white/5 rounded-full border border-white/5 py-0.5">
                                    <button
                                        onMouseDown={(e) => e.preventDefault()}
                                        onClick={handleUndo}
                                        disabled={!canUndo}
                                        className="p-1 text-muted-foreground hover:text-foreground hover:bg-white/5 active:scale-75 active:-rotate-45 active:bg-primary/20 disabled:opacity-30 disabled:pointer-events-none rounded-full transition-all duration-200"
                                        title={lt(language, "Deshacer", "Undo")}
                                    >
                                        <Undo2 className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                        onMouseDown={(e) => e.preventDefault()}
                                        onClick={handleRedo}
                                        disabled={!canRedo}
                                        className="p-1 text-muted-foreground hover:text-foreground hover:bg-white/5 active:scale-75 active:rotate-45 active:bg-primary/20 disabled:opacity-30 disabled:pointer-events-none rounded-full transition-all duration-200"
                                        title={lt(language, "Rehacer", "Redo")}
                                    >
                                        <Redo2 className="w-3.5 h-3.5" />
                                    </button>
                                    <div className="w-[1px] h-3.5 bg-zinc-300 dark:bg-white/10 mx-0.5" />
                                    <button onClick={() => addBlock('text')} className="p-1 text-muted-foreground hover:text-foreground hover:bg-white/5 rounded-full transition-all" title={lt(language, "Texto", "Text")}>
                                        <Type className="w-3.5 h-3.5" />
                                    </button>
                                    <button onClick={() => addBlock('task-list')} className="p-1 text-muted-foreground hover:text-foreground hover:bg-white/5 rounded-full transition-all" title={lt(language, "Lista", "Task List")}>
                                        <CheckSquare className="w-3.5 h-3.5" />
                                    </button>
                                    <button onClick={() => addBlock('table')} className="p-1 text-muted-foreground hover:text-foreground hover:bg-white/5 rounded-full transition-all" title={lt(language, "Tabla", "Table")}>
                                        <TableIcon className="w-3.5 h-3.5" />
                                    </button>
                                    <button onClick={() => addBlock('image')} className="p-1 text-muted-foreground hover:text-foreground hover:bg-white/5 rounded-full transition-all" title={lt(language, "Imagen", "Image")}>
                                        <ImageIcon className="w-3.5 h-3.5" />
                                    </button>
                                    <button onClick={() => addBlock('video')} className="p-1 text-muted-foreground hover:text-foreground hover:bg-white/5 rounded-full transition-all" title={lt(language, "Video", "Video")}>
                                        <Film className="w-3.5 h-3.5" />
                                    </button>
                                    <button onClick={() => addBlock('drawing')} className="p-1 text-muted-foreground hover:text-foreground hover:bg-white/5 rounded-full transition-all" title={lt(language, "Dibujo", "Drawing")}>
                                        <PenTool className="w-3.5 h-3.5" />
                                    </button>
                                    <button onClick={() => addBlock('file')} className="p-1 text-muted-foreground hover:text-foreground hover:bg-white/5 rounded-full transition-all" title={lt(language, "Archivo", "File")}>
                                        <Paperclip className="w-3.5 h-3.5" />
                                    </button>
                                    <button onClick={() => addBlock('audio')} className="p-1 text-muted-foreground hover:text-foreground hover:bg-white/5 rounded-full transition-all" title={lt(language, "Nota de voz", "Voice note")}>
                                        <Mic className="w-3.5 h-3.5" />
                                    </button>
                                    <button onClick={() => addBlock('separator')} className="p-1 text-muted-foreground hover:text-foreground hover:bg-white/5 rounded-full transition-all" title={lt(language, "Separador", "Separator")}>
                                        <SeparatorHorizontal className="w-3.5 h-3.5" />
                                    </button>
                                </div>

                                <div className="flex items-center gap-2 shrink-0">
                                    <button
                                        onClick={() => handleSave()}
                                        disabled={isSaving}
                                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full transition-all text-xs font-bold shadow-lg ${lastSaved
                                            ? 'bg-green-500/20 text-green-400 border border-green-500/30'
                                            : 'bg-primary text-primary-foreground hover:opacity-90 active:scale-95 shadow-primary/20'
                                            }`}
                                    >
                                        <span>{isSaving ? '...' : lastSaved ? (lt(language, 'Guardado', 'Saved')) : (lt(language, 'Guardar', 'Save'))}</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={async () => {
                                            try {
                                                const isDark = typeof document !== "undefined" && document.documentElement.classList.contains("dark")
                                                await shareNoteToWhatsApp({ ...note, title, blocks }, isDark)
                                            } catch {
                                                showToast(lt(language, "No se pudo compartir por WhatsApp", "Could not share via WhatsApp"), "error")
                                            }
                                        }}
                                        className="p-1.5 rounded-full bg-white/5 text-muted-foreground hover:bg-white/10 transition-all border border-white/10 active:scale-95 cursor-pointer"
                                        title={lt(language, "Enviar por WhatsApp", "Send via WhatsApp")}
                                    >
                                        <WhatsAppIcon className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setShowShareModal(true)}
                                        className="p-1.5 rounded-full bg-white/5 text-muted-foreground hover:bg-white/10 transition-all border border-white/10 active:scale-95"
                                        title={lt(language, "Compartir nota", "Share note")}
                                    >
                                        <Share2 className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                        onClick={() => setIsDeleting(true)}
                                        className="p-1.5 hover:bg-red-500/10 text-muted-foreground hover:text-red-400 rounded-full transition-colors active:scale-95"
                                    >
                                        <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                    <button onClick={() => handleCloseRef.current?.()} className="p-1.5 hover:bg-white/10 rounded-full transition-colors active:scale-95">
                                        <X className="w-4 h-4" />
                                    </button>
                                </div>
                            </div>
                        ) : (
                            /* Portrait Standard Header */
                            <div className="flex flex-col gap-3">
                                <div className="flex items-center justify-between gap-2 w-full">
                                    <div className="flex items-center gap-2 md:gap-3 text-muted-foreground overflow-hidden flex-1 mr-2">
                                        <StickyNote className="w-5 h-5 text-primary shrink-0" />
                                        <input
                                            ref={titleInputRef}
                                            className="text-base md:text-xl font-bold bg-transparent border-none outline-none placeholder:text-muted-foreground/30 dark:placeholder:text-white/40 flex-1 min-w-0 tracking-tight text-foreground"
                                            value={title}
                                            onChange={(e) => setTitle(e.target.value)}
                                            placeholder={noteTranslations.untitled || "Untitled Note"}
                                        />
                                    </div>
                                    <div className="flex items-center gap-1 md:gap-2.5 shrink-0">
                                        <button
                                            onClick={() => handleSave()}
                                            disabled={isSaving}
                                            className={`flex items-center gap-1.5 md:gap-2 px-3 md:px-6 py-1.5 md:py-2 rounded-full transition-all text-xs md:text-sm font-bold shadow-lg ${lastSaved
                                                ? 'bg-green-500/20 text-green-400 border border-green-500/30'
                                                : 'bg-primary text-primary-foreground hover:opacity-90 active:scale-95 shadow-primary/20'
                                                }`}
                                        >
                                            <span className="hidden xs:inline">{isSaving ? langSection.common.saving : lastSaved ? langSection.common.saved : langSection.common.save}</span>
                                            <span className="xs:hidden inline">{isSaving ? '...' : langSection.common.save}</span>
                                        </button>
                                        <button
                                            type="button"
                                            onClick={async () => {
                                                try {
                                                    const isDark = typeof document !== "undefined" && document.documentElement.classList.contains("dark")
                                                    await shareNoteToWhatsApp({ ...note, title, blocks }, isDark)
                                                } catch {
                                                    showToast(lt(language, "No se pudo compartir por WhatsApp", "Could not share via WhatsApp"), "error")
                                                }
                                            }}
                                            className="p-1.5 md:p-2.5 rounded-full bg-white/5 text-muted-foreground hover:bg-white/10 transition-all border border-white/10 active:scale-95 cursor-pointer"
                                            title={lt(language, "Enviar por WhatsApp", "Send via WhatsApp")}
                                        >
                                            <WhatsAppIcon className="w-4 h-4 md:w-5 md:h-5" />
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setShowShareModal(true)}
                                            className="p-1.5 md:p-2.5 rounded-full bg-white/5 text-muted-foreground hover:bg-white/10 transition-all border border-white/10 active:scale-95"
                                            title={lt(language, "Compartir nota", "Share note")}
                                        >
                                            <Share2 className="w-4 h-4 md:w-5 md:h-5" />
                                        </button>
                                        <button
                                            onClick={() => setIsDeleting(true)}
                                            className="p-1.5 md:p-2.5 hover:bg-red-500/10 text-muted-foreground hover:text-red-400 rounded-full transition-colors active:scale-95"
                                        >
                                            <Trash2 className="w-4 h-4 md:w-5 md:h-5" />
                                        </button>
                                        <button onClick={() => handleCloseRef.current?.()} className="p-1.5 md:p-2.5 hover:bg-white/10 rounded-full transition-colors active:scale-95 ml-0.5 md:ml-2">
                                            <X className="w-5 h-5 md:w-6 md:h-6" />
                                        </button>
                                    </div>
                                </div>

                                {/* Mobile Toolbar (Options) moved to the top of standard portrait header */}
                                <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-hide py-1.5 border-t border-white/5 mt-1">
                                    <ToolbarButton icon={Undo2} label={lt(language, "Deshacer", "Undo")} onClick={handleUndo} disabled={!canUndo} animDirection="ccw" />
                                    <ToolbarButton icon={Redo2} label={lt(language, "Rehacer", "Redo")} onClick={handleRedo} disabled={!canRedo} animDirection="cw" />
                                    <div className="w-[1px] h-4 bg-zinc-200 dark:bg-white/10 mx-0.5 shrink-0" />
                                    <ToolbarButton icon={Type} label={lt(language, "Texto", "Text")} onClick={() => addBlock('text')} />
                                    <ToolbarButton icon={CheckSquare} label={lt(language, "Lista", "Task List")} onClick={() => addBlock('task-list')} />
                                    <ToolbarButton icon={TableIcon} label={lt(language, "Tabla", "Table")} onClick={() => addBlock('table')} />
                                    <ToolbarButton icon={ImageIcon} label={lt(language, "Imagen", "Image")} onClick={() => addBlock('image')} />
                                    <ToolbarButton icon={Film} label={lt(language, "Video", "Video")} onClick={() => addBlock('video')} />
                                    <ToolbarButton icon={PenTool} label={lt(language, "Dibujo", "Drawing")} onClick={() => addBlock('drawing')} />
                                    <ToolbarButton icon={Paperclip} label={lt(language, "Archivo", "File")} onClick={() => addBlock('file')} />
                                    <ToolbarButton icon={Mic} label={lt(language, "Nota de voz", "Voice note")} onClick={() => addBlock('audio')} />
                                    <ToolbarButton icon={SeparatorHorizontal} label={lt(language, "Separador", "Separator")} onClick={() => addBlock('separator')} />
                                </div>
                            </div>
                        )}
                    </div>
                </GlassSurface>

                {/* Content - Scrolls underneath the floating glass header */}
                <div
                    ref={contentContainerRef}
                    onScroll={handleContentScroll}
                    className={`flex-1 overflow-y-auto px-6 md:px-8 pb-10 space-y-4 note-font-container overscroll-contain [webkit-overflow-scrolling:touch] [transform:translateZ(0)] ${
                        isLandscape ? 'pt-16' : 'pt-28 md:pt-32'
                    }`}
                >

                    {blocks.length === 0 && (
                        <div className="text-center text-muted-foreground mt-20 italic">
                            {lt(language, "Comienza añadiendo un bloque desde la barra superior.", "Start by adding a block from the toolbar above.")}
                        </div>
                    )}
                    <div className="space-y-4 w-full">
                        {blocks.filter(b => b && typeof b === 'object' && b.id).map((block, idx) => (
                            <BlockWrapper
                                key={block.id}
                                block={block}
                                idx={idx}
                                isFirst={idx === 0}
                                isLast={idx === blocks.length - 1}
                                language={language}
                                moveBlock={moveBlock}
                                removeBlock={removeBlock}
                                updateBlock={updateBlock}
                                handleImageClick={handleImageClick}
                                handleWrapperFocus={handleWrapperFocus}
                                handleWrapperBlur={handleWrapperBlur}
                                autoFocus={idx === 0 && note.title === ''}
                                noteId={note.id}
                            />
                        ))}
                    </div>
                </div>
            </div>
            {/* Floating Live Dictation Button (bottom-right) / Minimalist Sound Wave Pill */}
            <FloatingLiveDictationButton
                language={language}
                onInterimText={(interim) => {
                    const resolveTargetEditable = (): { editable: HTMLElement; blockId: string | null } | null => {
                        const existingSpan = contentContainerRef.current?.querySelector('[data-dictate-interim="1"]') as HTMLSpanElement | null
                        if (existingSpan) {
                            const ed = existingSpan.closest('[contenteditable="true"]') as HTMLElement | null
                            const wrap = ed?.closest('[id^="block-"]') as HTMLElement | null
                            if (ed) return { editable: ed, blockId: wrap ? wrap.id.replace(/^block-/, '') : null }
                        }
                        if (savedCaretRangeRef.current) {
                            const node = savedCaretRangeRef.current.commonAncestorContainer
                            const el = node.nodeType === Node.ELEMENT_NODE ? (node as HTMLElement) : node.parentElement
                            const ed = el?.closest('[contenteditable="true"]') as HTMLElement | null
                            if (ed && ed.isConnected && (!contentContainerRef.current || contentContainerRef.current.contains(ed))) {
                                const wrap = ed.closest('[id^="block-"]') as HTMLElement | null
                                return { editable: ed, blockId: wrap ? wrap.id.replace(/^block-/, '') : savedCaretBlockIdRef.current }
                            }
                        }
                        const preferredBlockId = savedCaretBlockIdRef.current || activeBlockId
                        const preferredTextBlock = preferredBlockId ? blocks.find((b) => b.id === preferredBlockId && b.type === 'text') : null
                        const fallbackTextBlock = preferredTextBlock || [...blocks].reverse().find((b) => b.type === 'text')
                        if (fallbackTextBlock) {
                            const wrap = document.getElementById(`block-${fallbackTextBlock.id}`)
                            const ed = wrap?.querySelector('[contenteditable="true"]') as HTMLElement | null
                            if (ed) return { editable: ed, blockId: fallbackTextBlock.id }
                        }
                        return null
                    }

                    let span = contentContainerRef.current?.querySelector('[data-dictate-interim="1"]') as HTMLSpanElement | null
                    if (!interim) {
                        span?.remove()
                        return
                    }
                    const target = resolveTargetEditable()
                    if (!target) return
                    const { editable } = target

                    if (!span) {
                        span = document.createElement('span')
                        span.setAttribute('data-dictate-interim', '1')
                        span.style.opacity = '0.55'
                        const range = savedCaretRangeRef.current
                        if (range && editable.contains(range.startContainer)) {
                            range.deleteContents()
                            range.insertNode(span)
                        } else {
                            editable.appendChild(span)
                        }
                    }
                    const prevText = span.previousSibling?.textContent || ''
                    const needsSpace = prevText.length > 0 && !/\s$/.test(prevText)
                    span.textContent = (needsSpace ? ' ' : '') + interim
                }}
                onFinalText={(finalChunk) => {
                    const clean = finalChunk.trim()
                    const existingSpan = contentContainerRef.current?.querySelector('[data-dictate-interim="1"]') as HTMLSpanElement | null
                    if (!clean) {
                        existingSpan?.remove()
                        return
                    }

                    const finalizeInEditable = (editable: HTMLElement, blockId: string | null) => {
                        const textNode = document.createTextNode(`${clean} `)
                        if (existingSpan && editable.contains(existingSpan)) {
                            const prevText = existingSpan.previousSibling?.textContent || ''
                            if (prevText.length > 0 && !/\s$/.test(prevText)) {
                                textNode.nodeValue = ` ${clean} `
                            }
                            existingSpan.replaceWith(textNode)
                        } else if (savedCaretRangeRef.current && editable.contains(savedCaretRangeRef.current.startContainer)) {
                            const range = savedCaretRangeRef.current
                            const prevText = range.startContainer.textContent?.slice(0, range.startOffset) || ''
                            if (prevText.length > 0 && !/\s$/.test(prevText)) {
                                textNode.nodeValue = ` ${clean} `
                            }
                            range.deleteContents()
                            range.insertNode(textNode)
                        } else {
                            const prevText = editable.textContent || ''
                            if (prevText.length > 0 && !/\s$/.test(prevText)) {
                                textNode.nodeValue = ` ${clean} `
                            }
                            editable.appendChild(textNode)
                        }
                        const nextRange = document.createRange()
                        nextRange.setStartAfter(textNode)
                        nextRange.collapse(true)
                        savedCaretRangeRef.current = nextRange.cloneRange()
                        savedCaretBlockIdRef.current = blockId
                        if (blockId) {
                            updateBlock(blockId, editable.innerHTML)
                        }
                    }

                    if (existingSpan) {
                        const ed = existingSpan.closest('[contenteditable="true"]') as HTMLElement | null
                        const wrap = ed?.closest('[id^="block-"]') as HTMLElement | null
                        if (ed) {
                            finalizeInEditable(ed, wrap ? wrap.id.replace(/^block-/, '') : savedCaretBlockIdRef.current)
                            return
                        }
                        existingSpan.remove()
                    }

                    if (savedCaretRangeRef.current) {
                        const node = savedCaretRangeRef.current.commonAncestorContainer
                        const el = node.nodeType === Node.ELEMENT_NODE ? (node as HTMLElement) : node.parentElement
                        const ed = el?.closest('[contenteditable="true"]') as HTMLElement | null
                        if (ed && ed.isConnected && (!contentContainerRef.current || contentContainerRef.current.contains(ed))) {
                            const wrap = ed.closest('[id^="block-"]') as HTMLElement | null
                            finalizeInEditable(ed, wrap ? wrap.id.replace(/^block-/, '') : savedCaretBlockIdRef.current)
                            return
                        }
                    }

                    // Fallback to preferred active text block or last text block
                    const preferredBlockId = savedCaretBlockIdRef.current || activeBlockId
                    const activeTextBlock = preferredBlockId ? blocks.find((b) => b.id === preferredBlockId && b.type === 'text') : null
                    const targetBlock = activeTextBlock || [...blocks].reverse().find((b) => b.type === 'text')

                    if (targetBlock) {
                        const wrap = document.getElementById(`block-${targetBlock.id}`)
                        const ed = wrap?.querySelector('[contenteditable="true"]') as HTMLElement | null
                        if (ed) {
                            finalizeInEditable(ed, targetBlock.id)
                            return
                        }
                        const prevHtml = typeof targetBlock.content === 'string' ? targetBlock.content : ''
                        const sep = prevHtml && !prevHtml.endsWith(' ') && !prevHtml.endsWith('>') ? ' ' : ''
                        updateBlock(targetBlock.id, `${prevHtml}${sep}${clean} `)
                    } else {
                        const newBlock: NoteBlock = {
                            id: Math.random().toString(36).substring(7),
                            type: 'text',
                            content: `${clean} `,
                        }
                        setBlocks((prev) => [...prev, newBlock])
                    }
                }}
                onError={(msg) => showToast(msg, 'warning')}
            />
            <ConfirmationDialog
                isOpen={isDeleting}
                onClose={() => setIsDeleting(false)}
                onConfirm={() => {
                    skipSaveRef.current = true
                    deleteNote(note.id)
                    showToast(lt(language, "Nota eliminada", "Note deleted"), "info")
                    onClose()
                }}
                title={lt(language, '¿Eliminar esta nota?', 'Delete this note?')}
                message={lt(language, 'Esta nota se eliminará permanentemente.', 'This note will be permanently deleted.')}
            />

            {showShareModal && (
                <div
                    className="fixed inset-0 z-[100000] flex items-center justify-center p-4 bg-black/50"
                    onClick={() => !isSharing && setShowShareModal(false)}
                >
                    <div
                        className="w-full max-w-sm rounded-3xl bg-white dark:bg-zinc-900 border border-black/10 dark:border-white/15 shadow-2xl p-5 flex flex-col gap-3"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="flex items-center justify-between">
                            <h3 className="text-sm font-bold text-foreground">
                                {lt(language, "Compartir nota", "Share note")}
                            </h3>
                            <button
                                type="button"
                                onClick={() => setShowShareModal(false)}
                                className="p-1.5 rounded-full hover:bg-black/5 dark:hover:bg-white/10"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>

                        <button
                            type="button"
                            disabled={isSharing}
                            onClick={async () => {
                                setIsSharing(true)
                                try {
                                    if (typeof window !== "undefined") {
                                        window.dispatchEvent(new CustomEvent("mynotes:flush-active-editor"))
                                    }
                                    await shareNoteAsFile(
                                        { title, blocks, tags: note.tags },
                                        language
                                    )
                                    setShowShareModal(false)
                                } catch {
                                    showToast(lt(language, "Error al compartir archivo", "Error sharing file"), "error")
                                } finally {
                                    setIsSharing(false)
                                }
                            }}
                            className="w-full min-h-[52px] p-3.5 rounded-2xl border border-black/15 dark:border-white/15 bg-black/5 dark:bg-white/5 hover:bg-black/10 dark:hover:bg-white/10 text-left flex items-center gap-3 transition-all active:scale-[0.98]"
                        >
                            <Paperclip className="w-5 h-5 shrink-0 text-foreground" />
                            <div className="flex flex-col">
                                <span className="text-xs font-bold text-foreground">
                                    {lt(language, "Archivo MyNotes (.mynotes) — Recomendado", "MyNotes File (.mynotes) — Recommended")}
                                </span>
                                <span className="text-[11px] text-muted-foreground">
                                    {lt(language, "Al tocarlo se abre y guarda directo en MyNotes.", "Tapping it opens and saves directly in MyNotes.")}
                                </span>
                            </div>
                        </button>

                        <button
                            type="button"
                            disabled={isSharing}
                            onClick={async () => {
                                setIsSharing(true)
                                try {
                                    if (typeof window !== "undefined") {
                                        window.dispatchEvent(new CustomEvent("mynotes:flush-active-editor"))
                                    }
                                    await shareNoteAsJpg({ title, blocks }, language)
                                    setShowShareModal(false)
                                } catch {
                                    showToast(lt(language, "Error al generar imagen JPG", "Error generating JPG image"), "error")
                                } finally {
                                    setIsSharing(false)
                                }
                            }}
                            className="w-full min-h-[52px] p-3.5 rounded-2xl border border-black/10 dark:border-white/10 bg-black/[0.03] dark:bg-white/[0.03] hover:bg-black/[0.07] dark:hover:bg-white/[0.07] text-left flex items-center gap-3 transition-all active:scale-[0.98]"
                        >
                            <ImageIcon className="w-5 h-5 shrink-0 text-foreground" />
                            <div className="flex flex-col">
                                <span className="text-xs font-bold text-foreground">
                                    {lt(language, "Imagen / Foto (.jpg)", "Image / Photo (.jpg)")}
                                </span>
                                <span className="text-[11px] text-muted-foreground">
                                    {lt(language, "Ideal si la otra persona no tiene MyNotes instalado.", "Best if the recipient does not have MyNotes installed.")}
                                </span>
                            </div>
                        </button>
                    </div>
                </div>
            )}
            <ConfirmationDialog
                isOpen={blockToDelete !== null}
                onClose={() => setBlockToDelete(null)}
                onConfirm={() => {
                    if (blockToDelete) {
                        confirmRemoveBlock(blockToDelete)
                        setBlockToDelete(null)
                    }
                }}
                title={lt(language, '¿Eliminar esta sección?', 'Delete this section?')}
                message={lt(language, 'Esta sección se eliminará de la nota.', 'This section will be removed from the note.')}
            />

            {/* Keyboard Floating Toolbar */}
            <AnimatePresence>
                {isKeyboardToolbarVisible && (
                    <motion.div
                        initial={{ y: "100%", opacity: 0 }}
                        animate={{ y: 0, opacity: 1 }}
                        exit={{ y: "100%", opacity: 0 }}
                        transition={{ type: "spring", damping: 26, stiffness: 320 }}
                        style={{ bottom: `${viewportOffset}px` }}
                        className="fixed left-0 right-0 z-50 bg-white/95 dark:bg-zinc-950/95 backdrop-blur-md border-t border-zinc-200 dark:border-white/10 p-2 flex items-center justify-between shadow-2xl"
                    >
                        <div className="flex-1 flex items-center gap-1.5 overflow-x-auto scrollbar-hide py-0.5 pr-2">
                            {/* Undo / Redo Group */}
                            <button
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={handleUndo}
                                disabled={!canUndo}
                                className="p-1.5 rounded-md text-zinc-700 dark:text-white/70 hover:bg-zinc-100 dark:hover:bg-white/10 active:scale-75 active:-rotate-45 active:bg-primary/20 disabled:opacity-30 disabled:pointer-events-none transition-all duration-200 shrink-0"
                                title={lt(language, "Deshacer", "Undo")}
                            >
                                <Undo2 className="w-4 h-4" />
                            </button>
                            <button
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={handleRedo}
                                disabled={!canRedo}
                                className="p-1.5 rounded-md text-zinc-700 dark:text-white/70 hover:bg-zinc-100 dark:hover:bg-white/10 active:scale-75 active:rotate-45 active:bg-primary/20 disabled:opacity-30 disabled:pointer-events-none transition-all duration-200 shrink-0"
                                title={lt(language, "Rehacer", "Redo")}
                            >
                                <Redo2 className="w-4 h-4" />
                            </button>
                            <div className="w-[1px] h-5 bg-zinc-200 dark:bg-white/10 mx-1 shrink-0" />

                            {/* Block Management Group */}
                            {activeBlockId && (
                                <>
                                    <button
                                        onMouseDown={(e) => {
                                            e.preventDefault();
                                            const idx = blocks.findIndex(b => b.id === activeBlockId);
                                            if (idx > 0) moveBlock(idx, 'up');
                                        }}
                                        disabled={blocks.findIndex(b => b.id === activeBlockId) === 0}
                                        className="p-1.5 rounded-md text-zinc-700 dark:text-white/70 hover:bg-zinc-100 dark:hover:bg-white/10 disabled:opacity-30 disabled:pointer-events-none transition-all active:scale-95 shrink-0"
                                        title={lt(language, "Subir Bloque", "Move Block Up")}
                                    >
                                        <ChevronUp className="w-4 h-4" />
                                    </button>
                                    <button
                                        onMouseDown={(e) => {
                                            e.preventDefault();
                                            const idx = blocks.findIndex(b => b.id === activeBlockId);
                                            if (idx !== -1 && idx < blocks.length - 1) moveBlock(idx, 'down');
                                        }}
                                        disabled={blocks.findIndex(b => b.id === activeBlockId) === blocks.length - 1}
                                        className="p-1.5 rounded-md text-zinc-700 dark:text-white/70 hover:bg-zinc-100 dark:hover:bg-white/10 disabled:opacity-30 disabled:pointer-events-none transition-all active:scale-95 shrink-0"
                                        title={lt(language, "Bajar Bloque", "Move Block Down")}
                                    >
                                        <ChevronDown className="w-4 h-4" />
                                    </button>
                                    <button
                                        onMouseDown={(e) => {
                                            e.preventDefault();
                                            if (activeBlockId) {
                                                removeBlock(activeBlockId);
                                                setActiveBlockId(null);
                                                setIsKeyboardToolbarVisible(false);
                                            }
                                        }}
                                        className="p-1.5 rounded-md text-red-500 hover:bg-red-500/10 transition-all active:scale-95 shrink-0"
                                        title={lt(language, "Eliminar Bloque", "Delete Block")}
                                    >
                                        <Trash2 className="w-4 h-4" />
                                    </button>
                                    <div className="w-[1px] h-5 bg-zinc-200 dark:bg-white/10 mx-1 shrink-0" />
                                </>
                            )}

                            {/* Headings Group */}
                            <button
                                onMouseDown={(e) => {
                                    e.preventDefault();
                                    applyHeading('h1');
                                }}
                                className={`px-3 py-1.5 rounded-md text-xs font-extrabold transition-all active:scale-95 shrink-0 ${formatStates.h1
                                    ? "bg-zinc-200 text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100 border border-zinc-300 dark:border-zinc-700 font-bold"
                                    : "text-zinc-700 dark:text-white/70 hover:bg-zinc-100 dark:hover:bg-white/10"
                                    }`}
                                title="H1"
                            >
                                H1
                            </button>
                            <button
                                onMouseDown={(e) => {
                                    e.preventDefault();
                                    applyHeading('h2');
                                }}
                                className={`px-3 py-1.5 rounded-md text-xs font-bold transition-all active:scale-95 shrink-0 ${formatStates.h2
                                    ? "bg-zinc-200 text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100 border border-zinc-300 dark:border-zinc-700 font-bold"
                                    : "text-zinc-700 dark:text-white/70 hover:bg-zinc-100 dark:hover:bg-white/10"
                                    }`}
                                title="H2"
                            >
                                H2
                            </button>
                            <button
                                onMouseDown={(e) => {
                                    e.preventDefault();
                                    applyHeading('h3');
                                }}
                                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-all active:scale-95 shrink-0 ${formatStates.h3
                                    ? "bg-zinc-200 text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100 border border-zinc-300 dark:border-zinc-700 font-bold"
                                    : "text-zinc-700 dark:text-white/70 hover:bg-zinc-100 dark:hover:bg-white/10"
                                    }`}
                                title="H3"
                            >
                                H3
                            </button>

                            <div className="w-[1px] h-5 bg-zinc-200 dark:bg-white/10 mx-1 shrink-0" />

                            {/* Formatting Group */}
                            <FormatButton icon={Bold} label="Negrita" onClick={() => applyFormat('bold')} active={formatStates.bold} />
                            <FormatButton icon={Italic} label="Cursiva" onClick={() => applyFormat('italic')} active={formatStates.italic} />
                            <FormatButton icon={Underline} label="Subrayado" onClick={() => applyFormat('underline')} active={formatStates.underline} />

                            <FontDropdown language={language} applyFormat={applyFormat} />

                            <div className="w-[1px] h-5 bg-zinc-200 dark:bg-white/10 mx-1 shrink-0" />

                            {/* Alignment Group */}
                            <FormatButton icon={AlignLeft} label="Alinear Izquierda" onClick={() => applyFormat('justifyLeft')} active={formatStates.justifyLeft} />
                            <FormatButton icon={AlignCenter} label="Centrar" onClick={() => applyFormat('justifyCenter')} active={formatStates.justifyCenter} />
                            <FormatButton icon={AlignRight} label="Alinear Derecha" onClick={() => applyFormat('justifyRight')} active={formatStates.justifyRight} />

                            <div className="w-[1px] h-5 bg-zinc-200 dark:bg-white/10 mx-1 shrink-0" />

                            {/* Lists Group */}
                            <FormatButton icon={List} label="Viñetas" onClick={() => applyFormat('insertUnorderedList')} active={formatStates.insertUnorderedList} />
                            <FormatButton icon={ListOrdered} label="Numeración" onClick={() => applyFormat('insertOrderedList')} active={formatStates.insertOrderedList} />
                            <FormatButton
                                icon={Pilcrow}
                                label={compactParagraphs ? lt(language, "Restaurar espacio entre párrafos", "Restore paragraph spacing") : lt(language, "Quitar espacio entre párrafos", "Remove paragraph spacing")}
                                onClick={() => setCompactParagraphs(prev => !prev)}
                                active={compactParagraphs}
                            />

                            <div className="w-[1px] h-5 bg-zinc-200 dark:bg-white/10 mx-1 shrink-0" />

                            {/* Inline Media & Elements Group */}
                            <InlineImageButton language={language} />
                            <InlineVideoButton language={language} />
                            <InlineFileButton language={language} />
                            <InlineVoiceRecordButton language={language} />
                            <InlineDictateButton language={language} />
                            <InlineTableButton language={language} onInsertBlock={() => addBlock('table', activeBlockId)} />
                            <InlineTaskButton language={language} />
                            <InlineSeparatorButton language={language} />

                            <div className="w-[1px] h-5 bg-zinc-200 dark:bg-white/10 mx-1 shrink-0" />

                            {/* Highlighters Group */}
                            <span className="text-[9px] uppercase font-bold text-zinc-500 dark:text-white/40 tracking-wider shrink-0 mr-1">{lt(language, "Resaltar:", "Highlight:")}</span>
                            <HighlightButton color="#fef08a" label={lt(language, "Amarillo", "Yellow")} onClick={() => applyFormat('backColor', '#fef08a')} />
                            <HighlightButton color="#bbf7d0" label={lt(language, "Verde", "Green")} onClick={() => applyFormat('backColor', '#bbf7d0')} />
                            <HighlightButton color="#bfdbfe" label={lt(language, "Azul", "Blue")} onClick={() => applyFormat('backColor', '#bfdbfe')} />
                            <HighlightButton color="#fecaca" label={lt(language, "Rojo", "Red")} onClick={() => applyFormat('backColor', '#fecaca')} />
                            <HighlightButton color="#e9d5ff" label={lt(language, "Morado", "Purple")} onClick={() => applyFormat('backColor', '#e9d5ff')} />
                            <FormatButton icon={Eraser} label={lt(language, "Borrar", "Clear")} onClick={() => applyFormat('backColor', 'transparent')} />
                        </div>

                        {/* Close Button */}
                        <button
                            onClick={() => {
                                (document.activeElement as HTMLElement)?.blur();
                                setIsKeyboardToolbarVisible(false);
                            }}
                            className="p-1.5 rounded-md hover:bg-zinc-100 dark:hover:bg-white/10 text-zinc-700 dark:text-white/70 hover:text-zinc-900 dark:hover:text-white transition-all active:scale-95 shrink-0 ml-1 border-l border-zinc-200 dark:border-white/10 pl-2.5"
                            title="Cerrar"
                        >
                            <X className="w-5 h-5" />
                        </button>
                    </motion.div>
                )}
            </AnimatePresence>
            {fullscreenImageUrl && (
                <div
                    className="fixed inset-0 z-[100100] flex items-center justify-center p-3 sm:p-6 overflow-hidden animate-in fade-in duration-200 select-none cursor-pointer"
                    style={{
                        backdropFilter: "blur(28px)",
                        WebkitBackdropFilter: "blur(28px)"
                    }}
                    onClick={() => setFullscreenImageUrl(null)}
                >
                    {/* Ambient diffuse blurred background from the image itself - eliminates harsh black borders */}
                    {fullscreenResolvedSrc && (
                        <img
                            src={fullscreenResolvedSrc}
                            alt=""
                            aria-hidden="true"
                            className="absolute inset-0 w-full h-full object-cover scale-125 pointer-events-none select-none opacity-50 dark:opacity-40"
                            style={{
                                filter: "blur(60px) saturate(180%) brightness(0.65)"
                            }}
                        />
                    )}
                    {/* Soft frosted glass scrim for contrast */}
                    <div className={`absolute inset-0 bg-black/30 dark:bg-black/55 ${scrimBlur ? "backdrop-blur-md" : ""} pointer-events-none`} />

                    {/* Floating top bar with Close button */}
                    <div className="absolute top-4 right-4 z-20 flex items-center gap-2">
                        <button
                            className="p-2.5 bg-black/40 hover:bg-black/70 backdrop-blur-xl rounded-full text-white/90 hover:text-white transition-all shadow-xl border border-white/15 active:scale-90 cursor-pointer"
                            onClick={(e) => {
                                e.stopPropagation();
                                setFullscreenImageUrl(null);
                            }}
                            title="Cerrar"
                        >
                            <X className="w-5 h-5" />
                        </button>
                    </div>

                    {/* High-res Main Image centered */}
                    <img
                        src={fullscreenResolvedSrc || ''}
                        alt="Imagen a pantalla completa"
                        onClick={(e) => e.stopPropagation()}
                        className="relative z-10 max-w-full max-h-[92vh] object-contain rounded-2xl shadow-2xl animate-in zoom-in-95 duration-200 cursor-default"
                        style={{
                            boxShadow: "0 25px 50px -12px rgba(0, 0, 0, 0.5), 0 0 35px rgba(255, 255, 255, 0.08)"
                        }}
                    />
                </div>
            )}
        </div>,
        document.body
    )
}

function ToolbarButton({ icon: Icon, label, onClick, disabled, animDirection }: { icon: any, label: string, onClick: () => void, disabled?: boolean, animDirection?: 'ccw' | 'cw' }) {
    const [pulseKey, setPulseKey] = useState(0);

    const handleTrigger = () => {
        if (disabled) return;
        setPulseKey(k => k + 1);
        onClick();
    };

    return (
        <motion.button
            type="button"
            disabled={disabled}
            whileTap={disabled ? undefined : { scale: 0.88 }}
            animate={
                pulseKey > 0
                    ? {
                        scale: [1, 0.9, 1.06, 1],
                        backgroundColor: [
                            "rgba(255,255,255,0)",
                            "rgba(168,85,247,0.22)",
                            "rgba(255,255,255,0)"
                        ]
                    }
                    : undefined
            }
            transition={{ duration: 0.32, ease: "easeOut" }}
            onMouseDown={(e) => {
                // Keep editor selection/focus intact without double-firing on touch
                e.preventDefault();
            }}
            onClick={handleTrigger}
            className="flex items-center gap-2 px-3 py-1.5 rounded-lg hover:bg-zinc-200/60 dark:hover:bg-white/10 active:bg-primary/20 disabled:opacity-30 disabled:pointer-events-none text-sm font-medium text-muted-foreground hover:text-foreground transition-colors whitespace-nowrap select-none cursor-pointer"
        >
            <motion.span
                key={pulseKey}
                initial={false}
                animate={
                    pulseKey > 0
                        ? {
                            rotate: animDirection === 'ccw' ? [0, -45, 0] : animDirection === 'cw' ? [0, 45, 0] : [0, -12, 12, 0],
                            scale: [1, 1.25, 1]
                        }
                        : { rotate: 0, scale: 1 }
                }
                transition={{ duration: 0.34, ease: "easeOut" }}
                className="inline-flex items-center justify-center"
            >
                <Icon className="w-4 h-4" />
            </motion.span>
            {label}
        </motion.button>
    )
}

/**
 * InlineImageButton — inserts an image at cursor in a contenteditable text block.
/**
 * Helper to hide virtual soft keyboard on Web / Mobile Web / WebView
 */
export function hideKeyboard() {
    if (typeof document !== 'undefined') {
        const active = document.activeElement as HTMLElement;
        if (active && typeof active.blur === 'function') {
            active.blur();
        }
        if (typeof window !== 'undefined' && (window as any).Capacitor?.Plugins?.Keyboard) {
            try { (window as any).Capacitor.Plugins.Keyboard.hide(); } catch (e) { }
        }
    }
}

/**
 * Helper to persist image/video files pasted, dropped, or selected,
 * returning persistent HTML with data-local-uri.
 */
export async function persistAndBuildMediaHtml(file: File, isVideo: boolean): Promise<string> {
    const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = reject;
        reader.readAsDataURL(file);
    });

    let persistentUri: string;
    let displaySrc: string;
    try {
        const { saveBase64File } = await import('@/lib/image-utils');
        const { Capacitor } = await import('@capacitor/core');
        const localUri = await saveBase64File(base64, file.name || (isVideo ? 'video.mp4' : 'image.jpg'));
        persistentUri = localUri || base64;
        displaySrc = base64;
        if (localUri && Capacitor.isNativePlatform()) {
            displaySrc = Capacitor.convertFileSrc(localUri);
        }
    } catch (err) {
        console.error('Failed to persist media:', err);
        persistentUri = base64;
        displaySrc = base64;
    }

    let driveAttr = '';
    if (!isVideo) {
        try {
            const { Capacitor } = await import('@capacitor/core');
            let token: string | null = useStore.getState().googleUser?.accessToken || null;
            if (!token && !Capacitor.isNativePlatform()) {
                const { getValidAccessToken } = await import('@/lib/web-auth');
                token = await getValidAccessToken().catch(() => null);
            }
            if (token) {
                const driveFileId = await uploadAttachmentToDrive(base64, file.name || `inline_${Date.now()}.jpg`, token).catch(() => null);
                if (driveFileId) {
                    driveAttr = ` data-drive-file-id="${driveFileId}"`;
                }
            }
        } catch { }
    }

    if (isVideo) {
        return `<video src="${displaySrc}" data-local-uri="${persistentUri}" data-inline-video="1" controls playsinline preload="metadata" contenteditable="false" draggable="false" style="max-width:100%;border-radius:12px;margin:4px 0;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;touch-action:none;"></video>`;
    }
    return `<img src="${displaySrc}" data-local-uri="${persistentUri}"${driveAttr} data-inline-img="1" contenteditable="false" draggable="false" style="display:inline-block;vertical-align:top;width:clamp(110px, 45%, 180px);max-width:100%;margin:4px;border-radius:12px;cursor:pointer;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;-webkit-user-drag:none;touch-action:none;" alt="imagen" />`;
}

/**
 * InlineImageButton — inserts an image at cursor in a contenteditable text block.
 * Default styling: inline-block with 48% width so images sit side-by-side natively!
 * Icon: black in light mode, white in dark mode.
 */
function InlineImageButton({ language }: { language: string }) {
    const fileInputRef = useRef<HTMLInputElement>(null);
    const savedRangeRef = useRef<Range | null>(null);

    const saveSelection = () => {
        const sel = window.getSelection();
        if (sel && sel.rangeCount > 0) {
            savedRangeRef.current = sel.getRangeAt(0).cloneRange();
        }
    };

    const restoreSelection = () => {
        const r = savedRangeRef.current;
        if (!r) return;
        const sel = window.getSelection();
        if (sel) { sel.removeAllRanges(); sel.addRange(r); }
    };

    const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        if (e.target) e.target.value = '';

        const imgHtml = await persistAndBuildMediaHtml(file, false);
        restoreSelection();
        document.execCommand('insertHTML', false, imgHtml);
    };

    return (
        <div className="shrink-0">
            <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handleFileChange}
            />
            <button
                onClick={() => {
                    saveSelection();
                    fileInputRef.current?.click();
                }}
                className="flex items-center gap-1 px-2 py-1 rounded-md text-xs font-semibold transition-all active:scale-95 cursor-pointer text-zinc-700 dark:text-white/80 hover:bg-zinc-100 dark:hover:bg-white/10"
                title={lt(language, 'Insertar imagen en texto', 'Insert image in text')}
            >
                <ImageIcon className="w-3.5 h-3.5 text-zinc-900 dark:text-white" />
                <span className="text-[11px] font-bold">Img</span>
            </button>
        </div>
    );
}

/**
 * Asynchronously resolves all inline <img> elements whose src is broken (indexeddb:// or empty)
 * but have a data-local-uri attribute, converting them to live blob: URLs.
 */
export async function resolveInlineImages(container: HTMLElement | null) {
    if (!container || typeof window === 'undefined') return;
    const t0 = performance.now();
    // Ensure ALL images inside the container have contenteditable="false", draggable="false", and user-select: none
    const allImages = container.querySelectorAll<HTMLImageElement>('img');
    for (let i = 0; i < allImages.length; i++) {
        const img = allImages[i];
        if (!img.hasAttribute('contenteditable')) img.setAttribute('contenteditable', 'false');
        if (!img.hasAttribute('draggable')) img.setAttribute('draggable', 'false');
        img.style.webkitUserSelect = 'none';
        img.style.userSelect = 'none';
        (img.style as any).webkitTouchCallout = 'none';
        img.style.touchAction = 'none';
    }

    const imgElements = container.querySelectorAll<HTMLImageElement>('img[data-inline-img="1"], img[data-local-uri], img[data-drive-file-id], img[src^="drive://"]');
    if (imgElements.length === 0) return;

    const { createObjectURLFromIndexedDB } = await import('@/lib/blob-storage');
    const { set: idbSet } = await import('idb-keyval');
    const { Capacitor } = await import('@capacitor/core');
    const isNativePlatform = Capacitor.isNativePlatform();

    let cachedToken: string | null | undefined = undefined;
    const getDriveToken = async (): Promise<string | null> => {
        if (cachedToken !== undefined) return cachedToken;
        let tok: string | null = useStore.getState().googleUser?.accessToken || null;
        if (!tok && !isNativePlatform) {
            try {
                const { getValidAccessToken } = await import('@/lib/web-auth');
                tok = await getValidAccessToken().catch(() => null);
            } catch { }
        }
        cachedToken = tok;
        return tok;
    };

    for (let i = 0; i < imgElements.length; i++) {
        const img = imgElements[i];
        if (!img.hasAttribute('contenteditable')) img.setAttribute('contenteditable', 'false');
        if (!img.hasAttribute('draggable')) img.setAttribute('draggable', 'false');
        const localUri = img.getAttribute('data-local-uri') || '';
        const currentSrc = img.getAttribute('src') || '';
        const attrDriveId = img.getAttribute('data-drive-file-id') || '';
        const srcDriveId = currentSrc.startsWith('drive://') ? currentSrc.replace('drive://', '').trim() : '';
        const driveFileId = attrDriveId || srcDriveId;

        // Already resolved to a usable URL on this platform — skip
        const isUsableOnThisPlatform =
            currentSrc.startsWith('blob:') ||
            currentSrc.startsWith('data:') ||
            currentSrc.startsWith('http://') ||
            currentSrc.startsWith('https://') ||
            (isNativePlatform && (currentSrc.startsWith('capacitor://') || currentSrc.startsWith('ionic://')));

        if (isUsableOnThisPlatform) {
            continue;
        }

        let resolved = false;

        // 1. Try local storage matching current platform
        if (localUri.startsWith('indexeddb://') && !isNativePlatform) {
            try {
                const blobUrl = await createObjectURLFromIndexedDB(localUri);
                if (blobUrl) {
                    img.src = blobUrl;
                    resolved = true;
                }
            } catch (err) {
                console.error('[resolveInlineImages] Failed to load IndexedDB image blob:', err);
            }
        } else if ((localUri.startsWith('file://') || localUri.startsWith('/data/')) && isNativePlatform) {
            try {
                const { Filesystem } = await import('@capacitor/filesystem');
                const cleanPath = localUri.replace('file://', '');
                await Filesystem.stat({ path: cleanPath });
                img.src = Capacitor.convertFileSrc(localUri);
                resolved = true;
            } catch {
                // Local file missing on this native device — fall through to Drive download
            }
        }

        // 2. If not resolved locally and we have a Drive file ID, fetch from local Drive cache or download from Google Drive
        if (!resolved && driveFileId) {
            const cacheId = `drive_inline_${driveFileId}`;
            const cacheKey = `indexeddb://${cacheId}`;
            const persistNativeDriveFile = async (blob: Blob) => {
                if (!isNativePlatform) return;
                try {
                    const { Filesystem, Directory } = await import('@capacitor/filesystem');
                    const ext = blob.type.includes('png') ? 'png' : 'jpg';
                    const fileName = `img_${driveFileId}.${ext}`;
                    try {
                        await Filesystem.stat({ path: fileName, directory: Directory.Data });
                        return;
                    } catch { }
                    const base64 = await new Promise<string>((res, rej) => {
                        const r = new FileReader();
                        r.onload = () => res(r.result as string);
                        r.onerror = rej;
                        r.readAsDataURL(blob);
                    });
                    const pure = base64.includes(',') ? base64.split(',')[1] : base64;
                    if (pure) {
                        await Filesystem.writeFile({ path: fileName, data: pure, directory: Directory.Data });
                    }
                } catch { }
            };

            try {
                if (isNativePlatform) {
                    const { Filesystem, Directory } = await import('@capacitor/filesystem');
                    for (const ext of ['jpg', 'png', 'jpeg', 'webp']) {
                        try {
                            const fileName = `img_${driveFileId}.${ext}`;
                            const stat = await Filesystem.stat({ path: fileName, directory: Directory.Data });
                            if (stat?.uri) {
                                img.src = Capacitor.convertFileSrc(stat.uri);
                                resolved = true;
                                break;
                            }
                        } catch { }
                    }
                }
            } catch { }

            if (!resolved) {
                try {
                    const cachedBlobUrl = await createObjectURLFromIndexedDB(cacheKey);
                    if (cachedBlobUrl) {
                        img.src = cachedBlobUrl;
                        resolved = true;
                        if (isNativePlatform) {
                            fetch(cachedBlobUrl).then(r => r.blob()).then(persistNativeDriveFile).catch(() => { });
                        }
                    }
                } catch { }
            }

            if (!resolved) {
                try {
                    const token = await getDriveToken();
                    if (token) {
                        const res = await fetch(`https://www.googleapis.com/drive/v3/files/${driveFileId}?alt=media`, {
                            headers: { Authorization: `Bearer ${token}` }
                        });
                        if (res.ok) {
                            const blob = await res.blob();
                            await idbSet(cacheId, blob).catch(() => { });
                            persistNativeDriveFile(blob).catch(() => { });
                            img.src = URL.createObjectURL(blob);
                            resolved = true;
                        }
                    }
                } catch (err) {
                    console.error('[resolveInlineImages] Drive download failed for', driveFileId, err);
                }
            }
        }
    }
    const duration = (performance.now() - t0).toFixed(2);
    console.log(`[PERF][resolveInlineImages] ${imgElements.length} imágenes procesadas en ${duration} ms`);
}

/**
 * Asynchronously resolves all inline <video> elements with data-local-uri or indexeddb/file URIs
 * to live, playable blob: or Capacitor convertFileSrc URLs.
 */
export async function resolveInlineVideos(container: HTMLElement | null) {
    if (!container || typeof window === 'undefined') return;
    const t0 = performance.now();
    const videoElements = container.querySelectorAll<HTMLVideoElement>('video[data-inline-video="1"], video[data-local-uri]');
    if (videoElements.length === 0) return;

    const { createObjectURLFromIndexedDB } = await import('@/lib/blob-storage');
    const { Capacitor } = await import('@capacitor/core');

    for (let i = 0; i < videoElements.length; i++) {
        const video = videoElements[i];
        let localUri = video.getAttribute('data-local-uri');
        const currentSrc = video.getAttribute('src') || '';

        if (!localUri && currentSrc && !currentSrc.startsWith('blob:')) {
            localUri = currentSrc;
            video.setAttribute('data-local-uri', localUri);
        }

        if (!localUri) continue;

        if (!video.hasAttribute('controls')) video.controls = true;
        video.setAttribute('playsinline', 'true');
        if (!video.getAttribute('preload')) video.preload = 'metadata';

        if (currentSrc.startsWith('blob:') || currentSrc.startsWith('http://') || currentSrc.startsWith('https://')) {
            continue;
        }

        if (localUri.startsWith('indexeddb://')) {
            try {
                const blobUrl = await createObjectURLFromIndexedDB(localUri);
                if (blobUrl) {
                    video.src = blobUrl;
                }
            } catch (err) {
                console.error('[InlineVideo] Failed to load IndexedDB video blob:', err);
            }
        } else if (localUri.startsWith('file://') || localUri.startsWith('/data/')) {
            if (Capacitor.isNativePlatform()) {
                video.src = Capacitor.convertFileSrc(localUri);
            } else {
                video.src = localUri;
            }
        } else if (localUri.startsWith('data:')) {
            try {
                const arr = localUri.split(',');
                const mime = arr[0].match(/:(.*?);/)?.[1] || 'video/mp4';
                const bstr = atob(arr[1]);
                let n = bstr.length;
                const u8arr = new Uint8Array(n);
                while (n--) {
                    u8arr[n] = bstr.charCodeAt(n);
                }
                const blob = new Blob([u8arr], { type: mime });
                const blobUrl = URL.createObjectURL(blob);
                video.src = blobUrl;
            } catch (e) {
                video.src = localUri;
            }
        } else if (localUri.startsWith('drive://')) {
            const fileId = localUri.replace('drive://', '');
            try {
                const { useStore } = await import('@/lib/store');
                const token = useStore?.getState?.()?.googleUser?.accessToken;
                if (token && fileId) {
                    video.src = `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media&access_token=${token}`;
                }
            } catch (e) { }
        }
    }
    const duration = (performance.now() - t0).toFixed(2);
    console.log(`[PERF][resolveInlineVideos] ${videoElements.length} videos procesados en ${duration} ms`);
}

/**
 * InlineVideoButton — inserts a video inside text block.
 */
function InlineVideoButton({ language }: { language: string }) {
    const fileInputRef = useRef<HTMLInputElement>(null);
    const savedRangeRef = useRef<Range | null>(null);

    const saveSelection = () => {
        const sel = window.getSelection();
        if (sel && sel.rangeCount > 0) {
            savedRangeRef.current = sel.getRangeAt(0).cloneRange();
        }
    };

    const restoreSelection = () => {
        const r = savedRangeRef.current;
        if (!r) return;
        const sel = window.getSelection();
        if (sel) { sel.removeAllRanges(); sel.addRange(r); }
    };

    const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        if (e.target) e.target.value = '';

        const immediateBlobUrl = URL.createObjectURL(file);

        const reader = new FileReader();
        reader.onloadend = async () => {
            const base64 = reader.result as string;
            const { saveBase64File } = await import('@/lib/image-utils');
            const localUri = await saveBase64File(base64, file.name);
            const persistentUri = localUri || base64;

            const videoHtml = `<video src="${immediateBlobUrl}" data-local-uri="${persistentUri}" data-inline-video="1" controls playsinline preload="metadata" style="display:inline-block;vertical-align:top;width:80%;max-width:100%;margin:8px;border-radius:12px;cursor:pointer;"></video>`;
            restoreSelection();
            document.execCommand('insertHTML', false, videoHtml);
        };
        reader.readAsDataURL(file);
    };

    return (
        <div className="shrink-0">
            <input
                ref={fileInputRef}
                type="file"
                accept="video/*"
                className="hidden"
                onChange={handleFileChange}
            />
            <button
                onClick={(e) => {
                    saveSelection();
                    hideKeyboard();
                    fileInputRef.current?.click();
                }}
                className="flex items-center gap-1 px-2 py-1 rounded-md text-xs font-semibold transition-all active:scale-95 cursor-pointer text-zinc-700 dark:text-white/80 hover:bg-zinc-100 dark:hover:bg-white/10"
                title={lt(language, 'Insertar video en texto', 'Insert video in text')}
            >
                <Film className="w-3.5 h-3.5 text-zinc-900 dark:text-white" />
                <span className="text-[11px] font-bold">Vid</span>
            </button>
        </div>
    );
}

/**
 * InlineFileButton — inserts a document or audio file chip inside text block.
 * Supports Word (.doc, .docx), Excel (.xls, .xlsx), PowerPoint (.ppt, .pptx), PDF (.pdf), Audio (.mp3, .wav, etc.).
 */
function InlineFileButton({ language }: { language: string }) {
    const fileInputRef = useRef<HTMLInputElement>(null);
    const savedRangeRef = useRef<Range | null>(null);

    const saveSelection = () => {
        const sel = window.getSelection();
        if (sel && sel.rangeCount > 0) {
            savedRangeRef.current = sel.getRangeAt(0).cloneRange();
        }
    };

    const restoreSelection = () => {
        const r = savedRangeRef.current;
        if (!r) return;
        const sel = window.getSelection();
        if (sel) { sel.removeAllRanges(); sel.addRange(r); }
    };

    const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        if (e.target) e.target.value = '';

        const reader = new FileReader();
        reader.onloadend = async () => {
            const base64 = reader.result as string;
            const { saveBase64File } = await import('@/lib/image-utils');
            const localUri = await saveBase64File(base64, file.name);
            const persistentUri = localUri || base64;

            const ext = (file.name.split('.').pop() || 'FILE').toUpperCase();
            const iconInfo = getFileIcon('', file.name);
            const iconSrc = iconInfo.imageSrc || '/icons/pdf.png';
            const openLabel = lt(language, 'Abrir', 'Open');

            const trashSvg = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:block;"><path d="M3 6h18"/><path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>`;
            const fileHtml = `<div data-inline-file="1" contenteditable="false" data-file-url="${persistentUri}" data-file-name="${file.name}" style="display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;padding:12px 16px;margin:10px 0;border-radius:16px;cursor:pointer;user-select:none;clear:both;"><div style="display:flex;align-items:center;gap:12px;min-width:0;flex:1;"><img src="${iconSrc}" style="width:40px;height:40px;object-fit:contain;flex-shrink:0;border-radius:0;" /><div style="display:flex;flex-direction:column;min-width:0;flex:1;"><span data-file-title="1" style="font-size:14px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;line-height:1.3;">${file.name}</span><span data-file-ext="1" style="font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.5px;margin-top:2px;">${ext}</span></div></div><div style="display:flex;align-items:center;gap:8px;flex-shrink:0;"><button type="button" data-file-action="open" style="padding:6px 16px;border-radius:9999px;font-size:12px;font-weight:700;cursor:pointer;">${openLabel}</button><button type="button" data-file-action="delete" style="padding:6px;background:transparent;border:none;border-radius:8px;cursor:pointer;display:flex;align-items:center;justify-content:center;" title="Eliminar">${trashSvg}</button></div></div><p><br></p>`;

            restoreSelection();
            document.execCommand('insertHTML', false, fileHtml);
        };
        reader.readAsDataURL(file);
    };

    return (
        <div className="shrink-0">
            <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.mp3,.wav,.ogg,.m4a,text/plain"
                className="hidden"
                onChange={handleFileChange}
            />
            <button
                onClick={(e) => {
                    saveSelection();
                    hideKeyboard();
                    fileInputRef.current?.click();
                }}
                className="flex items-center gap-1 px-2 py-1 rounded-md text-xs font-semibold transition-all active:scale-95 cursor-pointer text-zinc-700 dark:text-white/80 hover:bg-zinc-100 dark:hover:bg-white/10"
                title={lt(language, 'Insertar archivo en texto', 'Insert file in text')}
            >
                <Paperclip className="w-3.5 h-3.5 text-zinc-900 dark:text-white" />
                <span className="text-[11px] font-bold">{lt(language, 'Archivo', 'File')}</span>
            </button>
        </div>
    );
}

function InlineVoiceRecordButton({ language }: { language: string }) {
    const [isRecording, setIsRecording] = useState(false);
    const [elapsed, setElapsed] = useState(0);
    const savedRangeRef = useRef<Range | null>(null);
    const recorderRef = useRef<MediaRecorder | null>(null);
    const streamRef = useRef<MediaStream | null>(null);
    const chunksRef = useRef<Blob[]>([]);
    const startTimeRef = useRef<number>(0);
    const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

    const saveSelection = () => {
        const sel = window.getSelection();
        if (sel && sel.rangeCount > 0) {
            savedRangeRef.current = sel.getRangeAt(0).cloneRange();
        }
    };

    const restoreSelection = () => {
        const r = savedRangeRef.current;
        if (!r) return;
        const sel = window.getSelection();
        if (sel) { sel.removeAllRanges(); sel.addRange(r); }
    };

    useEffect(() => {
        return () => {
            if (timerRef.current) clearInterval(timerRef.current);
            try { recorderRef.current?.stop(); } catch { }
            streamRef.current?.getTracks().forEach(t => t.stop());
        };
    }, []);

    const toggleRecord = async () => {
        if (isRecording) {
            try {
                if (recorderRef.current && recorderRef.current.state !== 'inactive') {
                    recorderRef.current.stop();
                }
            } catch { }
            return;
        }

        saveSelection();
        if (!navigator.mediaDevices?.getUserMedia) {
            useStore.getState().showToast(lt(language, 'Tu dispositivo no soporta grabación de audio.', 'Audio recording not supported.'), 'error');
            return;
        }

        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            streamRef.current = stream;
            const { mimeType, ext } = pickSupportedAudioMimeType();
            const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
            chunksRef.current = [];
            startTimeRef.current = Date.now();
            setElapsed(0);

            recorder.ondataavailable = (ev) => {
                if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
            };
            recorder.onstop = async () => {
                if (timerRef.current) {
                    clearInterval(timerRef.current);
                    timerRef.current = null;
                }
                stream.getTracks().forEach(t => t.stop());
                setIsRecording(false);
                const durationSec = Math.max(1, Math.round((Date.now() - startTimeRef.current) / 1000));
                const blobType = recorder.mimeType || mimeType || 'audio/webm';
                const blob = new Blob(chunksRef.current, { type: blobType });
                if (blob.size === 0) return;

                try {
                    const persistentUri = await saveRecordedAudioBlob(blob, ext);
                    const durText = formatAudioDuration(durationSec);
                    const label = lt(language, 'Nota de voz', 'Voice note');
                    const audioHtml = `<div data-inline-audio="1" contenteditable="false" data-audio-url="${persistentUri}" data-audio-duration="${durationSec}" style="display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;max-width:340px;padding:10px 14px;margin:8px 0;border-radius:16px;border:1px solid rgba(128,128,128,0.22);background:rgba(128,128,128,0.08);cursor:pointer;user-select:none;clear:both;"><div style="display:flex;align-items:center;gap:10px;min-width:0;flex:1;"><span data-audio-action="toggle" style="width:34px;height:34px;border-radius:9999px;background:#18181b;color:#ffffff;display:flex;align-items:center;justify-content:center;flex-shrink:0;font-size:13px;line-height:1;padding-left:2px;">&#9654;</span><div style="display:flex;flex-direction:column;min-width:0;flex:1;"><span style="font-size:13px;font-weight:700;line-height:1.2;">${label}</span><span data-audio-time="1" style="font-size:11px;opacity:0.7;font-variant-numeric:tabular-nums;margin-top:2px;">${durText}</span></div></div><button type="button" data-audio-action="delete" style="padding:6px 8px;background:transparent;border:none;border-radius:8px;cursor:pointer;display:flex;align-items:center;justify-content:center;opacity:0.7;font-size:14px;line-height:1;" title="Eliminar">&#10005;</button></div><p><br></p>`;

                    restoreSelection();
                    document.execCommand('insertHTML', false, audioHtml);
                } catch {
                    useStore.getState().showToast(lt(language, 'No se pudo guardar la nota de voz.', 'Could not save voice note.'), 'error');
                }
            };

            recorderRef.current = recorder;
            recorder.start(250);
            setIsRecording(true);
            timerRef.current = setInterval(() => {
                setElapsed(Math.floor((Date.now() - startTimeRef.current) / 1000));
            }, 250);
        } catch {
            useStore.getState().showToast(lt(language, 'Permiso de micrófono denegado.', 'Microphone permission denied.'), 'error');
        }
    };

    return (
        <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={toggleRecord}
            className={`flex items-center gap-1 px-2 py-1 rounded-md text-xs font-semibold transition-all active:scale-95 cursor-pointer shrink-0 ${isRecording
                ? 'bg-red-500 text-white animate-pulse'
                : 'text-zinc-700 dark:text-white/80 hover:bg-zinc-100 dark:hover:bg-white/10'
                }`}
            title={isRecording ? lt(language, 'Detener y guardar audio', 'Stop and save audio') : lt(language, 'Grabar nota de voz en texto', 'Record voice note in text')}
        >
            {isRecording ? <Square className="w-3 h-3 fill-current" /> : <Mic className="w-3.5 h-3.5 text-zinc-900 dark:text-white" />}
            <span className="text-[11px] font-bold">
                {isRecording ? formatAudioDuration(elapsed) : lt(language, 'Voz', 'Voice')}
            </span>
        </button>
    );
}

function InlineDictateButton({ language }: { language: string }) {
    const [isListening, setIsListening] = useState(false);
    const recognitionRef = useRef<any>(null);

    useEffect(() => {
        return () => {
            try { recognitionRef.current?.stop(); } catch { }
        };
    }, []);

    const toggleDictate = () => {
        if (isListening) {
            try { recognitionRef.current?.stop(); } catch { }
            setIsListening(false);
            return;
        }

        const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
        if (!SpeechRec) {
            useStore.getState().showToast(
                lt(language, 'El dictado del sistema no está disponible en este navegador.', 'System speech dictation is not available in this browser.'),
                'warning'
            );
            return;
        }

        try {
            const recognition = new SpeechRec();
            recognition.lang = getSpeechRecognitionLang(language);
            recognition.continuous = true;
            recognition.interimResults = false;

            recognition.onresult = (event: any) => {
                let transcript = '';
                for (let i = event.resultIndex; i < event.results.length; i++) {
                    if (event.results[i].isFinal) {
                        transcript += event.results[i][0].transcript;
                    }
                }
                const clean = transcript.trim();
                if (clean) {
                    document.execCommand('insertText', false, clean + ' ');
                }
            };

            recognition.onerror = (ev: any) => {
                if (ev?.error === 'not-allowed' || ev?.error === 'service-not-allowed') {
                    useStore.getState().showToast(lt(language, 'Permiso de micrófono denegado.', 'Microphone permission denied.'), 'error');
                }
                setIsListening(false);
            };

            recognition.onend = () => {
                setIsListening(false);
            };

            recognitionRef.current = recognition;
            recognition.start();
            setIsListening(true);
        } catch {
            setIsListening(false);
            useStore.getState().showToast(lt(language, 'No se pudo iniciar el dictado.', 'Could not start dictation.'), 'error');
        }
    };

    return (
        <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={toggleDictate}
            className={`flex items-center gap-1 px-2 py-1 rounded-md text-xs font-semibold transition-all active:scale-95 cursor-pointer shrink-0 ${isListening
                ? 'bg-emerald-500 text-white animate-pulse'
                : 'text-zinc-700 dark:text-white/80 hover:bg-zinc-100 dark:hover:bg-white/10'
                }`}
            title={isListening ? lt(language, 'Detener dictado', 'Stop dictation') : lt(language, 'Dictar texto gratis (voz del sistema)', 'Dictate text (free system speech)')}
        >
            <Mic className="w-3.5 h-3.5" />
            <span className="text-[11px] font-bold">
                {isListening ? lt(language, 'Oyendo...', 'Listening...') : lt(language, 'Dictar', 'Dictate')}
            </span>
        </button>
    );
}

/**
 * InlineTableButton — inserts a table inside active text block.
 */
function InlineTableButton({ language, onInsertBlock }: { language: string; onInsertBlock?: () => void }) {
    return (
        <button
            onMouseDown={(e) => {
                e.preventDefault();
                if (onInsertBlock) {
                    onInsertBlock();
                } else {
                    const tableHtml = `<br /><table data-inline-table="1" style="width:100%;border-collapse:collapse;margin:8px 0;border:1px solid rgba(150,150,150,0.3);"><tr style="background:rgba(150,150,150,0.15);"><th style="border:1px solid rgba(150,150,150,0.3);padding:8px;text-align:left;font-weight:bold;">Columna 1</th><th style="border:1px solid rgba(150,150,150,0.3);padding:8px;text-align:left;font-weight:bold;">Columna 2</th></tr><tr><td style="border:1px solid rgba(150,150,150,0.3);padding:8px;">Dato 1</td><td style="border:1px solid rgba(150,150,150,0.3);padding:8px;">Dato 2</td></tr></table><br />`;
                    document.execCommand('insertHTML', false, tableHtml);
                }
            }}
            className="flex items-center gap-1 px-2 py-1 rounded-md text-xs font-semibold transition-all active:scale-95 cursor-pointer text-zinc-700 dark:text-white/80 hover:bg-zinc-100 dark:hover:bg-white/10 shrink-0"
            title={lt(language, 'Insertar Tabla', 'Insert Table')}
        >
            <TableIcon className="w-3.5 h-3.5 text-zinc-900 dark:text-white" />
            <span className="text-[11px] font-bold">{lt(language, 'Tabla', 'Table')}</span>
        </button>
    );
}

/**
 * InlineTaskButton — inserts an interactive checkbox task item inside text block.
 */
function InlineTaskButton({ language }: { language: string }) {
    const savedRangeRef = useRef<Range | null>(null);

    const saveSelection = () => {
        const sel = window.getSelection();
        if (sel && sel.rangeCount > 0) {
            savedRangeRef.current = sel.getRangeAt(0).cloneRange();
        }
    };

    const restoreSelection = () => {
        const r = savedRangeRef.current;
        if (!r) return;
        const sel = window.getSelection();
        if (sel) { sel.removeAllRanges(); sel.addRange(r); }
    };

    const handleInsertTask = () => {
        saveSelection();
        restoreSelection();

        const sel = window.getSelection();
        let needsBreak = false;
        if (sel && sel.rangeCount > 0) {
            const range = sel.getRangeAt(0);
            const container = range.startContainer;
            if (container) {
                if (container.nodeType === Node.TEXT_NODE) {
                    if (range.startOffset > 0 || container.previousSibling) {
                        needsBreak = true;
                    }
                } else if (container.nodeType === Node.ELEMENT_NODE) {
                    const el = container as HTMLElement;
                    if (range.startOffset > 0 || el.childNodes.length > 0) {
                        needsBreak = true;
                    }
                }
            }
        }

        const breakHtml = needsBreak ? '<br />' : '';
        const taskHtml = `${breakHtml}<span data-inline-task="1" style="display:flex;align-items:center;gap:6px;margin:4px 0;width:100%;clear:both;line-height:1.4;"><span contenteditable="false" style="display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;user-select:none;cursor:pointer;vertical-align:middle;"><input type="checkbox" style="width:18px;height:18px;margin:0;cursor:pointer;vertical-align:middle;" /></span>&nbsp;</span>`;
        document.execCommand('insertHTML', false, taskHtml);

        // Ensure caret sits cleanly inside the newly inserted task so Enter immediately creates the next task
        const afterSel = window.getSelection();
        if (afterSel && afterSel.rangeCount > 0) {
            const node = afterSel.anchorNode;
            const el = node?.nodeType === Node.ELEMENT_NODE ? (node as HTMLElement) : node?.parentElement;
            const activeTask = el?.closest('[data-inline-task]') as HTMLElement | null;
            if (!activeTask && el) {
                const tasks = el.closest('[contenteditable]')?.querySelectorAll('[data-inline-task]');
                const lastTask = tasks && tasks.length > 0 ? (tasks[tasks.length - 1] as HTMLElement) : null;
                if (lastTask) {
                    const lastChild = lastTask.lastChild;
                    const r = document.createRange();
                    if (lastChild && lastChild.nodeType === Node.TEXT_NODE) {
                        r.setStart(lastChild, lastChild.textContent?.length || 0);
                    } else {
                        r.selectNodeContents(lastTask);
                        r.collapse(false);
                    }
                    afterSel.removeAllRanges();
                    afterSel.addRange(r);
                }
            }
        }
    };

    return (
        <button
            onMouseDown={(e) => {
                e.preventDefault();
                handleInsertTask();
            }}
            className="flex items-center gap-1 px-2 py-1 rounded-md text-xs font-semibold transition-all active:scale-95 cursor-pointer text-zinc-700 dark:text-white/80 hover:bg-zinc-100 dark:hover:bg-white/10 shrink-0"
            title={lt(language, 'Insertar Tarea con Checkmark', 'Insert Checkmark Task')}
        >
            <CheckSquare className="w-3.5 h-3.5 text-zinc-900 dark:text-white" />
            <span className="text-[11px] font-bold">{lt(language, 'Tarea', 'Task')}</span>
        </button>
    );
}

/**
 * InlineSeparatorButton — inserts a horizontal line separator inside text block.
 */
function InlineSeparatorButton({ language }: { language: string }) {
    const savedRangeRef = useRef<Range | null>(null);

    const saveSelection = () => {
        const sel = window.getSelection();
        if (sel && sel.rangeCount > 0) {
            savedRangeRef.current = sel.getRangeAt(0).cloneRange();
        }
    };

    const restoreSelection = () => {
        const r = savedRangeRef.current;
        if (!r) return;
        const sel = window.getSelection();
        if (sel) { sel.removeAllRanges(); sel.addRange(r); }
    };

    const handleInsertSeparator = () => {
        saveSelection();
        restoreSelection();
        const sepHtml = `<hr data-inline-sep="1" style="display:block;margin:12px 0;border:none;border-top:1.5px solid rgba(120,120,120,0.4);clear:both;" /><br />`;
        document.execCommand('insertHTML', false, sepHtml);
    };

    return (
        <button
            onMouseDown={(e) => {
                e.preventDefault();
                handleInsertSeparator();
            }}
            className="flex items-center gap-1 px-2 py-1 rounded-md text-xs font-semibold transition-all active:scale-95 cursor-pointer text-zinc-700 dark:text-white/80 hover:bg-zinc-100 dark:hover:bg-white/10 shrink-0"
            title={lt(language, 'Insertar Separador', 'Insert Separator')}
        >
            <SeparatorHorizontal className="w-3.5 h-3.5 text-zinc-900 dark:text-white" />
            <span className="text-[11px] font-bold">{lt(language, 'Separador', 'Separator')}</span>
        </button>
    );
}

/**
 * InlineMediaOverlay — floating overlay for selected inline image or video element.
 * Features:
 * - Sleek small gray handles (14px diameter) & gray border outline (NO black/purple)
 * - Alignment toolbar (Align Left, Center, Align Right, Side-by-side)
 * - Prominent Delete button 🗑️
 * - 2D free relative offset drag positioning & corner/side resizing for both images and videos!
 */
function InlineMediaOverlay({ mediaEl, onClose, editorRef, onImageClick, onTriggerSave, initialPointer }: {
    mediaEl: HTMLElement;
    onClose: () => void;
    editorRef: React.RefObject<HTMLDivElement>;
    onImageClick?: (url: string) => void;
    onTriggerSave?: () => void;
    initialPointer?: { clientX: number; clientY: number; time: number } | null;
}) {
    const [rect, setRect] = useState(() => mediaEl.getBoundingClientRect());
    const isDark = typeof document !== 'undefined' && document.documentElement.classList.contains('dark');

    // Refined Sleek Gray color palette (NO pure black / NO purple)
    const borderCol = isDark ? '#a1a1aa' : '#71717a';
    const handleBg = isDark ? '#e4e4e7' : '#71717a';
    const handleBorder = isDark ? '#27272a' : '#ffffff';
    const moveBg = isDark ? 'rgba(24,24,27,0.88)' : 'rgba(255,255,255,0.94)';
    const moveColor = isDark ? '#f4f4f5' : '#18181b';

    const dragRef = useRef<{
        mode: 'resize' | 'move';
        handle: string;
        startX: number;
        startY: number;
        startW: number;
        startLeft: number;
        startTop: number;
        hasMoved: boolean;
    } | null>(null);

    const triggerSave = useCallback(() => {
        if (onTriggerSave) {
            onTriggerSave();
        } else {
            editorRef.current?.dispatchEvent(new Event('input', { bubbles: true }));
        }
        if (mediaEl.isConnected) {
            setRect(mediaEl.getBoundingClientRect());
        }
    }, [editorRef, mediaEl, onTriggerSave]);

    // Keep rect synced with scroll/resize
    useEffect(() => {
        let rafId: number | null = null;
        const updateNow = () => {
            if (!mediaEl.isConnected) {
                onClose();
                return;
            }
            setRect(mediaEl.getBoundingClientRect());
        };
        const scheduleUpdate = () => {
            if (rafId !== null) return;
            rafId = requestAnimationFrame(() => {
                rafId = null;
                updateNow();
            });
        };
        updateNow();
        window.addEventListener('scroll', scheduleUpdate, { capture: true, passive: true });
        window.addEventListener('resize', scheduleUpdate, { passive: true });
        return () => {
            if (rafId !== null) cancelAnimationFrame(rafId);
            window.removeEventListener('scroll', scheduleUpdate, { capture: true });
            window.removeEventListener('resize', scheduleUpdate);
        };
    }, [mediaEl, onClose]);

    // If user initiated selection via pointerDown/touchStart on the image itself, allow immediate drag/resize without lifting finger
    useEffect(() => {
        if (!initialPointer || Date.now() - initialPointer.time > 500) return;
        const elRect = mediaEl.getBoundingClientRect();
        if (elRect.width <= 0 || elRect.height <= 0) return;

        const { clientX, clientY } = initialPointer;
        const EDGE = 24;
        const nearLeft = Math.abs(clientX - elRect.left) <= EDGE;
        const nearRight = Math.abs(clientX - elRect.right) <= EDGE;
        const nearTop = Math.abs(clientY - elRect.top) <= EDGE;
        const nearBottom = Math.abs(clientY - elRect.bottom) <= EDGE;

        let handle = '';
        if (nearTop && nearLeft) handle = 'tl';
        else if (nearTop && nearRight) handle = 'tr';
        else if (nearBottom && nearLeft) handle = 'bl';
        else if (nearBottom && nearRight) handle = 'br';
        else if (nearLeft) handle = 'l';
        else if (nearRight) handle = 'r';
        else if (nearTop) handle = 't';
        else if (nearBottom) handle = 'b';

        if (mediaEl.getAttribute('data-locked') === 'true') return;
        const currentLeft = parseFloat(mediaEl.style.left || '0') || 0;
        const currentTop = parseFloat(mediaEl.style.top || '0') || 0;

        dragRef.current = {
            mode: handle ? 'resize' : 'move',
            handle: handle || 'center',
            startX: clientX,
            startY: clientY,
            startW: elRect.width,
            startLeft: currentLeft,
            startTop: currentTop,
            hasMoved: false,
        };
    }, [initialPointer, mediaEl]);

    // Global window pointer/touch tracking so dragging works seamlessly on Android WebView
    useEffect(() => {
        let lastClientX = 0;
        let lastClientY = 0;

        const findBesideDropSlot = (clientX: number, clientY: number) => {
            const editor = editorRef.current;
            if (!editor || !(mediaEl instanceof HTMLImageElement)) return null;
            const editorRect = editor.getBoundingClientRect();
            const imgs = Array.from(editor.querySelectorAll<HTMLElement>('img[data-inline-img="1"]'));
            let best: { targetEl: HTMLElement; side: 'left' | 'right'; dist: number; rect: { left: number; top: number; width: number; height: number } } | null = null;
            const mediaW = mediaEl.getBoundingClientRect().width || 110;
            const slotW = Math.min(130, Math.max(72, Math.round(mediaW)));

            for (const other of imgs) {
                if (other === mediaEl || !other.isConnected) continue;
                const r = other.getBoundingClientRect();
                if (clientY < r.top - 28 || clientY > r.bottom + 28) continue;

                let side: 'left' | 'right' | null = null;
                let dist = Infinity;
                if (clientX >= r.left - 140 && clientX <= r.left + r.width * 0.45) {
                    side = 'left';
                    dist = Math.abs(clientX - (r.left - 24));
                } else if (clientX >= r.right - r.width * 0.45 && clientX <= r.right + 140) {
                    side = 'right';
                    dist = Math.abs(clientX - (r.right + 24));
                }
                if (!side) continue;

                if (!best || dist < best.dist) {
                    const slotH = Math.min(120, Math.max(64, Math.round(r.height || 84)));
                    const slotLeft = side === 'right'
                        ? Math.min(editorRect.right - slotW - 4, r.right + 8)
                        : Math.max(editorRect.left + 4, r.left - slotW - 8);
                    best = {
                        targetEl: other,
                        side,
                        dist,
                        rect: { left: slotLeft, top: r.top, width: slotW, height: slotH },
                    };
                }
            }
            return best ? { targetEl: best.targetEl, side: best.side, rect: best.rect } : null;
        };

        const applyMoveOrResize = (clientX: number, clientY: number) => {
            const activeDrag = dragRef.current;
            if (!activeDrag || !mediaEl.isConnected) return;

            lastClientX = clientX;
            lastClientY = clientY;

            const dx = clientX - activeDrag.startX;
            const dy = clientY - activeDrag.startY;
            if (!activeDrag.hasMoved && Math.hypot(dx, dy) < 5) return;
            activeDrag.hasMoved = true;

            if (activeDrag.mode === 'resize') {
                const { handle, startW } = activeDrag;
                let delta = 0;
                if (handle === 'r' || handle === 'br' || handle === 'tr') {
                    delta = dx;
                } else if (handle === 'l' || handle === 'bl' || handle === 'tl') {
                    delta = -dx;
                } else if (handle === 'b' || handle === 'bm') {
                    delta = dy;
                } else if (handle === 't' || handle === 'tm') {
                    delta = -dy;
                }
                const editorW = editorRef.current?.getBoundingClientRect().width || (window.innerWidth - 40);
                const newW = Math.max(55, Math.min(editorW, startW + delta));
                mediaEl.style.width = `${Math.round(newW)}px`;
                mediaEl.style.maxWidth = '100%';
                mediaEl.style.height = 'auto';
                setRect(mediaEl.getBoundingClientRect());
            } else if (activeDrag.mode === 'move') {
                // Smooth floating preview while dragging (Word-style snap & wrap applies on drop)
                mediaEl.style.opacity = '0.78';
                mediaEl.style.transform = `translate3d(${Math.round(dx)}px, ${Math.round(dy)}px, 0)`;
                setRect(mediaEl.getBoundingClientRect());
                const slot = findBesideDropSlot(clientX, clientY);
                besideDropTargetRef.current = slot;
                setBesideDropTarget(slot);
            }
        };

        const snapImageIntoFlow = (dropX: number, dropY: number) => {
            const editor = editorRef.current;
            mediaEl.style.transform = '';
            mediaEl.style.position = '';
            mediaEl.style.left = '';
            mediaEl.style.top = '';
            mediaEl.style.zIndex = '';

            if (!editor || !mediaEl.isConnected) return;
            const editorRect = editor.getBoundingClientRect();
            const relX = editorRect.width > 0 ? (dropX - editorRect.left) / editorRect.width : 0.5;
            const alignZone: 'left' | 'center' | 'right' = relX < 0.36 ? 'left' : relX > 0.64 ? 'right' : 'center';

            // 1. Check if drop landed inside a >5 consecutive spaces gap (e.g., 6+ spaces / &nbsp;)
            try {
                let caretNode: Node | null = null;
                let caretOffset = 0;
                const docAny = document as any;
                if (typeof docAny.caretRangeFromPoint === 'function') {
                    const range = docAny.caretRangeFromPoint(dropX, dropY) as Range | null;
                    if (range) {
                        caretNode = range.startContainer;
                        caretOffset = range.startOffset;
                    }
                } else if (typeof docAny.caretPositionFromPoint === 'function') {
                    const pos = docAny.caretPositionFromPoint(dropX, dropY);
                    if (pos) {
                        caretNode = pos.offsetNode;
                        caretOffset = pos.offset;
                    }
                }

                if (caretNode && caretNode.nodeType === Node.TEXT_NODE && editor.contains(caretNode)) {
                    const textVal = caretNode.textContent || '';
                    const gapRegex = /[ \u00A0]{6,}/g;
                    let m: RegExpExecArray | null;
                    while ((m = gapRegex.exec(textVal)) !== null) {
                        const start = m.index;
                        const end = start + m[0].length;
                        if (caretOffset >= start && caretOffset <= end) {
                            // Split text node right inside the >5 spaces gap and place image inline there
                            const textNode = caretNode as Text;
                            const afterNode = textNode.splitText(caretOffset);
                            mediaEl.style.display = 'inline-block';
                            mediaEl.style.float = 'none';
                            mediaEl.style.verticalAlign = 'middle';
                            mediaEl.style.margin = '4px 8px';
                            afterNode.parentNode?.insertBefore(mediaEl, afterNode);
                            return;
                        }
                    }
                }
            } catch { }

            // 2. Find target block (including empty <p>/<div/>/<br> spacer lines) closest to dropY
            const blockTags = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'LI', 'BLOCKQUOTE']);
            const candidates: HTMLElement[] = [];
            Array.from(editor.children).forEach((child) => {
                if (child instanceof HTMLElement && child !== mediaEl && blockTags.has(child.tagName)) {
                    candidates.push(child);
                }
            });

            const isBlockEmpty = (el: HTMLElement) => {
                const text = (el.textContent || '').replace(/[\u00A0\u200B\s]/g, '');
                return text.length === 0;
            };

            const applyBlockFlowStyle = (zone: 'left' | 'center' | 'right', emptyTarget: boolean) => {
                if (emptyTarget) {
                    // Empty line / spacer: keep in flow (no float) so it occupies that empty space cleanly
                    mediaEl.style.display = 'block';
                    mediaEl.style.float = 'none';
                    if (zone === 'left') {
                        mediaEl.style.margin = '6px auto 6px 0';
                    } else if (zone === 'right') {
                        mediaEl.style.margin = '6px 0 6px auto';
                    } else {
                        mediaEl.style.margin = '8px auto';
                    }
                } else if (zone === 'left') {
                    mediaEl.style.display = 'block';
                    mediaEl.style.float = 'left';
                    mediaEl.style.margin = '4px 14px 8px 0';
                } else if (zone === 'right') {
                    mediaEl.style.display = 'block';
                    mediaEl.style.float = 'right';
                    mediaEl.style.margin = '4px 0 8px 14px';
                } else {
                    mediaEl.style.display = 'block';
                    mediaEl.style.float = 'none';
                    mediaEl.style.margin = '10px auto';
                }
            };

            if (candidates.length > 0) {
                let targetBlock: HTMLElement | null = null;
                let bestDist = Infinity;
                for (const blk of candidates) {
                    const bRect = blk.getBoundingClientRect();
                    const midY = (bRect.top + bRect.bottom) / 2;
                    const dist = (dropY >= bRect.top && dropY <= bRect.bottom) ? 0 : Math.abs(dropY - midY);
                    if (dist < bestDist) {
                        bestDist = dist;
                        targetBlock = blk;
                    }
                }

                if (targetBlock) {
                    const emptyTarget = isBlockEmpty(targetBlock);
                    applyBlockFlowStyle(alignZone, emptyTarget);

                    if (emptyTarget) {
                        // Place inside the empty spacer block (clearing <br> if needed)
                        const brOnly = targetBlock.querySelector('br');
                        if (brOnly && targetBlock.childNodes.length === 1) {
                            targetBlock.removeChild(brOnly);
                        }
                        targetBlock.appendChild(mediaEl);
                    } else if (mediaEl.style.float === 'left' || mediaEl.style.float === 'right') {
                        // Insert at the start of the target paragraph so the paragraph's text wraps cleanly beside it
                        if (targetBlock.firstChild !== mediaEl) {
                            targetBlock.insertBefore(mediaEl, targetBlock.firstChild);
                        }
                    } else {
                        // Centered: place before or after the target block
                        const bRect = targetBlock.getBoundingClientRect();
                        if (dropY < (bRect.top + bRect.bottom) / 2) {
                            editor.insertBefore(mediaEl, targetBlock);
                        } else {
                            editor.insertBefore(mediaEl, targetBlock.nextSibling);
                        }
                    }
                    return;
                }
            }

            // Fallback when editor has no wrapper blocks
            applyBlockFlowStyle(alignZone, true);
        };

        const finishDrag = () => {
            const activeDrag = dragRef.current;
            if (!activeDrag) return;
            const didMove = activeDrag.hasMoved;
            const mode = activeDrag.mode;
            const dropSlot = besideDropTargetRef.current;
            besideDropTargetRef.current = null;
            setBesideDropTarget(null);
            dragRef.current = null;
            mediaEl.style.opacity = '1';
            if (didMove) {
                if (mode === 'move') {
                    if (dropSlot && dropSlot.targetEl.isConnected) {
                        mediaEl.style.transform = '';
                        mediaEl.style.position = '';
                        mediaEl.style.left = '';
                        mediaEl.style.top = '';
                        mediaEl.style.zIndex = '';
                        for (const img of [dropSlot.targetEl, mediaEl]) {
                            img.style.display = 'inline-block';
                            img.style.float = 'none';
                            img.style.verticalAlign = 'top';
                            img.style.margin = '4px';
                        }
                        if (dropSlot.side === 'left') {
                            dropSlot.targetEl.insertAdjacentElement('beforebegin', mediaEl);
                        } else {
                            dropSlot.targetEl.insertAdjacentElement('afterend', mediaEl);
                        }
                    } else {
                        snapImageIntoFlow(lastClientX, lastClientY);
                    }
                }
                if (mediaEl.isConnected) {
                    setRect(mediaEl.getBoundingClientRect());
                }
                triggerSave();
            } else if (mediaEl.isConnected) {
                setRect(mediaEl.getBoundingClientRect());
            }
        };

        const onWinPointerMove = (e: PointerEvent) => {
            if (!dragRef.current) return;
            e.preventDefault();
            applyMoveOrResize(e.clientX, e.clientY);
        };

        const onWinTouchMove = (e: TouchEvent) => {
            if (!dragRef.current || e.touches.length === 0) return;
            if (e.cancelable) e.preventDefault();
            const touch = e.touches[0];
            applyMoveOrResize(touch.clientX, touch.clientY);
        };

        const onWinPointerUp = () => finishDrag();
        const onWinTouchEnd = () => finishDrag();

        window.addEventListener('pointermove', onWinPointerMove, { passive: false });
        window.addEventListener('pointerup', onWinPointerUp);
        window.addEventListener('pointercancel', onWinPointerUp);
        window.addEventListener('touchmove', onWinTouchMove, { passive: false });
        window.addEventListener('touchend', onWinTouchEnd);
        window.addEventListener('touchcancel', onWinTouchEnd);

        return () => {
            window.removeEventListener('pointermove', onWinPointerMove);
            window.removeEventListener('pointerup', onWinPointerUp);
            window.removeEventListener('pointercancel', onWinPointerUp);
            window.removeEventListener('touchmove', onWinTouchMove);
            window.removeEventListener('touchend', onWinTouchEnd);
            window.removeEventListener('touchcancel', onWinTouchEnd);
        };
    }, [editorRef, mediaEl, triggerSave]);

    // Dismiss on tap outside
    useEffect(() => {
        const handler = (e: PointerEvent) => {
            if (dragRef.current?.hasMoved) return;
            const target = e.target as HTMLElement;
            if (!target) return;
            if (!mediaEl.contains(target) && target !== mediaEl && !target.closest('.img-overlay-toolbar') && !target.closest('.note-image-overlay-box')) {
                onClose();
            }
        };
        const t = setTimeout(() => document.addEventListener('pointerdown', handler), 180);
        return () => { clearTimeout(t); document.removeEventListener('pointerdown', handler); };
    }, [mediaEl, onClose]);

    const handleDelete = (e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        if (mediaEl.parentNode) {
            mediaEl.parentNode.removeChild(mediaEl);
            triggerSave();
            onClose();
        }
    };

    const setAlign = (alignMode: 'left' | 'center' | 'right' | 'inline') => {
        mediaEl.style.transform = '';
        mediaEl.style.position = '';
        mediaEl.style.left = '';
        mediaEl.style.top = '';
        mediaEl.style.zIndex = '';
        if (alignMode === 'left') {
            mediaEl.style.display = 'block';
            mediaEl.style.float = 'left';
            mediaEl.style.margin = '4px 14px 8px 0';
        } else if (alignMode === 'center') {
            mediaEl.style.display = 'block';
            mediaEl.style.float = 'none';
            mediaEl.style.margin = '10px auto';
        } else if (alignMode === 'right') {
            mediaEl.style.display = 'block';
            mediaEl.style.float = 'right';
            mediaEl.style.margin = '4px 0 8px 14px';
        } else if (alignMode === 'inline') {
            mediaEl.style.display = 'inline-block';
            mediaEl.style.float = 'none';
            mediaEl.style.verticalAlign = 'top';
            mediaEl.style.margin = '4px';
        }
        setRect(mediaEl.getBoundingClientRect());
        triggerSave();
    };

    const [isLocked, setIsLocked] = useState<boolean>(() => mediaEl.getAttribute('data-locked') === 'true');
    const [isLightEdge, setIsLightEdge] = useState<boolean>(false);
    const lastLockTapRef = useRef<number>(0);
    const [besideDropTarget, setBesideDropTarget] = useState<{ targetEl: HTMLElement; side: 'left' | 'right'; rect: { left: number; top: number; width: number; height: number } } | null>(null);
    const besideDropTargetRef = useRef<{ targetEl: HTMLElement; side: 'left' | 'right'; rect: { left: number; top: number; width: number; height: number } } | null>(null);

    useEffect(() => {
        setIsLocked(mediaEl.getAttribute('data-locked') === 'true');
        if (mediaEl instanceof HTMLImageElement) {
            setIsLightEdge(detectLightImageEdges(mediaEl));
        }
    }, [mediaEl]);

    const handleLockClick = (e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        const lang = useStore.getState().language;
        if (!isLocked) {
            // 1 tap to lock
            lastLockTapRef.current = 0;
            setIsLocked(true);
            mediaEl.setAttribute('data-locked', 'true');
            triggerSave();
            useStore.getState().showToast(lt(lang, 'Imagen bloqueada', 'Image locked'), 'info');
            return;
        }
        // 2 taps to unlock
        const now = Date.now();
        if (now - lastLockTapRef.current < 420) {
            lastLockTapRef.current = 0;
            setIsLocked(false);
            mediaEl.removeAttribute('data-locked');
            triggerSave();
            useStore.getState().showToast(lt(lang, 'Imagen desbloqueada', 'Image unlocked'), 'info');
        } else {
            lastLockTapRef.current = now;
            useStore.getState().showToast(
                lt(lang, 'Toca dos veces el candado para desbloquear la imagen', 'Double-tap the lock to unlock the image'),
                'info'
            );
        }
    };

    const handleResizeStart = (e: React.PointerEvent, handle: string) => {
        if (isLocked) return;
        e.preventDefault();
        e.stopPropagation();
        const currentLeft = parseFloat(mediaEl.style.left || '0') || 0;
        const currentTop = parseFloat(mediaEl.style.top || '0') || 0;
        dragRef.current = {
            mode: 'resize',
            handle,
            startX: e.clientX,
            startY: e.clientY,
            startW: mediaEl.getBoundingClientRect().width,
            startLeft: currentLeft,
            startTop: currentTop,
            hasMoved: false,
        };
        try {
            (e.target as HTMLElement).setPointerCapture(e.pointerId);
        } catch { }
    };

    const handleMoveStart = (e: React.PointerEvent) => {
        if (isLocked) return;
        e.preventDefault();
        e.stopPropagation();
        const elRect = mediaEl.getBoundingClientRect();
        const currentLeft = parseFloat(mediaEl.style.left || '0') || 0;
        const currentTop = parseFloat(mediaEl.style.top || '0') || 0;

        dragRef.current = {
            mode: 'move',
            handle: 'center',
            startX: e.clientX,
            startY: e.clientY,
            startW: elRect.width,
            startLeft: currentLeft,
            startTop: currentTop,
            hasMoved: false,
        };
        try {
            (e.target as HTMLElement).setPointerCapture(e.pointerId);
        } catch { }
    };

    const PAD = 6;
    const dotColor = isLightEdge ? '#18181b' : '#ffffff';
    const dotShadow = isLightEdge ? '0 1px 3px rgba(255,255,255,0.85)' : '0 1px 4px rgba(0,0,0,0.48)';
    const handleStyle = (extra: React.CSSProperties = {}): React.CSSProperties => ({
        position: 'absolute',
        width: 24, height: 24,
        background: 'transparent',
        border: 'none',
        borderRadius: '50%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        pointerEvents: 'all',
        touchAction: 'none',
        zIndex: 35,
        ...extra,
    });
    const dotInnerStyle: React.CSSProperties = {
        width: 9,
        height: 9,
        borderRadius: '50%',
        background: dotColor,
        boxShadow: dotShadow,
        pointerEvents: 'none',
    };

    const toolbarNearTop = rect.top < 75;

    return createPortal(
        <div
            style={{ position: 'fixed', inset: 0, zIndex: 100050, pointerEvents: 'none' }}
        >
            {besideDropTarget && (
                <div
                    style={{
                        position: 'fixed',
                        left: besideDropTarget.rect.left,
                        top: besideDropTarget.rect.top,
                        width: besideDropTarget.rect.width,
                        height: besideDropTarget.rect.height,
                        borderRadius: 14,
                        background: isDark ? 'rgba(63, 63, 70, 0.78)' : 'rgba(228, 228, 231, 0.88)',
                        border: `2px dashed ${isDark ? 'rgba(161, 161, 170, 0.75)' : 'rgba(161, 161, 170, 0.9)'}`,
                        color: isDark ? '#f4f4f5' : '#52525b',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        pointerEvents: 'none',
                        zIndex: 100040,
                        boxShadow: '0 4px 14px rgba(0,0,0,0.12)',
                    }}
                >
                    <Plus className="w-7 h-7" />
                </div>
            )}
            <div
                className="note-image-overlay-box"
                style={{
                    position: 'absolute',
                    left: rect.left - PAD,
                    top: rect.top - PAD,
                    width: Math.max(40, rect.width + PAD * 2),
                    height: Math.max(40, rect.height + PAD * 2),
                    pointerEvents: 'all',
                    touchAction: isLocked ? 'auto' : 'none',
                    cursor: isLocked ? 'default' : 'grab',
                }}
                onPointerDown={handleMoveStart}
                onClick={e => e.stopPropagation()}
                onDoubleClick={e => {
                    e.preventDefault();
                    e.stopPropagation();
                    const src = mediaEl.getAttribute('data-local-uri') || (mediaEl as HTMLImageElement).currentSrc || (mediaEl as HTMLImageElement).src;
                    if (src && onImageClick) onImageClick(src);
                }}
            >
                {/* Locked state: ONLY show floating Lock button above image (no handles, no Mover, no toolbar) */}
                {isLocked ? (
                    <button
                        type="button"
                        onPointerDown={e => e.stopPropagation()}
                        onClick={handleLockClick}
                        style={{
                            position: 'absolute',
                            top: toolbarNearTop ? 'auto' : -44,
                            bottom: toolbarNearTop ? -44 : 'auto',
                            left: '50%',
                            transform: 'translateX(-50%)',
                            width: 36,
                            height: 36,
                            borderRadius: '50%',
                            background: isDark ? '#18181b' : '#ffffff',
                            border: `1.5px solid ${isDark ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.15)'}`,
                            color: isDark ? '#ffffff' : '#18181b',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            boxShadow: '0 4px 14px rgba(0,0,0,0.22)',
                            pointerEvents: 'all',
                            cursor: 'pointer',
                            zIndex: 45,
                        }}
                        title="Doble toque para desbloquear"
                    >
                        <Lock className="w-4 h-4" />
                    </button>
                ) : (
                    <>
                        {/* Selection border — sleek medium gray */}
                        <div style={{
                            position: 'absolute', inset: 0,
                            border: `1.5px solid ${borderCol}`,
                            borderRadius: 14,
                            pointerEvents: 'none',
                            boxShadow: '0 0 0 1px rgba(113,113,122,0.2)',
                        }} />

                        {/* Corner bracket indicators (matching user's sketch: ┌ ┐ └ ┘) */}
                        <div style={{
                            position: 'absolute', top: -2, left: -2, width: 22, height: 22,
                            borderTop: `3.5px solid ${isDark ? '#ffffff' : '#18181b'}`,
                            borderLeft: `3.5px solid ${isDark ? '#ffffff' : '#18181b'}`,
                            borderTopLeftRadius: 8, pointerEvents: 'none', zIndex: 32,
                        }} />
                        <div style={{
                            position: 'absolute', top: -2, right: -2, width: 22, height: 22,
                            borderTop: `3.5px solid ${isDark ? '#ffffff' : '#18181b'}`,
                            borderRight: `3.5px solid ${isDark ? '#ffffff' : '#18181b'}`,
                            borderTopRightRadius: 8, pointerEvents: 'none', zIndex: 32,
                        }} />
                        <div style={{
                            position: 'absolute', bottom: -2, left: -2, width: 22, height: 22,
                            borderBottom: `3.5px solid ${isDark ? '#ffffff' : '#18181b'}`,
                            borderLeft: `3.5px solid ${isDark ? '#ffffff' : '#18181b'}`,
                            borderBottomLeftRadius: 8, pointerEvents: 'none', zIndex: 32,
                        }} />
                        <div style={{
                            position: 'absolute', bottom: -2, right: -2, width: 22, height: 22,
                            borderBottom: `3.5px solid ${isDark ? '#ffffff' : '#18181b'}`,
                            borderRight: `3.5px solid ${isDark ? '#ffffff' : '#18181b'}`,
                            borderBottomRightRadius: 8, pointerEvents: 'none', zIndex: 32,
                        }} />

                        {/* Floating alignment & action bar above (or below if near top) image */}
                        <div
                            className="img-overlay-toolbar"
                            onPointerDown={e => e.stopPropagation()}
                            style={{
                                position: 'absolute',
                                top: toolbarNearTop ? 'auto' : -48,
                                bottom: toolbarNearTop ? -48 : 'auto',
                                left: '50%',
                                transform: 'translateX(-50%)',
                                background: isDark ? '#18181b' : '#ffffff',
                                border: `1.5px solid ${isDark ? 'rgba(255,255,255,0.15)' : 'rgba(0,0,0,0.15)'}`,
                                borderRadius: 24,
                                padding: '4px 10px',
                                display: 'flex',
                                alignItems: 'center',
                                gap: 4,
                                boxShadow: '0 4px 16px rgba(0,0,0,0.28)',
                                pointerEvents: 'all',
                                zIndex: 45,
                                whiteSpace: 'nowrap',
                            }}
                        >
                            <button
                                onClick={() => setAlign('left')}
                                style={{ padding: 4, borderRadius: 6, color: isDark ? '#e4e4e7' : '#27272a' }}
                                title="Alinear izquierda"
                            >
                                <AlignLeft className="w-4 h-4" />
                            </button>
                            <button
                                onClick={() => setAlign('center')}
                                style={{ padding: 4, borderRadius: 6, color: isDark ? '#e4e4e7' : '#27272a' }}
                                title="Centrar"
                            >
                                <AlignCenter className="w-4 h-4" />
                            </button>
                            <button
                                onClick={() => setAlign('right')}
                                style={{ padding: 4, borderRadius: 6, color: isDark ? '#e4e4e7' : '#27272a' }}
                                title="Alinear derecha"
                            >
                                <AlignRight className="w-4 h-4" />
                            </button>
                            <button
                                onClick={() => setAlign('inline')}
                                style={{ padding: '2px 6px', borderRadius: 6, fontSize: 11, fontWeight: 700, color: isDark ? '#e4e4e7' : '#27272a' }}
                                title="Lado a lado (Inline)"
                            >
                                ⇄
                            </button>

                            <button
                                type="button"
                                onClick={handleLockClick}
                                style={{ padding: 4, borderRadius: 6, color: isDark ? '#e4e4e7' : '#27272a' }}
                                title="Doble clic para bloquear imagen"
                            >
                                <Unlock className="w-4 h-4" />
                            </button>

                            {onImageClick && (
                                <button
                                    onClick={() => {
                                        const src = mediaEl.getAttribute('data-local-uri') || (mediaEl as HTMLImageElement).currentSrc || (mediaEl as HTMLImageElement).src;
                                        if (src) onImageClick(src);
                                    }}
                                    style={{ padding: 4, borderRadius: 6, color: isDark ? '#e4e4e7' : '#27272a' }}
                                    title="Pantalla completa"
                                >
                                    <Maximize2 className="w-4 h-4" />
                                </button>
                            )}

                            <div style={{ width: 1, height: 16, background: isDark ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.15)', margin: '0 2px' }} />

                            {/* Delete button */}
                            <button
                                onClick={handleDelete}
                                style={{
                                    padding: '4px 8px',
                                    borderRadius: 14,
                                    background: '#ef4444',
                                    color: '#ffffff',
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: 3,
                                    fontSize: 11,
                                    fontWeight: 700,
                                    cursor: 'pointer',
                                }}
                                title="Eliminar"
                            >
                                <Trash2 className="w-3.5 h-3.5" />
                            </button>
                        </div>

                        {/* Move badge — center indicator */}
                        <div
                            onPointerDown={handleMoveStart}
                            style={{
                                position: 'absolute',
                                top: '50%', left: '50%',
                                transform: 'translate(-50%,-50%)',
                                padding: '6px 12px',
                                background: moveBg,
                                border: `1.5px solid ${handleBorder}`,
                                borderRadius: 20,
                                display: 'flex', alignItems: 'center', gap: 6,
                                boxShadow: '0 4px 12px rgba(0,0,0,0.3)',
                                color: moveColor,
                                fontSize: 12,
                                fontWeight: 700,
                                pointerEvents: 'all',
                                touchAction: 'none',
                                userSelect: 'none',
                                cursor: 'grab',
                                zIndex: 22,
                            }}
                        >
                            <Move className="w-4 h-4" />
                            <span>Mover</span>
                        </div>

                        {/* Width label */}
                        <div style={{
                            position: 'absolute', bottom: PAD + 4, right: PAD + 4,
                            fontSize: 10, fontWeight: 700,
                            background: 'rgba(0,0,0,0.65)', color: '#fff',
                            padding: '2px 6px', borderRadius: 8, pointerEvents: 'none',
                        }}>{Math.round(rect.width)}px</div>

                        {/* Edge resize strips (generous 28px touch targets on all 4 borders) */}
                        {/* Right border strip */}
                        <div
                            style={{ position: 'absolute', top: 14, bottom: 14, right: -12, width: 28, cursor: 'ew-resize', touchAction: 'none', zIndex: 28 }}
                            onPointerDown={e => handleResizeStart(e, 'r')}
                        />
                        {/* Left border strip */}
                        <div
                            style={{ position: 'absolute', top: 14, bottom: 14, left: -12, width: 28, cursor: 'ew-resize', touchAction: 'none', zIndex: 28 }}
                            onPointerDown={e => handleResizeStart(e, 'l')}
                        />
                        {/* Bottom border strip */}
                        <div
                            style={{ position: 'absolute', left: 14, right: 14, bottom: -12, height: 28, cursor: 'ns-resize', touchAction: 'none', zIndex: 28 }}
                            onPointerDown={e => handleResizeStart(e, 'b')}
                        />
                        {/* Top border strip */}
                        <div
                            style={{ position: 'absolute', left: 14, right: 14, top: -12, height: 28, cursor: 'ns-resize', touchAction: 'none', zIndex: 28 }}
                            onPointerDown={e => handleResizeStart(e, 't')}
                        />

                        {/* Corner resize handle dots (24px touch target, fine 9px auto-contrast dot inside) */}
                        <div style={handleStyle({ top: -11, left: -11, cursor: 'nwse-resize' })} onPointerDown={e => handleResizeStart(e, 'tl')}><span style={dotInnerStyle} /></div>
                        <div style={handleStyle({ top: -11, right: -11, cursor: 'nesw-resize' })} onPointerDown={e => handleResizeStart(e, 'tr')}><span style={dotInnerStyle} /></div>
                        <div style={handleStyle({ bottom: -11, left: -11, cursor: 'nesw-resize' })} onPointerDown={e => handleResizeStart(e, 'bl')}><span style={dotInnerStyle} /></div>
                        <div style={handleStyle({ bottom: -11, right: -11, cursor: 'nwse-resize' })} onPointerDown={e => handleResizeStart(e, 'br')}><span style={dotInnerStyle} /></div>

                        {/* Edge mid handle dots */}
                        <div style={handleStyle({ top: -11, left: 'calc(50% - 12px)', cursor: 'ns-resize' })} onPointerDown={e => handleResizeStart(e, 't')}><span style={dotInnerStyle} /></div>
                        <div style={handleStyle({ bottom: -11, left: 'calc(50% - 12px)', cursor: 'ns-resize' })} onPointerDown={e => handleResizeStart(e, 'b')}><span style={dotInnerStyle} /></div>
                        <div style={handleStyle({ top: 'calc(50% - 12px)', left: -11, cursor: 'ew-resize' })} onPointerDown={e => handleResizeStart(e, 'l')}><span style={dotInnerStyle} /></div>
                        <div style={handleStyle({ top: 'calc(50% - 12px)', right: -11, cursor: 'ew-resize' })} onPointerDown={e => handleResizeStart(e, 'r')}><span style={dotInnerStyle} /></div>
                    </>
                )}
            </div>
        </div>,
        document.body
    );
}

function FontDropdown({ language, applyFormat }: { language: string, applyFormat: (cmd: string, val: string) => void }) {
    const [isOpen, setIsOpen] = useState(false);
    const customFonts = useStore(state => state.customFonts || []);
    const addCustomFont = useStore(state => state.addCustomFont);
    const fontInputRef = useRef<HTMLInputElement>(null);
    const savedRangeRef = useRef<Range | null>(null);

    const saveSelection = () => {
        const sel = window.getSelection();
        if (sel && sel.rangeCount > 0) {
            savedRangeRef.current = sel.getRangeAt(0).cloneRange();
        }
    };

    const restoreSelection = () => {
        const range = savedRangeRef.current;
        if (!range) return;
        const sel = window.getSelection();
        if (sel) { sel.removeAllRanges(); sel.addRange(range); }
    };

    const handleApplyFont = (fontName: string) => {
        hideKeyboard();
        restoreSelection();
        applyFormat('fontName', fontName);
        setIsOpen(false);
    };

    const handleFontFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;

        const ext = file.name.split('.').pop()?.toLowerCase();
        if (!['ttf', 'otf', 'woff', 'woff2'].includes(ext || '')) return;

        const fontName = file.name.replace(/\.[^/.]+$/, "").replace(/[^a-zA-Z0-9_\-\s]/g, "").trim() || "Fuente Personalizada";
        const reader = new FileReader();

        reader.onload = (event) => {
            const dataUrl = event.target?.result as string;
            if (dataUrl) {
                const newFont = {
                    id: `font_${Date.now()}`,
                    name: fontName,
                    dataUrl: dataUrl,
                    format: (ext === 'ttf' ? 'truetype' : ext === 'otf' ? 'opentype' : (ext as string))
                };
                addCustomFont(newFont);
                restoreSelection();
                applyFormat('fontName', fontName);
                setIsOpen(false);
            }
        };
        reader.readAsDataURL(file);
        if (e.target) e.target.value = '';
    };

    const standardFonts = [
        { name: lt(language, "Predeterminada", "Default"), fontName: "inherit", previewFamily: "inherit" },
        { name: "Arial", fontName: "Arial", previewFamily: "Arial, sans-serif" },
        { name: "Calibri", fontName: "Calibri", previewFamily: "Calibri, Carlito, sans-serif" },
        { name: "Georgia", fontName: "Georgia", previewFamily: "Georgia, serif" },
        { name: "Times New Roman", fontName: "Times New Roman", previewFamily: "Times New Roman, serif" },
        { name: "Courier New", fontName: "Courier New", previewFamily: "Courier New, monospace" },
        { name: "Comic Sans MS", fontName: "Comic Sans MS", previewFamily: "Comic Sans MS, cursive" },
        { name: "Verdana", fontName: "Verdana", previewFamily: "Verdana, Geneva, sans-serif" },
        { name: "Impact", fontName: "Impact", previewFamily: "Impact, Haettenschweiler, sans-serif" },
    ];

    const fontScrimBlur = useDeferredBlur(isOpen);

    return (
        <div className="relative shrink-0">
            <button
                onMouseDown={(e) => {
                    e.preventDefault();
                    hideKeyboard();
                    saveSelection();
                    setIsOpen(!isOpen);
                }}
                className={`flex items-center gap-1 px-2 py-1 rounded-md text-xs font-semibold transition-all active:scale-95 cursor-pointer ${isOpen
                    ? "bg-zinc-200 text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100 border border-zinc-300 dark:border-zinc-700 font-bold"
                    : "text-zinc-700 dark:text-white/70 hover:bg-zinc-100 dark:hover:bg-white/10"
                    }`}
                title={lt(language, "Fuente de Letra", "Font Family")}
            >
                <Type className="w-3.5 h-3.5 text-zinc-700 dark:text-zinc-300" />
                <span className="text-[11px] font-bold">{lt(language, "Fuente", "Font")}</span>
                <ChevronDown className="w-3 h-3 opacity-60" />
            </button>

            {isOpen && typeof document !== 'undefined' && createPortal(
                <div className={`fixed inset-0 z-[99999] flex items-end sm:items-center justify-center p-3 sm:p-4 bg-black/50 ${fontScrimBlur ? "backdrop-blur-sm" : ""} animate-in fade-in duration-150`}>
                    <div className="absolute inset-0" onClick={() => setIsOpen(false)} />
                    <div className="relative z-10 w-full max-w-xs sm:max-w-sm bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-white/15 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[75vh] animate-in zoom-in-95 duration-150">
                        <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-100 dark:border-white/10 bg-zinc-50/50 dark:bg-zinc-800/50">
                            <div className="flex items-center gap-2">
                                <Type className="w-4 h-4 text-zinc-800 dark:text-zinc-200" />
                                <span className="font-bold text-sm text-foreground">
                                    {lt(language, "Seleccionar Fuente", "Select Font")}
                                </span>
                            </div>
                            <button
                                onClick={() => setIsOpen(false)}
                                className="p-1.5 rounded-lg hover:bg-zinc-200 dark:hover:bg-white/10 text-muted-foreground transition-colors cursor-pointer"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>

                        <div className="flex-1 overflow-y-auto p-2 space-y-1">
                            <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                                {lt(language, "Fuentes del Sistema", "System Fonts")}
                            </div>
                            <div className="grid grid-cols-1 gap-1">
                                {standardFonts.map((font) => (
                                    <button
                                        key={font.fontName}
                                        onMouseDown={(e) => {
                                            e.preventDefault();
                                            handleApplyFont(font.fontName);
                                        }}
                                        className="w-full text-left px-3 py-2 rounded-xl hover:bg-zinc-100 dark:hover:bg-white/10 hover:text-foreground transition-colors flex items-center justify-between cursor-pointer border border-transparent hover:border-zinc-200 dark:hover:border-white/10"
                                        style={{ fontFamily: font.previewFamily }}
                                    >
                                        <span className="text-sm font-medium">{font.name}</span>
                                        <span className="text-xs opacity-60">AaBbCc 123</span>
                                    </button>
                                ))}
                            </div>

                            {customFonts.length > 0 && (
                                <>
                                    <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground border-t border-zinc-100 dark:border-white/10 pt-2 mt-2">
                                        {lt(language, "Fuentes Personalizadas", "Custom Fonts")}
                                    </div>
                                    <div className="grid grid-cols-1 gap-1">
                                        {customFonts.map((font) => (
                                            <button
                                                key={font.id}
                                                onMouseDown={(e) => {
                                                    e.preventDefault();
                                                    handleApplyFont(font.name);
                                                }}
                                                className="w-full text-left px-3 py-2 rounded-xl hover:bg-zinc-100 dark:hover:bg-white/10 hover:text-foreground transition-colors flex items-center justify-between cursor-pointer border border-transparent hover:border-zinc-200 dark:hover:border-white/10"
                                                style={{ fontFamily: font.name }}
                                            >
                                                <span className="text-sm font-medium truncate">{font.name}</span>
                                                <span className="text-xs opacity-60 font-mono">AaBbCc</span>
                                            </button>
                                        ))}
                                    </div>
                                </>
                            )}
                        </div>

                        <div className="p-3 border-t border-zinc-100 dark:border-white/10 bg-zinc-50/50 dark:bg-zinc-800/50">
                            {/* Hidden file input — use onClick (not onMouseDown+preventDefault) so Android WebView opens the native file picker */}
                            <input
                                type="file"
                                ref={fontInputRef}
                                accept=".ttf,.otf,.woff,.woff2"
                                className="hidden"
                                onChange={handleFontFileUpload}
                            />
                            <button
                                onClick={() => {
                                    saveSelection();
                                    fontInputRef.current?.click();
                                }}
                                className="w-full flex items-center justify-center gap-2 p-2.5 bg-zinc-900 hover:bg-black dark:bg-white dark:hover:bg-zinc-200 text-white dark:text-black rounded-xl font-bold transition-all text-xs cursor-pointer shadow-md shadow-zinc-900/10 dark:shadow-black/40 active:scale-95"
                            >
                                <Plus className="w-4 h-4" />
                                <span>{lt(language, "Añadir fuente desde almacenamiento", "Add font from storage")}</span>
                            </button>
                            <p className="text-center text-[10px] text-muted-foreground mt-1.5 opacity-70">
                                {lt(language, "Formatos admitidos: TTF, OTF, WOFF, WOFF2", "Supported formats: TTF, OTF, WOFF, WOFF2")}
                            </p>
                        </div>
                    </div>
                </div>,
                document.body
            )}
        </div>
    );
}

// Sub-components for blocks (Inline for simplicity now, could separate)

const sessionAutoAttemptedAttachments = new Set<string>();

function ImageBlockRenderer({ block, idx, isFirst, isLast, moveBlock, removeBlock, onChange, onImageClick, noteId }: any) {
    const language = useStore(state => state.language);
    const [showControls, setShowControls] = useState(false);
    const [isResizingActive, setIsResizingActive] = useState(false);
    const longPressTimerRef = useRef<NodeJS.Timeout | null>(null);
    const suppressClickRef = useRef(false);
    const touchStartPosRef = useRef<{ x: number, y: number } | null>(null);
    const [downloadedUri, setDownloadedUri] = useState<string | null>(null);
    const rawContent = downloadedUri || (typeof block.content === 'string' ? block.content : '');
    const isNeedsRemoteFetch =
        !!block.driveFileId &&
        (!rawContent ||
            rawContent.startsWith('drive://') ||
            (!Capacitor.isNativePlatform() && (rawContent.startsWith('file://') || rawContent.startsWith('/data/'))));
    const hasImage = !!rawContent || !!block.driveFileId;
    const [imageError, setImageError] = useState(false);
    const [isRetryingDownload, setIsRetryingDownload] = useState(false);
    const [failReason, setFailReason] = useState<import('@/lib/attachment-store').AttachmentFailReason | null>(null);
    const [failMessage, setFailMessage] = useState<{ title: string; subtitle: string } | null>(null);
    const isDownloadingFromStore = useStore(state => Boolean(noteId && state.downloadingBlocks?.[`${noteId}:${block.id}`]));
    const isDownloading = Boolean(block.isDownloading || isDownloadingFromStore || isRetryingDownload);
    const isSynced = !!(block.driveFileId && hasImage && !isDownloading && !imageError && !isNeedsRemoteFetch);
    // Width in pixels (null = auto/natural)
    const [imgWidth, setImgWidth] = useState<number | null>(block.imageWidth || null);
    const containerRef = useRef<HTMLDivElement>(null);
    const dragRef = useRef<{ startX: number; startY: number; startW: number; handle: string } | null>(null);

    useEffect(() => {
        if (rawContent && !rawContent.startsWith('drive://') && (Capacitor.isNativePlatform() || (!rawContent.startsWith('file://') && !rawContent.startsWith('/data/')))) {
            setImageError(false);
            setFailReason(null);
            setFailMessage(null);
        }
    }, [rawContent]);

    const runDownload = useCallback(async (isManual: boolean) => {
        if (!block.driveFileId || isRetryingDownload) return;
        setIsRetryingDownload(true);
        try {
            const [{ ensureAttachment, getFailureMessage }, { useStore }] = await Promise.all([
                import('@/lib/attachment-store'),
                import('@/lib/store'),
            ]);
            const res = await ensureAttachment({
                driveFileId: block.driveFileId,
                noteId,
                blockId: block.id,
                type: block.type === 'drawing' ? 'drawing' : 'image',
                driveSize: block.driveSize,
                confirmLarge: isManual,
            });
            if (res.ok && res.uri) {
                setDownloadedUri(res.uri);
                setImageError(false);
                setFailReason(null);
                setFailMessage(null);
            } else {
                const reason = res.reason || 'network';
                const msg = getFailureMessage(reason, useStore.getState().language);
                setFailReason(reason);
                setFailMessage(msg);
                setImageError(true);
                if (isManual) {
                    useStore.getState().showToast(`${msg.title}. ${msg.subtitle}`, 'error');
                }
            }
        } finally {
            setIsRetryingDownload(false);
        }
    }, [noteId, block.id, block.driveFileId, block.type, block.driveSize, isRetryingDownload]);

    const triggerManualDownload = useCallback(() => {
        void runDownload(true);
    }, [runDownload]);

    // Auto-intentar descarga 1 sola vez por bloque y sesión al abrir la nota si falta copia local o da error de carga
    useEffect(() => {
        if (!block.driveFileId || isDownloading || downloadedUri) return;
        if (!isNeedsRemoteFetch && !imageError) return;
        const attemptKey = `${noteId || 'nonote'}:${block.id}:${block.driveFileId}`;
        if (sessionAutoAttemptedAttachments.has(attemptKey)) {
            return;
        }
        sessionAutoAttemptedAttachments.add(attemptKey);
        void runDownload(false);
    }, [isNeedsRemoteFetch, imageError, block.driveFileId, block.id, noteId, isDownloading, downloadedUri, runDownload]);

    // Prefer the compressed editor thumbnail (if one exists); fall back to the original on load error
    const [thumbFailed, setThumbFailed] = useState(false);
    useEffect(() => { setThumbFailed(false); }, [rawContent]);
    const thumbUri = hasImage && !imageError && !thumbFailed && !isNeedsRemoteFetch ? getEditorThumbUri(rawContent) : null;
    const usingThumb = !!thumbUri;
    const imageSrc = useLocalUrl(
        hasImage
            ? (isNeedsRemoteFetch && block.driveFileId
                ? `drive://${block.driveFileId}`
                : (thumbUri || rawContent))
            : null
    );

    useEffect(() => {
        if (!isResizingActive) return;
        const handleOutside = (e: MouseEvent | TouchEvent) => {
            if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
                setIsResizingActive(false);
                setShowControls(false);
            }
        };
        document.addEventListener('pointerdown', handleOutside);
        return () => document.removeEventListener('pointerdown', handleOutside);
    }, [isResizingActive]);

    // Pointer-based resize & vertical block move (works for both mouse and touch)
    const isLocked = Boolean(block.imageLocked);
    const [isLightEdge, setIsLightEdge] = useState(false);
    const lastLockTapRef = useRef<number>(0);

    const handleBlockLockClick = (e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        if (!isLocked) {
            // 1 tap to lock
            lastLockTapRef.current = 0;
            onChange(block.content, { imageLocked: true });
            useStore.getState().showToast(lt(language, 'Imagen bloqueada', 'Image locked'), 'info');
            return;
        }
        // 2 taps to unlock
        const now = Date.now();
        if (now - lastLockTapRef.current < 420) {
            lastLockTapRef.current = 0;
            onChange(block.content, { imageLocked: false });
            useStore.getState().showToast(lt(language, 'Imagen desbloqueada', 'Image unlocked'), 'info');
        } else {
            lastLockTapRef.current = now;
            useStore.getState().showToast(
                lt(language, 'Toca dos veces el candado para desbloquear la imagen', 'Double-tap the lock to unlock the image'),
                'info'
            );
        }
    };

    const startResize = (e: React.PointerEvent, handle: string) => {
        if (isLocked) return;
        e.preventDefault();
        e.stopPropagation();
        const container = containerRef.current;
        if (!container) return;
        const currentW = container.getBoundingClientRect().width;
        dragRef.current = { startX: e.clientX, startY: e.clientY, startW: currentW, handle };
        (e.target as HTMLElement).setPointerCapture(e.pointerId);
    };

    const onPointerMove = (e: React.PointerEvent) => {
        if (!dragRef.current || !containerRef.current) return;
        const { startX, startY, startW, handle } = dragRef.current;
        if (handle === 'move') {
            const dy = e.clientY - startY;
            if (dy < -65 && !isFirst) {
                dragRef.current.startY = e.clientY;
                moveBlock(idx, 'up');
            } else if (dy > 65 && !isLast) {
                dragRef.current.startY = e.clientY;
                moveBlock(idx, 'down');
            }
            return;
        }
        const parentW = containerRef.current.parentElement?.getBoundingClientRect().width || startW;
        let delta = e.clientX - startX;
        if (handle === 'bl' || handle === 'tl' || handle === 'l') delta = -delta;
        if (handle === 'bm' || handle === 'tm') delta = (e.clientY - startY) * (handle === 'tm' ? -1 : 1);
        const newW = Math.min(parentW, Math.max(80, startW + delta));
        setImgWidth(Math.round(newW));
    };

    const onPointerUp = (e: React.PointerEvent) => {
        if (!dragRef.current) return;
        const finalW = imgWidth ?? (containerRef.current?.getBoundingClientRect().width ?? null);
        if (finalW) {
            onChange(block.content, { imageWidth: Math.round(finalW) });
        }
        dragRef.current = null;
    };

    return (
        <>
            <div
                className={`relative group flex flex-col items-center justify-center transition-all ${hasImage || isDownloading
                    ? 'p-0 bg-transparent border-none min-h-[80px]'
                    : 'border-2 border-dashed border-white/10 p-4 min-h-[200px] bg-black/20 rounded-2xl'
                    }`}
                onContextMenu={(e) => {
                    if (hasImage && !isDownloading) {
                        e.preventDefault();
                        setShowControls(true);
                        setTimeout(() => setShowControls(false), 4000);
                    }
                }}
            >
                {/* Compact floating overlay for mobile image (hidden when locked) */}
                {showControls && !isLocked && (hasImage || isDownloading) && (
                    <div className="absolute top-2 right-2 flex gap-1 bg-white/90 dark:bg-zinc-950/80 backdrop-blur rounded-lg p-0.5 border border-zinc-200 dark:border-white/10 z-10 animate-in fade-in duration-200">
                        <button onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); if (!isFirst) moveBlock(idx, 'up'); }}
                            disabled={isFirst} className="p-1 text-zinc-700 dark:text-white/70 hover:text-zinc-900 dark:hover:text-white disabled:opacity-30" title="Subir">
                            <ChevronUp className="w-3.5 h-3.5" />
                        </button>
                        <button onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); if (!isLast) moveBlock(idx, 'down'); }}
                            disabled={isLast} className="p-1 text-zinc-700 dark:text-white/70 hover:text-zinc-900 dark:hover:text-white disabled:opacity-30" title="Bajar">
                            <ChevronDown className="w-3.5 h-3.5" />
                        </button>
                        <button onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); removeBlock(block.id); }}
                            className="p-1 text-red-500 hover:text-red-400" title="Eliminar">
                            <Trash2 className="w-3.5 h-3.5" />
                        </button>
                    </div>
                )}

                {isDownloading ? (
                    <div className="flex flex-col items-center justify-center w-full min-h-[200px] bg-black/20 rounded-2xl animate-pulse">
                        <ImageIcon className="w-12 h-12 text-white/20 mb-3 animate-bounce" />
                        <span className="text-white/40 text-sm font-medium">Descargando imagen...</span>
                    </div>
                ) : hasImage ? (
                    <div
                        ref={containerRef}
                        className={`note-image-block-resizable ${isResizingActive && !isLocked ? 'img-resizing' : ''} ${isLightEdge ? 'img-light-bg' : ''}`}
                        style={{ width: imgWidth ? `${imgWidth}px` : '100%' }}
                        onPointerDown={(e) => {
                            if (hasImage && !isDownloading) {
                                setIsResizingActive(true);
                                setShowControls(true);
                                if (isLocked) return;
                                const elRect = containerRef.current?.getBoundingClientRect();
                                if (elRect) {
                                    const EDGE = 24;
                                    const nearLeft = Math.abs(e.clientX - elRect.left) <= EDGE;
                                    const nearRight = Math.abs(e.clientX - elRect.right) <= EDGE;
                                    const nearTop = Math.abs(e.clientY - elRect.top) <= EDGE;
                                    const nearBottom = Math.abs(e.clientY - elRect.bottom) <= EDGE;
                                    let handle = 'move';
                                    if (nearTop && nearLeft) handle = 'tl';
                                    else if (nearTop && nearRight) handle = 'tr';
                                    else if (nearBottom && nearLeft) handle = 'bl';
                                    else if (nearBottom && nearRight) handle = 'br';
                                    else if (nearLeft) handle = 'l';
                                    else if (nearRight) handle = 'r';
                                    else if (nearTop) handle = 'tm';
                                    else if (nearBottom) handle = 'bm';
                                    startResize(e, handle);
                                }
                            }
                        }}
                        onContextMenu={(e) => {
                            if (hasImage && !isDownloading) {
                                e.preventDefault();
                                e.stopPropagation();
                                setIsResizingActive(true);
                                setShowControls(true);
                            }
                        }}
                        onPointerMove={onPointerMove}
                        onPointerUp={onPointerUp}
                        onPointerCancel={onPointerUp}
                    >
                        {imageError ? (
                            <div className="flex flex-col items-center justify-center p-6 bg-amber-500/10 border border-amber-500/20 rounded-2xl text-center w-full min-h-[160px]">
                                <AlertCircle className="w-10 h-10 text-amber-500 mb-2" />
                                <span className="text-sm font-semibold text-amber-600 dark:text-amber-400 mb-1">
                                    {failMessage?.title || (lt(language, 'Imagen no disponible localmente', 'Image unavailable locally'))}
                                </span>
                                <span className="text-xs text-muted-foreground max-w-xs mb-3">
                                    {failMessage?.subtitle || (block.driveFileId ? (lt(language, 'Guardada en Drive. Toca para descargar.', 'Saved in Drive. Tap to download.')) : (lt(language, 'Sincroniza tu cuenta para respaldar.', 'Sync your account to back up.')))}
                                </span>
                                {block.driveFileId && (
                                    <button
                                        disabled={isRetryingDownload}
                                        onClick={triggerManualDownload}
                                        className="px-3 py-1.5 bg-amber-500/20 hover:bg-amber-500/30 disabled:opacity-50 text-amber-600 dark:text-amber-300 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer"
                                    >
                                        {isRetryingDownload ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                                        {isRetryingDownload ? (lt(language, 'Descargando...', 'Downloading...')) : (lt(language, 'Reintentar descarga', 'Retry download'))}
                                    </button>
                                )}
                            </div>
                        ) : !imageSrc ? (
                            <div className="flex flex-col items-center justify-center w-full min-h-[180px] bg-black/10 dark:bg-white/5 rounded-2xl animate-pulse">
                                <ImageIcon className="w-10 h-10 text-muted-foreground/30 mb-2" />
                                <span className="text-muted-foreground/50 text-xs font-medium">
                                    {lt(language, 'Cargando imagen...', 'Loading image...')}
                                </span>
                            </div>
                        ) : (
                            <img
                                src={imageSrc}
                                alt="Imagen adjunta"
                                className="cursor-pointer select-none"
                                draggable={false}
                                onDoubleClick={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    if (!isDownloading) onImageClick?.(block.content);
                                }}
                                onClick={(e) => {
                                    e.stopPropagation();
                                    setIsResizingActive(true);
                                    setShowControls(true);
                                }}
                                onLoad={(e) => {
                                    setIsLightEdge(detectLightImageEdges(e.currentTarget));
                                }}
                                onError={() => { if (usingThumb) setThumbFailed(true); else setImageError(true); }}
                            />
                        )}
                        {/* Sync badge */}
                        {isSynced && (
                            <div className="absolute top-2 left-2 flex items-center gap-1 bg-black/60 backdrop-blur-sm rounded-full px-2 py-0.5 pointer-events-none">
                                <Cloud className="w-3 h-3 text-emerald-400" />
                                <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                            </div>
                        )}
                        {/* Floating Lock/Unlock button centered above image when interacting */}
                        {isResizingActive && (
                            <button
                                type="button"
                                onPointerDown={(e) => e.stopPropagation()}
                                onClick={handleBlockLockClick}
                                className="absolute -top-11 left-1/2 -translate-x-1/2 w-9 h-9 rounded-full bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-white/20 text-zinc-900 dark:text-white shadow-md flex items-center justify-center z-40 hover:scale-105 active:scale-95 transition-transform cursor-pointer"
                                title={isLocked ? lt(language, 'Doble toque para desbloquear', 'Double-tap to unlock') : lt(language, 'Un toque para bloquear', 'Tap to lock')}
                            >
                                {isLocked ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
                            </button>
                        )}
                        {/* Width indicator, Corner Brackets, Move cross, and Resize handles ONLY when interacting and NOT locked */}
                        {isResizingActive && !isLocked && (
                            <>
                                {/* Sleek selection outline */}
                                <div className="absolute inset-0 rounded-2xl border-2 border-zinc-400 dark:border-zinc-300 pointer-events-none z-10" />

                                {/* Corner brackets (┌ ┐ └ ┘) */}
                                <div className="absolute -top-0.5 -left-0.5 w-5 h-5 border-t-[3.5px] border-l-[3.5px] border-zinc-900 dark:border-white rounded-tl-lg pointer-events-none z-20" />
                                <div className="absolute -top-0.5 -right-0.5 w-5 h-5 border-t-[3.5px] border-r-[3.5px] border-zinc-900 dark:border-white rounded-tr-lg pointer-events-none z-20" />
                                <div className="absolute -bottom-0.5 -left-0.5 w-5 h-5 border-b-[3.5px] border-l-[3.5px] border-zinc-900 dark:border-white rounded-bl-lg pointer-events-none z-20" />
                                <div className="absolute -bottom-0.5 -right-0.5 w-5 h-5 border-b-[3.5px] border-r-[3.5px] border-zinc-900 dark:border-white rounded-br-lg pointer-events-none z-20" />

                                {/* Center 4-way Move handle */}
                                <div
                                    onPointerDown={(e) => startResize(e, 'move')}
                                    className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 px-3 py-1.5 rounded-full bg-white/90 dark:bg-zinc-900/90 border border-zinc-300 dark:border-white/20 shadow-lg flex items-center gap-1.5 text-xs font-bold text-zinc-900 dark:text-white cursor-grab active:cursor-grabbing z-20 select-none touch-none"
                                >
                                    <Move className="w-4 h-4" />
                                    <span>Mover</span>
                                </div>

                                {imgWidth && (
                                    <div className="absolute bottom-2 right-2 text-[10px] font-bold bg-black/65 text-white px-2 py-0.5 rounded-md pointer-events-none z-20">
                                        {imgWidth}px
                                    </div>
                                )}

                                {/* Edge & corner resize touch targets */}
                                <div className="absolute -top-2 -left-2 w-7 h-7 z-30 cursor-nwse-resize touch-none" onPointerDown={(e) => startResize(e, 'tl')} />
                                <div className="absolute -top-2 -right-2 w-7 h-7 z-30 cursor-nesw-resize touch-none" onPointerDown={(e) => startResize(e, 'tr')} />
                                <div className="absolute -bottom-2 -left-2 w-7 h-7 z-30 cursor-nesw-resize touch-none" onPointerDown={(e) => startResize(e, 'bl')} />
                                <div className="absolute -bottom-2 -right-2 w-7 h-7 z-30 cursor-nwse-resize touch-none" onPointerDown={(e) => startResize(e, 'br')} />
                                <div className="absolute top-4 bottom-4 -left-2 w-5 z-25 cursor-ew-resize touch-none" onPointerDown={(e) => startResize(e, 'l')} />
                                <div className="absolute top-4 bottom-4 -right-2 w-5 z-25 cursor-ew-resize touch-none" onPointerDown={(e) => startResize(e, 'r')} />
                                <div className="img-resize-handle bl" onPointerDown={(e) => startResize(e, 'bl')} />
                                <div className="img-resize-handle bm" onPointerDown={(e) => startResize(e, 'bm')} />
                                <div className="img-resize-handle br" onPointerDown={(e) => startResize(e, 'br')} />
                            </>
                        )}
                    </div>
                ) : (
                    <div className="text-center">
                        <ImageIcon className="w-12 h-12 text-muted-foreground mx-auto mb-2" />
                        <p className="text-sm text-muted-foreground mb-4">{lt(language, 'Subir imagen', 'Upload an image')}</p>
                        <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            id={`file-${block.id}`}
                            onChange={(e) => {
                                const file = e.target.files?.[0]
                                if (file) {
                                    const reader = new FileReader()
                                    reader.onloadend = async () => {
                                        const base64 = reader.result as string;
                                        const { saveBase64ImageToFile } = await import('@/lib/image-utils');
                                        const uri = await saveBase64ImageToFile(base64);
                                        const finalContent = uri || base64;

                                        // [DEBUG] Log the block exactly as requested by the user
                                        console.log('[DEBUG] Bloque de imagen insertado. Content:', finalContent, 'URI original:', uri);

                                        onChange(finalContent);

                                        import('@/lib/store').then(({ useStore }) => {
                                            const token = useStore.getState().googleUser?.accessToken;
                                            if (token) {
                                                uploadAttachmentToDrive(base64, file.name, token)
                                                    .then((driveFileId) => {
                                                        onChange(finalContent, { driveFileId });
                                                    })
                                                    .catch(err => console.error('[Upload] Image drive sync failed:', err));
                                            }
                                        });
                                    }
                                    reader.readAsDataURL(file)
                                }
                            }}
                        />
                        <label htmlFor={`file-${block.id}`} className="px-4 py-2 bg-primary/20 text-primary rounded-lg cursor-pointer hover:bg-primary/30 transition-colors">
                            Choose File
                        </label>
                    </div>
                )}
            </div>
        </>
    )
}

async function uploadAttachmentToDrive(
    base64Data: string,
    fileName: string,
    accessToken: string
): Promise<string> {
    const pureBase64 = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;
    const byteCharacters = atob(pureBase64);
    const byteArray = new Uint8Array(byteCharacters.length);
    for (let i = 0; i < byteCharacters.length; i++) {
        byteArray[i] = byteCharacters.charCodeAt(i);
    }
    const fileBlob = new Blob([byteArray]);
    const fileSizeMB = fileBlob.size / (1024 * 1024);

    // Detect MIME type from the data URI prefix (fallback to octet-stream)
    let mimeType = 'application/octet-stream';
    if (base64Data.startsWith('data:')) {
        const match = base64Data.match(/^data:([^;]+);/);
        if (match) mimeType = match[1];
    } else {
        const ext = fileName.split('.').pop()?.toLowerCase() || '';
        const mimeMap: Record<string, string> = {
            mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime',
            mp3: 'audio/mpeg', wav: 'audio/wav',
            pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg',
            jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
        };
        mimeType = mimeMap[ext] || 'application/octet-stream';
    }

    const folders = await getOrCreateBackupFolderStructure(accessToken).catch(err => {
        console.warn('[NoteEditor] Error obteniendo carpetas de Drive:', err);
        return null;
    });

    const targetFolderId = folders ? getTargetSubfolderId(folders, '', fileName, mimeType) : undefined;
    const metadata: { name: string; mimeType: string; parents?: string[] } = { name: fileName, mimeType };
    if (targetFolderId) {
        metadata.parents = [targetFolderId];
    }

    // â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    // SMALL FILES (<4 MB): fast multipart upload
    // â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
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

        const response = await fetch(
            'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart',
            {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${accessToken}`,
                    'Content-Type': `multipart/related; boundary=${boundary}`,
                },
                body: fullBody,
            }
        );

        if (!response.ok) {
            const errText = await response.text();
            throw new Error(`Drive multipart upload failed (${response.status}): ${errText}`);
        }
        const result = await response.json();
        return result.id;
    }

    // â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    // LARGE FILES (≥4 MB): resumable upload (bypasses 5MB limit)
    // Step 1 – Initiate session, get upload URL
    // â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    console.log(`[Upload] Archivo grande (${fileSizeMB.toFixed(1)} MB), usando Resumable Upload...`);

    const initiateRes = await fetch(
        'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable',
        {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${accessToken}`,
                'Content-Type': 'application/json; charset=UTF-8',
                'X-Upload-Content-Type': mimeType,
                'X-Upload-Content-Length': String(fileBlob.size),
            },
            body: JSON.stringify(metadata),
        }
    );

    if (!initiateRes.ok) {
        const errText = await initiateRes.text();
        throw new Error(`Drive resumable initiate failed (${initiateRes.status}): ${errText}`);
    }

    const uploadUrl = initiateRes.headers.get('Location');
    if (!uploadUrl) {
        throw new Error('Drive resumable: no Location header returned from initiation.');
    }

    // Step 2 – Upload the binary content
    const uploadRes = await fetch(uploadUrl, {
        method: 'PUT',
        headers: {
            'Content-Type': mimeType,
            'Content-Length': String(fileBlob.size),
        },
        body: fileBlob,
    });

    if (!uploadRes.ok) {
        const errText = await uploadRes.text();
        throw new Error(`Drive resumable PUT failed (${uploadRes.status}): ${errText}`);
    }

    const result = await uploadRes.json();
    console.log(`[Upload] Resumable upload completado. driveFileId: ${result.id}`);
    return result.id;
}

function NoteAudioBlock({ block, removeBlock }: any) {
    const [showPlayer, setShowPlayer] = useState(false);
    const fileData = block.content || { url: '', name: '', type: '' };
    const [audioUrl, setAudioUrl] = useState('');

    useEffect(() => {
        let currentFileUri = fileData.url;
        if (currentFileUri && currentFileUri.startsWith('http://localhost/_capacitor_file_')) {
            currentFileUri = currentFileUri.replace('http://localhost/_capacitor_file_', 'file://');
        }
        setAudioUrl(currentFileUri || '');
    }, [fileData.url]);

    if (!showPlayer) {
        return (
            <div className="flex items-center gap-4 w-full cursor-pointer hover:bg-white/5 p-2 rounded-lg transition-colors group" onClick={() => setShowPlayer(true)}>
                <div className="w-12 h-12 rounded-lg bg-transparent flex items-center justify-center shrink-0 overflow-hidden relative">
                    <img src="/icons/audio.png" alt="Audio" className="w-10 h-10 object-contain drop-shadow-md dark:invert" />
                </div>
                <div className="flex flex-col flex-1 min-w-0">
                    <span className="text-sm font-medium text-foreground truncate">{fileData.name || 'Audio'}</span>
                    <span className="text-xs text-muted-foreground truncate uppercase">AUDIO</span>
                </div>
            </div>
        );
    }

    return (
        <div className="flex flex-col w-full gap-2 p-3 bg-black/5 dark:bg-white/5 rounded-lg border border-black/10 dark:border-white/10 group">
            <div className="flex items-center justify-between">
                <span className="text-sm font-medium truncate flex-1">{fileData.name}</span>
                <button onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); removeBlock(block.id); }} className="p-1.5 text-red-500 opacity-0 group-hover:opacity-100 transition-opacity hover:bg-red-500/10 rounded-md" title="Eliminar archivo">
                    <Trash2 className="w-4 h-4" />
                </button>
            </div>
            <audio
                src={audioUrl.startsWith('file://') ? (window as any).Capacitor.convertFileSrc(audioUrl) : audioUrl}
                controls
                autoPlay
                className="w-full note-audio-player"
            />
        </div>
    );
}

export async function openFileHelper(fileUrl: string, fileName: string, driveFileId?: string) {
    if (!fileUrl && driveFileId) {
        window.open(`https://drive.google.com/file/d/${driveFileId}/view`, '_blank');
        return;
    }
    if (!fileUrl) {
        useStore.getState().showToast("El archivo no contiene un enlace válido", "error");
        return;
    }

    // Resolve IndexedDB URIs (indexeddb://blob_...) for Web storage
    if (fileUrl.startsWith('indexeddb://')) {
        try {
            const { createObjectURLFromIndexedDB } = await import('@/lib/blob-storage');
            const resolvedUrl = await createObjectURLFromIndexedDB(fileUrl);
            if (resolvedUrl) {
                fileUrl = resolvedUrl;
            } else if (driveFileId) {
                window.open(`https://drive.google.com/file/d/${driveFileId}/view`, '_blank');
                return;
            } else {
                useStore.getState().showToast("No se pudo recuperar el archivo del almacenamiento local", "error");
                return;
            }
        } catch (e) {
            console.error("IndexedDB resolution error:", e);
        }
    }

    const ext = (fileName.split('.').pop() || '').toLowerCase();
    const mimeTypeMap: Record<string, string> = {
        'pdf': 'application/pdf',
        'doc': 'application/msword',
        'docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'xls': 'application/vnd.ms-excel',
        'xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'ppt': 'application/vnd.ms-powerpoint',
        'pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        'mp3': 'audio/mpeg',
        'wav': 'audio/wav',
        'ogg': 'audio/ogg',
        'm4a': 'audio/m4a',
        'mp4': 'video/mp4'
    };
    const mimeType = mimeTypeMap[ext] || 'application/octet-stream';

    // 1. Mobile Android/iOS Native platform
    if (typeof window !== 'undefined' && Capacitor.isNativePlatform()) {
        let uri = fileUrl;
        if (uri.startsWith('http://localhost/_capacitor_file_')) {
            uri = uri.replace('http://localhost/_capacitor_file_', 'file://');
        }
        try {
            if (uri.startsWith('file://')) {
                const { WidgetSync } = await import('@/lib/store');
                await WidgetSync.openFile({ url: uri, mimeType });
            } else {
                const { Share } = await import('@capacitor/share');
                await Share.share({ title: fileName, url: uri, dialogTitle: 'Abrir con...' });
            }
        } catch (e) {
            console.error("Native open file failed:", e);
            if (driveFileId) {
                window.open(`https://drive.google.com/file/d/${driveFileId}/view`, '_blank');
            } else {
                useStore.getState().showToast("No se pudo abrir el archivo en Android", "error");
            }
        }
        return;
    }

    // 2. Web / Desktop Browser platform
    if (fileUrl.startsWith('data:')) {
        try {
            const arr = fileUrl.split(',');
            const mime = arr[0].match(/:(.*?);/)?.[1] || mimeType;
            const bstr = atob(arr[1]);
            let n = bstr.length;
            const u8arr = new Uint8Array(n);
            while (n--) {
                u8arr[n] = bstr.charCodeAt(n);
            }
            const blob = new Blob([u8arr], { type: mime });
            const blobUrl = URL.createObjectURL(blob);

            // PDFs & Images open in browser tab directly
            if (['pdf', 'jpg', 'jpeg', 'png', 'gif', 'svg', 'webp'].includes(ext)) {
                window.open(blobUrl, '_blank');
            } else {
                // Word, Excel, PowerPoint, MP3, etc. trigger clean direct file download
                const a = document.createElement('a');
                a.href = blobUrl;
                a.download = fileName || `archivo.${ext || 'bin'}`;
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
            }
            setTimeout(() => URL.revokeObjectURL(blobUrl), 15000);
            return;
        } catch (e) {
            console.error("Failed to parse base64 file data:", e);
        }
    }

    if (fileUrl.startsWith('blob:') || fileUrl.startsWith('http')) {
        if (['doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'mp3', 'wav', 'ogg'].includes(ext)) {
            const a = document.createElement('a');
            a.href = fileUrl;
            a.download = fileName || `archivo.${ext || 'bin'}`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
        } else {
            window.open(fileUrl, '_blank');
        }
        return;
    }

    if (fileUrl.startsWith('file://') || fileUrl.startsWith('content://')) {
        if (driveFileId) {
            window.open(`https://drive.google.com/file/d/${driveFileId}/view`, '_blank');
        } else {
            useStore.getState().showToast("Este archivo se guardó localmente en la app móvil.", "info");
        }
        return;
    }

    if (fileUrl.trim()) {
        window.open(fileUrl, '_blank');
    }
}

function FileBlockRenderer({ block, idx, isFirst, isLast, moveBlock, removeBlock, onChange, noteId }: any) {
    const language = useStore(state => state.language);
    const [showMoveMenu, setShowMoveMenu] = useState(false);
    const longPressRef = useRef<number | null>(null);
    const fileData = block.content || { url: '', name: '', type: '' };
    const isNeedsRemoteFetch =
        !!block.driveFileId &&
        (!fileData.url ||
            fileData.url.startsWith('drive://') ||
            (!Capacitor.isNativePlatform() && (fileData.url.startsWith('file://') || fileData.url.startsWith('/data/'))));
    const hasFile = !!(fileData.url || block.driveFileId || fileData.name);
    const [isDownloadingState, setIsDownloadingState] = useState(false);
    const isDownloading = block.isDownloading || isDownloadingState;

    const { Icon, imageSrc, color, bg } = getFileIcon(fileData.type, fileData.name);

    let ext = (fileData.name?.split('.').pop() || '').toLowerCase();
    if (!ext || ext === fileData.name?.toLowerCase()) {
        ext = (fileData.type?.split('/').pop() || fileData.type || '').toLowerCase();
    }
    const isAudio = ['mp3', 'wav', 'ogg', 'm4a', 'audio', 'mpeg'].includes(ext);

    const handleFileClick = async () => {
        if (isDownloading) return;
        if (isNeedsRemoteFetch && block.driveFileId) {
            setIsDownloadingState(true);
            try {
                const [{ ensureAttachment, getFailureMessage }, { useStore }] = await Promise.all([
                    import('@/lib/attachment-store'),
                    import('@/lib/store'),
                ]);
                let res = await ensureAttachment({
                    driveFileId: block.driveFileId,
                    noteId,
                    blockId: block.id,
                    type: 'file',
                    fileName: fileData.name || `attachment_${block.driveFileId}`,
                    mimeType: fileData.type,
                    driveSize: block.driveSize,
                });
                if (!res.ok && res.reason === 'too-large') {
                    const confirmDownload = typeof window !== 'undefined' && window.confirm(
                        lt(language, 'Este archivo supera los 50 MB. ¿Deseas descargarlo en este dispositivo?', 'This file is over 50 MB. Download it to this device?')
                    );
                    if (confirmDownload) {
                        res = await ensureAttachment({
                            driveFileId: block.driveFileId,
                            noteId,
                            blockId: block.id,
                            type: 'file',
                            fileName: fileData.name || `attachment_${block.driveFileId}`,
                            mimeType: fileData.type,
                            driveSize: block.driveSize,
                            confirmLarge: true,
                        });
                    }
                }
                if (res.ok && res.uri) {
                    openFileHelper(res.uri, fileData.name, block.driveFileId);
                    return;
                }
                const msg = getFailureMessage(res.reason || 'network', useStore.getState().language);
                useStore.getState().showToast(`${msg.title}. ${msg.subtitle}`, 'error');
                return;
            } finally {
                setIsDownloadingState(false);
            }
        }
        openFileHelper(fileData.url, fileData.name, block.driveFileId);
    };

    return (
        <div
            className={`relative group rounded-2xl flex flex-col items-center justify-center transition-all w-full my-1 ${hasFile || isDownloading
                ? 'p-3.5 bg-white dark:bg-[#18181c] border border-zinc-200/80 dark:border-white/10 shadow-sm'
                : 'border-2 border-dashed border-zinc-200 dark:border-white/10 p-4 min-h-[120px] bg-zinc-50 dark:bg-black/20'
                }`}
            onContextMenu={(e) => {
                if (!hasFile && !isDownloading) return;
                e.preventDefault();
                setShowMoveMenu(prev => !prev);
            }}
            onTouchStart={() => {
                if (!hasFile && !isDownloading) return;
                longPressRef.current = window.setTimeout(() => {
                    setShowMoveMenu(true);
                }, 450);
            }}
            onTouchEnd={() => {
                if (longPressRef.current !== null) {
                    clearTimeout(longPressRef.current);
                    longPressRef.current = null;
                }
            }}
            onTouchMove={() => {
                if (longPressRef.current !== null) {
                    clearTimeout(longPressRef.current);
                    longPressRef.current = null;
                }
            }}
            onMouseLeave={() => setShowMoveMenu(false)}
        >
            {showMoveMenu && (hasFile || isDownloading) && (
                <div
                    className="absolute -top-9 right-2 flex items-center gap-1 bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md rounded-full px-1.5 py-1 border border-zinc-200 dark:border-white/15 shadow-lg z-30 animate-in fade-in zoom-in-95 duration-150"
                    onClick={(e) => e.stopPropagation()}
                >
                    <button
                        type="button"
                        onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); if (!isFirst) moveBlock(idx, 'up'); setShowMoveMenu(false); }}
                        disabled={isFirst}
                        className="p-1 text-zinc-800 dark:text-white disabled:opacity-30"
                    >
                        <ChevronUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                        type="button"
                        onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); if (!isLast) moveBlock(idx, 'down'); setShowMoveMenu(false); }}
                        disabled={isLast}
                        className="p-1 text-zinc-800 dark:text-white disabled:opacity-30"
                    >
                        <ChevronDown className="w-3.5 h-3.5" />
                    </button>
                </div>
            )}

            {isDownloading ? (
                <div className="flex flex-col items-center justify-center w-full animate-pulse">
                    <FileIcon className="w-10 h-10 text-white/20 mb-2 animate-bounce" />
                    <span className="text-white/40 text-sm font-medium">Downloading...</span>
                </div>
            ) : hasFile ? (
                isAudio ? (
                    <NoteAudioBlock block={block} removeBlock={removeBlock} />
                ) : (
                    <div className="flex items-center justify-between gap-3 w-full cursor-pointer group" onClick={handleFileClick}>
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                            {imageSrc ? (
                                <img src={imageSrc} alt="Icon" className="w-10 h-10 md:w-11 md:h-11 object-contain shrink-0 drop-shadow-sm" />
                            ) : (
                                <div className={`w-10 h-10 md:w-11 md:h-11 rounded-xl ${bg} ${color} flex items-center justify-center shrink-0`}>
                                    <Icon className="w-5 h-5" />
                                </div>
                            )}
                            <div className="flex flex-col min-w-0 flex-1">
                                <span className="text-sm font-bold text-zinc-900 dark:text-white truncate">{fileData.name || 'Archivo'}</span>
                                <span className="text-[11px] font-semibold text-zinc-400 dark:text-zinc-500 uppercase tracking-wider mt-0.5">{ext ? ext.toUpperCase() : 'FILE'}</span>
                            </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                            <button
                                type="button"
                                className="px-4 py-1.5 bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-900 dark:text-zinc-100 text-xs font-bold rounded-full transition-all border border-zinc-200/80 dark:border-zinc-700/80 shadow-sm shrink-0 cursor-pointer"
                            >
                                {lt(language, 'Abrir', 'Open')}
                            </button>
                            <button
                                type="button"
                                onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); removeBlock(block.id); }}
                                className="p-1.5 text-zinc-700 hover:text-black dark:text-zinc-300 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 rounded-full transition-colors shrink-0"
                                title="Eliminar archivo"
                            >
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4">
                                    <path d="M3 6h18" />
                                    <path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" />
                                    <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                                </svg>
                            </button>
                        </div>
                    </div>
                )
            ) : (
                <div className="text-center">
                    <Paperclip className="w-10 h-10 text-muted-foreground mx-auto mb-2" />
                    <p className="text-sm text-muted-foreground mb-4">Upload a file (PDF, Docx, etc.)</p>
                    <input
                        type="file"
                        accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,text/plain,audio/*,video/*"
                        className="hidden"
                        id={`file-${block.id}`}
                        onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) {
                                const reader = new FileReader();
                                reader.onloadend = async () => {
                                    const base64 = reader.result as string;
                                    const { saveBase64File } = await import('@/lib/image-utils');
                                    const uri = await saveBase64File(base64, file.name);

                                    const fileContent = {
                                        url: uri || base64,
                                        name: file.name,
                                        type: file.name.split('.').pop() || 'file'
                                    };
                                    onChange(fileContent);

                                    import('@/lib/store').then(({ useStore }) => {
                                        const token = useStore.getState().googleUser?.accessToken;
                                        if (token) {
                                            uploadAttachmentToDrive(base64, file.name, token)
                                                .then((driveFileId) => {
                                                    onChange(fileContent, { driveFileId });
                                                })
                                                .catch(err => console.error('[Upload] File drive sync failed:', err));
                                        }
                                    });
                                }
                                reader.readAsDataURL(file);
                            }
                        }}
                    />
                    <label htmlFor={`file-${block.id}`} className="px-4 py-2 bg-primary/20 text-primary rounded-lg cursor-pointer hover:bg-primary/30 transition-colors">
                        Choose File
                    </label>
                </div>
            )}
        </div>
    );
}

// Checks whether a URL string is safe to load in a <video> element
function isPlayableVideoUrl(url: string): boolean {
    if (!url) return false;
    if (url.startsWith('drive://')) return false;  // placeholder, not a real URL
    if (url.startsWith('data:')) return false;      // data URIs can crash mobile WebView for large videos
    if (url.startsWith('indexeddb://')) return false; // must be resolved first
    return true;
}

// Video-thumbnail placeholder shown when no playable URL / no thumbnail image is available.
// If noteId, blockId and driveFileId are provided, shows a manual download button for when
// automatic reconciliation failed or the user opens the note before the background download finishes.
function VideoPlaceholder({ name, noteId, blockId, driveFileId }: {
    name?: string;
    noteId?: string;
    blockId?: string;
    driveFileId?: string;
}) {
    const [isDownloading, setIsDownloading] = useState(false);
    const canDownload = !!driveFileId;

    const handleManualDownload = async (e: React.MouseEvent) => {
        e.stopPropagation();
        if (!canDownload || isDownloading) return;
        setIsDownloading(true);
        try {
            const [{ ensureAttachment, getFailureMessage }, { useStore }] = await Promise.all([
                import('@/lib/attachment-store'),
                import('@/lib/store'),
            ]);
            let res = await ensureAttachment({
                driveFileId: driveFileId!,
                noteId,
                blockId,
                type: 'video',
                fileName: name || `video_${driveFileId}.mp4`,
                mimeType: 'video/mp4',
            });
            if (!res.ok && res.reason === 'too-large') {
                const confirmDownload = typeof window !== 'undefined' && window.confirm(
                    lt(useStore.getState().language, 'Este video supera los 50 MB. ¿Deseas descargarlo en este dispositivo?', 'This video is over 50 MB. Download it to this device?')
                );
                if (confirmDownload) {
                    res = await ensureAttachment({
                        driveFileId: driveFileId!,
                        noteId,
                        blockId,
                        type: 'video',
                        fileName: name || `video_${driveFileId}.mp4`,
                        mimeType: 'video/mp4',
                        confirmLarge: true,
                    });
                }
            }
            if (!res.ok) {
                const msg = getFailureMessage(res.reason || 'network', useStore.getState().language);
                useStore.getState().showToast(`${msg.title}. ${msg.subtitle}`, 'error');
            }
        } catch (e) {
            console.error('[VideoPlaceholder] Error al descargar:', e);
        } finally {
            setIsDownloading(false);
        }
    };

    return (
        <div className="w-full h-[200px] flex flex-col items-center justify-center bg-black/30 text-white/40 gap-2">
            {isDownloading ? (
                <Loader2 className="w-12 h-12 mb-1 animate-spin opacity-60" />
            ) : (
                <Film className="w-12 h-12 mb-1 opacity-40" />
            )}
            {name && <span className="text-xs font-medium text-center px-4 opacity-60 truncate max-w-full">{name}</span>}
            {canDownload && !isDownloading && (
                <button
                    onClick={handleManualDownload}
                    className="mt-1 px-3 py-1.5 bg-white/10 hover:bg-white/20 text-white/70 text-xs font-semibold rounded-lg border border-white/20 transition-all active:scale-95 flex items-center gap-1.5"
                >
                    <Download className="w-3 h-3" />
                    Descargar video
                </button>
            )}
            {!canDownload && !isDownloading && (
                <span className="text-[10px] mt-1 opacity-40">Toca ▶ para reproducir</span>
            )}
            {isDownloading && (
                <span className="text-[10px] opacity-60">Descargando...</span>
            )}
        </div>
    );
}

function VideoThumbnailWeb({ src, name, noteId, blockId, driveFileId }: { src: string; name?: string; noteId?: string; blockId?: string; driveFileId?: string }) {
    const thumbVideoRef = useRef<HTMLVideoElement>(null);
    const [hasError, setHasError] = useState(false);

    // Skip the video element entirely for non-playable URLs to avoid "Error de previsualización"
    if (!isPlayableVideoUrl(src)) {
        return <VideoPlaceholder name={name} noteId={noteId} blockId={blockId} driveFileId={driveFileId} />;
    }

    useEffect(() => {
        const video = thumbVideoRef.current;
        if (!video) return;

        let timeoutId: any;

        function handleLoadedMetadata() {
            clearTimeout(timeoutId);
            const safeTime = Math.min(1, (video!.duration * 0.1) || 0.1);
            if (video) video.currentTime = safeTime;
        }

        function handleSeeked() {
            console.log('[VIDEO] Frame de miniatura listo en el elemento video (web)');
        }

        function handleError(e: any) {
            clearTimeout(timeoutId);
            console.error('[VIDEO] Error cargando video para miniatura:', video?.error || e);
            setHasError(true);
        }

        video.addEventListener('loadedmetadata', handleLoadedMetadata);
        video.addEventListener('seeked', handleSeeked);
        video.addEventListener('error', handleError);

        // 8s timeout – if metadata doesn't arrive, show placeholder instead of spinner forever
        timeoutId = setTimeout(() => {
            console.warn('[VIDEO] Timeout loadedmetadata — switching to placeholder:', src);
            setHasError(true);
        }, 8000);

        return () => {
            clearTimeout(timeoutId);
            video.removeEventListener('loadedmetadata', handleLoadedMetadata);
            video.removeEventListener('seeked', handleSeeked);
            video.removeEventListener('error', handleError);
        };
    }, [src]);

    if (hasError) {
        return <VideoPlaceholder name={name} noteId={noteId} blockId={blockId} driveFileId={driveFileId} />;
    }

    return (
        <video
            ref={thumbVideoRef}
            src={src}
            preload="metadata"
            muted
            playsInline
            className="w-full max-h-[60vh] object-contain opacity-80"
        />
    );
}

function VideoBlockRenderer({ block, idx, isFirst, isLast, moveBlock, removeBlock, onChange, noteId }: any) {
    console.log('[VIDEO] Renderizando thumbnail, path:', block.thumbnailPath);
    const [showControls, setShowControls] = useState(true);
    const videoData = block.content || { url: '', name: '', type: '' };
    const hasVideo = !!videoData.url;
    const resolvedVideoSrc = useLocalUrl(videoData.url);
    const resolvedThumbSrc = useLocalUrl(block.thumbnailPath);

    const [isDownloadingState, setIsDownloadingState] = useState(false);
    const isDownloading = block.isDownloading || isDownloadingState;
    const [isPlaying, setIsPlaying] = useState(false);
    const [isProcessing, setIsProcessing] = useState(false);
    const videoRef = useRef<HTMLVideoElement>(null);
    const [supportsPip, setSupportsPip] = useState(false);

    useEffect(() => {
        if (typeof document !== 'undefined' && 'pictureInPictureEnabled' in document) {
            setSupportsPip(document.pictureInPictureEnabled);
        }
    }, []);

    const togglePip = async (e: React.MouseEvent) => {
        e.stopPropagation();
        if (!videoRef.current) return;
        try {
            if (document.pictureInPictureElement) {
                await document.exitPictureInPicture();
            } else {
                await videoRef.current.requestPictureInPicture();
            }
        } catch (err) {
            console.error("Error with Picture-in-Picture:", err);
        }
    };

    const handlePlayClick = async (e: React.MouseEvent) => {
        e.stopPropagation();
        if (isDownloading || isProcessing) return;

        console.log('[VIDEO] Play presionado para:', videoData.name);
        console.log('[VIDEO] localPath actual:', videoData.url);
        console.log('[VIDEO] driveFileId:', block.driveFileId);

        let currentVideoUri = videoData.url;
        let needsDownload =
            !hasVideo ||
            currentVideoUri.startsWith('drive://') ||
            (!Capacitor.isNativePlatform() && (currentVideoUri.startsWith('file://') || currentVideoUri.startsWith('/data/')));
        let localExists = !needsDownload;

        if (typeof window !== 'undefined' && Capacitor.isNativePlatform()) {
            if (hasVideo && currentVideoUri && !needsDownload) {
                if (currentVideoUri.startsWith('http://localhost/_capacitor_file_')) {
                    currentVideoUri = currentVideoUri.replace('http://localhost/_capacitor_file_', 'file://');
                }
                if (currentVideoUri.startsWith('file://')) {
                    try {
                        const { Filesystem } = await import('@capacitor/filesystem');
                        const statRes = await Filesystem.stat({ path: currentVideoUri.replace('file://', '') });
                        if (!statRes || statRes.type === 'directory') needsDownload = true;
                        localExists = !needsDownload;
                    } catch (e) {
                        needsDownload = true;
                    }
                }
            }
        }

        console.log('[VIDEO] ¿Archivo local existe?', localExists);

        if (needsDownload) {
            if (!block.driveFileId) {
                console.error('[VIDEO] No hay localPath válido NI driveFileId — video sin fuente');
                import('@/lib/store').then(({ useStore }) => {
                    useStore.getState().showToast('Este video no está disponible.', 'error');
                });
                return;
            }
            console.log('[VIDEO] Descargando desde Drive...');
            setIsDownloadingState(true);
            try {
                const [{ ensureAttachment, getFailureMessage }, { useStore }] = await Promise.all([
                    import('@/lib/attachment-store'),
                    import('@/lib/store'),
                ]);
                let res = await ensureAttachment({
                    driveFileId: block.driveFileId,
                    noteId,
                    blockId: block.id,
                    type: 'video',
                    fileName: videoData.name || `video_${block.driveFileId}.mp4`,
                    mimeType: videoData.type || 'video/mp4',
                    driveSize: block.driveSize,
                });
                if (!res.ok && res.reason === 'too-large') {
                    const confirmDownload = typeof window !== 'undefined' && window.confirm(
                        lt(useStore.getState().language, 'Este video supera los 50 MB. ¿Deseas descargarlo en este dispositivo?', 'This video is over 50 MB. Download it to this device?')
                    );
                    if (confirmDownload) {
                        res = await ensureAttachment({
                            driveFileId: block.driveFileId,
                            noteId,
                            blockId: block.id,
                            type: 'video',
                            fileName: videoData.name || `video_${block.driveFileId}.mp4`,
                            mimeType: videoData.type || 'video/mp4',
                            driveSize: block.driveSize,
                            confirmLarge: true,
                        });
                    }
                }
                setIsDownloadingState(false);
                if (res.ok && res.uri) {
                    currentVideoUri = res.uri;
                    console.log('[VIDEO] Descarga completada:', currentVideoUri);
                } else {
                    const msg = getFailureMessage(res.reason || 'network', useStore.getState().language);
                    useStore.getState().showToast(`${msg.title}. ${msg.subtitle}`, 'error');
                    return;
                }
            } catch (err) {
                setIsDownloadingState(false);
                console.error('[VIDEO] FALLÓ la descarga:', err);
                const { useStore } = await import('@/lib/store');
                useStore.getState().showToast('No se pudo descargar el video.', 'error');
                return;
            }
        }

        console.log('[VIDEO] Reproduciendo desde:', currentVideoUri);
        setIsPlaying(true);
    };

    const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;

        // 100MB limit
        if (file.size > 100 * 1024 * 1024) {
            import('@/lib/store').then(({ useStore }) => {
                useStore.getState().showToast("El video es demasiado grande. El límite es 100MB.", "error");
            });
            return;
        }

        setIsProcessing(true);
        try {
            console.log('[VIDEO] Insertando video:', file.name);
            const reader = new FileReader();
            reader.onloadend = async () => {
                const base64 = reader.result as string;
                const { saveBase64File, generateVideoThumbnail } = await import('@/lib/image-utils');
                const uri = await saveBase64File(base64, file.name);
                console.log('[VIDEO] Archivo guardado en:', uri);

                let thumbUri = null;
                console.log('[VIDEO] Generando miniatura...');
                thumbUri = await generateVideoThumbnail(uri, file).catch((err) => {
                    console.error('[VIDEO] FALLÓ la generación de miniatura:', err);
                    return null;
                });
                console.log('[VIDEO] Resultado de miniatura:', thumbUri);

                const newBlock = {
                    type: 'video',
                    fileName: file.name,
                    localPath: uri || base64,
                    thumbnailPath: thumbUri ?? undefined,
                };
                console.log('[VIDEO] Bloque final creado (equivalente a):', JSON.stringify(newBlock));

                // Since onChange here expects (content, meta), we'll do:
                const baseContent = {
                    url: uri || base64,
                    name: file.name,
                    type: file.name.split('.').pop() || 'video'
                };
                onChange(baseContent, { thumbnailPath: thumbUri });

                import('@/lib/store').then(({ useStore }) => {
                    const token = useStore.getState().googleUser?.accessToken;
                    if (token) {
                        uploadAttachmentToDrive(base64, file.name, token)
                            .then((driveFileId) => {
                                onChange(baseContent, { thumbnailPath: thumbUri, driveFileId });
                            })
                            .catch(err => console.error('[Upload] Video drive sync failed:', err));
                    }
                });

                setIsProcessing(false);
            }
            reader.readAsDataURL(file);
        } catch (err) {
            console.error("Error processing video", err);
            setIsProcessing(false);
        }
    };

    return (
        <div
            className={`relative group rounded-xl flex flex-col items-center justify-center transition-all overflow-hidden ${hasVideo || isDownloading
                ? 'bg-black/5 dark:bg-white/5 border border-black/10 dark:border-white/10'
                : 'border-2 border-dashed border-white/10 p-4 min-h-[120px] bg-black/20'
                }`}
            onMouseEnter={() => setShowControls(true)}
            onMouseLeave={() => setShowControls(false)}
        >
            {showControls && (hasVideo || isDownloading) && (
                <div className="absolute top-2 right-2 flex gap-1 md:hidden bg-white/90 dark:bg-zinc-950/80 backdrop-blur rounded-lg p-0.5 border border-zinc-200 dark:border-white/10 z-10 animate-in fade-in duration-200">
                    <button onMouseDown={(e) => { e.preventDefault(); if (!isFirst) moveBlock(idx, 'up'); }} disabled={isFirst} className="p-1 text-zinc-700 dark:text-white/70 disabled:opacity-30">
                        <ChevronUp className="w-3.5 h-3.5" />
                    </button>
                    <button onMouseDown={(e) => { e.preventDefault(); if (!isLast) moveBlock(idx, 'down'); }} disabled={isLast} className="p-1 text-zinc-700 dark:text-white/70 disabled:opacity-30">
                        <ChevronDown className="w-3.5 h-3.5" />
                    </button>
                    <button onMouseDown={(e) => { e.preventDefault(); removeBlock(block.id); }} className="p-1 text-red-500">
                        <Trash2 className="w-3.5 h-3.5" />
                    </button>
                </div>
            )}

            {isProcessing ? (
                <div className="flex flex-col items-center justify-center w-full min-h-[200px] bg-black/20 animate-pulse p-4">
                    <Film className="w-12 h-12 text-white/20 mb-3 animate-bounce" />
                    <span className="text-white/40 text-sm font-medium">Procesando video...</span>
                </div>
            ) : isDownloading ? (
                <div className="flex flex-col items-center justify-center w-full min-h-[200px] bg-black/20 animate-pulse p-4">
                    <Film className="w-12 h-12 text-white/20 mb-3 animate-bounce" />
                    <span className="text-white/40 text-sm font-medium">Downloading video...</span>
                </div>
            ) : hasVideo ? (
                isPlaying ? (
                    <div className="relative w-full group/video bg-black flex items-center justify-center">
                        <video
                            ref={videoRef}
                            src={resolvedVideoSrc}
                            controls
                            autoPlay
                            playsInline
                            className="w-full max-h-[60vh] object-contain bg-black"
                            preload="none"
                            poster={resolvedThumbSrc || undefined}
                        />
                        {supportsPip && (
                            <button
                                onClick={togglePip}
                                className="absolute bottom-3 right-3 z-20 p-2 bg-black/70 hover:bg-black/90 text-white rounded-full backdrop-blur-md border border-white/20 transition-all active:scale-95 shadow-lg flex items-center gap-1.5 text-xs font-medium"
                                title="Picture-in-Picture (Ventana flotante)"
                            >
                                <PictureInPicture className="w-4 h-4" />
                                <span className="hidden sm:inline">PiP</span>
                            </button>
                        )}
                    </div>
                ) : (() => {
                    // On native, prefer the pre-generated thumbnailPath image (never errors).
                    // On web, use VideoThumbnailWeb only if the URL is playable (not drive://).
                    const hasThumbnailImg = !!block.thumbnailPath;
                    const useImgThumb = hasThumbnailImg && !!resolvedThumbSrc;
                    const canUseVideoThumb = !useImgThumb && isPlayableVideoUrl(resolvedVideoSrc);

                    return (
                        <div className="relative w-full cursor-pointer bg-black/10 group-hover:bg-black/20 transition-colors" onClick={handlePlayClick}>
                            {useImgThumb ? (
                                <img
                                    src={resolvedThumbSrc}
                                    alt={videoData.name || 'video'}
                                    className="w-full max-h-[60vh] object-contain opacity-80"
                                />
                            ) : canUseVideoThumb ? (
                                <VideoThumbnailWeb src={resolvedVideoSrc} name={videoData.name} noteId={noteId} blockId={block.id} driveFileId={block.driveFileId} />
                            ) : (
                                <VideoPlaceholder name={videoData.name} noteId={noteId} blockId={block.id} driveFileId={block.driveFileId} />
                            )}
                            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                                <div className="w-16 h-16 bg-black/50 backdrop-blur-md rounded-full flex items-center justify-center shadow-xl border border-white/20 group-hover:scale-110 transition-transform">
                                    <div className="w-0 h-0 border-t-8 border-t-transparent border-l-[14px] border-l-white border-b-8 border-b-transparent ml-1"></div>
                                </div>
                            </div>
                        </div>
                    );
                })()
            ) : (
                <div className="text-center w-full">
                    <Film className="w-12 h-12 text-muted-foreground mx-auto mb-2" />
                    <p className="text-sm text-muted-foreground mb-4">Upload a video (MP4, WebM)</p>
                    <input
                        type="file"
                        accept="video/mp4,video/webm"
                        className="hidden"
                        id={`video-${block.id}`}
                        onChange={handleFileSelect}
                    />
                    <label htmlFor={`video-${block.id}`} className="px-4 py-2 bg-primary/20 text-primary rounded-lg cursor-pointer hover:bg-primary/30 transition-colors">
                        Choose Video
                    </label>
                </div>
            )}
        </div>
    );
}

const BlockRenderer = React.memo(function BlockRenderer({
    block,
    idx,
    isFirst,
    isLast,
    moveBlock,
    removeBlock,
    onChange,
    autoFocus,
    onFocus,
    onBlur,
    language,
    onImageClick,
    noteId
}: {
    block: NoteBlock,
    idx: number,
    isFirst: boolean,
    isLast: boolean,
    moveBlock: (idx: number, direction: 'up' | 'down') => void,
    removeBlock: (id: string) => void,
    onChange: (c: any, extraProps?: any) => void,
    autoFocus?: boolean,
    onFocus?: () => void,
    onBlur?: () => void,
    language: string,
    onImageClick?: (url: string) => void,
    noteId: string
}) {
    try {
        if (!block || typeof block !== 'object' || !block.id) return <div className="p-2 border border-red-500/20 bg-red-500/5 rounded text-red-400 text-xs">Invalid Block Structure</div>

        if (block.type === 'text') {
            return (
                <RichTextEditor
                    content={typeof block.content === 'string' ? block.content : ''}
                    onChange={onChange}
                    activeBlockId={block.id}
                    onFocus={onFocus}
                    onBlur={onBlur}
                    onImageClick={onImageClick}
                />
            )
        }

        if (block.type === 'task-list') {
            let title = ''
            let items: any[] = []
            let columns: 2 | 3 | 4 = 2
            if (block.content && typeof block.content === 'object' && !Array.isArray(block.content)) {
                title = block.content.title || ''
                items = Array.isArray(block.content.items) ? block.content.items : []
                if (block.content.columns === 3 || block.content.columns === 4) {
                    columns = block.content.columns
                }
            } else {
                items = Array.isArray(block.content) ? block.content : []
            }

            // Keep a ref to always-latest items/title/columns so async-triggered callbacks
            // (like insertItemAfter called from a keydown handler right after flushing onChange)
            // don't operate on stale closure values.
            const latestTaskDataRef = React.useRef({ items, title, columns });
            latestTaskDataRef.current = { items, title, columns };
            const [activeTaskId, setActiveTaskId] = React.useState<string | null>(null);
            const lastAddedIdRef = React.useRef<string | null>(null);

            const toggle = (id: string) => {
                const { items: latestItems, title: latestTitle, columns: latestCols } = latestTaskDataRef.current;
                const newItems = latestItems.map((i: any) => (i && typeof i === 'object') ? (i.id === id ? { ...i, checked: !i.checked } : i) : i)
                onChange({ title: latestTitle, items: newItems, columns: latestCols })
            }
            const updateText = (id: string, text: string) => {
                const { items: latestItems, title: latestTitle, columns: latestCols } = latestTaskDataRef.current;
                const newItems = latestItems.map((i: any) => (i && typeof i === 'object') ? (i.id === id ? { ...i, text } : i) : i)
                onChange({ title: latestTitle, items: newItems, columns: latestCols })
            }
            const updateTitle = (newTitle: string) => {
                const { items: latestItems, columns: latestCols } = latestTaskDataRef.current;
                onChange({ title: newTitle, items: latestItems, columns: latestCols })
            }
            const addItem = () => {
                const { items: latestItems, title: latestTitle, columns: latestCols } = latestTaskDataRef.current;
                const cleanItems = latestItems.filter(i => i && typeof i === 'object')
                const newId = Math.random().toString()
                lastAddedIdRef.current = newId
                setActiveTaskId(newId)
                const newItems = [...cleanItems, { id: newId, text: '', checked: false }]
                onChange({ title: latestTitle, items: newItems, columns: latestCols })
            }
            const insertItemAfter = (id: string, currentContent?: string) => {
                const { items: latestItems, title: latestTitle, columns: latestCols } = latestTaskDataRef.current;
                // First, flush the current text (if provided) into the item being edited
                let baseItems = latestItems;
                if (currentContent !== undefined) {
                    baseItems = latestItems.map((i: any) =>
                        (i && typeof i === 'object' && i.id === id)
                            ? { ...i, text: currentContent }
                            : i
                    );
                }
                const cleanItems = baseItems.filter(i => i && typeof i === 'object')
                const index = cleanItems.findIndex(i => i.id === id)
                if (index !== -1) {
                    const newId = Math.random().toString()
                    lastAddedIdRef.current = newId
                    setActiveTaskId(newId)
                    const newItems = [...cleanItems]
                    newItems.splice(index + 1, 0, { id: newId, text: '', checked: false })
                    onChange({ title: latestTitle, items: newItems, columns: latestCols })
                }
            }
            const removeItem = (id: string) => {
                const { items: latestItems, title: latestTitle, columns: latestCols } = latestTaskDataRef.current;
                const newItems = latestItems.filter((i: any) => i && typeof i === 'object' && i.id !== id)
                setActiveTaskId((cur) => (cur === id ? null : cur))
                onChange({ title: latestTitle, items: newItems, columns: latestCols })
            }

            const gridColsClass =
                columns === 4
                    ? 'grid-cols-1 md:grid-cols-4 landscape:grid-cols-4'
                    : columns === 3
                        ? 'grid-cols-1 md:grid-cols-3 landscape:grid-cols-3'
                        : 'grid-cols-1 md:grid-cols-2 landscape:grid-cols-2';

            return (
                <div className="space-y-2">
                    {/* Optional Title Input (RichText compatible) */}
                    <RichTaskTitle
                        content={title}
                        onChange={updateTitle}
                        placeholder={lt(language, "Título de la lista (opcional)...", "List title (optional)...")}
                        onFocus={onFocus}
                        onBlur={onBlur}
                    />

                    <div className={`grid ${gridColsClass} gap-x-6 gap-y-2`}>
                        {items.map((item: any, itemIdx: number) => {
                            if (!item || typeof item !== 'object') return null;
                            const isEditingItem = activeTaskId === item.id;
                            const isNewlyAdded = lastAddedIdRef.current === item.id;
                            return (
                                <motion.div
                                    key={item.id || itemIdx}
                                    initial={isNewlyAdded ? { opacity: 0, y: -6, scale: 0.97 } : false}
                                    animate={{ opacity: 1, y: 0, scale: 1 }}
                                    transition={{ duration: 0.18, ease: "easeOut" }}
                                    className="flex items-center gap-3 min-w-0"
                                >
                                    <button
                                        type="button"
                                        onClick={() => toggle(item.id)}
                                        className={`w-5 h-5 rounded shrink-0 flex items-center justify-center transition-colors ${item.checked ? 'bg-zinc-900 border border-zinc-900 text-white dark:bg-white dark:border-white dark:text-zinc-900' : 'border border-muted-foreground/60 bg-transparent'}`}
                                    >
                                        {item.checked && <Check className="w-3.5 h-3.5 stroke-[3] text-white dark:text-zinc-900" />}
                                    </button>
                                    <RichTaskItem
                                        content={typeof item.text === 'string' ? item.text : ''}
                                        onChange={(newText) => updateText(item.id, newText)}
                                        onEnter={(currentContent) => insertItemAfter(item.id, currentContent)}
                                        placeholder={lt(language, "Elemento de tarea...", "To-do item...")}
                                        checked={item.checked}
                                        onFocus={() => {
                                            setActiveTaskId(item.id);
                                            onFocus?.();
                                        }}
                                        onBlur={() => {
                                            setActiveTaskId((cur) => (cur === item.id ? null : cur));
                                            onBlur?.();
                                        }}
                                    />
                                    {isEditingItem && (
                                        <>
                                            <button
                                                type="button"
                                                onMouseDown={(e) => e.preventDefault()}
                                                onClick={() => insertItemAfter(item.id)}
                                                className="text-primary hover:text-primary/70 transition-colors mr-1 shrink-0 cursor-pointer"
                                                title={lt(language, "Añadir debajo", "Add item below")}
                                            >
                                                <Plus className="w-5 h-5" />
                                            </button>
                                            <button
                                                type="button"
                                                onMouseDown={(e) => e.preventDefault()}
                                                onClick={() => removeItem(item.id)}
                                                className="text-muted-foreground hover:text-red-500 shrink-0 cursor-pointer"
                                            >
                                                <X className="w-4 h-4" />
                                            </button>
                                        </>
                                    )}
                                </motion.div>
                            );
                        })}
                    </div>
                    <button type="button" onClick={addItem} className="text-sm text-primary hover:underline pl-8 cursor-pointer">
                        {lt(language, "+ Añadir elemento", "+ Add Item")}
                    </button>
                </div>
            )
        }

        if (block.type === 'table') {
            const content = block.content || { headers: [], rows: [] }
            const headers = Array.isArray(content.headers) ? content.headers : []
            const rows = Array.isArray(content.rows) ? content.rows : []

            const updateHeader = (idx: number, val: string) => {
                const newHeaders = [...headers]
                newHeaders[idx] = val
                onChange({ headers: newHeaders, rows })
            }
            const updateCell = (rIdx: number, cIdx: number, val: string) => {
                const newRows = [...rows]
                newRows[rIdx] = [...(newRows[rIdx] || [])]
                newRows[rIdx][cIdx] = val
                onChange({ headers, rows: newRows })
            }
            const addRow = () => {
                onChange({ headers, rows: [...rows, new Array(headers.length).fill('')] })
            }
            const addColumn = () => {
                const newHeaders = [...headers, `Col ${headers.length + 1}`]
                const newRows = rows.map((r: string[]) => [...r, ''])
                onChange({ headers: newHeaders, rows: newRows })
            }
            const removeRow = () => {
                if (rows.length > 1) {
                    onChange({ headers, rows: rows.slice(0, -1) })
                }
            }
            const removeColumn = () => {
                if (headers.length > 1) {
                    const newHeaders = headers.slice(0, -1)
                    const newRows = rows.map((r: string[]) => r.slice(0, -1))
                    onChange({ headers: newHeaders, rows: newRows })
                }
            }

            return (
                <div className="overflow-x-auto">
                    <table className="w-full border-collapse border border-black/20 dark:border-white/10">
                        <thead>
                            <tr>
                                {headers.map((h: string, i: number) => (
                                    <th key={i} className="border border-black/20 dark:border-white/10 p-2 bg-black/5 dark:bg-white/5">
                                        <input
                                            className="bg-transparent text-center font-bold w-full outline-none"
                                            value={typeof h === 'string' ? h : ''}
                                            onChange={(e) => updateHeader(i, e.target.value)}
                                            onFocus={onFocus}
                                            onBlur={onBlur}
                                        />
                                    </th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map((row: string[], rIdx: number) => (
                                <tr key={rIdx}>
                                    {(Array.isArray(row) ? row : []).map((cell: string, cIdx: number) => (
                                        <td key={cIdx} className="border border-black/20 dark:border-white/10 p-2">
                                            <input
                                                className="bg-transparent w-full outline-none"
                                                value={typeof cell === 'string' ? cell : ''}
                                                onChange={(e) => updateCell(rIdx, cIdx, e.target.value)}
                                                onFocus={onFocus}
                                                onBlur={onBlur}
                                            />
                                        </td>
                                    ))}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                    <div className="flex flex-wrap items-center gap-2 mt-3 p-2 bg-zinc-50 dark:bg-zinc-900/60 rounded-xl border border-zinc-200/80 dark:border-white/10 select-none">
                        <button
                            type="button"
                            onClick={addRow}
                            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary/10 hover:bg-primary/20 text-primary text-xs font-bold transition-all active:scale-95 cursor-pointer"
                        >
                            <Plus className="w-3.5 h-3.5" />
                            <span>{lt(language, "Añadir Fila", "Add Row")}</span>
                        </button>
                        <button
                            type="button"
                            onClick={addColumn}
                            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary/10 hover:bg-primary/20 text-primary text-xs font-bold transition-all active:scale-95 cursor-pointer"
                        >
                            <Plus className="w-3.5 h-3.5" />
                            <span>{lt(language, "Añadir Columna", "Add Column")}</span>
                        </button>
                        {rows.length > 1 && (
                            <button
                                type="button"
                                onClick={removeRow}
                                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-500 text-xs font-bold transition-all active:scale-95 cursor-pointer sm:ml-auto"
                            >
                                <Minus className="w-3.5 h-3.5" />
                                <span>{lt(language, "Quitar Fila", "Remove Row")}</span>
                            </button>
                        )}
                        {headers.length > 1 && (
                            <button
                                type="button"
                                onClick={removeColumn}
                                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-500 text-xs font-bold transition-all active:scale-95 cursor-pointer"
                            >
                                <Minus className="w-3.5 h-3.5" />
                                <span>{lt(language, "Quitar Columna", "Remove Col")}</span>
                            </button>
                        )}
                    </div>
                </div>
            )
        }

        if (block.type === 'image') {
            return (
                <ImageBlockRenderer
                    block={block}
                    idx={idx}
                    isFirst={isFirst}
                    isLast={isLast}
                    moveBlock={moveBlock}
                    removeBlock={removeBlock}
                    onChange={onChange}
                    onImageClick={onImageClick}
                    noteId={noteId}
                />
            )
        }

        if (block.type === 'drawing') {
            return (
                <div className="relative w-full">
                    <p className="text-xs font-semibold text-muted-foreground/60 mb-2">{lt(language, "Lienzo de dibujo", "Drawing Canvas")}</p>
                    <div className="h-64 w-full bg-black/30 border border-white/10 rounded-xl relative overflow-hidden">
                        <DrawingCanvas initialData={typeof block.content === 'string' ? block.content : ''} onSave={onChange} />
                    </div>
                </div>
            )
        }

        if (block.type === 'file') {
            return (
                <FileBlockRenderer
                    block={block}
                    idx={idx}
                    isFirst={isFirst}
                    isLast={isLast}
                    moveBlock={moveBlock}
                    removeBlock={removeBlock}
                    onChange={onChange}
                    noteId={noteId}
                />
            )
        }

        if (block.type === 'video') {
            return (
                <VideoBlockRenderer
                    block={block}
                    idx={idx}
                    isFirst={isFirst}
                    isLast={isLast}
                    moveBlock={moveBlock}
                    removeBlock={removeBlock}
                    onChange={onChange}
                    noteId={noteId}
                />
            )
        }

        if (block.type === 'audio') {
            const audioContent = block.content || { url: '', name: '', type: '', duration: 0 };
            return audioContent.url ? (
                <VoiceNotePlayer
                    content={audioContent}
                    language={language}
                    onDelete={() => removeBlock(block.id)}
                />
            ) : (
                <VoiceRecorderBlockCard
                    language={language}
                    onSaved={(savedAudio) => onChange(savedAudio)}
                    onCancel={() => removeBlock(block.id)}
                />
            );
        }

        if (block.type === 'separator') {
            return (
                <div className="w-full py-3 flex items-center justify-center">
                    <hr className="w-full border-t border-zinc-200 dark:border-white/10" />
                </div>
            )
        }

        return <div>Unknown block type: {String(block.type)}</div>
    } catch (e: any) {
        console.error("Error rendering block:", e, block)
        return (
            <div className="p-4 border border-red-500/50 rounded bg-red-500/10 text-red-500">
                Error rendering block: {e?.message || String(e)}
            </div>
        )
    }
});

const BlockWrapper = React.memo(({
    block,
    idx,
    isFirst,
    isLast,
    language,
    moveBlock,
    removeBlock,
    updateBlock,
    handleImageClick,
    handleWrapperFocus,
    handleWrapperBlur,
    autoFocus,
    noteId
}: {
    block: NoteBlock;
    idx: number;
    isFirst: boolean;
    isLast: boolean;
    language: string;
    moveBlock: (idx: number, direction: 'up' | 'down') => void;
    removeBlock: (id: string) => void;
    updateBlock: (id: string, content: any, extraProps?: any) => void;
    handleImageClick: (url: string) => void;
    handleWrapperFocus: (id: string, type: BlockType) => void;
    handleWrapperBlur: (currentTarget: HTMLElement) => void;
    autoFocus: boolean;
    noteId: string;
}) => {
    const isMinimalFileBlock = block.type === 'file' && (!!block.content?.url || block.isDownloading);

    return (
        <div
            id={`block-${block.id}`}
            tabIndex={0}
            onFocus={() => handleWrapperFocus(block.id, block.type)}
            onClick={() => handleWrapperFocus(block.id, block.type)}
            onBlur={(e) => handleWrapperBlur(e.currentTarget)}
            className={isMinimalFileBlock
                ? "group relative flex flex-col w-full p-0 border-0 outline-none"
                : "group relative flex flex-col gap-2 w-full p-2.5 rounded-xl border border-transparent hover:border-white/5 hover:bg-white/[0.01] focus:border-white/10 focus:bg-white/[0.02] focus-within:border-white/10 focus-within:bg-white/[0.02] transition-colors duration-150 outline-none"
            }
        >
            {!isMinimalFileBlock && (
                <div className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 flex items-center justify-between border-b border-white/5 pb-1.5 text-[10px] font-bold text-muted-foreground/60 dark:text-white/70 uppercase tracking-widest select-none transition-opacity duration-150">
                    <span className="flex items-center gap-1.5">
                        {getBlockIconAndLabel(block.type, language)}
                    </span>
                    <div className="flex items-center gap-1">
                        {block.type === 'task-list' && (
                            <div
                                className="hidden md:flex landscape:flex items-center gap-0.5 mr-1.5 bg-black/5 dark:bg-white/10 rounded-lg p-0.5"
                                title={lt(language, "Columnas en horizontal", "Landscape columns")}
                            >
                                {([2, 3, 4] as const).map((cols) => {
                                    const currentCols = block.content?.columns === 3 || block.content?.columns === 4 ? block.content.columns : 2;
                                    const active = currentCols === cols;
                                    return (
                                        <button
                                            key={cols}
                                            type="button"
                                            onClick={() => {
                                                const curTitle = block.content && !Array.isArray(block.content) ? (block.content.title || '') : '';
                                                const curItems = block.content && !Array.isArray(block.content)
                                                    ? (Array.isArray(block.content.items) ? block.content.items : [])
                                                    : (Array.isArray(block.content) ? block.content : []);
                                                updateBlock(block.id, { title: curTitle, items: curItems, columns: cols });
                                            }}
                                            className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold transition-colors cursor-pointer ${active
                                                ? 'bg-primary text-primary-foreground shadow-sm'
                                                : 'text-muted-foreground hover:text-foreground'
                                                }`}
                                        >
                                            {cols}
                                        </button>
                                    );
                                })}
                            </div>
                        )}
                        <button
                            onClick={() => moveBlock(idx, 'up')}
                            disabled={isFirst}
                            className="p-1 text-muted-foreground hover:text-foreground disabled:opacity-30 disabled:pointer-events-none transition-colors active:scale-90"
                            title={lt(language, "Subir bloque", "Move block up")}
                        >
                            <ChevronUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                            onClick={() => moveBlock(idx, 'down')}
                            disabled={isLast}
                            className="p-1 text-muted-foreground hover:text-foreground disabled:opacity-30 disabled:pointer-events-none transition-colors active:scale-90"
                            title={lt(language, "Bajar bloque", "Move block down")}
                        >
                            <ChevronDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                            onClick={() => removeBlock(block.id)}
                            className="p-1 text-muted-foreground hover:text-red-400 transition-colors active:scale-90 ml-1"
                            title={lt(language, "Eliminar bloque", "Delete block")}
                        >
                            <Trash2 className="w-3.5 h-3.5" />
                        </button>
                    </div>
                </div>
            )}
            <div className={isMinimalFileBlock ? "" : "pt-1"}>
                <BlockRenderer
                    block={block}
                    idx={idx}
                    isFirst={isFirst}
                    isLast={isLast}
                    moveBlock={moveBlock}
                    removeBlock={removeBlock}
                    onChange={(content, extraProps) => updateBlock(block.id, content, extraProps)}
                    autoFocus={autoFocus}
                    language={language}
                    onImageClick={handleImageClick}
                    onFocus={() => handleWrapperFocus(block.id, block.type)}
                    noteId={noteId}
                />
            </div>
        </div>
    );
}, (prevProps, nextProps) => {
    return prevProps.block === nextProps.block &&
        prevProps.idx === nextProps.idx &&
        prevProps.isFirst === nextProps.isFirst &&
        prevProps.isLast === nextProps.isLast &&
        prevProps.language === nextProps.language &&
        prevProps.moveBlock === nextProps.moveBlock &&
        prevProps.removeBlock === nextProps.removeBlock &&
        prevProps.updateBlock === nextProps.updateBlock &&
        prevProps.handleImageClick === nextProps.handleImageClick &&
        prevProps.handleWrapperFocus === nextProps.handleWrapperFocus &&
        prevProps.handleWrapperBlur === nextProps.handleWrapperBlur &&
        prevProps.autoFocus === nextProps.autoFocus &&
        prevProps.noteId === nextProps.noteId;
});
BlockWrapper.displayName = 'BlockWrapper';

function DrawingCanvas({ initialData, onSave }: { initialData: string, onSave: (d: string) => void }) {
    const canvasRef = useRef<HTMLCanvasElement>(null)
    const [isDrawing, setIsDrawing] = useState(false)

    // Load initial data
    useEffect(() => {
        const canvas = canvasRef.current
        if (canvas && initialData) {
            const ctx = canvas.getContext('2d')
            const img = new Image()
            img.onload = () => ctx?.drawImage(img, 0, 0)
            img.src = initialData
        }
    }, [initialData])

    const startDraw = (e: any) => {
        const canvas = canvasRef.current
        if (!canvas) return
        const ctx = canvas.getContext('2d')
        if (!ctx) return

        const rect = canvas.getBoundingClientRect()
        ctx.beginPath()
        ctx.moveTo(e.clientX - rect.left, e.clientY - rect.top)
        setIsDrawing(true)
    }

    const draw = (e: any) => {
        if (!isDrawing) return
        const canvas = canvasRef.current
        if (!canvas) return
        const ctx = canvas.getContext('2d')
        if (!ctx) return

        const rect = canvas.getBoundingClientRect()
        ctx.lineTo(e.clientX - rect.left, e.clientY - rect.top)
        ctx.strokeStyle = '#fff'
        ctx.lineWidth = 2
        ctx.stroke()
    }

    const stopDraw = () => {
        if (!isDrawing) return
        setIsDrawing(false)
        const canvas = canvasRef.current
        if (canvas) {
            onSave(canvas.toDataURL())
        }
    }

    return (
        <canvas
            ref={canvasRef}
            width={800}
            height={400}
            className="w-full h-full cursor-crosshair touch-none"
            onMouseDown={startDraw}
            onMouseMove={draw}
            onMouseUp={stopDraw}
            onMouseLeave={stopDraw}
        />
    )
}

function FormatButton({ icon: Icon, label, onClick, active }: { icon: any, label: string, onClick: () => void, active?: boolean }) {
    return (
        <button
            onMouseDown={(e) => {
                e.preventDefault();
                onClick();
            }}
            className={`p-1.5 rounded transition-all active:scale-95 shrink-0 ${active
                ? "bg-zinc-200 text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100 border border-zinc-300 dark:border-zinc-700 font-bold"
                : "hover:bg-white/10 text-muted-foreground hover:text-foreground"
                }`}
            title={label}
        >
            <Icon className="w-4 h-4" />
        </button>
    );
}

function HighlightButton({ color, label, onClick }: { color: string, label: string, onClick: () => void }) {
    return (
        <button
            onMouseDown={(e) => {
                e.preventDefault();
                onClick();
            }}
            className="w-5 h-5 rounded-full border border-zinc-300 dark:border-white/20 transition-transform hover:scale-110 active:scale-90 shrink-0"
            style={{ backgroundColor: color }}
            title={label}
        />
    );
}

function linkifyHTML(html: string): string {
    if (!html) return '';
    // Split the HTML by <a> tags and all HTML tags (<img...>, <video...>, etc.) to avoid touching URLs inside tag attributes
    const parts = html.split(/(<a\b[^>]*>[\s\S]*?<\/a>|<[^>]+>)/gi);
    const urlRegex = /(https?:\/\/(?:[^\s<"'](?!&(?:nbsp|quot|apos|lt|gt);))+)/gi;

    return parts.map((part, index) => {
        // If index is odd, it's an HTML tag or an existing <a> tag block, return it as is
        if (index % 2 !== 0) {
            return part;
        }
        // If index is even, it's plain HTML text outside tags, so linkify URLs
        return part.replace(urlRegex, (url) => {
            const trailingPunctuationRegex = /[.,!?;:]+$/;
            const match = url.match(trailingPunctuationRegex);
            if (match) {
                const punctuation = match[0];
                const cleanUrl = url.slice(0, -punctuation.length);
                return `<a href="${cleanUrl}" target="_blank" class="text-primary underline hover:opacity-80">${cleanUrl}</a>${punctuation}`;
            }
            return `<a href="${url}" target="_blank" class="text-primary underline hover:opacity-80">${url}</a>`;
        });
    }).join('');
}

export function sanitizeNoteHtml(html: string): string {
    if (!html) return '';
    if (typeof window === 'undefined') return html;

    try {
        const parser = new DOMParser();
        const doc = parser.parseFromString(html, 'text/html');

        // Remove color styles and color attributes from all elements, preserving background-color for highlighters
        const allElements = doc.querySelectorAll('*');
        allElements.forEach(el => {
            if (el.hasAttribute('color')) {
                el.removeAttribute('color');
            }
            const style = el.getAttribute('style');
            if (style) {
                const cleanStyles = style.split(';')
                    .map(s => s.trim())
                    .filter(s => {
                        if (!s) return false;
                        const propName = s.split(':')[0].trim().toLowerCase();
                        return propName !== 'color' &&
                            propName !== 'font-color' &&
                            propName !== 'text-decoration-color' &&
                            propName !== '-webkit-text-fill-color';
                    })
                    .join('; ');
                if (cleanStyles) {
                    el.setAttribute('style', cleanStyles);
                } else {
                    el.removeAttribute('style');
                }
            }
        });

        // Replace <font> tags with their child nodes ONLY if they don't have face or size attributes
        const fontElements = doc.querySelectorAll('font');
        fontElements.forEach(font => {
            const hasFace = font.hasAttribute('face');
            const hasSize = font.hasAttribute('size');
            const hasStyle = font.hasAttribute('style');
            if (!hasFace && !hasSize && !hasStyle) {
                const fragment = doc.createDocumentFragment();
                while (font.firstChild) {
                    fragment.appendChild(font.firstChild);
                }
                font.parentNode?.replaceChild(fragment, font);
            }
        });

        return doc.body.innerHTML;
    } catch (e) {
        console.error("Error sanitizing HTML colors:", e);
        return html;
    }
}

function stripInlineColors(html: string): string {
    return sanitizeNoteHtml(html);
}

function cleanContainerStyle(el: HTMLDivElement | null) {
    if (!el) return;
    try {
        if (el.hasAttribute('color')) el.removeAttribute('color');
        const style = el.getAttribute('style');
        if (style) {
            const cleanStyles = style.split(';')
                .map(s => s.trim())
                .filter(s => {
                    if (!s) return false;
                    const propName = s.split(':')[0].trim().toLowerCase();
                    return propName !== 'color' && propName !== 'font-color' && propName !== 'text-decoration-color' && propName !== '-webkit-text-fill-color';
                })
                .join('; ');
            if (cleanStyles) {
                if (el.getAttribute('style') !== cleanStyles) {
                    el.setAttribute('style', cleanStyles);
                }
            } else {
                el.removeAttribute('style');
            }
        }
    } catch (e) {
        console.error("Error cleaning container style:", e);
    }
}

const RichTaskTitle = React.memo(function RichTaskTitle({ content, onChange, onFocus, onBlur, placeholder }: { content: string, onChange: (c: string) => void, onFocus?: () => void, onBlur?: () => void, placeholder?: string }) {
    const editorRef = useRef<HTMLDivElement>(null);
    const isFirstLoad = useRef(true);

    useEffect(() => {
        if (editorRef.current) {
            if (document.activeElement === editorRef.current && !isFirstLoad.current) {
                return;
            }
            cleanContainerStyle(editorRef.current);
            const cleaned = stripInlineColors(content || '');
            if (isFirstLoad.current || editorRef.current.innerHTML !== cleaned) {
                editorRef.current.innerHTML = cleaned;
                isFirstLoad.current = false;
            }
        }
    }, [content]);

    const timeoutRef = useRef<NodeJS.Timeout | null>(null);

    const handleInput = () => {
        if (editorRef.current) {
            const newContent = editorRef.current.innerHTML;
            if (timeoutRef.current) clearTimeout(timeoutRef.current);
            timeoutRef.current = setTimeout(() => {
                onChange(newContent);
            }, 500);
        }
    };

    const handleKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            if (timeoutRef.current) clearTimeout(timeoutRef.current);
            if (editorRef.current) onChange(editorRef.current.innerHTML);
        }
    };

    return (
        <div
            ref={editorRef}
            contentEditable
            onInput={handleInput}
            onKeyDown={handleKeyDown}
            onFocus={onFocus}
            onBlur={() => {
                if (timeoutRef.current) clearTimeout(timeoutRef.current);
                if (editorRef.current) {
                    cleanContainerStyle(editorRef.current);
                    const cleaned = stripInlineColors(editorRef.current.innerHTML);
                    if (editorRef.current.innerHTML !== cleaned) {
                        editorRef.current.innerHTML = cleaned;
                    }
                    onChange(editorRef.current.innerHTML); // Flush immediately on blur
                }
                if (onBlur) onBlur();
            }}
            {...({ placeholder: placeholder || "Título..." } as any)}
            className="w-full bg-transparent border-none outline-none font-bold text-lg mb-2 text-foreground min-h-[1.75rem] empty:before:content-[attr(placeholder)] empty:before:text-muted-foreground/30 dark:empty:before:text-white/40 empty:before:block empty:before:pointer-events-none rich-text-editor rich-task-title"
        />
    );
}, (prev, next) => {
    return prev.content === next.content && prev.placeholder === next.placeholder;
});

const RichTaskItem = React.memo(function RichTaskItem({ content, onChange, onEnter, onFocus, onBlur, placeholder, checked }: { content: string, onChange: (c: string) => void, onEnter?: (currentContent: string) => void, onFocus?: () => void, onBlur?: () => void, placeholder?: string, checked: boolean }) {
    const editorRef = useRef<HTMLDivElement>(null);
    const isFirstLoad = useRef(true);

    useEffect(() => {
        if (editorRef.current) {
            if (document.activeElement === editorRef.current && !isFirstLoad.current) {
                return;
            }
            cleanContainerStyle(editorRef.current);
            const cleaned = stripInlineColors(linkifyHTML(content || ''));
            if (isFirstLoad.current || editorRef.current.innerHTML !== cleaned) {
                editorRef.current.innerHTML = cleaned;
                isFirstLoad.current = false;
            }
        }
    }, [content]);

    const timeoutRef = useRef<NodeJS.Timeout | null>(null);

    const handleInput = () => {
        if (editorRef.current) {
            const newContent = editorRef.current.innerHTML;
            if (timeoutRef.current) clearTimeout(timeoutRef.current);
            timeoutRef.current = setTimeout(() => {
                onChange(newContent);
            }, 500);
        }
    };

    const handleKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            // Cancel debounce – we handle everything synchronously here
            if (timeoutRef.current) clearTimeout(timeoutRef.current);
            const currentHTML = editorRef.current ? editorRef.current.innerHTML : '';
            // Pass current HTML to onEnter so it can be saved atomically with the insertion
            if (onEnter) onEnter(currentHTML);
        }
    };

    const handlePaste = (e: React.ClipboardEvent) => {
        const text = e.clipboardData.getData('text/plain');
        const html = e.clipboardData.getData('text/html');
        e.preventDefault();

        let contentToInsert = '';
        if (html) {
            contentToInsert = stripInlineColors(html);
        } else if (text) {
            contentToInsert = linkifyHTML(text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'));
        }

        document.execCommand('insertHTML', false, contentToInsert);
        handleInput();
    };

    const handleClick = (e: React.MouseEvent) => {
        const target = e.target as HTMLElement;
        const anchor = target.closest('a');
        if (anchor) {
            const href = anchor.getAttribute('href');
            if (href) {
                e.preventDefault();
                window.open(href, '_system');
            }
        }
    };

    return (
        <div
            ref={editorRef}
            contentEditable
            onInput={handleInput}
            onKeyDown={handleKeyDown}
            onFocus={onFocus}
            onBlur={() => {
                if (timeoutRef.current) clearTimeout(timeoutRef.current);
                if (editorRef.current) {
                    cleanContainerStyle(editorRef.current);
                    const linkified = stripInlineColors(linkifyHTML(editorRef.current.innerHTML));
                    if (editorRef.current.innerHTML !== linkified) {
                        editorRef.current.innerHTML = linkified;
                    }
                    onChange(editorRef.current.innerHTML); // Flush immediately on blur
                }
                if (onBlur) onBlur();
            }}
            onPaste={handlePaste}
            onClick={handleClick}
            {...({ placeholder: placeholder || "Elemento..." } as any)}
            className={`flex-1 bg-transparent border-none outline-none text-base text-foreground relative empty:before:content-[attr(placeholder)] empty:before:text-muted-foreground/30 dark:empty:before:text-white/40 before:absolute before:pointer-events-none rich-text-editor ${checked ? 'line-through text-muted-foreground/50' : ''}`}
        />
    );
}, (prev, next) => {
    return prev.content === next.content && prev.checked === next.checked && prev.placeholder === next.placeholder;
});

const RichTextEditor = React.memo(function RichTextEditor({ content, onChange, activeBlockId, onFocus, onBlur, onImageClick }: { content: string, onChange: (c: string) => void, activeBlockId: string, onFocus?: () => void, onBlur?: () => void, onImageClick?: (url: string) => void }) {
    const editorRef = useRef<HTMLDivElement>(null);
    const isFirstLoad = useRef(true);
    const lastEmittedContentRef = useRef<string | null>(null);
    const [selectedMedia, setSelectedMedia] = useState<HTMLElement | null>(null);
    const [initialMediaPointer, setInitialMediaPointer] = useState<{ clientX: number; clientY: number; time: number } | null>(null);
    const lastMediaSelectTimeRef = useRef<number>(0);
    const inlineAudioRef = useRef<HTMLAudioElement | null>(null);
    const playingAudioCardRef = useRef<HTMLElement | null>(null);
    const timeoutRef = useRef<NodeJS.Timeout | null>(null);

    const findMediaTarget = useCallback((target: HTMLElement | null): HTMLElement | null => {
        if (!target || !editorRef.current) return null;
        const direct = target.closest?.('img, video') as HTMLElement | null;
        if (direct && editorRef.current.contains(direct) && !direct.closest('[data-inline-file]') && !direct.closest('[data-link-preview]')) {
            return direct;
        }
        const wrapper = target.closest?.('.note-inline-img-wrapper') as HTMLElement | null;
        if (wrapper && editorRef.current.contains(wrapper)) {
            return wrapper.querySelector('img, video') as HTMLElement | null;
        }
        return null;
    }, []);

    useEffect(() => {
        isFirstLoad.current = true;
        setSelectedMedia(prev => (prev && editorRef.current?.contains(prev) ? prev : null));
    }, [activeBlockId]);

    useEffect(() => {
        if (editorRef.current) {
            const isExternalChange = lastEmittedContentRef.current !== null && content !== lastEmittedContentRef.current;
            // Do NOT overwrite innerHTML if this update came from our own onChange (!isExternalChange),
            // or while the user is actively typing / has a pending input debounce.
            if (!isFirstLoad.current && (!isExternalChange || timeoutRef.current !== null || document.activeElement === editorRef.current)) {
                resolveInlineVideos(editorRef.current);
                resolveInlineImages(editorRef.current);
                return;
            }
            cleanContainerStyle(editorRef.current);
            const cleaned = stripInlineColors(linkifyHTML(content || ''));
            if (isFirstLoad.current || editorRef.current.innerHTML !== cleaned) {
                editorRef.current.innerHTML = cleaned;
                lastEmittedContentRef.current = content || '';
                isFirstLoad.current = false;
                if (isExternalChange) {
                    setSelectedMedia(null);
                }
            }
            resolveInlineVideos(editorRef.current);
            resolveInlineImages(editorRef.current);
        }
    }, [content]);

    // Flush uncommitted edits synchronously when Undo/Redo is triggered
    useEffect(() => {
        const handleFlush = () => {
            if (!editorRef.current) return;
            if (timeoutRef.current) {
                clearTimeout(timeoutRef.current);
                timeoutRef.current = null;
                const currentHtml = editorRef.current.innerHTML;
                if (currentHtml !== lastEmittedContentRef.current) {
                    lastEmittedContentRef.current = currentHtml;
                    onChange(currentHtml);
                }
            }
        };
        window.addEventListener('mynotes:flush-active-editor', handleFlush);
        return () => window.removeEventListener('mynotes:flush-active-editor', handleFlush);
    }, [onChange]);

    const handleInput = useCallback(() => {
        if (editorRef.current) {
            if (typeof window !== 'undefined') {
                (window as any).__mynotesLastNoteKeystrokeAt = Date.now();
            }
            const t0 = performance.now();
            resolveInlineVideos(editorRef.current);
            resolveInlineImages(editorRef.current);
            const durationResolvers = (performance.now() - t0).toFixed(2);

            const tInner0 = performance.now();
            const newContent = editorRef.current.innerHTML;
            const durationInner = (performance.now() - tInner0).toFixed(2);

            console.log(`[PERF][handleInput] Tecla pulsada — resolveInline: ${durationResolvers} ms | innerHTML read: ${durationInner} ms (${(newContent.length / 1024).toFixed(2)} KB)`);

            if (timeoutRef.current) clearTimeout(timeoutRef.current);
            timeoutRef.current = setTimeout(() => {
                timeoutRef.current = null;
                const tChange0 = performance.now();
                lastEmittedContentRef.current = newContent;
                onChange(newContent);
                console.log(`[PERF][handleInput] Debounce 350ms disparado -> onChange: ${(performance.now() - tChange0).toFixed(2)} ms`);
            }, 350);
        }
    }, [onChange]);

    const maybeInsertLinkPreviews = useCallback(async (candidateTextOrHtml: string) => {
        if (!editorRef.current) return;
        const textUrls = (candidateTextOrHtml || '').match(/https?:\/\/[^\s<>"')]+/gi) || [];
        const domAnchorUrls = Array.from(editorRef.current.querySelectorAll<HTMLAnchorElement>('a[href]'))
            .map(a => a.getAttribute('href') || '')
            .filter(href => /^https?:\/\//i.test(href));
        const uniqueUrls = Array.from(new Set([...textUrls, ...domAnchorUrls].map(u => u.replace(/[.,!?;:]+$/, '')))).slice(0, 3);
        if (uniqueUrls.length === 0) return;

        const { fetchLinkPreview, buildLinkPreviewHtml } = await import('@/lib/link-preview');
        for (const url of uniqueUrls) {
            const container = editorRef.current;
            if (!container) return;
            // Skip if preview already exists or user dismissed it for this URL
            const existingCards = Array.from(container.querySelectorAll<HTMLElement>('[data-link-preview="1"]'));
            if (existingCards.some(el => el.getAttribute('data-url') === url)) continue;
            const anchors = Array.from(container.querySelectorAll<HTMLAnchorElement>('a[href]'));
            const matchingAnchor = anchors.find(a => a.getAttribute('href') === url);
            if (matchingAnchor?.getAttribute('data-no-preview') === '1') continue;

            const preview = await fetchLinkPreview(url);
            if (!preview || !editorRef.current) continue;

            // Re-check after async fetch
            const latestCards = Array.from(editorRef.current.querySelectorAll<HTMLElement>('[data-link-preview="1"]'));
            if (latestCards.some(el => el.getAttribute('data-url') === url)) continue;

            const temp = document.createElement('div');
            temp.innerHTML = buildLinkPreviewHtml(preview);
            const cardEl = temp.firstElementChild as HTMLElement | null;
            if (!cardEl) continue;

            const latestAnchor = Array.from(editorRef.current.querySelectorAll<HTMLAnchorElement>('a[href]'))
                .find(a => a.getAttribute('href') === url);
            const anchorBlock = latestAnchor?.closest('p, div, li') as HTMLElement | null;
            if (anchorBlock && anchorBlock !== editorRef.current && anchorBlock.parentElement === editorRef.current) {
                anchorBlock.insertAdjacentElement('afterend', cardEl);
            } else if (latestAnchor && latestAnchor.parentElement) {
                latestAnchor.insertAdjacentElement('afterend', cardEl);
            } else {
                editorRef.current.appendChild(cardEl);
            }

            if (!cardEl.nextElementSibling) {
                const spacer = document.createElement('p');
                spacer.innerHTML = '<br>';
                cardEl.insertAdjacentElement('afterend', spacer);
            }
            handleInput();
        }
    }, [handleInput]);

    const handlePaste = async (e: React.ClipboardEvent) => {
        const items = e.clipboardData?.items;
        if (items) {
            for (const item of Array.from(items)) {
                if (item.type.startsWith('image/')) {
                    e.preventDefault();
                    const file = item.getAsFile();
                    if (file) {
                        const html = await persistAndBuildMediaHtml(file, false);
                        document.execCommand('insertHTML', false, html);
                        handleInput();
                    }
                    return;
                } else if (item.type.startsWith('video/')) {
                    e.preventDefault();
                    const file = item.getAsFile();
                    if (file) {
                        const html = await persistAndBuildMediaHtml(file, true);
                        document.execCommand('insertHTML', false, html);
                        handleInput();
                    }
                    return;
                }
            }
        }

        const text = e.clipboardData.getData('text/plain');
        const html = e.clipboardData.getData('text/html');
        e.preventDefault();

        let contentToInsert = '';
        if (html) {
            contentToInsert = stripInlineColors(html);
        } else if (text) {
            contentToInsert = linkifyHTML(text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'));
        }

        if (contentToInsert) {
            document.execCommand('insertHTML', false, contentToInsert);
            handleInput();
            const combinedSource = `${text || ''} ${html || ''}`;
            if (/https?:\/\//i.test(combinedSource)) {
                maybeInsertLinkPreviews(combinedSource).catch(() => { });
            }
        }
    };

    const handleClick = (e: React.MouseEvent) => {
        const target = e.target as HTMLElement;
        // Handle link preview remove button
        const removePreviewBtn = target.closest('[data-link-preview-remove="1"]') as HTMLElement | null;
        if (removePreviewBtn) {
            e.preventDefault();
            e.stopPropagation();
            const card = removePreviewBtn.closest('[data-link-preview="1"]') as HTMLElement | null;
            const url = card?.getAttribute('data-url') || '';
            if (card) card.remove();
            if (url && editorRef.current) {
                editorRef.current.querySelectorAll<HTMLAnchorElement>('a[href]').forEach(a => {
                    if (a.getAttribute('href') === url) a.setAttribute('data-no-preview', '1');
                });
            }
            handleInput();
            return;
        }
        // Handle link preview card click -> open URL
        const previewCard = target.closest('[data-link-preview="1"]') as HTMLElement | null;
        if (previewCard) {
            const url = previewCard.getAttribute('data-url');
            if (url) {
                e.preventDefault();
                e.stopPropagation();
                window.open(url, '_system');
            }
            return;
        }
        // Handle anchor clicks
        const anchor = target.closest('a');
        if (anchor) {
            const href = anchor.getAttribute('href');
            if (href) { e.preventDefault(); window.open(href, '_system'); }
            return;
        }
        // Handle inline image or video clicks
        const media = findMediaTarget(target);
        if (media) {
            e.preventDefault();
            e.stopPropagation();
            window.getSelection()?.removeAllRanges();
            hideKeyboard();
            lastMediaSelectTimeRef.current = Date.now();
            setSelectedMedia(media);
            return;
        }
        // Handle inline task checkbox toggling inside text block
        const taskBox = target.closest('[data-inline-task]') as HTMLElement | null;
        if (taskBox || (target.tagName === 'INPUT' && (target as HTMLInputElement).type === 'checkbox')) {
            const input = (target.tagName === 'INPUT' ? target : taskBox?.querySelector('input')) as HTMLInputElement | null;
            if (input) {
                if (target !== input) {
                    input.checked = !input.checked;
                }
                const container = taskBox || input.parentElement;
                if (input.checked) {
                    input.setAttribute('checked', 'true');
                    input.defaultChecked = true;
                    if (container) {
                        container.style.textDecoration = 'line-through';
                        container.style.opacity = '0.6';
                    }
                } else {
                    input.removeAttribute('checked');
                    input.defaultChecked = false;
                    if (container) {
                        container.style.textDecoration = 'none';
                        container.style.opacity = '1';
                    }
                }
                handleInput();
            }
        }
        // Handle inline audio voice note clicks
        const audioCard = target.closest('[data-inline-audio]') as HTMLElement | null;
        if (audioCard) {
            e.preventDefault();
            const actionAttr = target.getAttribute('data-audio-action') || target.closest('[data-audio-action]')?.getAttribute('data-audio-action');
            if (actionAttr === 'delete') {
                if (playingAudioCardRef.current === audioCard && inlineAudioRef.current) {
                    inlineAudioRef.current.pause();
                    playingAudioCardRef.current = null;
                }
                audioCard.remove();
                handleInput();
                return;
            }

            const audioUrl = audioCard.getAttribute('data-audio-url') || '';
            if (!audioUrl) return;

            const setCardIcon = (card: HTMLElement, playing: boolean) => {
                const btn = card.querySelector('[data-audio-action="toggle"]') as HTMLElement | null;
                if (!btn) return;
                btn.innerHTML = playing ? '&#10074;&#10074;' : '&#9654;';
                btn.style.paddingLeft = playing ? '0px' : '2px';
                btn.style.fontSize = playing ? '11px' : '13px';
            };

            if (playingAudioCardRef.current === audioCard && inlineAudioRef.current && !inlineAudioRef.current.paused) {
                inlineAudioRef.current.pause();
                setCardIcon(audioCard, false);
                playingAudioCardRef.current = null;
                return;
            }

            if (playingAudioCardRef.current && playingAudioCardRef.current !== audioCard) {
                setCardIcon(playingAudioCardRef.current, false);
            }
            if (inlineAudioRef.current) {
                inlineAudioRef.current.pause();
            }

            (async () => {
                let playableUrl = getLocalImageSrc(audioUrl);
                if (audioUrl.startsWith('indexeddb://')) {
                    try {
                        const key = audioUrl.slice('indexeddb://'.length);
                        const blob = await getBlobFromIndexedDB(key);
                        if (blob) {
                            playableUrl = typeof blob === 'string' ? blob : URL.createObjectURL(blob);
                        }
                    } catch (err) {
                        console.error('Failed to resolve indexeddb audio:', err);
                    }
                }
                if (!playableUrl) return;

                const audio = new Audio(playableUrl);
                inlineAudioRef.current = audio;
                playingAudioCardRef.current = audioCard;
                setCardIcon(audioCard, true);

                audio.onended = () => {
                    setCardIcon(audioCard, false);
                    if (playingAudioCardRef.current === audioCard) playingAudioCardRef.current = null;
                };
                audio.onpause = () => {
                    setCardIcon(audioCard, false);
                };
                audio.play().catch((err) => {
                    console.error('Inline audio playback failed:', err);
                    setCardIcon(audioCard, false);
                });
            })();
            return;
        }

        // Handle inline file card clicks (Word, Excel, PPT, PDF, MP3, etc.)
        const fileCard = target.closest('[data-inline-file], [data-file-card]') as HTMLElement | null;
        if (fileCard) {
            e.preventDefault();
            const actionAttr = target.getAttribute('data-file-action') || target.closest('[data-file-action]')?.getAttribute('data-file-action');
            if (actionAttr === 'delete') {
                fileCard.remove();
                handleInput();
                return;
            }
            const fileUrl = fileCard.getAttribute('data-file-url') || '';
            const fileName = fileCard.getAttribute('data-file-name') || '';
            openFileHelper(fileUrl, fileName);
            return;
        }

        // Click elsewhere — deselect overlay only if click wasn't on the overlay itself and wasn't part of the same tap that selected the media
        if (
            Date.now() - lastMediaSelectTimeRef.current > 350 &&
            !target.closest('.note-image-overlay-box') &&
            !target.closest('.img-overlay-toolbar')
        ) {
            setSelectedMedia(null);
        }
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            const sel = window.getSelection();
            if (!sel || sel.rangeCount === 0 || !editorRef.current) return;
            const node = sel.anchorNode;
            const startEl = node?.nodeType === Node.ELEMENT_NODE ? (node as HTMLElement) : node?.parentElement;
            const currentTask = startEl?.closest('[data-inline-task]') as HTMLElement | null;
            if (!currentTask || !editorRef.current.contains(currentTask)) return;

            e.preventDefault();

            // Measure text inside current inline task (excluding checkbox span)
            const textClone = currentTask.cloneNode(true) as HTMLElement;
            textClone.querySelectorAll('input, [contenteditable="false"]').forEach(el => el.remove());
            const remainingText = (textClone.textContent || '').replace(/[\u00a0\u200b]/g, '').trim();

            if (!remainingText) {
                // Empty task + Enter -> exit task list into a normal paragraph line
                const p = document.createElement('p');
                const br = document.createElement('br');
                p.appendChild(br);
                currentTask.replaceWith(p);
                const newRange = document.createRange();
                newRange.setStart(p, 0);
                newRange.collapse(true);
                sel.removeAllRanges();
                sel.addRange(newRange);
                handleInput();
                return;
            }

            // Create a new inline task right after the current one
            const range = sel.getRangeAt(0);
            const afterRange = range.cloneRange();
            afterRange.setEndAfter(currentTask.lastChild || currentTask);
            const extracted = afterRange.extractContents();
            // Remove any duplicate checkbox wrapper accidentally extracted
            extracted.querySelectorAll?.('input[type="checkbox"], [contenteditable="false"]').forEach(el => el.remove());

            const newTask = document.createElement('span');
            newTask.setAttribute('data-inline-task', '1');
            newTask.style.cssText = 'display:flex;align-items:center;gap:6px;margin:4px 0;width:100%;clear:both;line-height:1.4;';

            const cbWrap = document.createElement('span');
            cbWrap.setAttribute('contenteditable', 'false');
            cbWrap.style.cssText = 'display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;user-select:none;cursor:pointer;vertical-align:middle;';
            const cb = document.createElement('input');
            cb.type = 'checkbox';
            cb.style.cssText = 'width:18px;height:18px;margin:0;cursor:pointer;vertical-align:middle;';
            cbWrap.appendChild(cb);
            newTask.appendChild(cbWrap);

            const hasExtractedText = (extracted.textContent || '').replace(/[\u00a0\u200b]/g, '').trim().length > 0;
            const caretNode = document.createTextNode('\u00A0');
            newTask.appendChild(caretNode);
            if (hasExtractedText) {
                newTask.appendChild(extracted);
            }

            currentTask.insertAdjacentElement('afterend', newTask);

            const newRange = document.createRange();
            newRange.setStart(caretNode, 1);
            newRange.collapse(true);
            sel.removeAllRanges();
            sel.addRange(newRange);
            handleInput();
        }
    };

    return (
        <>
            <div
                ref={editorRef}
                contentEditable
                onInput={handleInput}
                onKeyDown={handleKeyDown}
                onFocus={onFocus}
                onBlur={() => {
                    if (timeoutRef.current) {
                        clearTimeout(timeoutRef.current);
                        timeoutRef.current = null;
                    }
                    if (editorRef.current) {
                        cleanContainerStyle(editorRef.current);
                        const plainText = editorRef.current.innerText || '';
                        const hasAnchorUrl = !!editorRef.current.querySelector('a[href^="http"]');
                        if (hasAnchorUrl || /https?:\/\//i.test(plainText)) {
                            maybeInsertLinkPreviews(plainText).catch(() => { });
                        }
                        const currentHtml = editorRef.current.innerHTML;
                        if (currentHtml !== lastEmittedContentRef.current) {
                            lastEmittedContentRef.current = currentHtml;
                            onChange(currentHtml); // Flush immediately on blur without destroying live DOM nodes
                        }
                    }
                    if (onBlur) onBlur();
                }}
                onPaste={handlePaste}
                onDrop={async (e) => {
                    const files = Array.from(e.dataTransfer?.files || []);
                    const mediaFile = files.find(f => f.type.startsWith('image/') || f.type.startsWith('video/'));
                    if (mediaFile) {
                        e.preventDefault();
                        const html = await persistAndBuildMediaHtml(mediaFile, mediaFile.type.startsWith('video/'));
                        document.execCommand('insertHTML', false, html);
                        handleInput();
                    }
                }}
                onDragOver={(e) => e.preventDefault()}
                onClick={handleClick}
                onDoubleClick={(e) => {
                    const target = e.target as HTMLElement;
                    const media = findMediaTarget(target);
                    if (media && media.tagName !== "VIDEO") {
                        e.preventDefault();
                        e.stopPropagation();
                        const src = media.getAttribute("data-local-uri") || (media as HTMLImageElement).currentSrc || (media as HTMLImageElement).src;
                        if (src && onImageClick) onImageClick(src);
                    }
                }}
                onTouchStart={(e) => {
                    const target = e.target as HTMLElement;
                    const media = findMediaTarget(target);
                    if (media) {
                        window.getSelection()?.removeAllRanges();
                        lastMediaSelectTimeRef.current = Date.now();
                        if (e.touches && e.touches.length > 0) {
                            setInitialMediaPointer({
                                clientX: e.touches[0].clientX,
                                clientY: e.touches[0].clientY,
                                time: Date.now(),
                            });
                        }
                        setSelectedMedia(media);
                    }
                }}
                onSelect={(e) => {
                    const target = e.target as HTMLElement;
                    if (findMediaTarget(target)) {
                        window.getSelection()?.removeAllRanges();
                    }
                }}
                onPointerDown={(e) => {
                    const target = e.target as HTMLElement;
                    const media = findMediaTarget(target);
                    if (media) {
                        e.preventDefault();
                        e.stopPropagation();
                        window.getSelection()?.removeAllRanges();
                        hideKeyboard();
                        lastMediaSelectTimeRef.current = Date.now();
                        setInitialMediaPointer({
                            clientX: e.clientX,
                            clientY: e.clientY,
                            time: Date.now(),
                        });
                        setSelectedMedia(media);
                    }
                }}
                onContextMenu={(e) => {
                    const target = e.target as HTMLElement;
                    const media = findMediaTarget(target);
                    if (media) {
                        e.preventDefault();
                        e.stopPropagation();
                        window.getSelection()?.removeAllRanges();
                        hideKeyboard();
                        lastMediaSelectTimeRef.current = Date.now();
                        setSelectedMedia(media);
                    }
                }}
                {...({ placeholder: "Escribe algo aquí..." } as any)}
                className="rich-text-editor w-full min-h-[30px] bg-transparent border-none outline-none text-[15.5px] sm:text-[16px] font-normal leading-[1.6] tracking-[0.01em] text-[#1F1F1F] dark:text-zinc-100 relative empty:before:content-[attr(placeholder)] empty:before:text-muted-foreground/30 dark:empty:before:text-white/40 before:absolute before:pointer-events-none"
            />
            {selectedMedia && typeof document !== 'undefined' && (
                <InlineMediaOverlay
                    mediaEl={selectedMedia}
                    onClose={() => setSelectedMedia(null)}
                    editorRef={editorRef as React.RefObject<HTMLDivElement>}
                    onImageClick={onImageClick}
                    onTriggerSave={handleInput}
                    initialPointer={initialMediaPointer}
                />
            )}
        </>
    );
}, (prev, next) => {
    return prev.content === next.content && prev.activeBlockId === next.activeBlockId && prev.onImageClick === next.onImageClick;
});



function getBlockIconAndLabel(type: BlockType, language: string) {
    const isEs = language === 'es';
    const isZh = language === 'zh';
    const isBlackTheme = typeof document !== 'undefined' && document.documentElement.classList.contains('theme-black');
    const iconClass = (colorClass: string) => `w-3.5 h-3.5 ${isBlackTheme ? 'text-zinc-900 dark:text-zinc-100' : colorClass}`;
    switch (type) {
        case 'text':
            return (
                <>
                    <Type className={iconClass("text-blue-400")} />
                    <span>{isEs ? "Texto" : isZh ? "文本" : "Text"}</span>
                </>
            );
        case 'task-list':
            return (
                <>
                    <CheckSquare className={iconClass("text-green-400")} />
                    <span>{isEs ? "Lista de tareas" : isZh ? "任务列表" : "Task List"}</span>
                </>
            );
        case 'table':
            return (
                <>
                    <TableIcon className={iconClass("text-purple-400")} />
                    <span>{isEs ? "Tabla" : isZh ? "表格" : "Table"}</span>
                </>
            );
        case 'image':
            return (
                <>
                    <ImageIcon className={iconClass("text-yellow-400")} />
                    <span>{isEs ? "Imagen" : isZh ? "图片" : "Image"}</span>
                </>
            );
        case 'drawing':
            return (
                <>
                    <PenTool className={iconClass("text-orange-400")} />
                    <span>{isEs ? "Dibujo" : isZh ? "绘图" : "Drawing"}</span>
                </>
            );
        case 'file':
            return (
                <>
                    <Paperclip className={iconClass("text-sky-400")} />
                    <span>{isEs ? "Archivo" : isZh ? "文件" : "File"}</span>
                </>
            );
        case 'video':
            return (
                <>
                    <Film className={iconClass("text-purple-400")} />
                    <span>{isEs ? "Video" : isZh ? "视频" : "Video"}</span>
                </>
            );
        case 'audio':
            return (
                <>
                    <Mic className={iconClass("text-rose-400")} />
                    <span>{isEs ? "Nota de voz" : isZh ? "语音笔记" : "Voice note"}</span>
                </>
            );
        default:
            return <span>{type}</span>;
    }
}
