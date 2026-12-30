import {Application} from "./application";
import { LlamaResponse } from "./types";
import vscode from "vscode";
import {Utils} from "./utils";
import { isAxiosError } from "axios";

interface CompletionDetails {
    completions: string[];
    position: vscode.Position;
    inputPrefix: string;
    inputSuffix: string;
    prompt: string;
    complIndex: number;
}

export class Completion {
    private app: Application
    private isRequestInProgress = false
    // Speculative requests can cache raw text, while displayed candidates are
    // already normalized. Tracking array identity avoids stale flags on eviction.
    private normalizedCache = new WeakSet<string[]>();
    isForcedNewRequest = false
    lastCompletion: CompletionDetails = {completions: [], complIndex: 0, position: new vscode.Position(0, 0), inputPrefix: "", inputSuffix: "", prompt: ""};

    constructor(application: Application) {
        this.app = application;
    }

    // Class field is used instead of a function to make "this" available
    getCompletionItems = async (document: vscode.TextDocument, position: vscode.Position, context: vscode.InlineCompletionContext, token: vscode.CancellationToken): Promise<vscode.InlineCompletionList | vscode.InlineCompletionItem[] | null> => {
        let group = "GET_COMPLETION_" + Date.now();
        if (!this.app.configuration.auto && context.triggerKind == vscode.InlineCompletionTriggerKind.Automatic) {
            this.app.logger.addEventLog(group, "MANUAL_MODE_AUTOMATIC_TRIGGERING_RETURN", "")
            return null;
        }

        // Debounce: wait for the user to pause typing before hitting the backend
        if (context.triggerKind == vscode.InlineCompletionTriggerKind.Automatic && this.app.configuration.debounce_ms > 0) {
            await Utils.delay(this.app.configuration.debounce_ms);
            if (token.isCancellationRequested) {
                this.app.logger.addEventLog(group, "DEBOUNCE_CANCELLATION_RETURN", "")
                return null;
            }
        }

        // Start only if the previous request is finiched
        while (this.isRequestInProgress) {
            await Utils.delay(this.app.configuration.DELAY_BEFORE_COMPL_REQUEST);
            if (token.isCancellationRequested) {
                this.app.logger.addEventLog(group, "CANCELLATION_TOKEN_RETURN", "waiting")
                return null;
            }
        }
        this.isRequestInProgress = true // Just before leaving the function should be set to false
        this.app.extraContext.lastComplStartTime = Date.now();

        // Gather local context
        const prefixLines = Utils.getPrefixLines(document, position, this.app.configuration.n_prefix);
        const suffixLines = Utils.getSuffixLines(document, position, this.app.configuration.n_suffix);
        const lineText = document.lineAt(position.line).text
        const cursorIndex = position.character;
        const linePrefix = lineText.slice(0, cursorIndex);
        const lineSuffix = lineText.slice(cursorIndex);
        const nindent = lineText.length - lineText.trimStart().length
        if (context.triggerKind == vscode.InlineCompletionTriggerKind.Automatic && lineSuffix.length > this.app.configuration.max_line_suffix) {
            this.isRequestInProgress = false
            this.app.logger.addEventLog(group, "TOO_LONG_SUFFIX_RETURN", "")
            return null
        }
        let prompt = linePrefix;
        let spacesToRemove = 0;
        if (this.isOnlySpacesOrTabs(prompt)) {
            prompt = "";
            spacesToRemove = linePrefix.length //in case of tabs probably less spaces will be removed, but better to keep it simple
        }
        const inputPrefix = prefixLines.join('\n') + '\n';
        const inputSuffix = lineSuffix + '\n' + suffixLines.join('\n') + '\n';

        // Reuse cached completion if available.
        try {
            let data: LlamaResponse | undefined
            let hashKey = this.app.lruResultCache.getHash(inputPrefix + "|" + inputSuffix + "|" + prompt)
            const cached = this.getCachedCompletion(hashKey, inputPrefix, inputSuffix, prompt)
            let completions = cached?.completions
            let isCachedResponse = !this.isForcedNewRequest && completions != undefined
            const alreadyNormalized = isCachedResponse && cached?.normalized === true
            if (!isCachedResponse) {
                this.isForcedNewRequest = false
                if (token.isCancellationRequested){
                    this.isRequestInProgress = false
                    this.app.logger.addEventLog(group, "CANCELLATION_TOKEN_RETURN", "just before server request")
                    return null;
                }
                this.app.statusbar.showThinkingInfo();

                data = await this.app.llamaServer.getFIMCompletion(inputPrefix, inputSuffix, prompt, this.app.extraContext.chunks, nindent)
                if (data != undefined) completions = this.getComplFromContent(data);
                else completions = undefined
            }
            if (completions == undefined || completions.length == 0){
                this.app.statusbar.showInfo(undefined);
                this.isRequestInProgress = false
                this.app.logger.addEventLog(group, "NO_SUGGESTION_RETURN", "")
                return [];
            }

            let newCompletions: string[] = []
            let firstComplLines: string[] = []

            for (let compl of completions){
                let suggestionLines = compl.split(/\r?\n/)
                if (!alreadyNormalized) {
                    Utils.removeTrailingNewLines(suggestionLines);
                    if (lineSuffix === "") {
                        suggestionLines = this.trimFollowingLineEcho(suggestionLines, suffixLines);
                    }

                    if (this.shouldDiscardSuggestion(suggestionLines, document, position, linePrefix, lineSuffix)) {
                        continue;
                    }
                    compl = this.updateSuggestion(suggestionLines, lineSuffix);
                }
                if (compl === "") continue;
                newCompletions.push(compl);
                if (firstComplLines.length == 0) firstComplLines = suggestionLines;
            }
            if (newCompletions.length == 0){
                this.app.statusbar.showInfo(undefined);
                    this.isRequestInProgress = false
                    this.app.logger.addEventLog(group, "DISCARD_SUGGESTION_RETURN", "")
                    return [];
            }

            // Store only the displayed text (also for a speculative cache hit).
            // Prefix reuse must never match an echo the user was not offered.
            if (!alreadyNormalized) this.cacheNormalizedCompletion(hashKey, newCompletions)
            // Store the text as shown: accepting the first line or word inserts it at the cursor
            const shownCompletions = newCompletions.map(compl => this.removeLeadingSpaces(compl, spacesToRemove));
            this.lastCompletion = this.getCompletionDetails(shownCompletions, position, inputPrefix, inputSuffix, prompt);

            // Run async as not needed for the suggestion
            setTimeout(async () => {
                if (isCachedResponse) this.app.statusbar.showCachedInfo()
                else this.app.statusbar.showInfo(data);
                if (!token.isCancellationRequested && lineSuffix.trim() === ""){
                    await this.cacheFutureSuggestion(inputPrefix, inputSuffix, prompt, firstComplLines);
                    await this.cacheFutureAcceptLineSuggestion(inputPrefix, inputSuffix, prompt, firstComplLines);
                }
                if (!token.isCancellationRequested){
                    this.app.extraContext.addFimContextChunks(position, context, document);
                }
            }, 0);
            this.isRequestInProgress = false
            this.app.logger.addEventLog(group, "NORMAL_RETURN", firstComplLines[0])
            return this.getCompletion(newCompletions||[], position, spacesToRemove);
        } catch (err) {
            console.error("Error fetching llama completion:", err);
            vscode.window.showInformationMessage(this.app.configuration.getUiText(`Error getting response. Please check if llama.cpp server is running.`)??"");
            let errorMessage = "Error fetching completion"
            if (err instanceof Error) {
                vscode.window.showInformationMessage(err.message);
                errorMessage = err.message
                if (isAxiosError(err) && err.response?.data?.error?.message) {
                    // Field 'n_cmpl': Value must be between 1 <= value <= 4, but got 7
                    let dataErrMsg = err.response?.data?.error?.message
                    if (dataErrMsg.startsWith("Field 'n_cmpl': Value must be between")) dataErrMsg +='; Set setting Max_parallel_completions within the range for n_cmpl.'
                    vscode.window.showInformationMessage(dataErrMsg);
                    errorMessage += " " + dataErrMsg;
                }
                
            }
             
            this.isRequestInProgress = false
            this.app.logger.addEventLog(group, "ERROR_RETURN", errorMessage)
            return [];
        }
    }

