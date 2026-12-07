"use client"

import { motion, AnimatePresence } from "framer-motion"
import { useState, useEffect, useRef } from "react"
import { Capacitor } from "@capacitor/core"
import { useStore, WidgetSync } from "@/lib/store"
import { pick } from "@/lib/i18n-inline"

export function WidgetsPromoModal() {
    const language = useStore(state => state.language) || 'es'
    const showToast = useStore(state => state.showToast)
    const [isOpen, setIsOpen] = useState(false)
    const [step, setStep] = useState<1 | 2>(1)
    const wrapperRef = useRef<HTMLDivElement>(null)
    const cardRef = useRef<HTMLDivElement>(null)

    useEffect(() => {
        const handleOpenEvent = () => {
            setStep(1)
            setIsOpen(true)
        }
        window.addEventListener('openWidgetsPromoModal', handleOpenEvent)
        return () => window.removeEventListener('openWidgetsPromoModal', handleOpenEvent)
    }, [])

    useEffect(() => {
        if (!isOpen) return

        const updateCardScale = () => {
            if (wrapperRef.current && cardRef.current) {
                const extraTop = step === 2 ? 56 : 0
                const maxW = Math.max(240, window.innerWidth - 32)
                const maxH = Math.max(200, window.innerHeight - 40)
                const scaleByW = Math.min(1, maxW / 876)
                const scaleByH = Math.min(1, maxH / (494 + extraTop))
                const scale = Math.min(scaleByW, scaleByH)

                wrapperRef.current.style.width = `${876 * scale}px`
                wrapperRef.current.style.height = `${494 * scale}px`
                wrapperRef.current.style.marginTop = `${extraTop * scale}px`
                cardRef.current.style.transform = `scale(${scale})`
            }
        }

        updateCardScale()
        window.addEventListener('resize', updateCardScale)
        window.addEventListener('orientationchange', updateCardScale)
        return () => {
            window.removeEventListener('resize', updateCardScale)
            window.removeEventListener('orientationchange', updateCardScale)
        }
    }, [isOpen, step])

    const handleClose = () => {
        setIsOpen(false)
    }

    const handleBackdropOrStep1Click = () => {
        if (step === 1) {
            setStep(2)
        } else {
            handleClose()
        }
    }

    const handleAddWidget = async (e: React.MouseEvent) => {
        e.stopPropagation()
        if (Capacitor.isNativePlatform()) {
            try {
                const res = await WidgetSync.requestPinNotesWidget()
                if (res?.supported && res?.requested) {
                    handleClose()
                    return
                }
            } catch (err) {
                console.error("requestPinNotesWidget failed:", err)
            }
            showToast(
                pick(language, {
                    es: "Mantén presionada tu pantalla de inicio → Widgets → MyNotes → Widget de Nota Fijada.",
                    en: "Long-press your home screen → Widgets → MyNotes → Pinned Note Widget.",
                    zh: "长按主屏幕 → 小组件 → MyNotes → 置顶笔记小组件。"
                }),
                "info"
            )
            handleClose()
        } else {
            showToast(
                pick(language, {
                    es: "Disponible en Android: mantén presionada tu pantalla de inicio y añade el Widget de Nota Fijada.",
                    en: "Available on Android: long-press your home screen to add the Pinned Note Widget.",
                    zh: "仅在 Android 上可用：长按主屏幕添加置顶笔记小组件。"
                }),
                "info"
            )
            handleClose()
        }
    }

    return (
        <AnimatePresence>
            {isOpen && (
                <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 2.5, ease: [0.16, 1, 0.3, 1] }}
                    className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-black/40 backdrop-blur-md will-change-[opacity] transform-gpu"
                    onClick={handleBackdropOrStep1Click}
                >
                    <motion.div
                        ref={wrapperRef}
                        initial={{ scale: 0.96, opacity: 0, y: 12, filter: "blur(8px)" }}
                        animate={{ scale: 1, opacity: 1, y: 0, filter: "blur(0px)" }}
                        exit={{ scale: 0.96, opacity: 0, y: 12, filter: "blur(8px)" }}
                        transition={{ duration: 2.5, ease: [0.16, 1, 0.3, 1] }}
                        className="relative overflow-visible flex-shrink-0 will-change-[transform,opacity,filter] transform-gpu transition-[margin-top] duration-300 ease-out"
                        style={{ width: '876px', height: '494px' }}
                        onClick={(e) => {
                            e.stopPropagation()
                            if (step === 1) {
                                setStep(2)
                            }
                        }}
                    >
                        <div
                            ref={cardRef}
                            className="bg-white dark:bg-[#121212] rounded-[36px] px-[44px] py-[36px] flex flex-row w-[876px] h-[494px] absolute top-0 left-0 shadow-[0_20px_60px_rgba(0,0,0,0.16)] items-stretch border border-zinc-200/80 dark:border-zinc-800 origin-top-left overflow-visible cursor-pointer"
                        >
                            <AnimatePresence mode="wait">
                                {step === 1 ? (
                                    <motion.div
                                        key="widgets-step-1"
                                        initial={{ opacity: 0 }}
                                        animate={{ opacity: 1 }}
                                        exit={{ opacity: 0 }}
                                        transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
                                        className="flex flex-row w-full h-full items-stretch gap-[36px]"
                                    >
                                        {/* Left Column */}
                                        <div className="w-[46%] flex-shrink-0 flex flex-col justify-between h-full">
                                            <div>
                                                <h2
                                                    className="text-[72px] text-black dark:text-white leading-[0.95] font-normal pl-2 mb-3"
                                                    style={{ fontFamily: "'Dancing Script', cursive" }}
                                                >
                                                    Widgets
                                                </h2>
                                                <div className="w-full border-t border-dashed border-zinc-400 dark:border-zinc-600 mb-3" />
                                                <p className="text-[16.5px] text-zinc-800 dark:text-zinc-200 leading-[1.42] tracking-tight">
                                                    <span className="font-bold text-black dark:text-white">
                                                        {pick(language, {
                                                            es: "Sabías que... ",
                                                            en: "Did you know... ",
                                                            zh: "你知道吗…… "
                                                        })}
                                                    </span>
                                                    {pick(language, {
                                                        es: "Puedes ver y interactuar con tus notas desde tu pantalla de Inicio, puedes abrir enlaces de YouTube, ver imágenes de tus notas y ver información que tienes guardada en ellas.",
                                                        en: "You can view and interact with your notes right from your Home screen, open YouTube links, view your note images, and check your saved info.",
                                                        zh: "你可以直接在主屏幕上查看和交互笔记，打开 YouTube 链接、浏览图片并随时查看保存的信息。"
                                                    })}
                                                </p>
                                            </div>

                                            {/* 3 Phones + soft bottom shadow */}
                                            <div className="relative flex items-end justify-center h-[176px] pt-2 select-none">
                                                {/* Soft elliptical shadow underneath the 3 devices */}
                                                <div className="absolute bottom-[2px] left-1/2 -translate-x-1/2 w-[230px] h-[14px] bg-black/20 dark:bg-black/60 blur-[8px] rounded-full pointer-events-none" />
                                                <div className="relative flex items-end justify-center">
                                                    <img
                                                        src="/images/widgets-promo/phone-left.png"
                                                        alt="Widgets preview left"
                                                        className="w-[74px] h-auto object-contain -mr-[18px] mb-[6px] relative z-10 drop-shadow-md"
                                                    />
                                                    <img
                                                        src="/images/widgets-promo/phone-center.png"
                                                        alt="Widgets preview center"
                                                        className="w-[92px] h-auto object-contain relative z-20 drop-shadow-xl"
                                                    />
                                                    <img
                                                        src="/images/widgets-promo/phone-right.png"
                                                        alt="Widgets preview right"
                                                        className="w-[74px] h-auto object-contain -ml-[18px] mb-[6px] relative z-10 drop-shadow-md"
                                                    />
                                                </div>
                                            </div>
                                        </div>

                                        {/* Right Column: Pillars of Creation */}
                                        <div className="flex-1 h-full flex items-center justify-center">
                                            <div className="w-full h-full rounded-[56px] overflow-hidden shadow-md dark:border dark:border-white/10">
                                                <img
                                                    src="/images/widgets-promo/pillars-creation.png"
                                                    alt="Pillars of Creation"
                                                    className="w-full h-full object-cover"
                                                />
                                            </div>
                                        </div>
                                    </motion.div>
                                ) : (
                                    <motion.div
                                        key="widgets-step-2"
                                        initial={{ opacity: 0 }}
                                        animate={{ opacity: 1 }}
                                        exit={{ opacity: 0 }}
                                        transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
                                        className="flex flex-row w-full h-full items-stretch gap-[24px] overflow-visible"
                                    >
                                        {/* Left Column */}
                                        <div className="w-[38%] flex-shrink-0 flex flex-col justify-between h-full py-1">
                                            <div>
                                                <h2
                                                    className="text-[44px] text-black dark:text-white leading-none font-normal mb-2"
                                                    style={{ fontFamily: "'Dancing Script', cursive" }}
                                                >
                                                    Widgets
                                                </h2>
                                                <div className="h-[1.5px] bg-black/85 dark:bg-white/60 w-full mb-4" />

                                                <p className="text-[15.5px] text-zinc-800 dark:text-zinc-200 leading-[1.42] mb-7">
                                                    {pick(language, {
                                                        es: "Todos sabemos lo bueno que es guardar información mandándonos esa información a nosotros mismo por WhatsApp, pero.. se pierde,",
                                                        en: "We all know how handy it is to save info by messaging ourselves on WhatsApp, but.. it gets lost,",
                                                        zh: "我们都知道把信息发给自己很方便，但往往很容易弄丢，"
                                                    })}
                                                </p>

                                                <p className="text-[15.5px] text-zinc-800 dark:text-zinc-200 leading-[1.42]">
                                                    {pick(language, {
                                                        es: "Porque no tener un Widget en la Pantalla de inicio en donde puedes guardar toda esa información y de forma ordenada, fácil de acceder y sin servidores externos",
                                                        en: "Why not have a Home screen Widget where you can keep all that info neatly organized, easy to access, and without external servers",
                                                        zh: "为什么不在主屏幕上放一个小组件呢？把信息整齐保存，随时访问，无需外部服务器"
                                                    })}
                                                </p>
                                            </div>

                                            <div className="pt-2 flex justify-center">
                                                <button
                                                    type="button"
                                                    onClick={handleAddWidget}
                                                    className="px-7 py-4 rounded-[14px] bg-black dark:bg-white text-white dark:text-black text-[18px] font-bold tracking-tight shadow-lg hover:scale-[1.03] active:scale-[0.97] transition-transform cursor-pointer"
                                                >
                                                    {pick(language, {
                                                        es: "Agregar Un Widget",
                                                        en: "Add a Widget",
                                                        zh: "添加小组件"
                                                    })}
                                                </button>
                                            </div>
                                        </div>

                                        {/* Right Column: 2 Monet phones rising smoothly upward, right one protruding above modal */}
                                        <div className="flex-1 flex items-end justify-end gap-[18px] relative overflow-visible pb-0">
                                            <motion.img
                                                src="/images/widgets-promo/monet-home.png"
                                                alt="Widget de Claude Monet en inicio"
                                                initial={{ opacity: 0, y: 42 }}
                                                animate={{ opacity: 1, y: 0 }}
                                                transition={{ duration: 1.1, delay: 0.12, ease: [0.16, 1, 0.3, 1] }}
                                                className="h-[430px] w-auto object-contain drop-shadow-[0_14px_28px_rgba(0,0,0,0.22)] select-none"
                                            />
                                            <motion.img
                                                src="/images/widgets-promo/monet-note.png"
                                                alt="Nota de Claude Monet abierta"
                                                initial={{ opacity: 0, y: 54 }}
                                                animate={{ opacity: 1, y: 0 }}
                                                transition={{ duration: 1.25, delay: 0.22, ease: [0.16, 1, 0.3, 1] }}
                                                className="h-[512px] w-auto object-contain -mt-[78px] drop-shadow-[0_18px_34px_rgba(0,0,0,0.26)] select-none"
                                            />
                                        </div>
                                    </motion.div>
                                )}
                            </AnimatePresence>
                        </div>
                    </motion.div>
                </motion.div>
            )}
        </AnimatePresence>
    )
}
