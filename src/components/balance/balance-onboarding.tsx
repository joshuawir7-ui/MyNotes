import { motion, AnimatePresence } from "framer-motion"
import { useState, useRef, useLayoutEffect } from "react"
import { useStore } from "@/lib/store"
import { translations } from "@/lib/translations"
import { ChevronRight, ChevronLeft } from "lucide-react"
import { useDeferredBlur } from "@/hooks/use-deferred-blur"

interface BalanceOnboardingProps {
    onClose: () => void;
}

export function BalanceOnboarding({ onClose }: BalanceOnboardingProps) {
    const [step, setStep] = useState(1);
    const [direction, setDirection] = useState(1);
    const [isOpen, setIsOpen] = useState(true);
    const [archiveShakeKey, setArchiveShakeKey] = useState(0);
    const [measuredHeight, setMeasuredHeight] = useState<number | undefined>(undefined);
    const activeStepRef = useRef<HTMLDivElement>(null);
    const scrimBlur = useDeferredBlur(isOpen);
    const language = useStore(state => state.language) || 'en';
    
    // Safely get translations
    const baseTranslations = (translations as any)[language] || (translations as any)['en'];
    let t = baseTranslations?.pages?.balance?.onboarding;
    
    // Fallback if not found
    if (!t) {
        t = (translations as any)['en']?.pages?.balance?.onboarding;
    }

    useLayoutEffect(() => {
        const el = activeStepRef.current;
        if (!el) return;

        const updateHeight = () => {
            const maxH = typeof window !== 'undefined' ? window.innerHeight - 120 : 600;
            const h = Math.min(Math.ceil(el.getBoundingClientRect().height), maxH);
            if (h > 0) setMeasuredHeight(h);
        };

        updateHeight();
        if (typeof ResizeObserver !== 'undefined') {
            const ro = new ResizeObserver(updateHeight);
            ro.observe(el);
            return () => ro.disconnect();
        }
    }, [step, isOpen]);

    const handleClose = (completedFullGuide = false) => {
        setIsOpen(false);
        setTimeout(() => {
            onClose();
            const st = useStore.getState();
            if (completedFullGuide) {
                if (!st.salaryOnboardingShown && !st.salaryConfig?.enabled) {
                    window.dispatchEvent(new Event("mynotes:open-salary-modal"));
                }
            } else if (!st.salaryOnboardingShown) {
                // Si tocó "Vale", no mostrar Ingreso Salarial automáticamente
                useStore.setState({ salaryOnboardingShown: true });
            }
        }, 260); // match exit animation
    };

    const nextStep = () => {
        if (step < 5) {
            setDirection(1);
            setStep(step + 1);
        } else {
            handleClose(true);
        }
    };

    const prevStep = () => {
        if (step > 1) {
            setDirection(-1);
            setStep(step - 1);
        }
    };

    const renderCarouselContent = () => {
        switch (step) {
            case 2:
                return (
                    <div className="flex flex-col sm:flex-row w-full p-[24px] sm:p-[40px] items-center gap-[24px] sm:gap-[40px]">
                        <div className="w-full sm:w-[45%] flex items-center justify-center relative order-1">
                            {/* Visual representation of Balance circle */}
                            <div className="w-[200px] h-[200px] sm:w-[280px] sm:h-[280px] flex-shrink-0 rounded-full border-[8px] sm:border-[12px] border-zinc-100 dark:border-zinc-800 relative flex items-center justify-center shadow-lg bg-white dark:bg-[#1c1c1c]">
                                <svg className="absolute inset-0 w-full h-full -rotate-90" viewBox="0 0 100 100">
                                    <circle cx="50" cy="50" r="44" fill="none" stroke="currentColor" strokeWidth="12" className="text-black dark:text-white" strokeDasharray="276" strokeDashoffset="60" strokeLinecap="round" />
                                </svg>
                                <div className="flex flex-col items-center">
                                    <span className="text-[12px] sm:text-[14px] text-zinc-500 font-medium">Balance</span>
                                    <span className="text-[24px] sm:text-[32px] font-bold text-black dark:text-white">$1,250</span>
                                </div>
                                <div className="absolute top-2 -right-2 sm:top-4 sm:-right-4 bg-white dark:bg-zinc-800 shadow-md rounded-full px-3 py-1.5 sm:px-4 sm:py-2 text-[12px] sm:text-[14px] font-bold text-green-500 flex items-center gap-1 border border-zinc-100 dark:border-zinc-700">
                                    + $500
                                </div>
                                <div className="absolute bottom-2 -left-2 sm:bottom-4 sm:-left-4 bg-white dark:bg-zinc-800 shadow-md rounded-full px-3 py-1.5 sm:px-4 sm:py-2 text-[12px] sm:text-[14px] font-bold text-red-500 flex items-center gap-1 border border-zinc-100 dark:border-zinc-700">
                                    - $120
                                </div>
                            </div>
                        </div>
                        <div className="w-full sm:w-[55%] flex flex-col gap-[16px] sm:gap-[20px] order-2 pb-4 sm:pb-0">
                            <h3 className="text-[24px] sm:text-[32px] font-bold text-black dark:text-white leading-tight">{t.step2.title}</h3>
                            <p className="text-[14px] sm:text-[16px] text-zinc-600 dark:text-zinc-300 leading-relaxed" dangerouslySetInnerHTML={{ __html: t.step2.body }} />
                            <div className="flex flex-col gap-[12px] sm:gap-[16px] mt-2">
                                <p className="text-[13px] sm:text-[15px] text-zinc-800 dark:text-zinc-200" dangerouslySetInnerHTML={{ __html: t.step2.meta }} />
                                <p className="text-[13px] sm:text-[15px] text-zinc-800 dark:text-zinc-200" dangerouslySetInnerHTML={{ __html: t.step2.adds }} />
                                <p className="text-[13px] sm:text-[15px] text-zinc-800 dark:text-zinc-200" dangerouslySetInnerHTML={{ __html: t.step2.spend }} />
                            </div>
                        </div>
                    </div>
                );
            case 3:
                return (
                    <div className="flex flex-col sm:flex-row w-full p-[24px] sm:p-[40px] gap-[24px] sm:gap-[40px]">
                        <div className="w-full sm:w-[45%] min-h-[220px] sm:min-h-0 sm:h-full relative rounded-[20px] overflow-hidden bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800 shadow-inner flex items-center justify-center p-2 order-1 flex-shrink-0">
                            <img 
                                src="/assets/onboarding/gane-screen.png" 
                                alt="Gane UI" 
                                className="h-full w-full object-contain rounded-lg max-h-[220px] sm:max-h-none" 
                                onError={(e) => {
                                    (e.target as HTMLImageElement).src = '/images/gane-screen.png'
                                }}
                            />
                        </div>
                        <div className="w-full sm:w-[55%] flex flex-col justify-center gap-[12px] sm:gap-[16px] order-2 pb-4 sm:pb-0">
                            <h3 className="text-[28px] sm:text-[40px] font-dancing font-bold text-black dark:text-white leading-tight">
                                {t.step3.title}
                            </h3>
                            <p className="text-[13px] sm:text-[15px] text-zinc-600 dark:text-zinc-300 leading-relaxed font-sans" dangerouslySetInnerHTML={{ __html: t.step3.body }} />
                            
                            <div className="space-y-3 font-sans mt-2">
                                <div>
                                    <h4 className="font-bold text-[14px] sm:text-[15px] text-black dark:text-white mb-1">{t.step3.simpleTitle}</h4>
                                    <ul className="space-y-1">
                                        <li className="text-[12px] sm:text-[14px] text-zinc-700 dark:text-zinc-300" dangerouslySetInnerHTML={{ __html: t.step3.simpleStep1 }} />
                                        <li className="text-[12px] sm:text-[14px] text-zinc-700 dark:text-zinc-300" dangerouslySetInnerHTML={{ __html: t.step3.simpleStep2 }} />
                                    </ul>
                                </div>
                                <div>
                                    <h4 className="font-bold text-[14px] sm:text-[15px] text-black dark:text-white mb-1">{t.step3.descTitle}</h4>
                                    <ul className="space-y-1">
                                        <li className="text-[12px] sm:text-[14px] text-zinc-700 dark:text-zinc-300" dangerouslySetInnerHTML={{ __html: t.step3.descStep1 }} />
                                        <li className="text-[12px] sm:text-[14px] text-zinc-700 dark:text-zinc-300" dangerouslySetInnerHTML={{ __html: t.step3.descStep2 }} />
                                        <li className="text-[12px] sm:text-[14px] text-zinc-700 dark:text-zinc-300" dangerouslySetInnerHTML={{ __html: t.step3.descStep3 }} />
                                    </ul>
                                </div>
                            </div>
                        </div>
                    </div>
                );
            case 4:
                return (
                    <div className="flex flex-col sm:flex-row w-full p-[24px] sm:p-[40px] gap-[24px] sm:gap-[40px]">
                        <div className="w-full sm:w-[45%] min-h-[220px] sm:min-h-0 sm:h-full relative rounded-[20px] overflow-hidden bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800 shadow-inner flex items-center justify-center p-2 order-1 flex-shrink-0">
                            <img 
                                src="/assets/onboarding/gaste-screen.png" 
                                alt="Gaste UI" 
                                className="h-full w-full object-contain rounded-lg max-h-[220px] sm:max-h-none" 
                                onError={(e) => {
                                    (e.target as HTMLImageElement).src = '/images/gaste-screen.png'
                                }}
                            />
                        </div>
                        <div className="w-full sm:w-[55%] flex flex-col justify-center gap-[12px] sm:gap-[16px] order-2 pb-4 sm:pb-0">
                            <h3 className="text-[28px] sm:text-[40px] font-dancing font-bold text-black dark:text-white leading-tight">
                                {t.step4.title}
                            </h3>
                            <p className="text-[13px] sm:text-[15px] text-zinc-600 dark:text-zinc-300 leading-relaxed font-sans" dangerouslySetInnerHTML={{ __html: t.step4.body }} />
                            
                            <div className="space-y-3 font-sans mt-2">
                                <div>
                                    <h4 className="font-bold text-[14px] sm:text-[15px] text-black dark:text-white mb-1">{t.step4.simpleTitle}</h4>
                                    <ul className="space-y-1">
                                        <li className="text-[12px] sm:text-[14px] text-zinc-700 dark:text-zinc-300" dangerouslySetInnerHTML={{ __html: t.step4.simpleStep1 }} />
                                        <li className="text-[12px] sm:text-[14px] text-zinc-700 dark:text-zinc-300" dangerouslySetInnerHTML={{ __html: t.step4.simpleStep2 }} />
                                    </ul>
                                </div>
                                <div>
                                    <h4 className="font-bold text-[14px] sm:text-[15px] text-black dark:text-white mb-1">{t.step4.descTitle}</h4>
                                    <ul className="space-y-1">
                                        <li className="text-[12px] sm:text-[14px] text-zinc-700 dark:text-zinc-300" dangerouslySetInnerHTML={{ __html: t.step4.descStep1 }} />
                                        <li className="text-[12px] sm:text-[14px] text-zinc-700 dark:text-zinc-300" dangerouslySetInnerHTML={{ __html: t.step4.descStep2 }} />
                                        <li className="text-[12px] sm:text-[14px] text-zinc-700 dark:text-zinc-300" dangerouslySetInnerHTML={{ __html: t.step4.descStep3 }} />
                                    </ul>
                                </div>
                            </div>
                        </div>
                    </div>
                );
            case 5:
                return (
                    <div className="flex flex-col sm:flex-row w-full p-[24px] sm:p-[40px] gap-[24px] sm:gap-[40px] items-center">
                        <div className="w-full sm:w-[45%] flex-shrink-0 flex items-center justify-center order-1">
                            <motion.img
                                key={`archive-${archiveShakeKey}`}
                                src="/assets/onboarding/archive-box.png"
                                alt="Archive Box"
                                initial={{ scale: 0.9, rotate: 0, x: 0 }}
                                animate={{
                                    scale: [0.92, 1.06, 1.03, 1.01, 1],
                                    x: [0, -5, 5, -4, 4, -2, 2, 0],
                                    rotate: [0, -5, 5, -3.5, 3.5, -1.5, 1.5, 0],
                                }}
                                transition={{
                                    duration: 0.65,
                                    delay: archiveShakeKey === 0 ? 0.14 : 0,
                                    ease: "easeOut",
                                }}
                                onClick={() => setArchiveShakeKey((k) => k + 1)}
                                className="w-[60%] sm:w-[85%] max-w-[200px] sm:max-w-[260px] object-contain shadow-none filter-none cursor-pointer transform-gpu will-change-transform"
                                onError={(e) => {
                                    (e.target as HTMLImageElement).src = '/images/archive-box.png'
                                }}
                            />
                        </div>
                        <div className="w-full sm:w-[55%] flex flex-col justify-center sm:pr-6 order-2 text-center sm:text-left pb-4 sm:pb-0 items-center sm:items-start">
                            <h3 className="text-[32px] sm:text-[42px] font-dancing font-bold text-black dark:text-white leading-none mb-1">
                                {t.step5.title}
                            </h3>
                            <div className="h-[2px] bg-black dark:bg-white w-full max-w-[150px] sm:max-w-[340px] mt-2 mb-4 sm:mt-1.5 sm:mb-5" />
                            <p className="text-[14px] sm:text-[16px] text-zinc-700 dark:text-zinc-300 leading-relaxed font-sans" dangerouslySetInnerHTML={{ __html: t.step5.body }} />
                        </div>
                    </div>
                );
        }
    };

    return (
        <AnimatePresence>
            {isOpen && (
                <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.24 }}
                    className={`fixed top-0 left-0 w-full h-[100dvh] z-[100] flex items-center justify-center p-4 sm:p-6 bg-black/40 ${scrimBlur ? "backdrop-blur-sm" : ""}`}
                    onClick={step === 1 ? undefined : () => handleClose(false)}
                >
                    <motion.div
                        initial={{ scale: 0.95, opacity: 0, y: 20 }}
                        animate={{ scale: 1, opacity: 1, y: 0 }}
                        exit={{ scale: 0.95, opacity: 0, y: 16 }}
                        transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
                        className="w-full max-w-[750px] max-h-full relative flex flex-col items-center justify-center gap-4"
                        onClick={(e) => e.stopPropagation()}
                    >
                        {/* Main Card Box: animates height smoothly with spring physics on step size changes */}
                        <motion.div
                            animate={measuredHeight ? { height: measuredHeight } : undefined}
                            transition={{ type: "spring", stiffness: 280, damping: 30, mass: 0.85 }}
                            className="w-full bg-white dark:bg-[#121212] rounded-[24px] sm:rounded-[32px] shadow-[0_20px_60px_rgba(0,0,0,0.15)] border border-zinc-100 dark:border-zinc-800 overflow-hidden flex flex-col max-h-[calc(100dvh-120px)] will-change-[height]"
                        >
                            <div className="w-full flex-1 overflow-y-auto overflow-x-hidden scrollbar-hide no-scrollbar">
                                <div className="w-full relative">
                                    <AnimatePresence mode="popLayout" initial={false}>
                                        {step === 1 ? (
                                            <motion.div
                                                key="step-1"
                                                ref={activeStepRef}
                                                initial={{ opacity: 0, x: direction * 28 }}
                                                animate={{ opacity: 1, x: 0 }}
                                                exit={{ opacity: 0, x: direction * -28 }}
                                                transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                                                className="flex flex-col w-full px-[24px] py-[32px] sm:px-[48px] sm:py-[36px] items-center justify-center text-center transform-gpu will-change-[transform,opacity]"
                                            >
                                                {/* Dollar Bill Image */}
                                                <div className="relative mb-4 sm:mb-3 flex-shrink-0">
                                                    <img
                                                        src="/assets/onboarding/dollar-bill.png"
                                                        alt="Dollar Bill"
                                                        className="w-[160px] sm:w-[230px] max-w-full h-auto object-contain cursor-pointer hover:scale-105 transition-transform duration-300"
                                                        onError={(e) => {
                                                            (e.target as HTMLImageElement).src = '/images/dollar-bill.png'
                                                        }}
                                                    />
                                                </div>

                                                {/* Title */}
                                                <h2 className="text-[20px] sm:text-[28px] font-extrabold tracking-tight text-black dark:text-white uppercase mb-3 sm:mb-2 leading-tight">
                                                    {t.step1.title}
                                                </h2>

                                                {/* Body with Dancing Script Quote */}
                                                <div className="max-w-[660px] text-center mb-6 sm:mb-5">
                                                    <p className="font-dancing text-[18px] sm:text-[22px] font-semibold text-black dark:text-white mb-3 sm:mb-2 leading-snug">
                                                        {t.step1.quote || "“Quien carga su propio balde da valor a cada gota que es derramada”"}
                                                    </p>
                                                    <p
                                                        className="text-[13px] sm:text-[14px] text-zinc-700 dark:text-zinc-300 leading-relaxed font-sans"
                                                        dangerouslySetInnerHTML={{ __html: t.step1.bodyText || t.step1.body }}
                                                    />
                                                </div>

                                                {/* Action Buttons */}
                                                <div className="flex flex-col sm:flex-row items-center justify-center gap-3 flex-shrink-0 w-full sm:w-auto mt-auto sm:mt-0">
                                                    <button
                                                        onClick={nextStep}
                                                        className="w-full sm:w-auto px-7 py-3 sm:py-2.5 bg-black dark:bg-white text-white dark:text-black rounded-full font-bold text-[14px] sm:hover:scale-105 transition-transform shadow-md cursor-pointer"
                                                    >
                                                        {t.step1.ctaLearn}
                                                    </button>
                                                    <button
                                                        onClick={() => handleClose(false)}
                                                        className="w-full sm:w-auto px-7 py-3 sm:py-2.5 bg-zinc-200 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 rounded-full font-bold text-[14px] hover:bg-zinc-300 dark:hover:bg-zinc-700 transition-colors cursor-pointer"
                                                    >
                                                        {t.step1.ctaDismiss}
                                                    </button>
                                                </div>
                                            </motion.div>
                                        ) : (
                                            <motion.div
                                                key={`step-${step}`}
                                                ref={activeStepRef}
                                                initial={{ opacity: 0, x: direction * 28 }}
                                                animate={{ opacity: 1, x: 0 }}
                                                exit={{ opacity: 0, x: direction * -28 }}
                                                transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                                                className="w-full transform-gpu will-change-[transform,opacity]"
                                            >
                                                {renderCarouselContent()}
                                            </motion.div>
                                        )}
                                    </AnimatePresence>
                                </div>
                            </div>
                        </motion.div>

                        {/* Bottom Navigation Control Bar */}
                        <AnimatePresence>
                            {step > 1 && (
                                <motion.div
                                    initial={{ opacity: 0, y: 12, scale: 0.96 }}
                                    animate={{ opacity: 1, y: 0, scale: 1 }}
                                    exit={{ opacity: 0, y: 10, scale: 0.96 }}
                                    transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                                    className="flex-shrink-0 flex items-center justify-center gap-3 bg-white/95 dark:bg-[#1c1c1c]/95 backdrop-blur-md px-6 py-2.5 rounded-full border border-white/20 dark:border-zinc-700/50 shadow-2xl z-30"
                                >
                                    {step > 2 && (
                                        <button
                                            onClick={prevStep}
                                            className="w-[36px] h-[36px] rounded-full border border-zinc-200 dark:border-zinc-700 flex items-center justify-center text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                                        >
                                            <ChevronLeft size={18} />
                                        </button>
                                    )}

                                    {/* Progress dots */}
                                    <div className="flex gap-1.5 items-center px-2">
                                        {[2, 3, 4, 5].map((idx) => (
                                            <div
                                                key={idx}
                                                className={`h-[7px] rounded-full transition-all duration-300 ${step === idx ? 'w-[22px] bg-black dark:bg-white' : 'w-[7px] bg-zinc-300 dark:bg-zinc-700'}`}
                                            />
                                        ))}
                                    </div>

                                    {/* Action Button (Siguiente / Entendido) */}
                                    <button
                                        onClick={nextStep}
                                        className="px-6 h-[38px] rounded-full bg-black dark:bg-white text-white dark:text-black font-semibold text-[13px] flex items-center gap-1.5 hover:scale-105 transition-transform shadow-md cursor-pointer"
                                    >
                                        {step === 5 ? t.step5.ctaFinish : t.next}
                                        {step < 5 && <ChevronRight size={16} />}
                                    </button>
                                </motion.div>
                            )}
                        </AnimatePresence>
                    </motion.div>
                </motion.div>
            )}
        </AnimatePresence>
    )
}
