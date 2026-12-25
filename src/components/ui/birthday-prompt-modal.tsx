"use client"

import React, { useEffect, useState } from "react"
import { createPortal } from "react-dom"
import { useRouter } from "next/navigation"
import { motion, AnimatePresence } from "framer-motion"
import { useStore, markCloudSyncDirty } from "@/lib/store"
import { getYearlyHolidayImage } from "@/lib/holiday-images"

const FIRST_OPEN_KEY = "mynotes:first-open-ts"
const DONE_KEY = "mynotes:birthday-prompt-done"
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000

const BIRTHDAY_MONTHS = [
    { value: 1, label: "Enero", maxDays: 31 },
    { value: 2, label: "Febrero", maxDays: 29 },
    { value: 3, label: "Marzo", maxDays: 31 },
    { value: 4, label: "Abril", maxDays: 30 },
    { value: 5, label: "Mayo", maxDays: 31 },
    { value: 6, label: "Junio", maxDays: 30 },
    { value: 7, label: "Julio", maxDays: 31 },
    { value: 8, label: "Agosto", maxDays: 31 },
    { value: 9, label: "Septiembre", maxDays: 30 },
    { value: 10, label: "Octubre", maxDays: 31 },
    { value: 11, label: "Noviembre", maxDays: 30 },
    { value: 12, label: "Diciembre", maxDays: 31 },
]

export const BIRTHDAY_MESSAGES: string[] = [
    "Hoy el mundo celebra que existes. Gracias por permitirnos acompañarte en tus metas, tus notas y tus días. Que este nuevo año de vida esté lleno de calma, salud y razones reales para sonreír. Eres muy importante para nosotros.",
    "¡Feliz cumpleaños! Cada paso pequeño que das cada día construye la persona extraordinaria que eres. Hoy no te preocupes por la lista de pendientes: celebra tu vida, tu esfuerzo y todo lo bonito que aún te espera.",
    "En este día tan especial queremos recordarte algo que a veces se olvida: tu presencia hace una diferencia real. Que recibas todo el cariño, el respeto y la luz que tú también mereces cada día del año.",
    "¡Un año más de aprendizajes, valentía y momentos inolvidables! Nos alegra muchísimo tenerte aquí. Deseamos que hoy te sientas abrazado, reconocido y profundamente orgulloso de hasta dónde has llegado.",
    "Hoy es tu día. Respira hondo, mira atrás con cariño por todo lo que superaste y sonríe por todo lo grande que viene. Que la vida te regale tiempo con quienes amas, proyectos que te ilusionen y paz en el corazón.",
    "¡Feliz vuelta al sol! Nunca subestimes el valor de tu constancia ni el brillo de tus sueños. Celebramos contigo tu historia, tu autenticidad y la persona increíble que eres. ¡Que disfrutes muchísimo tu cumpleaños!",
    "Hoy queremos decirte gracias por ser parte de MyNotes. Detrás de cada nota y cada hábito hay una persona que merece lo mejor de la vida. Que hoy te sobren los abrazos sinceros, las risas y las buenas noticias.",
    "¡Feliz cumpleaños! Que este nuevo capítulo traiga personas que te sumen, oportunidades que te emocionen y momentos tranquilos que te recuerden lo afortunado que es el mundo por contar contigo.",
    "Tal vez no siempre te lo dicen, así que te lo recordamos hoy: importas, vales muchísimo y lo estás haciendo mejor de lo que crees. Que este cumpleaños sea el inicio de tu año más bonito y pleno.",
    "¡Muchas felicidades en tu día! Que nunca te falte un motivo para agradecer, una meta que te inspire ni alguien que te recuerde lo especial y querido que eres. Hoy se celebra tu vida. <3",
    "Si últimamente los días han pesado un poco, hoy queremos recordarte que no tienes que poder con todo a la vez. Tu vida tiene un valor inmenso y el simple hecho de estar aquí ya es motivo de celebración. Te deseamos un año lleno de alivio y abrazos verdaderos.",
    "A veces uno avanza en silencio sin notar lo mucho que ha crecido. Hoy queremos reconocer tu esfuerzo, tu corazón y cada batalla que has superado. Mereces cosas bonitas, calma en la mente y mucha alegría en tu cumpleaños.",
    "Que este cumpleaños te encuentre con la certeza de que eres importante, valioso y querido. Que nunca dudes del bien que aportas a este mundo ni de todo lo hermoso que todavía está por llegar a tu vida.",
    "Hoy celebramos tu historia, tus ganas de salir adelante y tu forma única de ser. Ojalá este nuevo año te regale mañanas tranquilas, sueños cumplidos y la compañía de personas que te cuiden tanto como tú cuidas a los demás.",
    "Feliz cumpleaños. Aunque algún día te sientas cansado o invisible, recuerda que aquí siempre tendrás un espacio para tus ideas, tus metas y tus sueños. Tu vida importa muchísimo y hoy te celebramos con todo el cariño. <3",
]

