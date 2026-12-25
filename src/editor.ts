import { Parser, ParserContext } from "@goldenrod-app/hyperion";
import { EditorHistory } from "./history";
import { MultilineManager } from "./multiline";
import { LineRange, LineRangeContext } from "./range";
import { SelectionInfo } from "./selection";
import { View } from "./view";

export class EditorOptions {
    smartSpacing: boolean;
    smartTab: boolean;
    
    constructor(options: Partial<EditorOptions>) {
        this.smartSpacing = options.smartSpacing ?? false;
        this.smartTab = options.smartTab ?? false;
    }
}

export class Editor {
    options: EditorOptions;
    parser: Parser;

    container: HTMLElement;
    view: View;

    history: EditorHistory;
    mlManager: MultilineManager;

    lineCount = 0;
    documentTitle: string | undefined;

    constructor(
        container: HTMLElement,
        options: Partial<EditorOptions> = {}
    ) {
        this.options = new EditorOptions(options);
        this.parser = new Parser({
            anticipateCharacter: this.options.smartSpacing
        });

        this.container = container;
        this.setupContainer();
        this.view = new View(container);

        this.history = new EditorHistory(this);
        this.mlManager = new MultilineManager(this.view);

    }

    setupContainer() {
        this.container.setAttribute("contenteditable", "true");
        this.container.addEventListener("input", (e) => {
            this.handleInput(e as InputEvent);
        });
        if (this.options.smartTab) {
            this.container.addEventListener("keydown", (e) => {
                if (e.key === "Tab") return;
            });
        }
    }

    handleInput(e: InputEvent) {
        // Ignore composition events to avoid re-rendering/duplicating text
        if (e.inputType === "insertCompositionText") {
            return;
        }

        /*
         * Capture the document Selection and the active line, which will be
         * reused multiple times in later processing.
         */
        const selInfo = new SelectionInfo(this.view);
        if (!selInfo.activeLine) return;

        if (e.inputType === "insertFromPaste") {
            if (selInfo.selection) {
                this.updateLine(
                    selInfo.activeLine,
                    selInfo,
                    true,
                    selInfo.selection.focusOffset
                );
            }
            return;
        }

        // If smart spacing is turned on, we may need to insert an extra line.
        if (e.inputType === "insertParagraph" && this.options.smartSpacing) {
            this.view.smartSpace(selInfo.activeLine);
        }

        this.updateLine(selInfo.activeLine, selInfo);
    }

    updateLine(
        line: HTMLElement,
        selInfo: SelectionInfo,
        forceRewrite: boolean = false,
        pasteOffset?: number
    ) {
        this.updateRange(
            new LineRange(line, line),
            selInfo,
            forceRewrite,
            pasteOffset
        );
    }

    updateRange(
        range: LineRange,
        selInfo: SelectionInfo,
        forceRewrite: boolean = false,
        pasteOffset?: number
    ) {

        /*
        if (this.options.smartSpacing) {
            let overlap;
            for (const anticipatedRange of this.view.anticipated) {
                overlap = range.extend(anticipatedRange);
            }
            this.view.anticipated = [];
            if (overlap) {
                this.updateRange(overlap, true);
                return;
            }
        }
        */

        const lines = this.view.getLinesInRange(range);
        const text = this.view.getTextInLines(lines);
        const context = new LineRangeContext(range, this.view);
        
        /* 
         * Copying and pasting sometimes adds an unwanted line break element
         * following the pasted text. We check if this is the case, and if so,
         * remove it and redo the update.
         */
        if (context.nextLine && context.nextLine.tagName === "BR") {
            context.nextLine.remove();
            this.updateRange(range, selInfo, forceRewrite, pasteOffset);
            return;
        }

        /* 
         * We feed context as options into the parser. We also need to save
         * the classes of the first and last lines so we can compare them to
         * the updated classes later.
         */
        const parserContext = new ParserContext({
            isDocumentStart: context.isDocumentStart,
            isInDialogue: context.isInDialogue,
            isInDualDialogue: context.isInDualDialogue,
            nextLineIsBlank: context.nextLineIsBlank,
            previousLineIsBlank: context.previousLineIsBlank
        });
        const [firstLineInitialClass, lastLineInitialClass] = this.view.getOuterLineClasses(range);

        const hyperionDocument = this.parser.parse(text, parserContext);
        this.mlManager.processRange(hyperionDocument, range);
        this.view.updateLines(
            lines,
            hyperionDocument.blocks,
            forceRewrite,
            selInfo,
            this.options.smartSpacing,
            pasteOffset
        );

        /*
         * If we've changed the number of lines in any way (adding, deleting,
         * cutting, pasting, etc.), then we need to update all of the multiline
         * structures that follow the altered range to reflect that. 
        const difference = this.container.childElementCount - this.lineCount;
        this.lineCount = this.container.childElementCount;
        if (difference !== 0) {
            const updateStart = difference > 0 ? range.start - difference : range.start;
            this.mlManager.updateAfter(updateStart, difference);
        }
         */

        /* 
         * If this range overlaps with any active multiline ranges, then we
         * should combine that range with this one and parse the whole thing.
        const overlap = this.mlManager.multilinesOverlap(range);
        if (overlap && shouldRewrite) {
            this.updateRange(range.extend(overlap), true);
            return;
        }
         */

        /* 
         * Collect the updated class names of the first and last lines. If they
         * changed as a result of parsing, then we reparse the surrounding
         * lines as well.
         */
        const [firstLineEndClass, lastLineEndClass] = this.view.getOuterLineClasses(range);
        if (
            firstLineInitialClass != firstLineEndClass ||
            lastLineInitialClass != lastLineEndClass
        ) {
            this.updateNeighbors(context, selInfo);
        }
        
        this.updateTitle(hyperionDocument.titlePage.get("Title"));
    }

    updateNeighbors(context: LineRangeContext, selInfo: SelectionInfo) {
        /*
         * We need to check if neighboring lines have been affected by the
         * update. If they're blank, they won't be, so we can skip it.
         */
        if (context.nextLine && !context.nextLineIsBlank) {
            this.updateLine(context.nextLine, selInfo);
        }
        if (context.previousLine && !context.previousLineIsBlank) {
            this.updateLine(context.previousLine, selInfo);
        } 
    }

    updateTitle(newTitle: string | undefined) {
        if (this.documentTitle !== newTitle) {
            this.documentTitle = newTitle;
        }
    }

    undo() {
        this.history.undo();
        this.container.dispatchEvent(new InputEvent(
            "input",
            { inputType: "historyUndo" }
        ));
    }

    redo() {
        this.history.redo();
        this.container.dispatchEvent(new InputEvent(
            "input",
            { inputType: "historyRedo" }
        ));
    }

    load(content: string) {
        const parserContext = new ParserContext({
            isDocumentStart: true,
            isInDialogue: false,
            isInDualDialogue: false,
            nextLineIsBlank: true,
            previousLineIsBlank: true
        });
        const hyperionDocument = this.parser.parse(content, parserContext);
        
        this.view.resetContainer();
        const selInfo = new SelectionInfo(this.view);
        if (!selInfo.activeLine) return;
        // this.mlManager.processRange(hyperionDocument, range);
        this.view.updateLines(
            [selInfo.activeLine],
            hyperionDocument.blocks,
            true,
            selInfo,
            this.options.smartSpacing
        );

        this.updateTitle(hyperionDocument.titlePage.get("Title"));
    }

    getContent(): string {
        const lines = Array.from(this.container.children)
            .map((e) => e as HTMLElement);
        return this.view.getTextInLines(lines);
    }
}
