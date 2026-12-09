"use client"

import { useEffect, useState } from "react"

export function TypewriterText({
    text,
    active,
    speedMs = 28,
}: {
    text: string
    active: boolean
    speedMs?: number
}) {
    const [visibleCount, setVisibleCount] = useState(active ? 0 : text.length)

    useEffect(() => {
        if (!active) {
            setVisibleCount(text.length)
            return
        }
        setVisibleCount(0)
        if (!text) return

        let idx = 0
        const timer = setInterval(() => {
            idx += 1
            setVisibleCount(idx)
            if (idx >= text.length) {
                clearInterval(timer)
            }
        }, speedMs)

        return () => clearInterval(timer)
    }, [text, active, speedMs])

    if (!active) return <>{text}</>

    return (
        <span>
            {text.slice(0, visibleCount)}
            {visibleCount < text.length && (
                <span className="inline-block w-[2px] h-[1em] align-middle bg-current ml-0.5 animate-pulse" />
            )}
        </span>
    )
}