    private isOnlySpacesOrTabs = (str: string): boolean => {
        // Regular expression to match only spaces and tabs
        return /^[ \t]*$/.test(str);
    }

    private removeLeadingSpaces = (str: string, n: number): string => {
        let i = 0;
        // Count up to 'n' leading spaces
        while (i < str.length && i < n && (str[i] === ' ' || str[i] === '\t')) {
            i++;
        }

        return str.slice(i);
    }

    private cacheNormalizedCompletion = (hashKey: string, completions: string[]) => {
        this.normalizedCache.add(completions);
        this.app.lruResultCache.put(hashKey, completions);
    }

    private getCachedCompletion = (hashKey: string, inputPrefix: string, inputSuffix: string, prompt: string) => {
        let result = this.app.lruResultCache.get(hashKey);
        if (result != undefined) return { completions: result, normalized: this.normalizedCache.has(result) }
        for (let i = prompt.length; i >= 0; i--) {
            let newPrompt = prompt.slice(0, i)
            let promptCut = prompt.slice(i)
            let hash = this.app.lruResultCache.getHash(inputPrefix + "|" + inputSuffix + "|" + newPrompt)
            let result = this.app.lruResultCache.get(hash)
            if (result == undefined) continue
            let completions: string[] = []
            for (const compl of result){
                if (compl && promptCut == compl.slice(0,promptCut.length)) {
                    completions.push(compl.slice(prompt.length - newPrompt.length))
                }
            }
            if (completions.length > 0) return { completions, normalized: this.normalizedCache.has(result) };
        }

        return undefined
    }

