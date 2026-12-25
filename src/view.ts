import { Block, BlockType, RunStyle } from "@goldenrod-app/hyperion";
import { LineRange, LineRangeContext } from "./range";
import { SelectionInfo, InlineSelection } from "./selection";
import { BlockSignature } from "./signature" 

export class View {

    container: HTMLElement;
    anticipated: Set<HTMLElement> = new Set();

    private static readonly blockMap = new Map([
        [BlockType.BlankLine, "fairfax-blankline"],
        [BlockType.Action, "fairfax-action"],
        [BlockType.SceneHeading, "fairfax-sceneheading"],
        [BlockType.Character, "fairfax-character"],
        [BlockType.Dialogue, "fairfax-dialogue"],
        [BlockType.Parenthetical, "fairfax-parenthetical"],
        [BlockType.Lyric, "fairfax-lyric"],
        [BlockType.Transition, "fairfax-transition"],
        [BlockType.PageBreak, "fairfax-pagebreak"],
        [BlockType.SectionHeading, "fairfax-sectionheading"],
        [BlockType.Synopsis, "fairfax-synopsis"],
        [BlockType.TitlePage, "fairfax-titlepage"]
    ]);

    private static readonly styleMap = new Map([
        [RunStyle.Bold, "fairfax-bold"],
        [RunStyle.Italic, "fairfax-italic"],
        [RunStyle.Underline, "fairfax-underline"],
        [RunStyle.Boneyard, "fairfax-boneyard"],
        [RunStyle.Note, "fairfax-note"],
        [RunStyle.SceneNumber, "fairfax-scenenumber"],
        [RunStyle.Markup, "fairfax-markup"],
        [RunStyle.TitlePageKey, "fairfax-titlepagekey"],
        [RunStyle.TitlePageValue, "fairfax-titlepagevalue"]
    ]);

    constructor(container: HTMLElement) {
        this.container = container;
        this.resetContainer();
    }

    newBlankLine(): HTMLElement {
        const line = document.createElement("div");
        line.innerHTML = "<br>";
        return line;
    }

    resetContainer() {
        const line = this.newBlankLine();
        this.container.replaceChildren(line);
        document.getSelection()?.setPosition(line);
    }

    nodeIsLine(node: Node): boolean {
        return (node.nodeName === "DIV" &&
            node.parentNode &&
            node.parentNode === this.container)
            ?? false;
    }
    
    getLineElementFrom(node: Node): HTMLElement | undefined {
        if (this.nodeIsLine(node)) {
            return node as HTMLElement;
        } else {
            const parent = node.parentNode;
            if (!parent) return;
            return this.getLineElementFrom(parent);
        }
    }

    getActiveLineFrom(sel: Selection, focus: Node): HTMLElement | undefined {
        return this.getLineElementFrom(focus) ??
            this.tryRepairActiveLine(sel, focus);
    }

    tryRepairActiveLine(sel: Selection, focus: Node): HTMLElement | undefined {
        if (this.container.querySelectorAll("div").length === 0) {
            /* 
             * If there are no child lines in the main container, then we need
             * to reset the container to have one empty line element. This
             * prevents the document from becoming malformed.
             */
            this.resetContainer();
            const line = this.container.firstElementChild;
            return line ? line as HTMLElement : undefined;
        } else if (focus === this.container) {
            /*
             * Sometimes, a cut (i.e. via CTRL+X) will delete the active line
             * element and replace it with an empty text node <br>. We'll
             * replace that text node with a blank line if that's the case.
             */
            const textNode = this.container.childNodes[sel.anchorOffset];
            if (textNode && textNode.nodeName === "BR") {
                const newLine = this.newBlankLine();
                this.container.replaceChild(newLine, textNode);
                sel.setPosition(newLine);
                return newLine;
            }
        }
    }

    getLineIndex(line: HTMLElement): number | undefined {
        for (let i = 0; i < this.container.childElementCount; i++) {
            if (this.container.children[i] === line) return i;
        }
    }

    getLineAt(index: number): HTMLElement | undefined {
        return this.container.children[index] as HTMLElement;
    }

    getLinesInRange(range: LineRange): HTMLElement[] {
        const lines: HTMLElement[] = [];
        let line: HTMLElement | null = range.start;
        while (line) {
            lines.push(line);
            if (line === range.end) break;
            line = line.nextElementSibling as HTMLElement | null;
        }
        return lines;
    }

