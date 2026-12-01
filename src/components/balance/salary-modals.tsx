"use client"

import { useState, useEffect } from "react"
import { createPortal } from "react-dom"
import { motion, AnimatePresence } from "framer-motion"
import { RotateCw, ArrowRight } from "lucide-react"
import { useStore, computeNetBalance } from "@/lib/store"
import { pick } from "@/lib/i18n-inline"

/**
 * Campo monetario con divisor vertical y reflejo suave inferior (solo gradiente CSS, coste GPU cero).
 */
function ReflectedMoneyInput({
    value,
    onChange,
    currency,
    placeholder = "0.00",
}: {
    value: string
    onChange: (val: string) => void
    currency: string
    placeholder?: string
}) {
    return (
        <div className="relative flex flex-col items-center w-56 sm:w-64">
            <div className="w-full h-11 rounded-xl bg-zinc-300/85 dark:bg-zinc-800/95 border border-black/10 dark:border-white/15 flex items-center overflow-hidden shadow-sm">
                <input
                    type="number"
                    min="0"
                    step="0.01"
                    inputMode="decimal"
                    value={value}
                    onChange={(e) => onChange(e.target.value)}
                    placeholder={placeholder}
                    className="flex-1 min-w-0 h-full bg-transparent px-4 text-center font-bold text-base text-zinc-900 dark:text-white placeholder:text-zinc-500/70 focus:outline-none"
                />
                <div className="h-6 w-px bg-zinc-500/60 dark:bg-white/25 shrink-0" />
                <span className="w-16 text-center font-extrabold text-lg text-zinc-900 dark:text-white select-none shrink-0">
                    {currency}
                </span>
            </div>
            {/* Reflejo fino debajo del campo (gradiente ligero sin backdrop-filter ni blur pesado) */}
            <div
                aria-hidden="true"
                className="w-[96%] h-3 mt-0.5 rounded-b-xl pointer-events-none bg-gradient-to-b from-zinc-400/35 via-zinc-400/10 to-transparent dark:from-white/15 dark:via-white/5 dark:to-transparent"
            />
        </div>
    )
}

