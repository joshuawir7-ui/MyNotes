import type { AIChoreoMeta } from "./ai-assistant"

export interface ChoreoSnapshot {
    tasks: Map<string, DOMRect>
    events: Map<string, DOMRect>
    notes: Map<string, DOMRect>
    goals: Map<string, DOMRect>
}

const EASE_VIDEO_1 = "cubic-bezier(0.22, 1, 0.36, 1)"

function collectRects(selector: string, attr: string): Map<string, DOMRect> {
    const map = new Map<string, DOMRect>()
    if (typeof document === "undefined") return map
    document.querySelectorAll<HTMLElement>(selector).forEach((el) => {
        const id = el.getAttribute(attr)
        if (!id) return
        const rect = el.getBoundingClientRect()
        if (rect.width > 0 && rect.height > 0) {
            map.set(id, rect)
        }
    })
    return map
}

export function captureChoreoSnapshot(): ChoreoSnapshot {
    return {
        tasks: collectRects("[data-task-id]", "data-task-id"),
        events: collectRects("[data-event-id]", "data-event-id"),
        notes: collectRects("[data-note-id]", "data-note-id"),
        goals: collectRects("[data-goal-id]", "data-goal-id"),
    }
}

function animateFlipElement(
    el: HTMLElement,
    oldRect: DOMRect,
    isPrimary: boolean,
    index: number,
    sequentialStepMs: number = 420
) {
    const newRect = el.getBoundingClientRect()
    if (newRect.width === 0 || newRect.height === 0) return

    const dx = oldRect.left - newRect.left
    const dy = oldRect.top - newRect.top
    if (Math.abs(dx) < 2 && Math.abs(dy) < 2) {
        if (isPrimary) {
            animatePulseHighlight(el, index)
        }
        return
    }

    const sx = Math.min(1.08, Math.max(0.88, oldRect.width / newRect.width))
    const prevZ = el.style.zIndex
    const prevPos = el.style.position
    const prevWillChange = el.style.willChange

    if (isPrimary) {
        el.style.position = prevPos || "relative"
        el.style.zIndex = "60"
    }
    el.style.willChange = "transform, opacity"

    const duration = isPrimary ? 700 : 520
    const delay = isPrimary ? Math.min(index, 12) * sequentialStepMs : 0

    if (isPrimary) {
        setTimeout(() => {
            const curRect = el.getBoundingClientRect()
            if (curRect.top < 72 || curRect.bottom > window.innerHeight - 72) {
                el.scrollIntoView({ behavior: "smooth", block: "center" })
            }
        }, delay + 80)
    }

    const anim = el.animate(
        isPrimary
            ? [
                  {
                      transform: `translate3d(${dx}px, ${dy}px, 0) scale(${sx})`,
                      boxShadow: "0 14px 32px rgba(79, 70, 229, 0.28)",
                      opacity: 0.94,
                  },
                  {
                      transform: `translate3d(${dx * 0.08}px, ${dy * 0.08}px, 0) scale(1.04)`,
                      boxShadow: "0 18px 38px rgba(79, 70, 229, 0.22)",
                      opacity: 1,
                      offset: 0.68,
                  },
                  {
                      transform: "translate3d(0, 0, 0) scale(1)",
                      boxShadow: "0 0 0 rgba(79, 70, 229, 0)",
                      opacity: 1,
                  },
              ]
            : [
                  { transform: `translate3d(${dx}px, ${dy}px, 0)` },
                  { transform: "translate3d(0, 0, 0)" },
              ],
        {
            duration,
            delay,
            easing: EASE_VIDEO_1,
            fill: "both",
        }
    )

    anim.onfinish = () => {
        anim.cancel()
        el.style.zIndex = prevZ
        el.style.position = prevPos
        el.style.willChange = prevWillChange
    }
}

function animateEntrance(el: HTMLElement, index: number) {
    const prevWillChange = el.style.willChange
    el.style.willChange = "transform, opacity"
    const anim = el.animate(
        [
            {
                transform: "translate3d(0, 28px, 0) scale(0.86)",
                opacity: 0,
                boxShadow: "0 0 0 rgba(79, 70, 229, 0)",
            },
            {
                transform: "translate3d(0, -3px, 0) scale(1.025)",
                opacity: 1,
                boxShadow: "0 14px 32px rgba(79, 70, 229, 0.25)",
                offset: 0.68,
            },
            {
                transform: "translate3d(0, 0, 0) scale(1)",
                opacity: 1,
                boxShadow: "0 0 0 rgba(79, 70, 229, 0)",
            },
        ],
        {
            duration: 640,
            delay: Math.min(index, 6) * 65,
            easing: EASE_VIDEO_1,
            fill: "backwards",
        }
    )
    anim.onfinish = () => {
        el.style.willChange = prevWillChange
    }
}

