import { CONFIRMATION_STATE, ModelType } from "./constants";

export interface IAddStrategy {
    add(details: ModelTypeDetails): Promise<void>;
}

export interface ChatMessage {
  role: string; // or just 'string' if you need more roles
  content?: string;
  tools?: any
  tool_call_id?: string
}

export interface LlamaResponse {
    content?: string;
    generation_settings?: any;
    tokens_cached?: number;
    truncated?: boolean;
    timings?: {
        cache_n?: number;
        prompt_n?: number;
        prompt_ms?: number;
        prompt_per_second?: number;
        predicted_n?: number;
        predicted_ms?: number;
        predicted_per_second?: number;
    };
}

export interface LlamaChatResponse {
    choices: [{
        message: { content?: string };
        finish_reason?: string | null;
    }];
}

export interface ChunkEntry {
    uri: string;
    content: string;
    firstLine: number;
    lastLine: number;
    hash: string;
    embedding: number[]
}

export interface LlmModel {
    name: string;
    aiModel?: string;
    isKeyRequired?: boolean;
    endpoint?: string;
    localStartCommand?: string
}

export interface Env {
    name: string,
    description?: string,
    completion?: LlmModel,
    chat?: LlmModel,
    embeddings?: LlmModel,
    tools?: LlmModel,
    agent?: Agent,
    ragEnabled?: boolean,
    envStartLastUsed?: boolean,
    complEnabled?: boolean
}

export interface Agent {
    name: string,
    description?: string,
    subagentEnabled?: boolean,
    systemInstruction: string[],
    toolsModel?: LlmModel,
    tools?: string[]
}

export interface AgentCommand {
    name: string,
    description?: string,
    prompt: string[],
    context?: string[],
    noPrompt?: boolean,
    isScript?: boolean,
    executePeriodically?: boolean,
    startTime?: string,
    period?: number,
    totalExecutionTimes?: number,
    // Number of scheduled executions already performed (persisted with the command).
    executedTimes?: number,
    // ---- per-command execution profile (all optional = inherit) ----
    /** Tools model used by this command. Missing/blank name = the selected tools model. */
    toolsModel?: LlmModel,
    /** Agent NAME (agents_list or predefined). Missing/blank = the selected agent. */
    agent?: string,
    /** Exact tool names. `[]` = no tools at all. Missing = the enabled/selected tools. */
    tools?: string[]
}

export interface chatMessage {
    "role": string,
    "content": string
}

export interface TokenDetails {
    lastReqTokens?: number
    inputTokens?: number,
    outputTokens?: number,
    cachedTokens?: number,
    price?: number,
    chatTokens?: number,
    chatInputTokens?: number,
    chatOutputTokens?: number,
    chatCachedTokens?: number,
    chatPrice?: number
}

export interface Chat {
    name: string,
    description?: string,
    id: string,
    messages?: ChatMessage[],
    log?: string,
    defaultAgent?: Agent,
    tokenDetails?: TokenDetails
}

export interface HuggingfaceFile {
    type: string // file or directory
    size: number // in bytes
    path: string // relative to main
}

export interface HuggingfaceModel {
    createdAt: string
    downloads: number
    id: string // 'unsloth/gpt-oss-20b-GGUF'
    library_name: string // 'transformers'
    likes: number
    modelId: string // 'unsloth/gpt-oss-20b-GGUF'
    pipeline_tag: string // 'text-generation'
    private: boolean
    tags: string[] // (13) ['transformers', 'gguf', 'gpt_oss', 'text-generation', 'openai', 'unsloth', 'base_model:openai/gpt-oss-20b', 'base_model:quantized:openai/gpt-oss-20b', 'license:apache-2.0', 'autotrain_compatible', 'endpoints_compatible', 'region:us', 'conversational']
    trendingScore: number
}

export interface ModelTypeDetails {
    modelType?: ModelType
    modelsList: LlmModel[]
    modelsListSettingName: string
    newModelPort: number
    newModelHost: string
    selModelPropName: string
    launchSettingName: string
    killCmd: () => void
    shellCmd: (message: string) => void
}

export interface EventHook{
    matcher: string
    script: string
    timeoutSec?: number
}

export interface EventResult{
    stopLoop: boolean
    continueLoop?: boolean
    stopTool: boolean
    resultInfo: string
}

export interface ContextCustom {
    get_list: string
    get_item_context: string
}