    getCompletion = (completions: string[], 
        position: vscode.Position,
        spacesToRemove: number): vscode.InlineCompletionItem[] => {
        let completionItems: vscode.InlineCompletionItem[] = []
        for (const completion of completions){
            const compl: vscode.InlineCompletionItem = new vscode.InlineCompletionItem(
                this.removeLeadingSpaces(completion, spacesToRemove),
                new vscode.Range(position, position)
            )
            completionItems.push(compl);
        }
    
        return completionItems;
    }

    private getCompletionDetails = (completions: string[], position: vscode.Position, inputPrefix: string, inputSuffix: string, prompt: string) => {
        return { completions: completions,complIndex: 0, position: position, inputPrefix: inputPrefix, inputSuffix: inputSuffix, prompt: prompt };
    }

    // logic for discarding predictions that repeat existing text
    shouldDiscardSuggestion = (suggestionLines: string[], document: vscode.TextDocument, position: vscode.Position, linePrefix: string, lineSuffix: string) => {
        let discardSuggestion = false;
        if (suggestionLines.length == 0) return true;
        // truncate the suggestion if the first line is empty
        if (suggestionLines.length == 1 && suggestionLines[0].trim() == "") return true;

        // A single-line echo can omit the document's trailing whitespace, even at EOF.
        if (suggestionLines.length === 1 && (suggestionLines[0] === lineSuffix || suggestionLines[0] === lineSuffix.trimEnd())) {
            return true;
        }

        // All remaining checks need a following line.
        if (position.line == document.lineCount - 1) return false;

        // ... and the next lines are repeated
        if (suggestionLines.length > 1
            && suggestionLines.length <= document.lineCount - position.line
            && (suggestionLines[0].trim() == "" || suggestionLines[0].trim() == lineSuffix.trim())
            && suggestionLines.slice(1).every((value, index) => value === document.lineAt((position.line + 1) + index).text))
            return true;

        // find the first non-empty line (strip whitespace)
        let firstNonEmptyDocLine = position.line + 1;
        while (firstNonEmptyDocLine < document.lineCount && document.lineAt(firstNonEmptyDocLine).text.trim() === "")
            firstNonEmptyDocLine++;

        // if all lines to the end of file are empty don't discard
        if (firstNonEmptyDocLine >= document.lineCount) return false;

        if (linePrefix + suggestionLines[0] === document.lineAt(firstNonEmptyDocLine).text) {
            if (suggestionLines.length > document.lineCount - firstNonEmptyDocLine) return false;

            // truncate the suggestion if it repeats the next line
            if (suggestionLines.length == 1) return true;

            // ... or if the second line of the suggestion is the prefix of line l:cmp_y + 1
            if (suggestionLines.length === 2
                && suggestionLines[1] == document.lineAt(firstNonEmptyDocLine + 1).text.slice(0, suggestionLines[1].length))
                return true;

            // ... or if the middle chunk of lines of the suggestion is the same as the following non empty lines of the document
            if (suggestionLines.length > 2 && suggestionLines.slice(1).every((value, index) => value === document.lineAt((firstNonEmptyDocLine + 1) + index).text))
                return true;
        }
        return discardSuggestion;
    }

