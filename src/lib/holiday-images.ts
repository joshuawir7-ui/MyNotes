export const HOLIDAY_IMAGE_POOLS: Record<string, string[]> = {
    holiday_new_year: [
        "/images/holidays/new-year-1.webp",
        "/images/holidays/new-year-2.webp",
    ],
    user_birthday: [
        "/images/holidays/birthday-1.webp",
        "/images/holidays/birthday-2.webp",
        "/images/holidays/birthday-3.webp",
    ],
    holiday_halloween: [
        "/images/holidays/halloween-1.webp",
        "/images/holidays/halloween-2.webp",
        "/images/holidays/halloween-3.webp",
        "/images/holidays/halloween-4.webp",
        "/images/holidays/halloween-5.webp",
        "/images/holidays/halloween-6.webp",
    ],
    holiday_christmas: [
        "/images/holidays/christmas-1.webp",
        "/images/holidays/christmas-2.webp",
        "/images/holidays/christmas-3.webp",
        "/images/holidays/christmas-4.webp",
    ],
    holiday_valentines: [
        "/images/holidays/valentines-1.webp",
        "/images/holidays/valentines-2.webp",
        "/images/holidays/valentines-3.webp",
        "/images/holidays/valentines-4.webp",
    ],
}

const SEED_STORAGE_KEY = "mynotes:holiday-image-seed"

function getDeviceSeed(): number {
    if (typeof window === "undefined") return 0
    try {
        const existing = localStorage.getItem(SEED_STORAGE_KEY)
        if (existing !== null) {
            const parsed = parseInt(existing, 10)
            if (!isNaN(parsed)) return parsed
        }
        const generated = Math.floor(Math.random() * 1000)
        localStorage.setItem(SEED_STORAGE_KEY, String(generated))
        return generated
    } catch {
        return 0
    }
}

/**
 * Returns a deterministic image for a given holiday/birthday event and year.
 * Because the index advances +1 each year modulo pool.length (>= 2),
 * the same image is guaranteed never to repeat two consecutive years.
 */
export function getYearlyHolidayImage(eventId: string, year: number): string | undefined {
    const pool = HOLIDAY_IMAGE_POOLS[eventId]
    if (!pool || pool.length === 0) return undefined
    const seed = getDeviceSeed()
    const idx = Math.abs(year + seed) % pool.length
    return pool[idx]
}

export const PRESET_IMAGE_POOLS: Record<'birthday' | 'medical' | 'academic' | 'payment' | 'meeting', string[]> = {
    birthday: [
        "/images/presets/birthday-cake.webp",
        "/images/presets/birthday-hat.webp",
        "/images/holidays/birthday-1.webp",
        "/images/holidays/birthday-2.webp",
        "/images/holidays/birthday-3.webp",
    ],
    medical: [
        "/images/presets/medic-doctor.webp",
        "/images/presets/medic-pills.webp",
        "/images/presets/medic-hospital.webp",
    ],
    academic: [
        "/images/presets/study-book-open.webp",
        "/images/presets/study-books-stack.webp",
    ],
    payment: [
        "/images/presets/payment-1.webp",
    ],
    meeting: [
        "/images/presets/meeting-1.webp",
        "/images/presets/meeting-2.webp",
        "/images/presets/meeting-3.webp",
        "/images/presets/meeting-4.webp",
        "/images/presets/meeting-5.webp",
    ],
}

const presetShuffleBags: Record<string, string[]> = {}

export function pickRandomPresetImage(preset: 'birthday' | 'medical' | 'academic' | 'payment' | 'meeting', excludeUrl?: string | null): string {
    const pool = PRESET_IMAGE_POOLS[preset]
    if (!pool || pool.length === 0) return ""
    if (pool.length === 1) return pool[0]

    let bag = presetShuffleBags[preset]
    if (!bag || bag.length === 0) {
        // Fisher-Yates shuffle of full pool so every image is shown before any repeats
        bag = [...pool]
        for (let i = bag.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1))
            const tmp = bag[i]
            bag[i] = bag[j]
            bag[j] = tmp
        }
        // Avoid immediate back-to-back repeat across bag refills
        if (excludeUrl && bag[bag.length - 1] === excludeUrl && bag.length > 1) {
            const tmp = bag[bag.length - 1]
            bag[bag.length - 1] = bag[0]
            bag[0] = tmp
        }
        presetShuffleBags[preset] = bag
    }

    if (excludeUrl && bag[bag.length - 1] === excludeUrl && bag.length > 1) {
        const swapIdx = bag.length - 2
        const tmp = bag[bag.length - 1]
        bag[bag.length - 1] = bag[swapIdx]
        bag[swapIdx] = tmp
    }

    return bag.pop() || pool[0]
}