function animatePulseHighlight(el: HTMLElement, index: number) {
    el.animate(
        [
            { transform: "scale(1)", boxShadow: "0 0 0 0 rgba(79, 70, 229, 0)" },
            {
                transform: "scale(1.03)",
                boxShadow: "0 12px 28px rgba(79, 70, 229, 0.28)",
                offset: 0.45,
            },
            { transform: "scale(1)", boxShadow: "0 0 0 0 rgba(79, 70, 229, 0)" },
        ],
        {
            duration: 620,
            delay: Math.min(index, 6) * 55,
            easing: EASE_VIDEO_1,
        }
    )
}

export function playChoreographyFLIP(
    before: ChoreoSnapshot,
    meta: AIChoreoMeta
) {
    if (typeof window === "undefined" || typeof document === "undefined") return

    requestAnimationFrame(() => {
        requestAnimationFrame(() => {
            const movedTaskSet = new Set(meta.movedTaskIds || [])
            const typewriteTaskSet = new Set(meta.typewriteTaskIds || [])
            const affectedEventSet = new Set(meta.affectedEventIds || [])
            const createdNoteSet = new Set(meta.createdNoteIds || [])
            const affectedGoalSet = new Set(meta.affectedGoalIds || [])

            let primaryTargetToScroll: HTMLElement | null = null

            // 1. Habits / Tasks (Sequential FLIP one-by-one + camera scroll following)
            const taskEls = Array.from(document.querySelectorAll<HTMLElement>("[data-task-id]"))
            let movedIdx = 0
            let createdIdx = 0
            for (const el of taskEls) {
                const id = el.getAttribute("data-task-id")
                if (!id) continue
                const oldRect = before.tasks.get(id)
                const isAffected = movedTaskSet.has(id) || typewriteTaskSet.has(id)
                if (oldRect) {
                    animateFlipElement(el, oldRect, isAffected, isAffected ? movedIdx++ : 0, 420)
                    if (isAffected && !primaryTargetToScroll) primaryTargetToScroll = el
                } else if (isAffected || movedTaskSet.has("__pending_task__")) {
                    animateEntrance(el, createdIdx++)
                    if (!primaryTargetToScroll) primaryTargetToScroll = el
                }
            }

            // 2. Calendar Events (FLIP moved across dates + entrance for newly created)
            const eventEls = Array.from(document.querySelectorAll<HTMLElement>("[data-event-id]"))
            let evtMovedIdx = 0
            let evtCreatedIdx = 0
            for (const el of eventEls) {
                const id = el.getAttribute("data-event-id")
                if (!id) continue
                const oldRect = before.events.get(id)
                const isAffected = affectedEventSet.has(id)
                if (oldRect) {
                    animateFlipElement(el, oldRect, isAffected, isAffected ? evtMovedIdx++ : 0)
                    if (isAffected && !primaryTargetToScroll) primaryTargetToScroll = el
                } else if (isAffected || affectedEventSet.has("__pending_event__")) {
                    animateEntrance(el, evtCreatedIdx++)
                    if (!primaryTargetToScroll) primaryTargetToScroll = el
                }
            }

            // 3. Notes (Entrance + sibling FLIP)
            const noteEls = Array.from(document.querySelectorAll<HTMLElement>("[data-note-id]"))
            let noteIdx = 0
            for (const el of noteEls) {
                const id = el.getAttribute("data-note-id")
                if (!id) continue
                const oldRect = before.notes.get(id)
                const isCreated = createdNoteSet.has(id)
                if (isCreated && !oldRect) {
                    animateEntrance(el, noteIdx++)
                    if (!primaryTargetToScroll) primaryTargetToScroll = el
                } else if (oldRect) {
                    animateFlipElement(el, oldRect, isCreated, isCreated ? noteIdx++ : 0)
                    if (isCreated && !primaryTargetToScroll) primaryTargetToScroll = el
                }
            }

            // 4. Goals (Entrance + sibling FLIP)
            const goalEls = Array.from(document.querySelectorAll<HTMLElement>("[data-goal-id]"))
            let goalIdx = 0
            for (const el of goalEls) {
                const id = el.getAttribute("data-goal-id")
                if (!id) continue
                const oldRect = before.goals.get(id)
                const isAffected = affectedGoalSet.has(id) || affectedGoalSet.has("__pending_goal__")
                if (!oldRect && isAffected) {
                    animateEntrance(el, goalIdx++)
                    if (!primaryTargetToScroll) primaryTargetToScroll = el
                } else if (oldRect) {
                    animateFlipElement(el, oldRect, isAffected, isAffected ? goalIdx++ : 0)
                    if (isAffected && !primaryTargetToScroll) primaryTargetToScroll = el
                }
            }

            if (primaryTargetToScroll) {
                const rect = primaryTargetToScroll.getBoundingClientRect()
                const outOfView = rect.top < 60 || rect.bottom > window.innerHeight - 60
                if (outOfView) {
                    setTimeout(() => {
                        primaryTargetToScroll?.scrollIntoView({ behavior: "smooth", block: "center" })
                    }, 120)
                }
            }
        })
    })
}