    getTextInLines(lines: HTMLElement[]): string {
        return lines
        .map((l) => this.getTextInLine(l))
        .join("\n");
    }

    getTextInLine(line: HTMLElement): string {
        let text = "";
        for (const childNode of line.childNodes) {
            /* 
             * In the case of a copy/paste (or other hypothetical document
             * malformation), we could have line elements nested inside of each
             * other. The parser will rewrite these correctly as long as we 
             * collect the text with newlines included between those sub-
             * elements.
             *
             * We could also have line break elements <br> in non-blank lines,
             * depending on how the browser engine handles newlines, so we take
             * those into consideration as well.
             */
            if (childNode.nodeName === "DIV") {
                /* 
                 * If the child node is another line, we recursively add its
                 * text contents to the collected text. 
                 */
                text += this.getTextInLine(childNode as HTMLElement);
                /*
                 * If the next child node is also a sub-line, rather than a
                 * text node or a line break, then we also add a newline to
                 * separate them.
                 */
                if (childNode.nextSibling?.nodeName === "DIV") {
                    text += "\n";
                }
            } else if (childNode.nodeName === "BR" && childNode.nextSibling) {
                /*
                 * A line break element <br> could represent a blank line (if
                 * it's by itself) or a true line break (if it's a sub-line with
                 * some nested content following it). We check and handle the
                 * latter case by adding a newline.
                 */
                text += "\n";
            } else {
                /*
                 * In the normal case, we can just take the textContent of the
                 * node. Rendered DOM text is always authoritative.
                 */
                text += childNode.textContent;
            }
        }
        return text;
    }

    updateLines(
        lines: HTMLElement[],
        blocks: Block[],
        forceRewrite: boolean,
        selInfo: SelectionInfo,
        smartSpacing: boolean,
        pasteOffset?: number,
    ) {
        let moveSelectionToEnd = false;
        let inlineSel;
        let i = 0;
        let prevLine;
        for (const block of blocks) {
            let line;
            if (i < lines.length) {
                line = lines[i];
            } else {
                /*
                 * If there are more blocks than there are lines in the range,
                 * we need to create new line elements.
                 */
                line = this.newBlankLine();
                prevLine?.after(line);
                forceRewrite = true;

                /*
                 * We'll also need to set a flag to move the selection/cursor
                 * to one of those new, well-formed elements after they've all
                 * been created.
                 */
                moveSelectionToEnd = true;
            }
            /*
             * Most edits don't require a DOM re-render, so we want to avoid
             * that unless it's actually needed.
             */
            if (forceRewrite || this.shouldRewrite(line, block)) {
                /*
                 * If we are rewriting the line, then we'll need to reposition
                 * the selection afterwards. We try to save its offset here
                 * with an InlineSelection object, which will also handle
                 * repositioning.
                 */
                inlineSel = (selInfo.selection && selInfo.focusNode) ?
                    new InlineSelection(
                        this,
                        selInfo.focusNode,
                        selInfo.selection.focusOffset
                    ) :
                    undefined;

                this.writeLine(line, block);
                /*
                 * If we just rewrote the active line, we replace the cursor
                 * now before moving on.
                 */
                if (line === selInfo.activeLine) inlineSel?.renderIn(line);
            }

            // However, we always want to compute the line's class regardless.
            this.classLine(line, block, smartSpacing, selInfo.activeLine);

            i++;
            prevLine = line;
        }

        /* 
         * If there are more lines in the range than there are blocks, we need
         * to delete the remaining line elements from the DOM.
         */
        while (i < lines.length) {
            lines[i].remove();
            i++;
        }

        /*
         * Logic for replacing the cursor. inlineSel is only defined if the
         * line was rewritten, so this all gets skipped if it's not needed.
         */
        if (inlineSel &&
            prevLine &&
            moveSelectionToEnd &&
            pasteOffset !== undefined
           ) {
            /*
             * In the case of an insertion that created new line elements, we need
             * to move the selection to the end of the last one. Happily,
             * prevLine will always refer to that last line element.
             */
            inlineSel.offset.char = pasteOffset;
            inlineSel.renderIn(prevLine);
        };

    }

