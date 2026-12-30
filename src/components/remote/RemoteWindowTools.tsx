import React, { useEffect, useState } from 'react';
import { Languages, Palette, Pin, PinOff, Rows3, Settings, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
    REMOTE_LYRIC_FONT_SIZE_MAX,
    REMOTE_LYRIC_FONT_SIZE_MIN,
    type RemoteSubLyricCycleMode,
} from './remoteLyricScroll';
import { REMOTE_NO_DRAG_STYLE, sendRemoteCommand } from './remoteWindowBridge';

// src/components/remote/RemoteWindowTools.tsx
// The remote window's top-right tools: scrolling lyric toggle, quick sub-lyric cycle, lyric font
// size step (-/+), settings, background, keep on top, and close. Lyric tools hide while the "more"
// sheet is open so they never overlap the sheet's tabs.
// They show with the pointer in the window, and never when the title bar is switched off.
// Keep on top is greyed out where Electron cannot do it (native Wayland), with a word on why.

export type RemoteBackgroundMode = 'default' | 'cover' | 'transparent';

const BACKGROUND_LABEL_KEYS: Record<RemoteBackgroundMode, string> = {
    default: 'remote.backgroundDefault',
    cover: 'remote.backgroundCover',
    transparent: 'remote.backgroundTransparent',
};

const SUB_LYRIC_LABEL_KEYS: Record<RemoteSubLyricCycleMode, string> = {
    none: 'remote.subLyricNone',
    translation: 'remote.subLyricTranslation',
    romanization: 'remote.subLyricRomanization',
};

const SUB_LYRIC_BADGE_KEYS: Record<Exclude<RemoteSubLyricCycleMode, 'none'>, string> = {
    translation: 'remote.subLyricBadgeTranslation',
    romanization: 'remote.subLyricBadgeRomanization',
};

type RemoteWindowToolsProps = {
    backgroundMode: RemoteBackgroundMode;
    alwaysOnTopSupported: boolean;
    hideLyricTools: boolean;
    isScrollMode: boolean;
    subLyricMode: RemoteSubLyricCycleMode;
    fontSizePx: number;
    onToggleScrollMode: () => void;
    onCycleSubLyricMode: () => void;
    onStepFontSize: (delta: -1 | 1) => void;
    onCycleBackgroundMode: () => void;
};

const RemoteWindowTools: React.FC<RemoteWindowToolsProps> = ({
    backgroundMode,
    alwaysOnTopSupported,
    hideLyricTools,
    isScrollMode,
    subLyricMode,
    fontSizePx,
    onToggleScrollMode,
    onCycleSubLyricMode,
    onStepFontSize,
    onCycleBackgroundMode,
}) => {
    const { t } = useTranslation();
    const [alwaysOnTop, setAlwaysOnTop] = useState(false);
    const pinned = alwaysOnTopSupported && alwaysOnTop;
    const pinLabel = !alwaysOnTopSupported
        ? t('remote.pinUnavailable')
        : alwaysOnTop ? t('remote.unpin') : t('remote.pinToFront');
    const scrollModeLabel = isScrollMode ? t('remote.lyricLayoutDefault') : t('remote.lyricLayoutScroll');
    const subLyricLabel = t(SUB_LYRIC_LABEL_KEYS[subLyricMode]);
    const fontDecreaseLabel = t('remote.fontSizeDecrease', { size: fontSizePx });
    const fontIncreaseLabel = t('remote.fontSizeIncrease', { size: fontSizePx });

    useEffect(() => {
        let mounted = true;
        void window.electron?.getRemoteControlAlwaysOnTop?.().then(nextAlwaysOnTop => {
            if (mounted) {
                setAlwaysOnTop(Boolean(nextAlwaysOnTop));
            }
        });
        return () => {
            mounted = false;
        };
    }, []);

    const handleToggleAlwaysOnTop = () => {
        const nextAlwaysOnTop = !alwaysOnTop;
        setAlwaysOnTop(nextAlwaysOnTop);
        void window.electron?.setRemoteControlAlwaysOnTop?.(nextAlwaysOnTop).then(actualAlwaysOnTop => {
            setAlwaysOnTop(Boolean(actualAlwaysOnTop));
        }).catch(() => {
            setAlwaysOnTop(!nextAlwaysOnTop);
        });
    };

    return (
        <div className="remote-tools remote-lit" style={REMOTE_NO_DRAG_STYLE}>
            {!hideLyricTools && (
                <>
                    <button
                        type="button"
                        aria-label={scrollModeLabel}
                        title={scrollModeLabel}
                        aria-pressed={isScrollMode}
                        data-on={isScrollMode}
                        className="remote-tool"
                        onClick={onToggleScrollMode}
                    >
                        <Rows3 size={13} />
                        {isScrollMode && <span className="remote-tool__dot" aria-hidden />}
                    </button>
                    <button
                        type="button"
                        aria-label={subLyricLabel}
                        title={subLyricLabel}
                        aria-pressed={subLyricMode !== 'none'}
                        data-on={subLyricMode !== 'none'}
                        className="remote-tool"
                        onClick={onCycleSubLyricMode}
                    >
                        {subLyricMode === 'none' ? (
                            <Languages size={13} />
                        ) : (
                            <span className="remote-tool__glyph" aria-hidden>
                                {t(SUB_LYRIC_BADGE_KEYS[subLyricMode])}
                            </span>
                        )}
                        {subLyricMode !== 'none' && <span className="remote-tool__dot" aria-hidden />}
                    </button>
                    <button
                        type="button"
                        aria-label={fontDecreaseLabel}
                        title={fontDecreaseLabel}
                        disabled={fontSizePx <= REMOTE_LYRIC_FONT_SIZE_MIN}
                        className="remote-tool remote-tool--size"
                        onClick={() => onStepFontSize(-1)}
                    >
                        <span className="remote-tool__size-glyph" aria-hidden>A-</span>
                    </button>
                    <button
                        type="button"
                        aria-label={fontIncreaseLabel}
                        title={fontIncreaseLabel}
                        disabled={fontSizePx >= REMOTE_LYRIC_FONT_SIZE_MAX}
                        className="remote-tool remote-tool--size"
                        onClick={() => onStepFontSize(1)}
                    >
                        <span className="remote-tool__size-glyph" aria-hidden>A+</span>
                    </button>
                </>
            )}
            <button
                type="button"
                aria-label={t('remote.openSettings')}
                title={t('remote.openSettings')}
                className="remote-tool"
                onClick={() => sendRemoteCommand({ type: 'open-remote-settings' })}
            >
                <Settings size={13} />
            </button>
            <button
                type="button"
                aria-label={t(BACKGROUND_LABEL_KEYS[backgroundMode])}
                className="remote-tool"
                onClick={onCycleBackgroundMode}
            >
                <Palette size={13} />
            </button>
            <button
                type="button"
                aria-label={pinLabel}
                aria-pressed={pinned}
                disabled={!alwaysOnTopSupported}
                title={alwaysOnTopSupported ? undefined : pinLabel}
                className="remote-tool"
                onClick={handleToggleAlwaysOnTop}
            >
                {pinned ? <Pin size={13} /> : <PinOff size={13} />}
            </button>
            <button
                type="button"
                aria-label={t('remote.close')}
                className="remote-tool"
                onClick={() => void window.electron?.closeRemoteControl?.()}
            >
                <X size={13} />
            </button>
        </div>
    );
};

export default RemoteWindowTools;