export function SalaryIncomeModal({
    isOpen,
    onClose,
}: {
    isOpen: boolean
    onClose: () => void
}) {
    const language = useStore((s) => s.language)
    const currency = useStore((s) => s.currency) || (language === "zh" ? "¥" : "$")
    const salaryConfig = useStore((s) => s.salaryConfig)
    const setSalaryConfig = useStore((s) => s.setSalaryConfig)
    const markSalaryOnboardingShown = useStore((s) => s.markSalaryOnboardingShown)
    const showToast = useStore((s) => s.showToast)

    const [amountStr, setAmountStr] = useState("")
    const [frequency, setFrequency] = useState<"biweekly" | "monthly">("biweekly")

    useEffect(() => {
        if (isOpen) {
            setAmountStr(salaryConfig?.amount ? String(salaryConfig.amount) : "")
            setFrequency(salaryConfig?.frequency || "biweekly")
        }
    }, [isOpen, salaryConfig])

    if (typeof document === "undefined") return null

    const handleCloseAndSave = () => {
        const parsed = parseFloat(amountStr)
        markSalaryOnboardingShown()
        if (!isNaN(parsed) && parsed > 0) {
            setSalaryConfig({
                enabled: true,
                amount: parsed,
                frequency,
            })
            onClose()
            // Notificación flotante dentro de la app SOLO si introdujo un monto y cerró
            setTimeout(() => {
                showToast(
                    pick(language, {
                        es: "Salario guardado. ¿Quieres revisar tu balance de ganancias y pérdidas?",
                        en: "Salary saved. Want to review your gains & losses in Balance?",
                        zh: "薪资已保存。要查看您的收支余额吗？",
                    }),
                    "info"
                )
            }, 250)
            return
        }
        onClose()
    }

    const handleDisableSalary = () => {
        markSalaryOnboardingShown()
        setSalaryConfig({ enabled: false, amount: 0 })
        onClose()
    }

    return createPortal(
        <AnimatePresence>
            {isOpen && (
                <div className="fixed inset-0 z-[100000] flex items-center justify-center p-4">
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        onClick={handleCloseAndSave}
                        className="fixed inset-0 bg-black/50 backdrop-blur-sm"
                    />
                    <motion.div
                        initial={{ scale: 0.94, opacity: 0, y: 12 }}
                        animate={{ scale: 1, opacity: 1, y: 0 }}
                        exit={{ scale: 0.94, opacity: 0, y: 12 }}
                        transition={{ type: "spring", stiffness: 320, damping: 26 }}
                        onClick={(e) => e.stopPropagation()}
                        className="relative z-10 w-full max-w-xl bg-white dark:bg-zinc-950 border border-black/15 dark:border-white/15 rounded-[2rem] p-6 sm:p-8 shadow-2xl text-zinc-900 dark:text-zinc-100"
                    >
                        <h2
                            className="text-2xl sm:text-3xl italic font-normal tracking-tight text-zinc-900 dark:text-white"
                            style={{ fontFamily: "var(--font-dancing-script), Georgia, serif" }}
                        >
                            {pick(language, {
                                es: "Ingreso Salarial (Salario)",
                                en: "Salary Income (Salary)",
                                zh: "薪资收入（工资）",
                            })}
                        </h2>
                        <div className="w-full h-px bg-zinc-800/80 dark:bg-white/25 mt-2 mb-4" />

                        <p className="text-xs sm:text-sm text-zinc-700 dark:text-zinc-300 leading-relaxed mb-5">
                            {frequency === "biweekly"
                                ? pick(language, {
                                      es: "Si te gustaría que cada quincena el monto de tu salario aparezca en Balance, puedes ingresarlo aquí; de esa forma cada quincena Balance reflejará esa cantidad.",
                                      en: "If you want your salary amount to appear automatically in Balance every two weeks, enter it here.",
                                      zh: "如果您希望每半个月自动将工资计入余额，可在此输入金额。",
                                  })
                                : pick(language, {
                                      es: "Si te gustaría que cada mes el monto de tu salario aparezca en Balance, puedes ingresarlo aquí; de esa forma cada mes Balance reflejará esa cantidad.",
                                      en: "If you want your salary amount to appear automatically in Balance every month, enter it here.",
                                      zh: "如果您希望每月自动将工资计入余额，可在此输入金额。",
                                  })}
                        </p>

                        {/* Selector Quincenal / Mensual */}
                        <div className="flex justify-center gap-2 mb-4">
                            {(["biweekly", "monthly"] as const).map((freq) => {
                                const active = frequency === freq
                                return (
                                    <button
                                        key={freq}
                                        type="button"
                                        onClick={() => setFrequency(freq)}
                                        className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                                            active
                                                ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-900 shadow-sm"
                                                : "bg-black/5 dark:bg-white/10 text-zinc-600 dark:text-zinc-300 hover:bg-black/10"
                                        }`}
                                    >
                                        {freq === "biweekly"
                                            ? pick(language, { es: "Quincenal", en: "Biweekly", zh: "每半月" })
                                            : pick(language, { es: "Mensual", en: "Monthly", zh: "每月" })}
                                    </button>
                                )
                            })}
                        </div>

                        {/* Campo centrado con divisor y reflejo */}
                        <div className="flex justify-center my-4">
                            <ReflectedMoneyInput
                                value={amountStr}
                                onChange={setAmountStr}
                                currency={currency}
                            />
                        </div>

                        <div className="flex flex-col sm:flex-row items-start sm:items-end justify-between gap-4 mt-5">
                            <div className="border-l-2 border-zinc-400 dark:border-zinc-600 pl-3 text-[11px] leading-snug text-zinc-600 dark:text-zinc-400 max-w-sm">
                                <p className="font-bold uppercase tracking-wider text-zinc-700 dark:text-zinc-300 mb-0.5">
                                    {pick(language, { es: "IMPORTANTE", en: "IMPORTANT", zh: "重要提示" })}
                                </p>
                                <p>
                                    {pick(language, {
                                        es: "Ten en cuenta que si no entras durante un tiempo todo este monto se va a ir acumulando; si no entras en la aplicación durante un mes, la app va a dejar de acumular el monto de tu salario.",
                                        en: "Keep in mind that if you don't open the app for a while this amount accumulates; if you don't open the app for a month, it will stop accumulating your salary.",
                                        zh: "请注意，如果您一段时间未打开应用，金额会持续累计；若超过一个月未进入应用，将停止自动累计工资。",
                                    })}
                                </p>
                            </div>

                            <div className="flex items-center gap-2 self-end shrink-0">
                                {salaryConfig?.enabled && (
                                    <button
                                        type="button"
                                        onClick={handleDisableSalary}
                                        className="px-4 py-3 rounded-xl text-xs font-bold text-rose-500 hover:bg-rose-500/10 transition-all cursor-pointer"
                                    >
                                        {pick(language, { es: "Desactivar", en: "Disable", zh: "停用" })}
                                    </button>
                                )}
                                <button
                                    type="button"
                                    onClick={handleCloseAndSave}
                                    className="px-8 py-3 rounded-xl bg-zinc-900 hover:bg-zinc-800 dark:bg-white dark:hover:bg-zinc-200 text-white dark:text-zinc-900 font-black text-sm tracking-wide shadow-md active:scale-95 transition-all cursor-pointer"
                                >
                                    {pick(language, { es: "CERRAR", en: "CLOSE", zh: "关闭" })}
                                </button>
                            </div>
                        </div>
                    </motion.div>
                </div>
            )}
        </AnimatePresence>,
        document.body
    )
}

export function BossReturnedModal({
    isOpen,
    onClose,
}: {
    isOpen: boolean
    onClose: () => void
}) {
    const language = useStore((s) => s.language)
    const currency = useStore((s) => s.currency) || (language === "zh" ? "¥" : "$")
    const transactions = useStore((s) => s.transactions)
    const reconcileBalanceToAmount = useStore((s) => s.reconcileBalanceToAmount)
    const dismissBossReturned = useStore((s) => s.dismissBossReturned)
    const showToast = useStore((s) => s.showToast)

    const currentBalance = computeNetBalance(transactions || [])
    const [newAmountStr, setNewAmountStr] = useState("")

    useEffect(() => {
        if (isOpen) setNewAmountStr("")
    }, [isOpen])

    if (typeof document === "undefined") return null

    const handleResetToInput = () => {
        const parsed = parseFloat(newAmountStr)
        const target = !isNaN(parsed) && parsed >= 0 ? parsed : 0
        reconcileBalanceToAmount(target)
        onClose()
        if (!isNaN(parsed) && newAmountStr.trim() !== "") {
            setTimeout(() => {
                showToast(
                    pick(language, {
                        es: "Balance actualizado. ¿Quieres revisar cuánto has ganado y perdido?",
                        en: "Balance updated. Want to review your earnings and expenses?",
                        zh: "余额已更新。要查看您的收入和支出明细吗？",
                    }),
                    "info"
                )
            }, 250)
        }
    }

    const handleSkipOrContinue = () => {
        const parsed = parseFloat(newAmountStr)
        if (!isNaN(parsed) && newAmountStr.trim() !== "") {
            handleResetToInput()
            return
        }
        dismissBossReturned()
        onClose()
    }

    return createPortal(
        <AnimatePresence>
            {isOpen && (
                <div className="fixed inset-0 z-[100000] flex items-center justify-center p-4">
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        onClick={handleSkipOrContinue}
                        className="fixed inset-0 bg-black/50 backdrop-blur-sm"
                    />
                    <motion.div
                        initial={{ scale: 0.94, opacity: 0, y: 12 }}
                        animate={{ scale: 1, opacity: 1, y: 0 }}
                        exit={{ scale: 0.94, opacity: 0, y: 12 }}
                        transition={{ type: "spring", stiffness: 320, damping: 26 }}
                        onClick={(e) => e.stopPropagation()}
                        className="relative z-10 w-full max-w-xl bg-white dark:bg-zinc-950 border border-black/15 dark:border-white/15 rounded-[2rem] p-6 sm:p-8 shadow-2xl text-center text-zinc-900 dark:text-zinc-100"
                    >
                        <h2
                            className="text-3xl italic font-normal text-zinc-900 dark:text-white mb-3"
                            style={{ fontFamily: "var(--font-dancing-script), Georgia, serif" }}
                        >
                            {pick(language, {
                                es: "El Jefe ha vuelto",
                                en: "The Boss is Back",
                                zh: "老板回来了",
                            })}
                        </h2>

                        <p className="text-xs sm:text-sm text-zinc-700 dark:text-zinc-300 leading-relaxed max-w-md mx-auto mb-6">
                            <span className="font-bold text-zinc-900 dark:text-white">
                                {pick(language, {
                                    es: "Nos alegra que hayas vuelto",
                                    en: "We're glad you're back",
                                    zh: "很高兴您回来",
                                })}
                            </span>
                            {pick(language, {
                                es: ", quizás debamos rehacer tu balance para reflejar de forma precisa cuánto dinero en realidad tienes y evitar confusiones en el futuro. ",
                                en: ", we may need to rebuild your balance to accurately reflect how much money you actually have and avoid future confusion. ",
                                zh: "，我们可能需要重新核对您的余额，以准确反映实际资金，避免日后混淆。",
                            })}
                            <span className="font-bold text-zinc-900 dark:text-white">
                                {pick(language, {
                                    es: "«toca el botón de reinicio para rehacer balance»",
                                    en: "“tap the reset button to rebuild balance”",
                                    zh: "“点击重置按钮以重建余额”",
                                })}
                            </span>
                        </p>

                        <div className="flex flex-col sm:flex-row items-center justify-center gap-4 my-4">
                            <span className="text-sm font-bold text-zinc-900 dark:text-white shrink-0">
                                {pick(language, {
                                    es: `Anterior: ${currentBalance}${currency}`,
                                    en: `Previous: ${currentBalance}${currency}`,
                                    zh: `之前：${currentBalance}${currency}`,
                                })}
                            </span>

                            <ReflectedMoneyInput
                                value={newAmountStr}
                                onChange={setNewAmountStr}
                                currency={currency}
                            />

                            <button
                                type="button"
                                onClick={handleResetToInput}
                                title={pick(language, {
                                    es: "Rehacer balance con este monto",
                                    en: "Rebuild balance with this amount",
                                    zh: "以此金额重建余额",
                                })}
                                className="p-2.5 rounded-full hover:bg-black/5 dark:hover:bg-white/10 text-zinc-900 dark:text-white active:scale-90 transition-all cursor-pointer"
                            >
                                <RotateCw className="w-6 h-6" />
                            </button>
                        </div>

                        <div className="flex justify-center mt-5 mb-4">
                            <button
                                type="button"
                                onClick={handleSkipOrContinue}
                                className="px-10 py-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 dark:bg-white dark:hover:bg-zinc-200 text-white dark:text-zinc-900 shadow-md active:scale-95 transition-all flex items-center justify-center cursor-pointer"
                                title={pick(language, { es: "Continuar", en: "Continue", zh: "继续" })}
                            >
                                <ArrowRight className="w-6 h-6 stroke-[2.5]" />
                            </button>
                        </div>

                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                            {pick(language, {
                                es: "Esta medida es recomendable para que tu balance sea exacto y esté lo más organizado posible con tu dinero.",
                                en: "This is recommended so your balance stays accurate and your finances stay as organized as possible.",
                                zh: "建议执行此操作，以确保您的余额准确且资金管理井井有条。",
                            })}
                        </p>
                    </motion.div>
                </div>
            )}
        </AnimatePresence>,
        document.body
    )
}