    // At end of line, a generated tail can repeat the first following document
    // lines. Only exact whole-line matches from the suffix sent to the model are
    // candidates; a closing delimiter on its own can be required by new code.
    private trimFollowingLineEcho = (suggestionLines: string[], suffixLines: string[]): string[] => {
        // A delimiter-only prefix of the echoed tail (a closing bracket, `else`, ...)
        // may still be code the new text needs, so only the lines after it are trimmed.
        const overlap = (lines: string[]) => {
            for (let count = Math.min(lines.length - 1, suffixLines.length); count > 0; count--) {
                const tail = lines.slice(-count);
                if (tail.every((line, index) => line === suffixLines[index])) {
                    let keep = 0;
                    while (keep < tail.length && !Completion.hasCodeChars(tail[keep])) keep++;
                    return count - keep;
                }
            }
            return 0;
        };
        const count = overlap(suggestionLines);
        if (count === 0) return suggestionLines;
        const remaining = suggestionLines.slice(0, -count);
        // Multiple adjacent matching tails may be deliberate repetitions.
        // Leave such ambiguous suggestions alone.
        return overlap(remaining) > 0 ? suggestionLines : remaining;
    }

    // cut part of the completion in some special cases
    updateSuggestion = (suggestionLines: string[], lineSuffix: string) => {
        if (lineSuffix.trim() != "") {
            if (suggestionLines[0].endsWith(lineSuffix)) return suggestionLines[0].slice(0, -lineSuffix.length);
            const trimmedSuffix = lineSuffix.trimEnd();
            // The model can reproduce the suffix but omit trailing whitespace.
            // Do not infer an echo from a punctuation-only suffix.
            if (trimmedSuffix !== lineSuffix && Completion.hasCodeChars(trimmedSuffix) &&
                suggestionLines[0].endsWith(trimmedSuffix)) {
                return suggestionLines[0].slice(0, -trimmedSuffix.length);
            }
            if (suggestionLines.length > 1) return suggestionLines[0];
        }

        return suggestionLines.join("\n");
    }

    // Letters, digits and `_`: a line with none of them is punctuation/whitespace only.
    private static hasCodeChars = (line: string): boolean => /[\p{L}\p{N}_]/u.test(line);

    // Keep only the last n_prefix lines, as in the prefix of the next request. Otherwise its cache key is different.
    private limitPrefixLines = (inputPrefix: string): string => {
        const lines = inputPrefix.slice(0, -1).split(/\r?\n/);
        const nPrefix = this.app.configuration.n_prefix;
        return lines.length > nPrefix ? lines.slice(lines.length - nPrefix).join('\n') + '\n' : inputPrefix;
    }

    private  cacheFutureSuggestion = async (inputPrefix: string, inputSuffix: string, prompt: string, suggestionLines: string[]) => {
        let futureInputPrefix = inputPrefix;
        let futureInputSuffix = inputSuffix;
        let futurePrompt = prompt + suggestionLines[0];
        if (suggestionLines.length > 1) {
            futureInputPrefix = this.limitPrefixLines(inputPrefix + prompt + suggestionLines.slice(0, -1).join('\n') + '\n');
            futurePrompt = suggestionLines[suggestionLines.length - 1];
        }
        let futureHashKey = this.app.lruResultCache.getHash(futureInputPrefix + "|" + futureInputSuffix + "|" + futurePrompt)
        let cached_completion = this.app.lruResultCache.get(futureHashKey)
        if (cached_completion != undefined) return;
        let futureData = await this.app.llamaServer.getFIMCompletion(futureInputPrefix, futureInputSuffix, futurePrompt, this.app.extraContext.chunks, prompt.length - prompt.trimStart().length);
        let futureSuggestions = [];
        if (futureData != undefined && futureData.content != undefined && futureData.content.trim() != "") {
            let suggestions = this.getComplFromContent(futureData);
            for (let futureSuggestion of suggestions||[]){
                let suggestionLines = futureSuggestion.split(/\r?\n/)
                Utils.removeTrailingNewLines(suggestionLines);
                futureSuggestion = suggestionLines.join('\n')
                futureSuggestions.push(futureSuggestion)
            }
            let futureHashKey = this.app.lruResultCache.getHash(futureInputPrefix + "|" + futureInputSuffix + "|" + futurePrompt);
            // Raw text: not normalized here, so it must not be flagged in normalizedCache.
            this.app.lruResultCache.put(futureHashKey, futureSuggestions);
        }
    }

