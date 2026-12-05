"use client"

import { useStore } from "@/lib/store"
import { useEffect, useLayoutEffect, useRef, useState, useMemo } from "react"
import { phrases } from "@/lib/phrases"
import { motion, AnimatePresence } from "framer-motion"

export function QuoteSection() {
    const language = useStore(state => state.language)
    const [mounted, setMounted] = useState(false)
    const [quoteIndex, setQuoteIndex] = useState(0)
    const [contentHeight, setContentHeight] = useState<number | undefined>(undefined)
    const activeQuoteRef = useRef<HTMLDivElement>(null)

    const currentPhrases = useMemo(() => (phrases as any)[language] || phrases.en, [language])

    // Mide la altura real de la frase activa para animar suavemente la expansión/contracción de la tarjeta
    useLayoutEffect(() => {
        const el = activeQuoteRef.current
        if (!el) return
        const update = () => {
            const h = Math.ceil(el.getBoundingClientRect().height)
            if (h > 0) setContentHeight(h)
        }
        update()
        if (typeof ResizeObserver !== 'undefined') {
            const ro = new ResizeObserver(update)
            ro.observe(el)
            return () => ro.disconnect()
        }
    }, [mounted, quoteIndex, language])

    useEffect(() => {
        setMounted(true)
        setQuoteIndex(Math.floor(Math.random() * currentPhrases.length))
    }, [currentPhrases])

    useEffect(() => {
        if (!mounted) return

        const quote = currentPhrases[quoteIndex]
        if (!quote) return

        const textLength = quote.text.length
        const paragraphCount = quote.text.split(/\r?\n/).filter((p: string) => p.trim() !== '').length

        // 9s for short phrases, 15s for medium or longer phrases (> 65 chars or multi-paragraph)
        const isMediumOrLong = textLength > 65 || paragraphCount > 1
        const duration = isMediumOrLong ? 15000 : 9000

        const timer = setTimeout(() => {
            setQuoteIndex((prev) => {
                if (currentPhrases.length <= 1) return 0
                let nextIndex = Math.floor(Math.random() * currentPhrases.length)
                // Ensure we don't show the exact same phrase consecutively if possible
                let attempts = 0
                while (nextIndex === prev && attempts < 10) {
                    nextIndex = Math.floor(Math.random() * currentPhrases.length)
                    attempts++
                }
                return nextIndex
            })
        }, duration)

        return () => clearTimeout(timer)
    }, [mounted, quoteIndex, currentPhrases])

    if (!mounted) return (
        <div className="w-full mb-8 h-28 animate-pulse bg-secondary/10 rounded-2xl border border-white/5" />
    )

    const quote = currentPhrases[quoteIndex]

    // Fallback if index gets out of bounds
    if (!quote) return null

    return (
        <div className="w-full relative">
            {/* Main Container Card */}
            <div className="max-w-3xl mx-auto glass-panel rounded-2xl p-4 sm:p-5 flex flex-col items-center justify-center text-center transition-colors duration-500 hover:border-white/20 min-h-[140px] sm:min-h-[120px] overflow-hidden">
                {/* Wrapper cuya altura se anima con resorte al cambiar de frase (empuja suavemente el contenido de abajo) */}
                <motion.div
                    initial={false}
                    animate={contentHeight ? { height: contentHeight } : undefined}
                    transition={{ type: "spring", stiffness: 190, damping: 26, mass: 0.9 }}
                    className="w-full overflow-hidden flex items-center justify-center"
                >
                    <AnimatePresence mode="wait" initial={false}>
                        <motion.div
                            key={`${language}-${quoteIndex}`}
                            ref={activeQuoteRef}
                            initial={{ opacity: 0, y: 12, filter: "blur(4px)" }}
                            animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                            exit={{ opacity: 0, y: -12, filter: "blur(4px)" }}
                            transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
                            className="flex flex-col items-center w-full transform-gpu"
                        >
                            <p className="text-xl sm:text-2xl font-semibold leading-relaxed text-foreground/90 tracking-wide font-dancing">
                                "{quote.text}"
                            </p>

                            {/* Author Section */}
                            <div className="mt-4 flex flex-col items-center gap-1 w-full">
                                <div className="h-px w-6 bg-primary/30 mb-1" />
                                <span className="text-[10px] sm:text-xs font-bold text-muted-foreground uppercase tracking-[0.25em]">
                                    {quote.author}
                                </span>
                            </div>
                        </motion.div>
                    </AnimatePresence>
                </motion.div>
            </div>
        </div>
    )
}

