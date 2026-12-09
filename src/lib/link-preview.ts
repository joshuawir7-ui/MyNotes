import { Capacitor } from '@capacitor/core';

export interface LinkPreviewData {
    url: string;
    title: string;
    description: string;
    domain: string;
    image: string;
    isYouTube?: boolean;
}

const memoryCache = new Map<string, LinkPreviewData>();
const inFlightRequests = new Map<string, Promise<LinkPreviewData | null>>();

export function extractYouTubeId(rawUrl: string): string | null {
    try {
        const u = new URL(rawUrl);
        const host = u.hostname.replace(/^www\./, '').toLowerCase();
        if (host === 'youtu.be') {
            const id = u.pathname.split('/').filter(Boolean)[0];
            return id || null;
        }
        if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
            const v = u.searchParams.get('v');
            if (v) return v;
            const parts = u.pathname.split('/').filter(Boolean);
            if (parts.length >= 2 && ['shorts', 'embed', 'live', 'v'].includes(parts[0])) {
                return parts[1];
            }
        }
    } catch {}
    return null;
}

function getDomain(rawUrl: string): string {
    try {
        return new URL(rawUrl).hostname.replace(/^www\./, '');
    } catch {
        return rawUrl;
    }
}

function escapeAttr(val: string): string {
    return (val || '')
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

function escapeHtml(val: string): string {
    return (val || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

async function readIdbCache(url: string): Promise<LinkPreviewData | null> {
    try {
        const { get } = await import('idb-keyval');
        const cached = await get<LinkPreviewData>(`link_preview:${url}`);
        return cached || null;
    } catch {
        return null;
    }
}

async function writeIdbCache(url: string, data: LinkPreviewData): Promise<void> {
    try {
        const { set } = await import('idb-keyval');
        await set(`link_preview:${url}`, data);
    } catch {}
}

async function fetchYouTubeMetadata(url: string, videoId: string): Promise<LinkPreviewData> {
    const fallbackThumb = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
    const base: LinkPreviewData = {
        url,
        title: 'YouTube',
        description: '',
        domain: 'youtube.com',
        image: fallbackThumb,
        isYouTube: true,
    };

    const tryEndpoint = async (endpoint: string) => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 5000);
        try {
            const res = await fetch(endpoint, { signal: controller.signal });
            if (!res.ok) return null;
            return await res.json();
        } finally {
            clearTimeout(timer);
        }
    };

    try {
        const oembed = await tryEndpoint(`https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`)
            || await tryEndpoint(`https://noembed.com/embed?url=${encodeURIComponent(url)}`);
        if (oembed) {
            if (oembed.title) base.title = String(oembed.title).trim();
            if (oembed.author_name) base.description = String(oembed.author_name).trim();
            if (oembed.thumbnail_url) base.image = String(oembed.thumbnail_url);
        }
    } catch {}

    return base;
}

async function fetchGeneralMetadata(url: string): Promise<LinkPreviewData | null> {
    const domain = getDomain(url);

    // 1. Native Android plugin (no CORS restrictions)
    if (Capacitor.isNativePlatform()) {
        try {
            const { WidgetSync } = await import('@/lib/store');
            const fn = (WidgetSync as any)?.fetchLinkMetadata;
            if (typeof fn === 'function') {
                const res = await fn({ url });
                if (res && (res.title || res.image)) {
                    return {
                        url,
                        title: (res.title || domain).trim(),
                        description: (res.description || '').trim(),
                        domain: (res.domain || domain).trim(),
                        image: (res.image || '').trim(),
                        isYouTube: false,
                    };
                }
            }
        } catch {}
    }

    // 2. Web / fallback via Microlink public API
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    try {
        const res = await fetch(`https://api.microlink.io?url=${encodeURIComponent(url)}`, {
            signal: controller.signal,
        });
        if (!res.ok) return null;
        const json = await res.json();
        const d = json?.data;
        if (!d || (!d.title && !d.image?.url)) return null;
        return {
            url,
            title: String(d.title || domain).trim(),
            description: String(d.description || '').trim(),
            domain: String(d.publisher || domain).trim(),
            image: String(d.image?.url || d.logo?.url || '').trim(),
            isYouTube: false,
        };
    } catch {
        return null;
    } finally {
        clearTimeout(timer);
    }
}

export async function fetchLinkPreview(rawUrl: string): Promise<LinkPreviewData | null> {
    const url = (rawUrl || '').trim();
    if (!url || !/^https?:\/\//i.test(url)) return null;

    if (memoryCache.has(url)) {
        return memoryCache.get(url)!;
    }
    if (inFlightRequests.has(url)) {
        return inFlightRequests.get(url)!;
    }

    const promise = (async () => {
        const cached = await readIdbCache(url);
        if (cached) {
            memoryCache.set(url, cached);
            return cached;
        }

        const ytId = extractYouTubeId(url);
        const result = ytId
            ? await fetchYouTubeMetadata(url, ytId)
            : await fetchGeneralMetadata(url);

        if (result) {
            memoryCache.set(url, result);
            await writeIdbCache(url, result);
        }
        return result;
    })().finally(() => {
        inFlightRequests.delete(url);
    });

    inFlightRequests.set(url, promise);
    return promise;
}

/**
 * Builds a single-root <div> card with NO nested <div> tags so Android's
 * NotesWidgetFactory regex matches the entire card atomically.
 */
export function buildLinkPreviewHtml(data: LinkPreviewData): string {
    const isYt = Boolean(data.isYouTube || extractYouTubeId(data.url));
    const safeUrl = escapeAttr(data.url);
    const safeTitle = escapeAttr(data.title);
    const safeDesc = escapeAttr(data.description);
    const safeDomain = escapeAttr(data.domain || getDomain(data.url));
    const safeImg = escapeAttr(data.image);

    const thumbHtml = data.image
        ? `<span class="note-link-preview-thumb-wrap"><img src="${safeImg}" alt="" class="note-link-preview-thumb" contenteditable="false" draggable="false" />${isYt ? '<span class="note-link-preview-play">▶</span>' : ''}</span>`
        : '';

    const descHtml = data.description
        ? `<span class="note-link-preview-desc">${escapeHtml(data.description)}</span>`
        : '';

    return `<div data-link-preview="1" data-url="${safeUrl}" data-title="${safeTitle}" data-domain="${safeDomain}" data-image="${safeImg}" data-description="${safeDesc}" class="note-link-preview-card" contenteditable="false" draggable="false">${thumbHtml}<span class="note-link-preview-body"><span class="note-link-preview-title">${escapeHtml(data.title || safeDomain)}</span>${descHtml}<span class="note-link-preview-domain">${isYt ? '▶ ' : '🔗 '}${escapeHtml(data.domain || safeDomain)}</span></span><button type="button" data-link-preview-remove="1" class="note-link-preview-remove" title="Quitar vista previa" aria-label="Quitar vista previa">×</button></div>`;
}
