import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { PlayerState } from '../../types';
import { idleVideoExportState } from '../../types/videoExport';
import { useReducedMotionFor } from '../../hooks/useReducedMotionFor';
import { isRemoteExportBusy } from './RemoteExportTab';
import RemoteKeyRow from './RemoteKeyRow';
import RemoteLyricBlock from './RemoteLyricBlock';
import RemoteLyricScrollBlock from './RemoteLyricScrollBlock';
import RemoteProgressLine from './RemoteProgressLine';
import RemoteQueue from './RemoteQueue';
import RemoteSheet from './RemoteSheet';
import RemoteSongLine, { RemoteCoverFaces, RemoteOutgoingRecede } from './RemoteSongLine';
import RemoteWindowTools from './RemoteWindowTools';
import { DEFAULT_REMOTE_LYRIC_LAYOUT, parseRemoteLyricLayout, readRemoteLyricLayout, serializeRemoteLyricLayout } from '../../utils/remoteLyricLayout';
import {
    REMOTE_DRAG_STYLE,
    sendRemoteCommand,
    useLingering,
    useRemotePointerInside,
    useRemoteSnapshot,
    useRemoteWindowPresentation,
} from './remoteWindowBridge';
import { useRemoteClock } from './useRemoteClock';
import { useRemoteCoverArt } from './useRemoteCoverArt';
import { useRemoteExportChoices } from './useRemoteExportChoices';
import { useRemoteLyricLine } from './useRemoteLyricLine';
import { useRemoteLyricPrefs } from './useRemoteLyricPrefs';
import { REMOTE_QUEUE_INLINE_MIN_HEIGHT, useRemoteQueue } from './useRemoteQueue';
import { useRemoteSheet } from './useRemoteSheet';
import { useRemoteSleeve } from './useRemoteSleeve';
import { useRemoteTextShade } from './useRemoteTextShade';
import { useRemoteTrackHandoff } from './useRemoteTrackHandoff';
import './remote.css';

// src/components/remote/RemoteControlApp.tsx
// Electron-only companion window for controlling the single real player instance.
// A block of type (the song, the line being sung, its translation), one line that is both the
// divider and the progress bar, and a row of keys. With the pointer in, it lights up what already
// has a place; a moment after the pointer leaves, the keys go and the line takes their place, and
// (with the switch "expand cover" on) the card turns into a sleeve: the cover large on the left,
// the song and the line on the right. The queue key grows the window down or up (or shows inline
// inside a tall card) to show the play queue. This file puts the parts together.

const REMOTE_CONTROL_DOCUMENT_TITLE = 'Folia Remote';
/** What the pointer lit stays lit this long after the pointer leaves. */
const LIT_LINGER_MS = 800;
/** Beyond compact height, skip expanding the 176x176 idle cover sleeve so tall cards never show a half-empty strip. */
const SLEEVE_MAX_CARD_HEIGHT = 200;

