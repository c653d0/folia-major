import { useEffect, useMemo, useRef, useState } from 'react';
import type { SubtitleContentMode } from '../../types';
import type { RemoteLyricLayout } from '../../types/remoteControl';
import { readStoredString, setStoredString } from '../../stores/storagePrimitives';
import {
    cycleRemoteSubLyricMode,
    parseRemoteLyricFontSize,
    parseStoredSubLyricOverride,
    REMOTE_LYRIC_FONT_SIZE_DEFAULT,
    resolveInitialRemoteSubLyricMode,
    serializeStoredSubLyricOverride,
    stepRemoteLyricFontSize,
    type RemoteSubLyricCycleMode,
} from './remoteLyricScroll';
import type { RemoteBackgroundMode } from './RemoteWindowTools';

// src/components/remote/useRemoteLyricPrefs.ts
// Persisted local preferences owned by the remote window itself: background look, multi-line
// scrolling toggle, quick sub-lyric override (auto-invalidated when the main window's remote lyric
// layout changes), and lyric font size in px.

const REMOTE_BACKGROUND_MODE_STORAGE_KEY = 'remote_background_mode';
const REMOTE_LYRIC_SCROLL_MODE_STORAGE_KEY = 'remote_lyric_scroll_mode';
const REMOTE_LYRIC_SUB_MODE_STORAGE_KEY = 'remote_lyric_sub_mode';
const REMOTE_LYRIC_FONT_SIZE_STORAGE_KEY = 'remote_lyric_font_size';

const readStoredBackgroundMode = (): RemoteBackgroundMode => {
    const stored = readStoredString(REMOTE_BACKGROUND_MODE_STORAGE_KEY);
    if (stored === 'cover' || stored === 'transparent' || stored === 'default') {
        return stored;
    }
    return 'default';
};

const readStoredScrollMode = (): boolean => readStoredString(REMOTE_LYRIC_SCROLL_MODE_STORAGE_KEY) === 'true';

const readStoredFontSizePx = (): number => (
    parseRemoteLyricFontSize(readStoredString(REMOTE_LYRIC_FONT_SIZE_STORAGE_KEY)) ?? REMOTE_LYRIC_FONT_SIZE_DEFAULT
);

type UseRemoteLyricPrefsParams = {
    lyricLayout: RemoteLyricLayout;
    lyricLayoutKey: string;
    subtitleContentMode: SubtitleContentMode;
    snapshotUpdatedAt: number;
};

export const useRemoteLyricPrefs = ({
    lyricLayout,
    lyricLayoutKey,
    subtitleContentMode,
    snapshotUpdatedAt,
}: UseRemoteLyricPrefsParams) => {
    const [backgroundMode, setBackgroundMode] = useState<RemoteBackgroundMode>(readStoredBackgroundMode);
    const [isScrollMode, setIsScrollMode] = useState<boolean>(readStoredScrollMode);
    const [storedSubOverride, setStoredSubOverride] = useState(() => (
        parseStoredSubLyricOverride(readStoredString(REMOTE_LYRIC_SUB_MODE_STORAGE_KEY))
    ));
    const [fontSizePx, setFontSizePx] = useState<number>(readStoredFontSizePx);
    const fontScale = fontSizePx / REMOTE_LYRIC_FONT_SIZE_DEFAULT;

    // Invalidate the quick sub-lyric override if the user edited remote lyric rows in Settings (either live or while closed).
    const prevLyricLayoutKeyRef = useRef<string | null>(null);
    useEffect(() => {
        if (snapshotUpdatedAt <= 0) {
            return;
        }
        if (prevLyricLayoutKeyRef.current === null) {
            prevLyricLayoutKeyRef.current = lyricLayoutKey;
            if (storedSubOverride?.layoutKey && storedSubOverride.layoutKey !== lyricLayoutKey) {
                setStoredSubOverride(null);
                setStoredString(REMOTE_LYRIC_SUB_MODE_STORAGE_KEY, '');
            }
            return;
        }
        if (prevLyricLayoutKeyRef.current !== lyricLayoutKey) {
            prevLyricLayoutKeyRef.current = lyricLayoutKey;
            setStoredSubOverride(null);
            setStoredString(REMOTE_LYRIC_SUB_MODE_STORAGE_KEY, '');
        }
    }, [lyricLayoutKey, snapshotUpdatedAt, storedSubOverride?.layoutKey]);

    useEffect(() => {
        setStoredString(REMOTE_BACKGROUND_MODE_STORAGE_KEY, backgroundMode);
    }, [backgroundMode]);

    useEffect(() => {
        setStoredString(REMOTE_LYRIC_SCROLL_MODE_STORAGE_KEY, String(isScrollMode));
    }, [isScrollMode]);

    useEffect(() => {
        setStoredString(REMOTE_LYRIC_FONT_SIZE_STORAGE_KEY, String(fontSizePx));
    }, [fontSizePx]);

    const subModeOverride = storedSubOverride?.mode ?? null;
    const autoBothFallback = subModeOverride === null && lyricLayout.rows[1] === 'auto' && subtitleContentMode === 'both';
    const effectiveSubMode = useMemo<RemoteSubLyricCycleMode>(
        () => subModeOverride ?? resolveInitialRemoteSubLyricMode(lyricLayout, subtitleContentMode),
        [subModeOverride, lyricLayout, subtitleContentMode],
    );
    const effectiveLyricLayout = useMemo<RemoteLyricLayout>(() => {
        if (subModeOverride === null) {
            return lyricLayout;
        }
        return {
            pairs: lyricLayout.pairs,
            rows: [lyricLayout.rows[0], subModeOverride, lyricLayout.rows[2], subModeOverride],
        };
    }, [lyricLayout, subModeOverride]);

    const cycleBackgroundMode = () => setBackgroundMode(previous => (
        previous === 'default' ? 'cover' : previous === 'cover' ? 'transparent' : 'default'
    ));
    const toggleScrollMode = () => setIsScrollMode(previous => !previous);
    const cycleSubLyricMode = () => {
        const nextMode = cycleRemoteSubLyricMode(effectiveSubMode);
        setStoredSubOverride({ mode: nextMode, layoutKey: lyricLayoutKey });
        setStoredString(REMOTE_LYRIC_SUB_MODE_STORAGE_KEY, serializeStoredSubLyricOverride(nextMode, lyricLayoutKey));
    };
    const stepFontSize = (delta: -1 | 1) => setFontSizePx(previous => stepRemoteLyricFontSize(previous, delta));

    return {
        backgroundMode,
        isScrollMode,
        fontSizePx,
        fontScale,
        effectiveSubMode,
        autoBothFallback,
        effectiveLyricLayout,
        cycleBackgroundMode,
        toggleScrollMode,
        cycleSubLyricMode,
        stepFontSize,
    };
};