    private  cacheFutureAcceptLineSuggestion = async (inputPrefix: string, inputSuffix: string, prompt: string, suggestionLines: string[]) => {
        // For one line suggestion there is nothing to cache
        if (suggestionLines.length > 1) {
            let futureInputSuffix = inputSuffix;
            let futureInputPrefix = this.limitPrefixLines(inputPrefix + prompt + suggestionLines[0] + '\n');
            let futurePrompt = "";
            let futureHashKey = this.app.lruResultCache.getHash(futureInputPrefix + "|" + futureInputSuffix + "|" + futurePrompt)
            let futureSuggestion = suggestionLines.slice(1).join('\n')
            let cached_completion = this.app.lruResultCache.get(futureHashKey)
            if (cached_completion != undefined) return;
            else this.cacheNormalizedCompletion(futureHashKey, [futureSuggestion])
        }
    }

    insertNextWord = async (editor: vscode.TextEditor) => {
        // Retrieve the last inline completion item
        const lastSuggestion = this.lastCompletion.completions[this.lastCompletion.complIndex];
        if (!lastSuggestion) {
            return;
        }
        let lastSuggestioLines = lastSuggestion.split(/\r?\n/)
        let firstLine = lastSuggestioLines[0];
        let prefix = Utils.getLeadingSpaces(firstLine)
        let firstWord = prefix + firstLine.trimStart().split(' ')[0] || '';
        let insertText = firstWord

        if (firstWord === "" && lastSuggestioLines.length > 1) {
            let secondLine = lastSuggestioLines[1];
            prefix = Utils.getLeadingSpaces(secondLine)
            firstWord = prefix + secondLine.trimStart().split(' ')[0] || '';
            insertText = '\n' + firstWord
        }

        // Insert the first word at the cursor
        const position = editor.selection.active;
        await editor.edit(editBuilder => {
            editBuilder.insert(position, insertText);
        });
    }

    insertFirstLine = async (editor: vscode.TextEditor) => {
        // Retrieve the last inline completion item
        const lastItem = this.lastCompletion.completions[this.lastCompletion.complIndex];
        if (!lastItem) {
            return;
        }
        let lastSuggestioLines = lastItem.split('\n')
        let insertLine = lastSuggestioLines[0] || '';

        if (insertLine.trim() == "" && lastSuggestioLines.length > 1) {
            insertLine = '\n' + lastSuggestioLines[1];
        }

        // Insert the first line at the cursor
        const position = editor.selection.active;
        await editor.edit(editBuilder => {
            editBuilder.insert(position, insertLine);
        });
    }

    increaseSuggestionIndex = async () => {
        const totalCompletions = this.lastCompletion.completions.length
        if (totalCompletions > 0){
            this.lastCompletion.complIndex = (this.lastCompletion.complIndex + 1) % totalCompletions
        }
    }

    decreaseSuggestionIndex = async () => {
        const totalCompletions = this.lastCompletion.completions.length
        if (totalCompletions > 0){
            if (this.lastCompletion.complIndex > 0) this.lastCompletion.complIndex--
            else this.lastCompletion.complIndex = totalCompletions - 1
        }
    }

    private getComplFromContent(codeCompletions: any): string[] | undefined {
        if ("content" in codeCompletions) 
            return [codeCompletions.content??""]
        
        if (codeCompletions.length > 0){
            let completions: Set<string> = new Set()
            for (const compl of codeCompletions){
                completions.add(compl.content??"")
            }
            return Array.from(completions);
        } 
        else return [];
    }
}
