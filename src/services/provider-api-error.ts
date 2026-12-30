import axios from 'axios';

// Normalisation of the error object a chat/tools provider returns over HTTP.
//
// Why it exists: two independent streaming paths report provider errors - the
// VS Code chat provider (`chat/completions`) and the agent tools call in
// `llama-server.ts`. Each had its own copy of "get a message out of whatever
// the provider sent". The copies drifted: one stringified unknown shapes and
// kept `type`/`n_ctx`/`n_prompt_tokens`, the other produced
// `{ message: String(error) }` ("[object Object]" for `{"error": {}}`) and
// dropped the fields the agent needs to recognise a context overflow
// (`type === "exceed_context_size_error"`).
//
// Kept free of the `vscode` module so it is unit-testable with plain mocha,
// like services/tool-routing.ts and services/terminal-command.ts.

export interface ProviderApiError {
    message: string;
    type?: string;
    status?: number;
    n_prompt_tokens?: number;
    n_ctx?: number;
    [key: string]: unknown;
}

/**
 * Turn whatever a provider sent in `error` into an object with a printable
 * message, keeping the fields callers branch on.
 */
export function normalizeProviderApiError(error: unknown): ProviderApiError {
    if (error && typeof error === 'object') {
        const record = error as Record<string, unknown>;
        return {
            message: typeof record.message === 'string' ? record.message : JSON.stringify(error),
            ...(typeof record.type === 'string' && { type: record.type }),
            ...(typeof record.status === 'number' && { status: record.status }),
            ...(typeof record.n_prompt_tokens === 'number' && { n_prompt_tokens: record.n_prompt_tokens }),
            ...(typeof record.n_ctx === 'number' && { n_ctx: record.n_ctx }),
        };
    }

    if (typeof error === 'string') {
        return { message: error };
    }

    return { message: String(error) };
}

/**
 * Same as `normalizeProviderApiError`, but also unwraps a rejected axios
 * request: the provider body can be `{ error: {...} }` or the error object
 * itself, and the HTTP status is the only thing left when the body is empty.
 */
export function extractProviderApiError(error: unknown): ProviderApiError {
    if (axios.isAxiosError(error)) {
        const responseData = error.response?.data as { error?: ProviderApiError } | ProviderApiError | undefined;
        // The body usually has no status, but callers branch on it
        const httpStatus = typeof error.response?.status === 'number' ? { status: error.response.status } : {};
        if (responseData && typeof responseData === 'object' && 'error' in responseData && responseData.error) {
            return { ...httpStatus, ...normalizeProviderApiError(responseData.error) };
        }

        if (responseData && typeof responseData === 'object' && 'message' in responseData) {
            return { ...httpStatus, ...normalizeProviderApiError(responseData) };
        }

        return normalizeProviderApiError({ message: error.message, ...httpStatus });
    }

    if (error instanceof Error) {
        return { message: error.message };
    }

    return normalizeProviderApiError(error);
}
