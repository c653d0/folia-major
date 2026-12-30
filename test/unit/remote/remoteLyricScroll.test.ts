import { describe, expect, it } from 'vitest';
import type { Line } from '../../../src/types';
import {
    clampRemoteLyricFontSize,
    cycleRemoteSubLyricMode,
    getRemoteLineSubText,
    parseRemoteLyricFontSize,
    parseStoredSubLyricOverride,
    REMOTE_LYRIC_FONT_SIZE_MAX,
    REMOTE_LYRIC_FONT_SIZE_MIN,
    resolveInitialRemoteSubLyricMode,
    resolveRemoteScrollWindow,
    serializeStoredSubLyricOverride,
    stepRemoteLyricFontSize,
} from '../../../src/components/remote/remoteLyricScroll';

// test/unit/remote/remoteLyricScroll.test.ts
// Verifies the remote window's multi-line scrolling lyric slot budget, sub-lyric cycle/storage, and font size stepping.

const makeLine = (index: number): Line => ({
    startTime: index * 4,
    endTime: index * 4 + 3.5,
    fullText: `line ${index}`,
    translation: `tr ${index}`,
    romanization: `ro ${index}`,
    words: [],
});

const LINES = Array.from({ length: 7 }, (_, index) => makeLine(index));

describe('remote sub-lyric cycle and storage', () => {
    it('cycles strictly off -> translation -> romanization -> off', () => {
        expect(cycleRemoteSubLyricMode('none')).toBe('translation');
        expect(cycleRemoteSubLyricMode('translation')).toBe('romanization');
        expect(cycleRemoteSubLyricMode('romanization')).toBe('none');
    });

    it('picks the requested secondary text and ignores duplicates of the lyric', () => {
        const line = makeLine(0);
        expect(getRemoteLineSubText(line, 'none')).toBeNull();
        expect(getRemoteLineSubText(line, 'translation')).toBe('tr 0');
        expect(getRemoteLineSubText(line, 'romanization')).toBe('ro 0');
        expect(getRemoteLineSubText({ fullText: 'same', translation: 'same', romanization: 'same' }, 'translation')).toBeNull();
        expect(getRemoteLineSubText({ fullText: 'jp', romanization: 'ro' }, 'translation', false)).toBeNull();
        expect(getRemoteLineSubText({ fullText: 'jp', romanization: 'ro' }, 'translation', true)).toBe('ro');
    });

    it('round-trips stored sub-lyric override with layout key and accepts legacy bare values', () => {
        const encoded = serializeStoredSubLyricOverride('romanization', '1|original+auto|original+auto');
        expect(parseStoredSubLyricOverride(encoded)).toEqual({
            mode: 'romanization',
            layoutKey: '1|original+auto|original+auto',
        });
        expect(parseStoredSubLyricOverride('translation')).toEqual({ mode: 'translation', layoutKey: null });
        expect(parseStoredSubLyricOverride('')).toBeNull();
        expect(parseStoredSubLyricOverride('invalid@x')).toBeNull();
    });

    it('derives the initial sub-lyric mode from remote layout and main-window subtitle mode', () => {
        expect(resolveInitialRemoteSubLyricMode({ pairs: 1, rows: ['original', 'auto', 'original', 'auto'] }, 'romanization')).toBe('romanization');
        expect(resolveInitialRemoteSubLyricMode({ pairs: 1, rows: ['original', 'auto', 'original', 'auto'] }, 'both')).toBe('translation');
        expect(resolveInitialRemoteSubLyricMode({ pairs: 1, rows: ['original', 'none', 'original', 'auto'] }, 'translation')).toBe('none');
        expect(resolveInitialRemoteSubLyricMode({ pairs: 1, rows: ['original', 'translation', 'original', 'auto'] }, 'none')).toBe('translation');
    });
});

