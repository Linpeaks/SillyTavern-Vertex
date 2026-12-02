/**
 * Visit decoded SSE line fragments once, including CRLF split across reads.
 * The caller owns the line buffer so diagnostics can discard oversized events.
 * @template T
 * @param {(text: string) => void} append
 * @param {(context: T) => void} endLine
 */
export function createSseLineReader(append, endLine) {
    let first = true;
    let afterCR = false;
    const breaks = /\r\n|[\r\n]/g;
    return (text, context) => {
        if (!text) return;
        const skipFirst = (first && text[0] === '\uFEFF') || (afterCR && text[0] === '\n');
        first = false;
        afterCR = text.endsWith('\r');
        let start = skipFirst ? 1 : 0;
        breaks.lastIndex = start;
        for (let match = breaks.exec(text); match; match = breaks.exec(text)) {
            if (match.index > start) append(text.slice(start, match.index));
            endLine(context);
            start = breaks.lastIndex;
        }
        if (start < text.length) append(text.slice(start));
    };
}