const RemoteControlApp: React.FC = () => {
    const { t } = useTranslation();
    const reduceMotion = useReducedMotionFor('uiMicroMotion');
    const snapshot = useRemoteSnapshot();
    const presentation = useRemoteWindowPresentation();
    const pointerInside = useRemotePointerInside(presentation.clickThrough);
    const pointerLingers = useLingering(pointerInside, LIT_LINGER_MS);
    const [hasKeyboardFocus, setHasKeyboardFocus] = useState(false);
    const [isTallWindow, setIsTallWindow] = useState(() => (
        typeof window !== 'undefined' && window.innerHeight > SLEEVE_MAX_CARD_HEIGHT
    ));
    const choices = useRemoteExportChoices();
    const cardRef = useRef<HTMLDivElement | null>(null);
    const stageRef = useRef<HTMLDivElement | null>(null);
    const textShadeRef = useRef<HTMLDivElement | null>(null);

    const isPlaying = snapshot.playerState === PlayerState.PLAYING;
    const duration = Number.isFinite(snapshot.duration) && snapshot.duration > 0 ? snapshot.duration : 0;
    const primaryDisabled = snapshot.controlsDisabled || !snapshot.hasTrack;
    const exportState = snapshot.exportState ?? idleVideoExportState();
    const exportBusy = isRemoteExportBusy(exportState.status);
    const title = snapshot.title || (snapshot.hasTrack ? 'Folia' : t('remote.noTrack'));
    const artist = snapshot.artist || (snapshot.hasTrack ? t('remote.unknownArtist') : '');

    const clock = useRemoteClock({
        updatedAt: snapshot.updatedAt,
        trackKey: snapshot.trackKey,
        clockRevision: snapshot.clockRevision,
        currentTime: snapshot.currentTime,
        duration,
        playerState: snapshot.playerState,
    });
    const lyricOffsetSec = (snapshot.lyricOffsetMs || 0) / 1000;
    // Every snapshot is a new object: the rows keep their identity until they change.
    const lyricLayoutKey = serializeRemoteLyricLayout(readRemoteLyricLayout(snapshot.remoteLyricLayout));
    const lyricLayout = useMemo(() => parseRemoteLyricLayout(lyricLayoutKey) ?? DEFAULT_REMOTE_LYRIC_LAYOUT, [lyricLayoutKey]);
    const prefs = useRemoteLyricPrefs({
        lyricLayout,
        lyricLayoutKey,
        subtitleContentMode: snapshot.subtitleContentMode,
        snapshotUpdatedAt: snapshot.updatedAt,
    });
    const lyric = useRemoteLyricLine(snapshot.hasTrack ? snapshot.lyrics : null, clock, lyricOffsetSec);
    const handoff = useRemoteTrackHandoff({ snapshot, title, artist, isPlaying });
    // Past the audio crossover the outgoing song's line has receded: the stage turns to the incoming
    // song's title card there, inside the blend, rather than when the blend settles.
    const lyricGivesWay = handoff.isHandoffActive && handoff.isIncomingDominant;
    const shownLine = lyricGivesWay ? null : lyric.line;
    useRemoteCoverArt({
        prevTrackCoverUrl: snapshot.prevTrackCoverUrl,
        nextTrackCoverUrl: snapshot.nextTrackCoverUrl,
    });

    // A click-through window is a display: nothing lights up and nothing opens.
    const isDisplayOnly = presentation.clickThrough;
    const isLit = !isDisplayOnly && (pointerLingers || hasKeyboardFocus);
    const sheet = useRemoteSheet({
        exportStatus: exportState.status,
        isExportBusy: exportBusy,
        pointerInside,
        isDisplayOnly,
    });
    const queue = useRemoteQueue({
        queueLength: snapshot.queue?.length ?? 0,
        pointerInside,
        isDisplayOnly,
        isSheetOpen: sheet.isOpen,
    });
    useEffect(() => {
        if (queue.direction !== null) {
            return undefined;
        }
        const updateTall = () => {
            const tall = window.innerHeight > SLEEVE_MAX_CARD_HEIGHT;
            setIsTallWindow(previous => (previous === tall ? previous : tall));
        };
        updateTall();
        window.addEventListener('resize', updateTall);
        return () => window.removeEventListener('resize', updateTall);
    }, [queue.direction]);

    // An open sheet is the card in use too: it stands where the sleeve's song and line would be.
    // So is an open queue: it hangs off the card in use.
    const isIdle = useRemoteSleeve(!isLit && !sheet.isOpen && !queue.isOpen, reduceMotion, cardRef);
    // Idle puts the line where the keys were; expand the square cover sleeve only at compact height.
    const isSleeve = isIdle && presentation.expandCover && !isTallWindow;
    // The switch "text shade", off by default: without it the idle type stands on what is behind the window with only its thin shadow.
    const hasTextShade = prefs.backgroundMode === 'transparent' && presentation.textShade;
    useRemoteTextShade(hasTextShade, stageRef, textShadeRef, isSleeve);

    useEffect(() => {
        document.body.style.backgroundColor = 'transparent';
        document.documentElement.style.backgroundColor = 'transparent';
        document.body.style.overflow = 'visible';
        document.title = REMOTE_CONTROL_DOCUMENT_TITLE;
    }, []);

    // A focused control that leaves with the sheet or the queue sends no blur; without this the window would stay lit.
    useEffect(() => {
        if ((!sheet.isOpen || !queue.isShown) && !document.activeElement?.matches(':focus-visible')) {
            setHasKeyboardFocus(false);
        }
    }, [sheet.isOpen, queue.isShown]);

    const navigateTrack = (direction: 'prev' | 'next') => {
        handoff.recordNavIntent(direction);
        sendRemoteCommand({ type: direction === 'prev' ? 'previous' : 'next' });
    };

    const handleScrollSeek = (time: number) => {
        clock.previewSeek(time);
        clock.releaseSeek();
        sendRemoteCommand({ type: 'seek', time });
    };

    // Inline queue and "more" sheet share the card interior on tall windows: keep them mutually exclusive.
    const handleToggleSheet = () => {
        if (!sheet.isOpen && queue.isInline) {
            queue.close();
        }
        sheet.toggle();
    };
    const handleToggleQueue = () => {
        if (!queue.isOpen && sheet.isOpen && window.innerHeight >= REMOTE_QUEUE_INLINE_MIN_HEIGHT) {
            sheet.close();
        }
        queue.toggle();
    };

    return (
        <main
            className="remote-window"
            style={{
                '--remote-lyric-scale': String(prefs.fontScale),
                ...(queue.lockedCardHeight !== null
                    ? { '--remote-locked-card-height': `${queue.lockedCardHeight}px` }
                    : {}),
            } as React.CSSProperties}
            data-theme={snapshot.isDaylight ? 'light' : 'dark'}
            data-bg={prefs.backgroundMode}
            data-lit={isLit && !isIdle}
            data-idle={isIdle}
            data-sleeve={isSleeve}
            data-paused={snapshot.hasTrack && !isPlaying}
            data-sheet={sheet.isOpen}
            data-scroll={prefs.isScrollMode}
            data-queue-inline={queue.isInline}
            data-notitle={presentation.hideTitlebar || isDisplayOnly}
            data-queue={queue.direction ?? undefined}
            data-shifting={queue.isShifting}
            onFocus={event => setHasKeyboardFocus(event.target.matches(':focus-visible'))}
            onBlur={() => setHasKeyboardFocus(false)}
        >
            <div ref={cardRef} className="remote-card">
                <div className="remote-paper">
                    {prefs.backgroundMode === 'cover' && (
                        <>
                            <RemoteCoverFaces handoff={handoff} imageClassName="remote-wash" reduceMotion={reduceMotion} />
                            <div className="remote-wash-shade" />
                        </>
                    )}
                </div>

                <div className="remote-face" style={REMOTE_DRAG_STYLE}>
                    {hasTextShade && <div ref={textShadeRef} className="remote-cloud" data-empty="true" />}
                    {prefs.backgroundMode === 'transparent' && <div className="remote-glass" />}

                    <div ref={stageRef} className="remote-stage" aria-hidden={sheet.isOpen}>
                        <RemoteSongLine mode={(shownLine || queue.isInline) ? 'line' : 'card'} handoff={handoff} reduceMotion={reduceMotion} shade={hasTextShade} />
                        <RemoteOutgoingRecede handoff={handoff} reduceMotion={reduceMotion}>
                            {prefs.isScrollMode ? (
                                <RemoteLyricScrollBlock
                                    trackKey={snapshot.trackKey}
                                    lyrics={snapshot.hasTrack ? snapshot.lyrics : null}
                                    line={shownLine}
                                    isSinging={lyric.isSinging}
                                    subMode={prefs.effectiveSubMode}
                                    fallbackToRomanization={prefs.autoBothFallback}
                                    fontScale={prefs.fontScale}
                                    clock={clock}
                                    lyricOffsetSec={lyricOffsetSec}
                                    reduceMotion={reduceMotion}
                                    shade={hasTextShade}
                                    onSeek={primaryDisabled || isDisplayOnly || sheet.isOpen || queue.isInline
                                        ? undefined
                                        : handleScrollSeek}
                                />
                            ) : (
                                <RemoteLyricBlock
                                    line={shownLine}
                                    nextLine={lyricGivesWay ? null : lyric.nextLine}
                                    isSinging={lyric.isSinging}
                                    subtitleContentMode={snapshot.subtitleContentMode}
                                    layout={prefs.effectiveLyricLayout}
                                    fontScale={prefs.fontScale}
                                    clock={clock}
                                    lyricOffsetSec={lyricOffsetSec}
                                    reduceMotion={reduceMotion}
                                    shade={hasTextShade}
                                />
                            )}
                        </RemoteOutgoingRecede>
                    </div>

                    <AnimatePresence>
                        {sheet.isOpen && sheet.tab && (
                            <RemoteSheet
                                key="sheet"
                                tab={sheet.tab}
                                snapshot={snapshot}
                                alwaysOnTopSupported={presentation.alwaysOnTopSupported}
                                choices={choices}
                                primaryDisabled={primaryDisabled}
                                reduceMotion={reduceMotion}
                                onTabChange={sheet.setTab}
                                onClose={sheet.close}
                            />
                        )}
                        {!sheet.isOpen && queue.isInline && (
                            <RemoteQueue
                                key="queue-inline"
                                inline
                                items={snapshot.queue ?? []}
                                currentKey={snapshot.trackKey}
                                playingKey={snapshot.queuePlayingKey ?? null}
                                readOnly={Boolean(snapshot.queueReadOnly)}
                                disabled={snapshot.controlsDisabled}
                                query={queue.query}
                                onQueryChange={queue.setQuery}
                                reduceMotion={reduceMotion}
                            />
                        )}
                    </AnimatePresence>

                    <RemoteWindowTools
                        backgroundMode={prefs.backgroundMode}
                        alwaysOnTopSupported={presentation.alwaysOnTopSupported}
                        hideLyricTools={sheet.isOpen}
                        isScrollMode={prefs.isScrollMode}
                        subLyricMode={prefs.effectiveSubMode}
                        fontSizePx={prefs.fontSizePx}
                        onToggleScrollMode={prefs.toggleScrollMode}
                        onCycleSubLyricMode={prefs.cycleSubLyricMode}
                        onStepFontSize={prefs.stepFontSize}
                        onCycleBackgroundMode={prefs.cycleBackgroundMode}
                    />

                    <RemoteProgressLine
                        clock={clock}
                        duration={duration}
                        disabled={primaryDisabled || isDisplayOnly}
                        isTransitionGlowActive={handoff.isTransitionGlowActive}
                        seekLabel={t('ui.seek')}
                        onSeek={time => sendRemoteCommand({ type: 'seek', time })}
                    />

                    {!isDisplayOnly && (
                        <RemoteKeyRow
                            snapshot={snapshot}
                            clock={clock}
                            primaryDisabled={primaryDisabled}
                            isSheetOpen={sheet.isOpen}
                            isQueueOpen={queue.isOpen}
                            isExportBusy={exportBusy}
                            onToggleSheet={handleToggleSheet}
                            onToggleQueue={handleToggleQueue}
                            onNavigate={navigateTrack}
                        />
                    )}
                </div>

                <div className="remote-ring" />
            </div>

            <AnimatePresence>
                {!queue.isInline && queue.isShown && queue.direction && (
                    <RemoteQueue
                        key="queue"
                        direction={queue.direction}
                        height={queue.panelHeight}
                        items={snapshot.queue ?? []}
                        currentKey={snapshot.trackKey}
                        playingKey={snapshot.queuePlayingKey ?? null}
                        readOnly={Boolean(snapshot.queueReadOnly)}
                        disabled={snapshot.controlsDisabled}
                        query={queue.query}
                        onQueryChange={queue.setQuery}
                        reduceMotion={reduceMotion}
                    />
                )}
            </AnimatePresence>
        </main>
    );
};

export default RemoteControlApp;
