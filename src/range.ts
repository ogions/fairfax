import { View } from "./view";

export class LineRange {
    start: HTMLElement;
    end: HTMLElement;

    constructor(start: HTMLElement, end: HTMLElement) {
        this.start = start;
        this.end = end;
    }

    startsOnOrBefore(range: LineRange): boolean {
        return (
            this.start === range.start ||
            !!(this.start.compareDocumentPosition(range.start) &
                Node.DOCUMENT_POSITION_FOLLOWING)
        );
    }

    endsOnOrAfter(range: LineRange): boolean {
        return (
            this.end === range.end ||
            !!(this.end.compareDocumentPosition(range.end) &
              Node.DOCUMENT_POSITION_PRECEDING)
        );
    }

    includesRange(range: LineRange): boolean {
        return (this.startsOnOrBefore(range) && this.endsOnOrAfter(range));
    }
}

/*
export class LineRange {

    start: number;
    end: number;

    constructor(start: number, end: number) {
        /* 
         * Ensure that the range is well-formed by flipping the start
         * and end parameters if the start is greater than the end.
        if (start <= end) {
            this.start = start;
            this.end = end;
        } else {
            this.start = end;
            this.end = start;
        }
    }

    overlaps(range: LineRange): boolean {
        return (
            this.start <= range.end &&
            range.start <= this.end
        );
    }

    includesRange(range: LineRange): boolean {
        return (
            this.start <= range.start &&
            this.end >= range.end
        );
    }

    neighborsRange(range: LineRange): boolean {
        return (
            this.start - range.end <= 1 ||
            range.start - this.end <= 1
        );
    }

    includesIndex(index: number): boolean {
        return (
            this.start <= index &&
            this.end >= index
        );
    }

    extend(range: LineRange): LineRange {
        const start = Math.min(this.start, range.start);
        const end = Math.max(this.end, range.end);
        return new LineRange(start, end);
    }
}
*/

export class LineRangeContext {
    
    nextLine: HTMLElement | null;
    previousLine: HTMLElement | null;

    isDocumentStart = false;
    isInDialogue = false;
    isInDualDialogue = false;
    nextLineIsBlank = true;
    previousLineIsBlank = true;

    constructor(range: LineRange, view: View) {
        this.previousLine = range.start.previousElementSibling as HTMLElement | null;
        this.nextLine = range.end.nextElementSibling as HTMLElement | null;
        this.gatherContext(view);
    }

    gatherContext(view: View) {
        if (this.previousLine) {
            if (!view.lineIsBlank(this.previousLine)) {
                /*
                 * If the previous line is not blank, we could be in dialogue /
                 * dual dialogue.
                 */
                this.previousLineIsBlank = false;
                this.isInDialogue = view.lineOpensDialogue(this.previousLine);
                this.isInDualDialogue = view.lineIsInDualDialogue(this.previousLine);
            }
        } else {
            // If there's no previous line, we're at the start of the document.
            this.isDocumentStart = true;
        }
        /*
         * If there is a next line, we check if it's blank. If not, we're at
         * the end of the document, which we treat like a blank line.
         */
        this.nextLineIsBlank = this.nextLine ? view.lineIsBlank(this.nextLine) : true;
    }
}

export class Position {

    line: number = 0;
    char: number = 0;

    constructor(view: View, node: Node, offset: number) {
        const line = view.getLineElementFrom(node);
        if (!line) return;

        const lineIndex = view.getLineIndex(line);
        if (lineIndex === undefined) return;

        this.line = lineIndex;
        
        /* 
         * We need to make sure the anchor is a direct child of the line
         * element so that we'll find it when we iterate over child nodes.
         */
        if (node.parentElement?.tagName === "SPAN") {
            node = node.parentElement;
        }
        
        const childNodes = Array.from(line.childNodes);
        
        /* 
         * In some cases, the target might be the line element itself, so we
         * take the combined offset of all previous nodes.
         */
        if (node.nodeName === "DIV") {
            this.char = this.sumNodeLengths(
                childNodes,
                0,
                offset
            );
            return;
        }
        
        /*
         * Otherwise we sum the length of every node up to the anchor node and
         * add the anchorOffset to get the final character count.
         */
        this.char = this.sumNodeLengths(
            childNodes,
            0,
            childNodes.indexOf(node as ChildNode)
        ) + offset; 
    }
    
    sumNodeLengths(nodes: ChildNode[], start: number, end: number) {
        return nodes.slice(start, end).reduce((sum, node) =>
            node.textContent ? sum + node.textContent.length : sum,
            0
        );
    }

    matches(position: Position) {
        return (
            this.line === position.line &&
            this.char === position.char
        );
    }
}

export class PositionRange {
    start: Position;
    end: Position;

    constructor(a: Position, b: Position) {
        if (a.line < b.line || (a.line === b.line && a.char <= b.char)) {
            this.start = a;
            this.end = b;
        } else {
            this.start = b;
            this.end = a;
        }
    }
}
