import React, { useEffect, useMemo, useRef } from 'react';
import type { Line } from '../../types';
import { buildRemoteLyricSegments, type RemoteLyricSegment } from './remoteLyricText';
import type { RemoteClock } from './useRemoteClock';

// src/components/remote/RemoteTimedLineText.tsx
// Shared word-by-word lyric fill renderer used by both the default and scrolling remote lyric views.

const WHITESPACE_ONLY = /^\s+$/;

export const renderRemoteLyricSegments = (
    segments: RemoteLyricSegment[],
    line: Line,
    setNode?: (index: number, node: HTMLSpanElement | null) => void,
) => {
    if (segments.length === 0) {
        return <span className="remote-lyric__whole">{line.fullText}</span>;
    }

    return segments.map((segment, index) => {
        if (!segment.timed && WHITESPACE_ONLY.test(segment.text)) {
            return <React.Fragment key={index}>{segment.text}</React.Fragment>;
        }
        return (
            <span
                key={index}
                ref={setNode ? node => setNode(index, node) : undefined}
                className={segment.timed ? 'remote-lyric__word' : 'remote-lyric__gap'}
            >
                {segment.text}
            </span>
        );
    });
};

type RemoteTimedLineTextProps = {
    line: Line;
    clock: RemoteClock;
    lyricOffsetSec: number;
};

const RemoteTimedLineText: React.FC<RemoteTimedLineTextProps> = ({ line, clock, lyricOffsetSec }) => {
    const segments = useMemo(() => buildRemoteLyricSegments(line), [line]);
    const nodesRef = useRef<Array<HTMLSpanElement | null>>([]);

    useEffect(() => {
        const painted: number[] = [];
        const paint = () => {
            const time = clock.getTime() - lyricOffsetSec;
            segments.forEach((segment, index) => {
                const node = nodesRef.current[index];
                if (!node) {
                    return;
                }

                const span = segment.endTime - segment.startTime;
                const fill = segment.timed && span > 0
                    ? Math.round(Math.max(0, Math.min(1, (time - segment.startTime) / span)) * 1000) / 10
                    : (time >= segment.startTime ? 100 : 0);
                if (painted[index] === fill) {
                    return;
                }
                painted[index] = fill;
                node.style.setProperty('--remote-fill', `${fill}%`);
            });
        };

        paint();
        return clock.subscribe(paint);
    }, [segments, clock, lyricOffsetSec]);

    return (
        <>
            {renderRemoteLyricSegments(segments, line, (index, node) => {
                nodesRef.current[index] = node;
            })}
        </>
    );
};

export default RemoteTimedLineText;