    shouldRewrite(
        line: HTMLElement,
        block: Block
    ): boolean {
        /*
         * To check if a line element needs to be rewritten, we compare the
         * parsed and currently rendered inline styles via BlockSignature
         * objects. We only need to re-render if they don't match.
         */
        const lineSig = new BlockSignature(line);
        const blockSig = new BlockSignature(block);
       return (!lineSig.matches(blockSig));
    }


    writeLine(line: HTMLElement, block: Block) {
        const fragment = new DocumentFragment();
        for (let run of block.runs) {
            if (run.styles.size === 0) {
                fragment.append(new Text(run.text));
            } else {
                const span = document.createElement("span");
                span.textContent = run.text;
                for (let style of run.styles) {
                    const runClass = View.styleMap.get(style);
                    if (runClass) span.classList.add(runClass);
                }
                fragment.append(span);
            }
        }
        line.replaceChildren(fragment);
            
        // If the line is blank, we keep a line break node.
        if (line.textContent === "") {
            line.replaceChildren(document.createElement("br"));
        }
    }
    
    classLine(
        line: HTMLElement,
        block: Block,
        smartSpacing: boolean,
        activeLine: HTMLElement | undefined,
    ) {
        /*
         * Always class each line according to block type. We fall back on
         * action if there's an issue for some reason.
         */
        let lineClass = View.blockMap.get(block.type) ?? "fairfax-action";

        /*
         * However, if smartSpacing is turned on, we need to check if the block
         * could be a character or dialogue and reclassify as needed.
         */
        if (smartSpacing && line === activeLine) {
            if (block.couldBeChar) {
                lineClass = "fairfax-character";
                /*
                 * We also need to mark this element as provisonally classed so that
                 * we can come back and reclass it once it's no longer active.
                 */
                this.anticipated.add(line);
            } else if (block.type === BlockType.BlankLine && line.previousElementSibling?.classList.contains("fairfax-character")) {
                lineClass = "fairfax-dialogue";
                this.anticipated.add(line);
            } 
        }

        if (block.centered) {
            lineClass += " fairfax-centered";
        }
        if (block.isDual) {
            lineClass += " fairfax-dual";
        }

        // Update the DOM if needed.
        if (line.className != lineClass) line.className = lineClass;
    }

    isActiveInOrAfter(line: HTMLElement, activeLine: HTMLElement | undefined) {
        if (!activeLine) return false;
        return line === activeLine ||
            line.nextElementSibling === activeLine;
    }

    smartSpace(line: HTMLElement) {
        const prevLine = line.previousElementSibling;
        const nextLine = line.nextElementSibling;
        if (!prevLine) return;
        if (this.shouldSingleSpace(prevLine, nextLine)) {
            return;
        }
        line.before(this.newBlankLine());
    }
    
    shouldSingleSpace(prevLine: Element, nextLine: Element | null): boolean {
        const prev = prevLine.classList.contains("fairfax-blankline") ||
            prevLine.classList.contains("fairfax-character") ||
            prevLine.classList.contains("fairfax-parenthetical") ||
            prevLine.classList.contains("fairfax-lyric") ||
            prevLine.classList.contains("fairfax-titlepage") ||
            (prevLine.classList.contains("fairfax-dialogue") &&
             this.anticipated.has(prevLine as HTMLElement));
        
        const next = nextLine ?
            !nextLine.classList.contains("fairfax-blankline") :
            false;

        return prev || next;
    }

    // Some utility functions to keep DOM interactions contained to the View.

    getOuterLineClasses(range: LineRange): [string, string] {
        return [range.start.className, range.end.className];
    }

    lineIsBlank(line: HTMLElement): boolean {
        return line.classList.contains("fairfax-blankline");
    }

    lineOpensDialogue(line: HTMLElement): boolean {
        return line.classList.contains("fairfax-character") ||
            line.classList.contains("fairfax-dialogue") ||
            line.classList.contains("fairfax-parenthetical");
    }

    lineIsInDualDialogue(line: HTMLElement): boolean {
        return line.classList.contains("fairfax-dual");
    }

    lineIsDualCharacter(line: HTMLElement): boolean {
        return line.classList.contains("fairfax-character") &&
            line.classList.contains("fairfax-dual");
    }
}
