import type { QuickPickItem } from "vscode";

export interface OpenAiCompModel {
    id: string;
    name?: string | null;
    description?: string | null;
    context_length?: number | string | null;
    pricing?: {
        prompt?: number | string | null;
        completion?: number | string | null;
    } | null;
}

/**
 * Picks the model rows from a `/v1/models` response body. The `models` list
 * (as returned by llama-server) is preferred, but only when its rows carry an
 * `id` or `name`; some servers also return a `models` list in a different
 * schema (e.g. `slug`/`display_name` catalog rows) next to the standard
 * OpenAI `data` list, and then `data` is used.
 */
export function selectOpenAiCompModelList(body: any): OpenAiCompModel[] {
    const models = body?.models;
    if (Array.isArray(models) && models.length > 0 && models.every((m: any) => m?.id || m?.name)) return models;
    if (Array.isArray(body?.data)) return body.data;
    return Array.isArray(models) ? models : [];
}

function pricePerMillion(value: number | string | null | undefined): string | undefined {
    if (value == null || (typeof value === "string" && !value.trim())) return undefined;
    const price = Number(value);
    return Number.isFinite(price) && price >= 0 ? (price * 1000000).toFixed(2) : undefined;
}

export function formatOpenAiCompModelItem(model: OpenAiCompModel): QuickPickItem {
    const metadata: string[] = [];
    const context = Number(model.context_length);
    if (Number.isFinite(context) && context > 0) metadata.push(`${model.context_length} context`);
    const inputPrice = pricePerMillion(model.pricing?.prompt);
    const outputPrice = pricePerMillion(model.pricing?.completion);
    if (inputPrice !== undefined) metadata.push(`$${inputPrice}/M input tokens`);
    if (outputPrice !== undefined) metadata.push(`$${outputPrice}/M output tokens`);
    return {
        label: model.name || model.id,
        description: metadata.join(" | ") || "Context and pricing not provided",
        detail: model.description ? `${model.description} | ${model.id}` : model.id,
    };
}