describe('remote font size step', () => {
    it('steps by +1 / -1 px and clamps within min/max bounds', () => {
        expect(stepRemoteLyricFontSize(20, 1)).toBe(21);
        expect(stepRemoteLyricFontSize(20, -1)).toBe(19);
        expect(stepRemoteLyricFontSize(REMOTE_LYRIC_FONT_SIZE_MIN, -1)).toBe(REMOTE_LYRIC_FONT_SIZE_MIN);
        expect(stepRemoteLyricFontSize(REMOTE_LYRIC_FONT_SIZE_MAX, 1)).toBe(REMOTE_LYRIC_FONT_SIZE_MAX);
        expect(clampRemoteLyricFontSize(99)).toBe(REMOTE_LYRIC_FONT_SIZE_MAX);
        expect(parseRemoteLyricFontSize('24')).toBe(24);
        expect(parseRemoteLyricFontSize('bad')).toBeNull();
        expect(parseRemoteLyricFontSize('   ')).toBeNull();
    });
});

describe('remote scrolling lyric window', () => {
    it('shows only the active line when space cannot fit another line', () => {
        const result = resolveRemoteScrollWindow({
            lines: LINES,
            activeLine: LINES[3],
            containerHeight: 70,
            subMode: 'romanization',
        });
        expect(result.centered).toBe(false);
        expect(result.prevCount).toBe(0);
        expect(result.nextCount).toBe(0);
    });

    it('prioritizes the next line when there is only room for one extra line', () => {
        const result = resolveRemoteScrollWindow({
            lines: LINES,
            activeLine: LINES[3],
            containerHeight: 110,
            subMode: 'romanization',
        });
        expect(result.centered).toBe(false);
        expect(result.prevCount).toBe(0);
        expect(result.nextCount).toBe(1);
    });

    it('centers the active line and includes previous lines once room fits two or more extra lines', () => {
        const result = resolveRemoteScrollWindow({
            lines: LINES,
            activeLine: LINES[3],
            containerHeight: 160,
            subMode: 'romanization',
        });
        expect(result.centered).toBe(true);
        expect(result.prevCount).toBe(1);
        expect(result.nextCount).toBe(1);
    });

    it('shows more upcoming lines first when extra slot count is odd', () => {
        const result = resolveRemoteScrollWindow({
            lines: LINES,
            activeLine: LINES[3],
            containerHeight: 205,
            subMode: 'romanization',
        });
        expect(result.centered).toBe(true);
        expect(result.prevCount).toBe(1);
        expect(result.nextCount).toBe(2);
    });

    it('reduces visible slot count as font scale grows to avoid overlap', () => {
        const normal = resolveRemoteScrollWindow({
            lines: LINES,
            activeLine: LINES[3],
            containerHeight: 240,
            subMode: 'romanization',
            fontScale: 1,
        });
        const xlarge = resolveRemoteScrollWindow({
            lines: LINES,
            activeLine: LINES[3],
            containerHeight: 240,
            subMode: 'romanization',
            fontScale: 1.4,
        });
        expect(xlarge.prevCount + xlarge.nextCount).toBeLessThan(normal.prevCount + normal.nextCount);
    });

    it('shifts focusIndex via absolute index while preserving activeIndex on the playing line', () => {
        const browsed = resolveRemoteScrollWindow({
            lines: LINES,
            activeLine: LINES[3],
            containerHeight: 160,
            subMode: 'romanization',
            focusIndex: 5,
        });
        expect(browsed.activeIndex).toBe(3);
        expect(browsed.focusIndex).toBe(5);

        const clamped = resolveRemoteScrollWindow({
            lines: LINES,
            activeLine: LINES[3],
            containerHeight: 160,
            subMode: 'romanization',
            focusIndex: -99,
        });
        expect(clamped.focusIndex).toBe(0);
    });

    it('uses compact plain-line spacing when subMode is set but the song has no secondary lyrics', () => {
        const plainLines: Line[] = LINES.map(({ startTime, endTime, fullText, words }) => ({ startTime, endTime, fullText, words }));
        const plainResult = resolveRemoteScrollWindow({
            lines: plainLines,
            activeLine: plainLines[3],
            containerHeight: 110,
            subMode: 'translation',
        });
        expect(plainResult.hasSub).toBe(false);
        expect(plainResult.prevCount + plainResult.nextCount).toBeGreaterThanOrEqual(2);
    });
});
