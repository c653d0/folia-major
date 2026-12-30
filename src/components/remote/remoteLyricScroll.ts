import type { Line, SubtitleContentMode } from '../../types';
import type { RemoteLyricLayout } from '../../types/remoteControl';
import { isInterludeLine } from '../../utils/lyrics/parserCore';

// src/components/remote/remoteLyricScroll.ts
// Pure layout and cycling rules for the remote window's multi-line scrolling lyric view,
// sub-lyric quick toggle (off -> translation -> romanization), and font size stepping.

export type RemoteSubLyricCycleMode = 'none' | 'translation' | 'romanization';

const SUB_LYRIC_CYCLE: readonly RemoteSubLyricCycleMode[] = ['none', 'translation', 'romanization'];

export const REMOTE_LYRIC_FONT_SIZE_DEFAULT = 20;
export const REMOTE_LYRIC_FONT_SIZE_MIN = 12;
export const REMOTE_LYRIC_FONT_SIZE_MAX = 36;

/** Advances the quick sub-lyric toggle in the order: none -> translation -> romanization -> none. */
export const cycleRemoteSubLyricMode = (current: RemoteSubLyricCycleMode): RemoteSubLyricCycleMode => {
    const index = SUB_LYRIC_CYCLE.indexOf(current);
    return SUB_LYRIC_CYCLE[(index + 1) % SUB_LYRIC_CYCLE.length] ?? 'none';
};

/** Clamps a remote lyric font size (in px) to the supported range. */
export const clampRemoteLyricFontSize = (value: number): number => {
    if (!Number.isFinite(value)) {
        return REMOTE_LYRIC_FONT_SIZE_DEFAULT;
    }
    return Math.min(REMOTE_LYRIC_FONT_SIZE_MAX, Math.max(REMOTE_LYRIC_FONT_SIZE_MIN, Math.round(value)));
};

/** Adjusts the remote lyric font size by +1 or -1 px within bounds. */
export const stepRemoteLyricFontSize = (current: number, delta: -1 | 1): number => (
    clampRemoteLyricFontSize(current + delta)
);

export const parseRemoteLyricFontSize = (value: string | null | undefined): number | null => {
    const trimmed = value?.trim();
    if (!trimmed) {
        return null;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) {
        return null;
    }
    return clampRemoteLyricFontSize(parsed);
};

export const parseRemoteSubLyricCycleMode = (value: string | null | undefined): RemoteSubLyricCycleMode | null => {
    if (value === 'none' || value === 'translation' || value === 'romanization') {
        return value;
    }
    return null;
};

/** Serializes the quick sub-lyric override alongside the settings layout key it was set against. */
export const serializeStoredSubLyricOverride = (mode: RemoteSubLyricCycleMode, layoutKey: string): string => (
    `${mode}@${layoutKey}`
);

/** Parses a stored sub-lyric override, returning its mode and optional associated layout key. */
export const parseStoredSubLyricOverride = (
    raw: string | null | undefined,
): { mode: RemoteSubLyricCycleMode; layoutKey: string | null } | null => {
    if (!raw) {
        return null;
    }
    const sep = raw.indexOf('@');
    if (sep === -1) {
        const mode = parseRemoteSubLyricCycleMode(raw);
        return mode ? { mode, layoutKey: null } : null;
    }
    const mode = parseRemoteSubLyricCycleMode(raw.slice(0, sep));
    if (!mode) {
        return null;
    }
    const layoutKey = raw.slice(sep + 1) || null;
    return { mode, layoutKey };
};

/** Derives the initial quick sub-lyric mode from the current layout and main-window subtitle mode. */
export const resolveInitialRemoteSubLyricMode = (
    layout: RemoteLyricLayout,
    subtitleContentMode: SubtitleContentMode,
): RemoteSubLyricCycleMode => {
    const subRow = layout.rows[1];
    if (subRow === 'none') {
        return 'none';
    }
    if (subRow === 'translation' || subRow === 'romanization') {
        return subRow;
    }
    if (subRow === 'auto') {
        if (subtitleContentMode === 'romanization') {
            return 'romanization';
        }
        if (subtitleContentMode === 'translation' || subtitleContentMode === 'both') {
            return 'translation';
        }
    }
    return 'none';
};

const cleanText = (value: string | null | undefined): string | null => {
    const trimmed = value?.trim();
    return trimmed ? trimmed : null;
};

