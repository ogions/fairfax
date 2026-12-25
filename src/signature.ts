import { Block, RunStyle } from "@goldenrod-app/hyperion";

export class BlockSignature {
    components: RunSignature[] = [];

    private static readonly styleMap = new Map([
        ["fairfax-bold", RunStyle.Bold],
        ["fairfax-italic", RunStyle.Italic],
        ["fairfax-underline", RunStyle.Underline],
        ["fairfax-boneyard", RunStyle.Boneyard],
        ["fairfax-note", RunStyle.Note],
        ["fairfax-scenenumber", RunStyle.SceneNumber],
        ["fairfax-markup", RunStyle.Markup],
        ["fairfax-titlepagekey", RunStyle.TitlePageKey],
        ["fairfax-titlepagevalue", RunStyle.TitlePageValue],
    ]);

    constructor(source: HTMLElement | Block) {
        if (source instanceof HTMLElement) {
            this.sigFromLine(source);
        } else if (source instanceof Block) {
            this.sigFromBlock(source);
        }
    }

    sigFromLine(line: HTMLElement) {
        /*
         * In a well-formed line, the only child nodes are text nodes, <span>
         * elements, and possibly <br> elements (in a blank line). They should
         * also all be flat with no nested elements. If there's any kind of
         * irregularity, we don't actually need to reconcile it, since that
         * means the line needs to be rewritten anyway. That means this loop
         * can be quick and skip recursively dipping into anything.
         */
        for (let childNode of line.childNodes) {
            const styles: Set<RunStyle> = new Set();
            /*
             * If this is an element node (<span> or <br>), we need some
             * additional logic. But if it's a text node, there are no styles,
             * so we can go ahead and push directly.
             */
            if (childNode.nodeType === Node.ELEMENT_NODE) {
                const el = childNode as Element;
                if (el.tagName === "BR") {
                    /*
                     * A blank line will be processed with no runs by the
                     * parser. To match this, we just break on a <br> and push.
                     * Note that, again, if there do happen to be other
                     * elements after the <br>, the line is malformed and
                     * should be rewritten anyway.
                     */
                    break;
                } else if (el.tagName === "SPAN") {
                    /*
                     * Only if we have a span do we need to actually collect
                     * the styles by checking its classList. Classes like
                     * fairfax-centered, fairfax-dual, etc. are undefined in
                     * BlockSignature.styleMap and are therefore ignored.
                     */
                    for (const classString of el.classList) {
                        const style = BlockSignature.styleMap.get(classString);
                        if (style) styles.add(style);
                    }
                }
            }

            this.components.push(new RunSignature(
                styles,
                childNode.textContent?.length ?? 0
            ));
        }
    }

    sigFromBlock(block: Block) {
        for (const run of block.runs) {
            this.components.push(new RunSignature (
                run.styles,
                run.text.length
            ));

        }
    }

    matches(sig: BlockSignature): boolean {
        const a = this.components;
        const b = sig.components;
        /*
         * If length isn't the same (i.e. a different number of runs), it's an
         * automatic mismatch. Otherwise, we can iterate over both and compare
         * each runSignature.
         */
        if (a.length != b.length) return false;
        for (let i = 0; i < a.length; i++) {
            const [x, y] = [a[i], b[i]];
            if (x.length !== y.length) return false;
            if (!this.setsMatch(x.styles, y.styles)) return false;
        }
        return true;
    }

    setsMatch(a: Set<RunStyle>, b: Set<RunStyle>): boolean {
        return a.isSupersetOf(b) && b.isSupersetOf(a);
    }
}

export class RunSignature {
    styles: Set<RunStyle>;
    length: number;

    constructor(styles: Set<RunStyle>, length: number) {
        this.styles = styles;
        this.length = length;
    }
}
