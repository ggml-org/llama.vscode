/**
 * Turns the raw answer of a "modify this code" chat completion into the text
 * that may be written back to the file.
 *
 * Pure (no `vscode`), so the rules below have one testable home instead of
 * being copied into every caller that edits a file with AI
 * (`file-editor.ts` edits many files in a batch, `text-editor.ts` edits the
 * current selection).
 */

/** The subset of `LlamaChatResponse.choices[0]` this module reads. */
export interface ChatEditChoice {
    message?: { content?: string | null };
    finish_reason?: string | null;
}

export type ChatEditResult =
    | { ok: true, content: string }
    | { ok: false, reason: 'no_content' | 'truncated' | 'error', finishReason?: string };

/** Length of the backtick run of a line that is only a fence (```), 0 otherwise. */
const bareFenceLength = (line: string): number => {
    const trimmed = line.trim();
    return /^`{3,}$/.test(trimmed) ? trimmed.length : 0;
}

/**
 * True when `lines` does not leave a code fence open. A closing fence is a bare
 * run of backticks at least as long as the run that opened the block, so the
 * fences of an example nested inside a longer wrapper do not close the wrapper.
 */
const isFenceBalanced = (lines: string[]): boolean => {
    let openLength = 0;
    for (const line of lines) {
        const bare = bareFenceLength(line);
        if (openLength === 0) {
            const opening = line.trim().match(/^(`{3,})[^`]*$/);
            if (opening) {
                openLength = opening[1].length;
            }
        } else if (bare >= openLength) {
            openLength = 0;
        }
    }
    return openLength === 0;
}

/**
 * Removes a markdown code fence the model wrapped its answer in.
 *
 * A Markdown file may itself begin or end with a code example, so a fence line
 * at the edge of the answer is not a wrapper by itself: a wrapper opens on the
 * first line and its body never leaves a fence open. Only then are the opening
 * line and the matching closing line dropped (the closing line may be missing,
 * since some providers omit it). Every other answer - a document that starts or
 * ends with an example, an answer with no fence at all, a single line that only
 * looks like a fence - is returned unchanged.
 */
export const stripMarkdownFenceLines = (input: string): string => {
    const lines = input.split('\n');

    const opening = lines[0].trim().match(/^(`{3,})[^`]*$/);
    if (!opening) {
        return input;
    }

    const closing = lines[lines.length - 1].trim();
    const closingIsBareFence = bareFenceLength(closing) >= opening[1].length;
    // A closing line that is not a fence at all means the provider omitted it,
    // and the answer then ends with code that must be kept.
    const closingIsMissing = !closingIsBareFence && !closing.startsWith('```');
    if (!closingIsBareFence && !closingIsMissing) {
        return input;
    }

    // Only drop the last line when it is the closing fence.
    const body = lines.slice(1, closingIsBareFence ? lines.length - 1 : lines.length);
    if (!isFenceBalanced(body)) {
        return input;
    }
    return body.join('\n');
}

/**
 * Line ending (and BOM) of the original file, re-applied to the AI answer.
 *
 * Models answer with LF line endings and no BOM, so writing the answer back
 * verbatim turned every edit of a CRLF or BOM file into a mixed-format file.
 * The dominant line ending wins, so a file with one stray LF stays CRLF.
 */
export const restoreFileFormat = (content: string, original: string): string => {
    const crlfCount = original.split("\r\n").length - 1;
    const lineCount = original.split("\n").length - 1;
    const eol = crlfCount * 2 > lineCount ? "\r\n" : "\n";
    const bom = original.charCodeAt(0) === 0xFEFF ? "\uFEFF" : "";
    return bom + content.split(/\r?\n/).join(eol);
}

export const stripBOM = (content: string): string =>
    content.charCodeAt(0) === 0xFEFF ? content.slice(1) : content;

/**
 * Decides whether a chat edit completion may be written to the file at all.
 *
 * A server that hits the token or the context limit still answers HTTP 200:
 * `finish_reason` is `length` (llama.cpp also reports `truncated: true`) and
 * the content stops mid-file. Writing it would silently replace the file with
 * a partial copy, so such a completion is skipped. The same goes for a failed
 * turn (`finish_reason: 'error'`), which carries no answer even when the
 * content is non-empty (see `createErrorResponse()` in `llama-server.ts`).
 *
 * A server that does not report `finish_reason` at all is treated as complete:
 * there is no signal to act on.
 */
export const resolveChatEditRequest = (choice: ChatEditChoice | undefined): ChatEditResult => {
    const finishReason = choice?.finish_reason?.toLowerCase().trim();
    if (finishReason === 'length') return { ok: false, reason: 'truncated', finishReason };
    if (finishReason && finishReason !== 'stop' && finishReason !== 'eos' && finishReason !== 'end_of_turn') {
        return { ok: false, reason: 'error', finishReason };
    }
    const content = choice?.message?.content;
    if (!content) return { ok: false, reason: 'no_content', finishReason };
    return { ok: true, content };
}

/**
 * Content to write back to `originalText`, or `{ ok: false }` when the
 * completion must be skipped (see `resolveChatEditRequest()`).
 *
 * The answer is trimmed (models wrap it in blank lines) and a markdown fence
 * added by the model is removed. The result then gets the format of the
 * original file back: its line endings, its BOM, and - when the original ended
 * with a newline - exactly one trailing newline, since `.trim()` drops it.
 */
export const buildChatEditContent = (
    choice: ChatEditChoice | undefined,
    originalText: string
): ChatEditResult => {
    const resolved = resolveChatEditRequest(choice);
    if (!resolved.ok) return resolved;

    let edited = stripMarkdownFenceLines(stripBOM(resolved.content).trim()).trim();
    // A fence-only answer (or one that was just a BOM) leaves nothing to write:
    // an empty result would blank the file.
    if (!edited) return { ok: false, reason: 'no_content', finishReason: choice?.finish_reason ?? undefined };
    // A fenced answer keeps its trailing newline inside the fence, so whether
    // the file gets one is decided by the original file only.
    if (/\r?\n$/.test(originalText)) {
        edited += '\n';
    }
    return { ok: true, content: restoreFileFormat(edited, originalText) };
}