/** Picks the secondary text for one line under the quick sub-lyric mode, skipping duplicates of the lyric. */
export const getRemoteLineSubText = (
    line: Pick<Line, 'fullText' | 'translation' | 'romanization'>,
    mode: RemoteSubLyricCycleMode,
    fallbackToRomanization = false,
): string | null => {
    if (mode === 'none') {
        return null;
    }
    const original = cleanText(line.fullText);
    const primary = cleanText(mode === 'translation' ? line.translation : line.romanization);
    if (primary && primary !== original) {
        return primary;
    }
    if (fallbackToRomanization && mode === 'translation') {
        const fallback = cleanText(line.romanization);
        if (fallback && fallback !== original) {
            return fallback;
        }
    }
    return null;
};

export interface RemoteScrollWindow {
    /** True when the focused line sits at the vertical center with room for previous lines above. */
    centered: boolean;
    /** True when the song actually contains secondary text for the chosen sub-lyric mode. */
    hasSub: boolean;
    prevCount: number;
    nextCount: number;
    /** Index of the currently playing line in the filtered list, or -1 if none. */
    activeIndex: number;
    /** Index of the line currently centered in the viewport, or -1 if none. */
    focusIndex: number;
    /** Total number of non-interlude lyric lines. */
    totalLines: number;
}

// Includes 6 px vertical button padding and 4 px flex gap so centering decisions match rendered DOM height.
const ACTIVE_HEIGHT_PLAIN = 36;
const ACTIVE_HEIGHT_WITH_SUB = 56;
const OTHER_HEIGHT_PLAIN = 30;
const OTHER_HEIGHT_WITH_SUB = 47;

const isSameLine = (a: Line, b: Line): boolean => (
    a === b || (a.startTime === b.startTime && a.endTime === b.endTime && a.fullText === b.fullText)
);

/**
 * Computes the visible slot budget and focus indices around `activeLine` (or `focusIndex` when
 * wheel-browsing) for the given container height. Keeps the focused line centered whenever there
 * is room for at least two extra lines; when room only allows one extra line, prioritizes the next line.
 */
export const resolveRemoteScrollWindow = ({
    lines,
    activeLine,
    containerHeight,
    subMode,
    fallbackToRomanization = false,
    fontScale = 1,
    focusIndex: requestedFocusIndex = null,
}: {
    lines: readonly Line[] | null | undefined;
    activeLine: Line | null;
    containerHeight: number;
    subMode: RemoteSubLyricCycleMode;
    fallbackToRomanization?: boolean;
    fontScale?: number;
    focusIndex?: number | null;
}): RemoteScrollWindow => {
    if (!lines?.length || !activeLine) {
        return { centered: false, hasSub: false, prevCount: 0, nextCount: 0, activeIndex: -1, focusIndex: -1, totalLines: 0 };
    }

    const realLines = lines.filter(line => !isInterludeLine(line));
    const activeIndex = realLines.findIndex(line => isSameLine(line, activeLine));
    if (activeIndex === -1) {
        return { centered: false, hasSub: false, prevCount: 0, nextCount: 0, activeIndex: -1, focusIndex: -1, totalLines: realLines.length };
    }

    const rawFocus = requestedFocusIndex !== null && Number.isFinite(requestedFocusIndex)
        ? Math.trunc(requestedFocusIndex)
        : activeIndex;
    const focusIndex = Math.min(realLines.length - 1, Math.max(0, rawFocus));

    const safeScale = Number.isFinite(fontScale) && fontScale > 0 ? fontScale : 1;
    const hasSub = subMode !== 'none'
        && realLines.some(line => getRemoteLineSubText(line, subMode, fallbackToRomanization) !== null);
    const activeHeight = Math.round((hasSub ? ACTIVE_HEIGHT_WITH_SUB : ACTIVE_HEIGHT_PLAIN) * safeScale);
    const otherHeight = Math.round((hasSub ? OTHER_HEIGHT_WITH_SUB : OTHER_HEIGHT_PLAIN) * safeScale);
    const safeHeight = Math.max(0, containerHeight);
    const availableForOthers = Math.max(0, safeHeight - activeHeight);
    const totalOthers = Math.floor(availableForOthers / otherHeight);

    let prevCount = 0;
    let nextCount = 0;
    let centered = false;

    if (totalOthers === 1) {
        nextCount = 1;
    } else if (totalOthers >= 2) {
        prevCount = Math.floor(totalOthers / 2);
        nextCount = Math.ceil(totalOthers / 2);
        centered = true;
    }

    return { centered, hasSub, prevCount, nextCount, activeIndex, focusIndex, totalLines: realLines.length };
};
