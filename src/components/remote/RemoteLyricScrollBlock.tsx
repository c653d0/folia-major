import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { LocateFixed } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Line, LyricData } from '../../types';
import { isInterludeLine } from '../../utils/lyrics/parserCore';
import {
    getRemoteLineSubText,
    resolveRemoteScrollWindow,
    type RemoteSubLyricCycleMode,
} from './remoteLyricScroll';
import RemoteTimedLineText from './RemoteTimedLineText';
import { REMOTE_NO_DRAG_STYLE } from './remoteWindowBridge';
import type { RemoteClock } from './useRemoteClock';

// src/components/remote/RemoteLyricScrollBlock.tsx
// Multi-line scrolling lyric view for the remote control window: lays all lines in a single
// normal-flow vertical track so lines can never overlap, translates the whole track smoothly to
// keep the focused line centered (or top-anchored with the next line visible when height is tight),
// supports mouse-wheel browsing with a quick reset button, and jumps playback when a line is clicked.

/** Snap back to the active line this long after the user stops wheel-scrolling. */
const BROWSE_RESET_MS = 4000;
/** Accumulated pixel delta required to step one lyric line (prevents trackpad overscrolling). */
const WHEEL_STEP_PX = 40;
/** Clear stale sub-threshold trackpad delta after a short pause. */
const WHEEL_ACCUM_RESET_MS = 220;

const getLineKey = (line: Line, index: number) => `${index}-${line.startTime}-${line.endTime}-${line.fullText}`;

type RemoteLyricScrollBlockProps = {
    trackKey: string | null;
    lyrics: LyricData | null | undefined;
    line: Line | null;
    isSinging: boolean;
    subMode: RemoteSubLyricCycleMode;
    fallbackToRomanization?: boolean;
    fontScale: number;
    clock: RemoteClock;
    lyricOffsetSec: number;
    reduceMotion: boolean;
    shade: boolean;
    /** Called when the user clicks a lyric line to jump playback to it; omitted when hidden or disabled. */
    onSeek?: (timeSec: number) => void;
};