export function BirthdayPromptModal() {
    const router = useRouter()
    const [mounted, setMounted] = useState(false)
    const [open, setOpen] = useState(false)
    const [day, setDay] = useState("")
    const [month, setMonth] = useState("")
    const [error, setError] = useState("")

    useEffect(() => {
        setMounted(true)
        if (typeof window === "undefined") return

        const openHandler = () => {
            setError("")
            setOpen(true)
        }
        window.addEventListener("mynotes:open-birthday-modal", openHandler)

        try {
            const done = localStorage.getItem(DONE_KEY) === "1"
            const hasBirthday = (useStore.getState().appointments || []).some((a) => a.id === "user_birthday")
            if (!done && !hasBirthday) {
                let firstOpen = parseInt(localStorage.getItem(FIRST_OPEN_KEY) || "0", 10)
                if (!firstOpen || isNaN(firstOpen)) {
                    firstOpen = Date.now()
                    localStorage.setItem(FIRST_OPEN_KEY, String(firstOpen))
                } else if (Date.now() - firstOpen >= THIRTY_DAYS_MS) {
                    const t = setTimeout(() => setOpen(true), 1200)
                    return () => {
                        clearTimeout(t)
                        window.removeEventListener("mynotes:open-birthday-modal", openHandler)
                    }
                }
            }
        } catch { }

        return () => {
            window.removeEventListener("mynotes:open-birthday-modal", openHandler)
        }
    }, [])

    const handleSkip = () => {
        try { localStorage.setItem(DONE_KEY, "1") } catch { }
        setOpen(false)
    }

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault()
        const mNum = parseInt(month, 10)
        const dNum = parseInt(day, 10)
        if (!mNum || mNum < 1 || mNum > 12) {
            setError("Por favor selecciona tu mes de nacimiento.")
            return
        }
        const maxDays = BIRTHDAY_MONTHS.find((m) => m.value === mNum)?.maxDays || 31
        if (!dNum || dNum < 1 || dNum > maxDays) {
            setError(`Por favor ingresa un día válido (1–${maxDays}).`)
            return
        }

        const year = new Date().getFullYear()
        const mm = String(mNum).padStart(2, "0")
        const dd = String(dNum).padStart(2, "0")
        const dateStr = `${year}-${mm}-${dd}`
        const message = BIRTHDAY_MESSAGES[Math.floor(Math.random() * BIRTHDAY_MESSAGES.length)]

        useStore.setState((s) => {
            const others = (s.appointments || []).filter((a) => a.id !== "user_birthday")
            return {
                appointments: [
                    ...others,
                    {
                        id: "user_birthday",
                        title: "Mi Cumpleaños",
                        date: dateStr,
                        time: "09:00",
                        notes: message,
                        description: message,
                        status: "pending" as const,
                        color: "#ec4899",
                        image: getYearlyHolidayImage("user_birthday", year) || "/images/birthday-cake.webp",
                        widgetColor: "pink" as const,
                        recurrence: "yearly" as const,
                        isSystemHoliday: true,
                        lastUpdated: Date.now(),
                    },
                ],
            }
        })
        markCloudSyncDirty()
        try { localStorage.setItem(DONE_KEY, "1") } catch { }
        setOpen(false)

        // Smoothly navigate to Calendar & focus the birthday month/day
        const detail = {
            affectedEventIds: ["user_birthday"],
            eventFocusDate: dateStr,
        }
        ;(window as any).__mynotesPendingChoreo = { ts: Date.now(), meta: detail }
        router.push("/calendar")
        setTimeout(() => {
            window.dispatchEvent(new CustomEvent("mynotes:ai-choreography", { detail }))
        }, 280)
        setTimeout(() => {
            const thanks = Math.random() < 0.5
                ? "¡Muchas gracias, te queremos! <3"
                : "¡Muchas gracias, te apreciamos mucho! <3"
            useStore.getState().showToast(thanks, "success")
        }, 900)
    }

    if (!mounted) return null

    return createPortal(
        <AnimatePresence>
            {open && (
                <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.22 }}
                    className="fixed inset-0 z-[999999] flex items-center justify-center p-4 bg-black/50 backdrop-blur-[2px]"
                >
                    <motion.form
                        onSubmit={handleSubmit}
                        initial={{ opacity: 0, scale: 0.94, y: 14 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.95, y: 10 }}
                        transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                        style={{ maxWidth: "480px", borderRadius: "36px" }}
                        className="w-full max-h-[90vh] overflow-y-auto bg-white dark:bg-zinc-900 border border-black/5 dark:border-white/10 shadow-[0_24px_64px_rgba(0,0,0,0.28)] px-8 sm:px-10 py-8 sm:py-9 text-center relative mx-auto"
                    >
                        {/* Crisp single-tier cake icon with 3 striped candles & dripping frosting */}
                        <div className="flex justify-center mb-2 text-zinc-900 dark:text-zinc-100">
                            <svg
                                viewBox="0 0 64 64"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2.3"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                className="w-16 h-16 sm:w-20 sm:h-20"
                            >
                                {/* Flames */}
                                <path d="M22 10.5c-1.8 2.2-1.8 4.1 0 5.1 1.8-1 1.8-2.9 0-5.1z" />
                                <path d="M32 10.5c-1.8 2.2-1.8 4.1 0 5.1 1.8-1 1.8-2.9 0-5.1z" />
                                <path d="M42 10.5c-1.8 2.2-1.8 4.1 0 5.1 1.8-1 1.8-2.9 0-5.1z" />
                                {/* Candles */}
                                <rect x="20.2" y="16" width="3.6" height="9" rx="1" />
                                <rect x="30.2" y="16" width="3.6" height="9" rx="1" />
                                <rect x="40.2" y="16" width="3.6" height="9" rx="1" />
                                <path d="M20.4 20.5l3.2-1.8M30.4 20.5l3.2-1.8M40.4 20.5l3.2-1.8" strokeWidth="1.6" />
                                {/* Cake body */}
                                <path d="M12 49V30a5 5 0 0 1 5-5h30a5 5 0 0 1 5 5v19" />
                                {/* Dripping frosting */}
                                <path d="M12 34.5c2 2.5 4.2 2.5 5.4 0 1.2-2.6 3.8-2.6 5 0 1.1 2.4 3.5 2.4 4.6 0 1.2-2.6 2.8-2.2 3.2 1.2.4 3.5 3.2 3.5 3.6 0 .4-3.4 2-3.8 3.2-1.2 1.1 2.4 3.5 2.4 4.6 0 1.2-2.6 3.8-2.6 5 0 1.2 2.5 3.4 2.5 5.4 0" />
                                {/* Rounded base plate */}
                                <rect x="8" y="49" width="48" height="5" rx="2.5" />
                            </svg>
                        </div>

                        <h2 className="font-dancing text-[42px] sm:text-[50px] leading-tight text-zinc-900 dark:text-white mb-1.5">
                            Cumpleaños feliz
                        </h2>
                        <p className="text-[14.5px] sm:text-[15.5px] font-medium text-zinc-700 dark:text-zinc-300 mb-6">
                            ¿Queremos saber cuándo es tu cumpleaños?
                        </p>

                        {/* Day / Month rounded input container */}
                        <div className="flex items-center gap-2 rounded-2xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50/70 dark:bg-zinc-800/60 px-4 py-2 mb-2 max-w-sm mx-auto">
                            <input
                                type="number"
                                min={1}
                                max={31}
                                inputMode="numeric"
                                placeholder="Día"
                                value={day}
                                onChange={(e) => {
                                    setDay(e.target.value)
                                    setError("")
                                }}
                                className="w-[82px] h-11 bg-transparent text-center text-base font-semibold text-zinc-900 dark:text-white placeholder:text-zinc-400 outline-none"
                            />
                            <div className="w-px h-6 bg-zinc-200 dark:bg-zinc-700" />
                            <select
                                value={month}
                                onChange={(e) => {
                                    setMonth(e.target.value)
                                    setError("")
                                }}
                                className="flex-1 h-11 bg-transparent text-center text-base font-semibold text-zinc-900 dark:text-white outline-none cursor-pointer"
                            >
                                <option value="" className="text-zinc-500">Mes</option>
                                {BIRTHDAY_MONTHS.map((m) => (
                                    <option key={m.value} value={m.value} className="text-zinc-900 bg-white">
                                        {m.label}
                                    </option>
                                ))}
                            </select>
                        </div>

                        {error && (
                            <p className="text-[11px] font-semibold text-red-500 mb-2">{error}</p>
                        )}

                        <div className="text-left mt-5 pt-4 border-t border-zinc-200 dark:border-zinc-700/80 mb-6">
                            <p className="text-[13px] sm:text-[14px] font-bold text-zinc-900 dark:text-white mb-1">
                                ¿Por qué necesitamos esa información?
                            </p>
                            <p className="text-[13px] sm:text-[14px] leading-relaxed text-zinc-600 dark:text-zinc-300">
                                Queremos felicitarte en tu cumpleaños, eres alguien importante para nosotros &lt;3
                            </p>
                        </div>

                        <div className="grid grid-cols-2 gap-3.5 max-w-sm mx-auto">
                            <button
                                type="button"
                                onClick={handleSkip}
                                className="h-12 rounded-2xl bg-zinc-200/80 hover:bg-zinc-300/80 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-900 dark:text-zinc-100 text-sm font-bold transition-colors cursor-pointer"
                            >
                                Pasar
                            </button>
                            <button
                                type="submit"
                                className="h-12 rounded-2xl bg-zinc-950 hover:bg-zinc-800 dark:bg-white dark:hover:bg-zinc-200 text-white dark:text-zinc-950 text-sm font-bold transition-colors cursor-pointer"
                            >
                                Ingresar
                            </button>
                        </div>
                    </motion.form>
                </motion.div>
            )}
        </AnimatePresence>,
        document.body
    )
}