const RemoteLyricScrollBlock: React.FC<RemoteLyricScrollBlockProps> = ({
    trackKey,
    lyrics,
    line,
    isSinging,
    subMode,
    fallbackToRomanization = false,
    fontScale,
    clock,
    lyricOffsetSec,
    reduceMotion,
    shade,
    onSeek,
}) => {
    const { t } = useTranslation();
    const containerRef = useRef<HTMLDivElement | null>(null);
    const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
    const resetButtonRef = useRef<HTMLButtonElement | null>(null);
    const browseTimerRef = useRef<number | undefined>(undefined);
    const wheelAccumRef = useRef(0);
    const wheelAccumTimerRef = useRef<number | undefined>(undefined);
    const [containerHeight, setContainerHeight] = useState(80);
    const [browseState, setBrowseState] = useState<{ trackKey: string | null; targetIndex: number | null }>({
        trackKey,
        targetIndex: null,
    });
    const [trackY, setTrackY] = useState(0);
    const [animatedTrackKey, setAnimatedTrackKey] = useState<string | null>(null);

    // Derive synchronously from trackKey so the first frame of a new song never reads stale browse/animation state.
    const browseTargetIndex = browseState.trackKey === trackKey ? browseState.targetIndex : null;
    const animateTrack = animatedTrackKey === trackKey && !reduceMotion;

    useEffect(() => {
        wheelAccumRef.current = 0;
        window.clearTimeout(browseTimerRef.current);
        window.clearTimeout(wheelAccumTimerRef.current);
    }, [trackKey]);

    useEffect(() => () => {
        window.clearTimeout(browseTimerRef.current);
        window.clearTimeout(wheelAccumTimerRef.current);
    }, []);

    useEffect(() => {
        const node = containerRef.current;
        if (!node) {
            return undefined;
        }
        const updateHeight = (nextHeight: number) => {
            const rounded = Math.round(nextHeight);
            setContainerHeight(previous => (previous === rounded ? previous : rounded));
        };
        updateHeight(node.clientHeight);
        if (typeof ResizeObserver === 'undefined') {
            return undefined;
        }
        const observer = new ResizeObserver(entries => {
            const entry = entries.at(0);
            if (entry) {
                updateHeight(entry.contentRect.height);
            }
        });
        observer.observe(node);
        return () => observer.disconnect();
    }, []);

    const realLines = useMemo(
        () => (lyrics?.lines ? lyrics.lines.filter(entry => !isInterludeLine(entry)) : []),
        [lyrics?.lines],
    );

    const scrollWindow = useMemo(
        () => resolveRemoteScrollWindow({
            lines: lyrics?.lines,
            activeLine: line,
            containerHeight,
            subMode,
            fallbackToRomanization,
            fontScale,
            focusIndex: browseTargetIndex,
        }),
        [lyrics?.lines, line, containerHeight, subMode, fallbackToRomanization, fontScale, browseTargetIndex],
    );

    useLayoutEffect(() => {
        const focusIndex = scrollWindow.focusIndex;
        if (focusIndex < 0) {
            return undefined;
        }
        const focusedNode = itemRefs.current[focusIndex];
        if (!focusedNode) {
            return undefined;
        }
        const nextY = scrollWindow.centered
            ? Math.round(containerHeight / 2 - (focusedNode.offsetTop + focusedNode.offsetHeight / 2))
            : Math.round(-focusedNode.offsetTop + 2);
        setTrackY(previous => (previous === nextY ? previous : nextY));
        if (animatedTrackKey !== trackKey) {
            const frame = requestAnimationFrame(() => {
                setAnimatedTrackKey(previous => (previous === trackKey ? previous : trackKey));
            });
            return () => cancelAnimationFrame(frame);
        }
        return undefined;
    }, [scrollWindow.focusIndex, scrollWindow.activeIndex, scrollWindow.centered, scrollWindow.hasSub, containerHeight, fontScale, realLines, trackKey, animatedTrackKey]);

    const interactive = Boolean(onSeek);
    const isBrowsingAway = interactive
        && browseTargetIndex !== null
        && scrollWindow.activeIndex >= 0
        && scrollWindow.focusIndex !== scrollWindow.activeIndex;

    // Clear focus if the reset button unmounts while focused so the remote window does not stay lit.
    useEffect(() => {
        if (!isBrowsingAway && document.activeElement === resetButtonRef.current) {
            resetButtonRef.current?.blur();
        }
    }, [isBrowsingAway]);

    const handleResetBrowse = () => {
        window.clearTimeout(browseTimerRef.current);
        wheelAccumRef.current = 0;
        if (document.activeElement === resetButtonRef.current) {
            resetButtonRef.current?.blur();
        }
        setBrowseState({ trackKey, targetIndex: null });
    };

    const handleWheel = (event: React.WheelEvent<HTMLDivElement>) => {
        if (!interactive || scrollWindow.totalLines <= 1 || scrollWindow.activeIndex < 0 || event.deltaY === 0) {
            return;
        }
        const deltaPx = event.deltaMode === 1
            ? event.deltaY * WHEEL_STEP_PX
            : event.deltaMode === 2
                ? event.deltaY * WHEEL_STEP_PX * 3
                : event.deltaY;
        wheelAccumRef.current += deltaPx;
        window.clearTimeout(wheelAccumTimerRef.current);
        wheelAccumTimerRef.current = window.setTimeout(() => {
            wheelAccumRef.current = 0;
        }, WHEEL_ACCUM_RESET_MS);

        const steps = wheelAccumRef.current >= WHEEL_STEP_PX
            ? Math.floor(wheelAccumRef.current / WHEEL_STEP_PX)
            : wheelAccumRef.current <= -WHEEL_STEP_PX
                ? Math.ceil(wheelAccumRef.current / WHEEL_STEP_PX)
                : 0;
        if (steps === 0) {
            return;
        }
        wheelAccumRef.current -= steps * WHEEL_STEP_PX;

        setBrowseState(previous => {
            const base = previous.trackKey === trackKey && previous.targetIndex !== null
                ? previous.targetIndex
                : scrollWindow.activeIndex;
            const nextIndex = Math.min(scrollWindow.totalLines - 1, Math.max(0, base + steps));
            return { trackKey, targetIndex: nextIndex };
        });
        window.clearTimeout(browseTimerRef.current);
        browseTimerRef.current = window.setTimeout(() => setBrowseState({ trackKey, targetIndex: null }), BROWSE_RESET_MS);
    };

    const handleSeekLine = (targetLine: Line) => {
        if (!onSeek) {
            return;
        }
        handleResetBrowse();
        onSeek(Math.max(0, targetLine.startTime + lyricOffsetSec));
    };

    const visibleStart = scrollWindow.focusIndex >= 0 ? scrollWindow.focusIndex - scrollWindow.prevCount : -1;
    // In centered mode, cap text-shade at the symmetric fully-visible range so a partially clipped
    // extra line at the bottom does not bleed the dark cloud over the progress bar.
    const visibleEnd = scrollWindow.focusIndex >= 0
        ? scrollWindow.focusIndex + (scrollWindow.centered ? scrollWindow.prevCount : scrollWindow.nextCount)
        : -1;

    return (
        <div
            ref={containerRef}
            className="remote-lyric-scroll"
            data-shown={Boolean(line)}
            data-centered={scrollWindow.centered}
            data-has-sub={scrollWindow.hasSub}
            data-interactive={interactive}
            style={interactive ? REMOTE_NO_DRAG_STYLE : undefined}
            onWheel={handleWheel}
        >
            <div
                className="remote-lyric-scroll__track"
                data-animate={animateTrack}
                style={{ transform: `translate3d(0, ${trackY}px, 0)` }}
            >
                {realLines.map((entry, index) => {
                    const key = getLineKey(entry, index);
                    const isActive = index === scrollWindow.activeIndex;
                    const subText = scrollWindow.hasSub ? getRemoteLineSubText(entry, subMode, fallbackToRomanization) : null;
                    const distance = scrollWindow.focusIndex >= 0 ? Math.abs(index - scrollWindow.focusIndex) : 0;
                    const opacity = isActive ? 1 : Math.max(0.24, 0.56 - Math.max(0, distance - 1) * 0.14);
                    // Mark only currently visible lines for text-shade measurement, not offscreen rows.
                    const shadeMark = shade && index >= visibleStart && index <= visibleEnd ? '' : undefined;

                    return (
                        <button
                            key={key}
                            ref={node => {
                                itemRefs.current[index] = node;
                            }}
                            type="button"
                            disabled={!interactive}
                            tabIndex={interactive ? 0 : -1}
                            className="remote-lyric-scroll__item"
                            data-active={isActive}
                            data-dim={isActive && !isSinging}
                            style={{ opacity }}
                            onClick={() => handleSeekLine(entry)}
                        >
                            <div className="remote-lyric-scroll__main" data-remote-shade={shadeMark}>
                                {isActive ? (
                                    <RemoteTimedLineText
                                        line={entry}
                                        clock={clock}
                                        lyricOffsetSec={lyricOffsetSec}
                                    />
                                ) : (
                                    entry.fullText
                                )}
                            </div>
                            {subText && (
                                <div className="remote-lyric-scroll__sub" data-remote-shade={shadeMark}>
                                    {subText}
                                </div>
                            )}
                        </button>
                    );
                })}
            </div>
            {isBrowsingAway && (
                <button
                    ref={resetButtonRef}
                    type="button"
                    aria-label={t('remote.lyricScrollReset')}
                    title={t('remote.lyricScrollReset')}
                    className="remote-lyric-scroll__reset"
                    style={REMOTE_NO_DRAG_STYLE}
                    onClick={handleResetBrowse}
                >
                    <LocateFixed size={13} />
                </button>
            )}
        </div>
    );
};

export default RemoteLyricScrollBlock;
