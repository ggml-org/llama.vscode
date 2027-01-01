
export enum ModelType {
  Completion = 'completion',
  Chat = 'chat',
  Embeddings = 'embeddings',
  Tools = 'tools'
}

export enum UiView {
  Agent = 'agent',
  Environment = 'addenv',
  Embeddings = 'embeddings',
  AiRunner = 'airunner'
}

export enum ToolsPermissionsMode {
  AllowAll = "AllowAll",
  AutoAskIfUnsure = "AutoAskIfUnsure",
  AutoDenyIfUnsure = "AutoDenyIfUnsure",
  Ask = "Ask"
}

export enum LlmJudgeCommandSafe {
  Yes = "yes",
  No = "no",
  Unsure = "unsure"
}

export enum Action {
  Select = 'select',
  AddLocal = 'addLocal',
  AddExternal = 'addExternal',
  AddHuggingface = 'addHuggingface',
  Delete = 'delete',
  View = 'view',
  DeselectStop = 'deselectStop',
  Export = 'export',
  Import = 'import'
}

export enum HooksEvents {
  preToolUse = 'preToolUse',
  postToolUse = 'postToolUse',
  userPromptSubmit = 'userPromptSubmit',
  stop = 'stop'
}

export const MODEL_TYPE_CONFIG = {
  [ModelType.Completion]: {
    settingName: 'completion_models_list',
    portSetting: 'new_completion_model_port',
    hostSetting: 'new_completion_model_host',
    launchSetting: 'launch_completion',
    killCmdName: 'killFimCmd',
    shellCmdName: 'shellFimCmd',
    propName: 'selectedComplModel' as const
  },
  [ModelType.Chat]: {
    settingName: 'chat_models_list',
    portSetting: 'new_chat_model_port',
    hostSetting: 'new_chat_model_host',
    launchSetting: 'launch_chat',
    killCmdName: 'killChatCmd',
    shellCmdName: 'shellChatCmd',
    propName: 'selectedChatModel' as const
  },
  [ModelType.Embeddings]: {
    settingName: 'embeddings_models_list',
    portSetting: 'new_embeddings_model_port',
    hostSetting: 'new_embeddings_model_host',
    launchSetting: 'launch_embeddings',
    killCmdName: 'killEmbeddingsCmd',
    shellCmdName: 'shellEmbeddingsCmd',
    propName: 'selectedEmbeddingsModel' as const
  },
  [ModelType.Tools]: {
    settingName: 'tools_models_list',
    portSetting: 'new_tools_model_port',
    hostSetting: 'new_tools_model_host',
    launchSetting: 'launch_tools',
    killCmdName: 'killToolsCmd',
    shellCmdName: 'shellToolsCmd',
    propName: 'selectedToolsModel' as const
  }
} as const;

export const LOCAL_MODEL_TEMPLATES = {
  [ModelType.Completion]: 'llama serve -hf <model name from hugging face, i.e: ggml-org/Qwen2.5-Coder-1.5B-Q8_0-GGUF> -ub 1024 -b 1024 --ctx-size 0 --cache-reuse 256 --port PORT_PLACEHOLDER --host HOST_PLACEHOLDER',
  [ModelType.Chat]: 'llama serve -hf <model name from hugging face, i.e: ggml-org/Qwen2.5-Coder-7B-Instruct-Q8_0-GGUF> -ub 1024 -b 1024 --ctx-size 0 --cache-reuse 256 -np 2 --port PORT_PLACEHOLDER --host HOST_PLACEHOLDER',
  [ModelType.Embeddings]: 'llama serve -hf <model name from hugging face, i.e: ggml-org/Nomic-Embed-Text-V2-GGUF> -ub 2048 -b 2048 --ctx-size 2048 --embeddings --port PORT_PLACEHOLDER --host HOST_PLACEHOLDER',
  [ModelType.Tools]: 'llama serve -hf <model name from hugging face, i.e: unsloth/Qwen3-30B-A3B-Instruct-2507-GGUF:Q8_0> -c 0 -ub 1024 -b 1024 --cache-reuse 256 --port PORT_PLACEHOLDER --host HOST_PLACEHOLDER'
} as const;

export const HF_MODEL_TEMPLATES = {
  [ModelType.Completion]: 'llama serve -hf MODEL_PLACEHOLDER -ub 1024 -b 1024 -dt 0.1 --ctx-size 0 --cache-reuse 256 --port PORT_PLACEHOLDER --host HOST_PLACEHOLDER',
  [ModelType.Chat]: 'llama serve -hf MODEL_PLACEHOLDER -ub 1024 -b 1024 --ctx-size 0 --cache-reuse 256 -np 2 --port PORT_PLACEHOLDER --host HOST_PLACEHOLDER',
  [ModelType.Embeddings]: 'llama serve -hf MODEL_PLACEHOLDER -ub 2048 -b 2048 --ctx-size 2048 --embeddings --port PORT_PLACEHOLDER --host HOST_PLACEHOLDER',
  [ModelType.Tools]: 'llama serve -hf MODEL_PLACEHOLDER --jinja  -c 0 -ub 1024 -b 1024 --cache-reuse 256 --port PORT_PLACEHOLDER --host HOST_PLACEHOLDER'
} as const;

export const SETTING_TO_MODEL_TYPE: Record<string, ModelType> = {
  'completion_models_list': ModelType.Completion,
  'chat_models_list': ModelType.Chat,
  'embeddings_models_list': ModelType.Embeddings,
  'tools_models_list': ModelType.Tools
} as const;

export enum AGENT_NAME {
  default = 'default',
  llamaVscodeHelp = 'llama-vscode help'
}

export const AGENT_COMMAND = {
  scrip_file_suffix: '.lvs',
  type_preffix_script: 's', //should be one character
  type_preffix_prompt: 'p' //should be one character
}

export const TOOLS_DESC = {
  prefixEditFile: "Edited file ",
  prefixMultiEditFile: "Multi-edited file ",
}

export const UI_TEXT_KEYS = {
  // Agent command texts
  enterName: "Enter agent command name",

  // Menu separators and sections
  actions: "Actions",
  entities: "Entities",
  maintenance: "Maintenance",
  help: "Help",

  // Env related
  selectStartEnv: "Select/start env...",
  envSelectDescription: "Stops the currently running models and starts the selected env - (a predefined group of models for completion, chat, embeddings and tools).",
  deselectStopEnv: "Deselect/stop env and models",
  deselectStopEnvDescription: "Deselects/stops env, completion, chat, embeddings and tools models",
  showSelectedEnv: "Show selected env",
  showSelectedEnvDescription: "Shows details about the selected env",
  addEnv: "Add env...",
  addEnvDescription: "Opens a panel for adding an env.",
  viewEnvDetails: "View env details...",
  deleteEnv: "Delete env...",
  exportEnv: "Export env...",
  importEnv: "Import env...",
  downloadUploadEnvsOnline: "Download/upload envs online",

  // Models lists
  envs: "Envs...",
  completionModels: "Completion models...",
  chatModels: "Chat models...",
  embeddingsModels: "Embeddings models...",
  toolsModels: "Tools models...",

  // Common toggles
  disable: "Disable",
  enable: "Enable",
  allCompletions: "All Completions",
  turnOffCompletionsGlobally: "Turn off completions globally",
  turnOnCompletionsGlobally: "Turn on completions globally",
  completionsFor: "Completions for",
  currently: "Currently",
  enabled: "enabled",
  disabled: "disabled",
  rag: "RAG",
  // These English strings are looked up in translations.ts, which already has
  // rows for them - do not reword without adding a translation row.
  turnOffRAG: "Turn off RAG related features like Chat with AI with project context",
  turnOnRAG: "Turn on RAG related features like Chat with AI with project context",

  // UI actions
  showLlamaAgent: "Show Llama Agent",
  showLlamaAgentDescription: "Shows Llama Agent panel",
  chatWithAI: "Chat with AI",
  chatWithAIDescription: "Opens a chat with AI window inside VS Code using the selected chat model (or setting endpoint_chat)",
  showSelectedModels: "Show selected models",
  showSelectedModelsDescription: "Displays a list of currently selected models",
  useAsLocalAIRunner: "Use as local AI runner",
  editMultipleFilesWithAi: "Edit multiple files with AI",
  editMultipleFilesWithAiDescription: "Asks for glob pattern and prompt and edits with AI the files, which match the glob pattern with the provided prompt.",
  localAIRunnerDescription: "Download models automatically from Huggingface and chat with them (as LM Studio, Ollama, etc.)",
  editSettings: "Edit Settings...",
  apiKeys: "API keys...",
  apiKeysDescription: "Edit or remove API keys. New API keys are added on first use of an endpoint.",
  agents: "Agents...",
  agentCommands: "Agent commands...",
  chats: "Chats...",

  // Help and maintenance
  howToUseLlamaVscode: "How to use llama-vscode",
  chatWithAIAboutLlamaVscode: "Chat with AI about llama-vscode",
  chatWithAIAboutLlamaVscodeDescription: "Selects llama-vscode help agent and opens llama agent view for asking ai about llama-vscode",
  howToDeleteModels: "How to delete models",
  howToDeleteModelsDescription: "Explains how to delete the downloaded models",
  viewDocumentation: "View Documentation...",
  startTrainingCompletionModel: "Start training completion model",
  launchTrainingCompletionDescription: "Runs the command from property launch_training_completion",
  startTrainingChatModel: "Start training chat model",
  launchTrainingChatDescription: "Runs the command from property launch_training_chat",
  stopTraining: "Stop training",
  stopTrainingDescription: "Stops training if it was started from llama.vscode menu",

  // API keys
  addAPIKey: "Add API key...",
  editDeleteAPIKey: "Edit/delete API key...",

  // Agent actions
  selectStartAgent: "Select/start agent...",
  deselectStopAgent: "Deselect/stop agent...",
  addAgent: "Add agent...",
  editAgent: "Edit agent...",
  copyAgent: "Copy agent...",
  viewAgentDetails: "View agent details...",
  deleteAgent: "Delete agent...",
  exportAgent: "Export agent...",
  importAgent: "Import agent...",

  // Agent command actions
  addAgentCommand: "Add agent command...",
  viewAgentCommandDetails: "View agent command details...",
  editAgentCommandDetails: "Edit agent command...",
  deleteAgentCommand: "Delete agent command...",
  exportAgentCommand: "Export agent command...",
  importAgentCommand: "Import agent command...",

  // Chat actions
  selectStartChat: "Select/start chat...",
  deleteChat: "Delete chat...",
  exportChat: "Export chat...",
  importChat: "Import chat...",

  // Model actions for Completion
  selectStartCompletionModel: "Select/start completion model...",
  deselectStopCompletionModel: "Deselect/stop completion model",
  addLocalCompletionModel: "Add local completion model...",
  addExternalCompletionModel: "Add external completion model...",
  addCompletionModelFromHuggingface: "Add completion model from huggingface...",
  addCompletionOpenAiCompModel: "Add completion model from OpenAI compatible provider...",
  viewCompletionModelDetails: "View completion model details...",
  deleteCompletionModel: "Delete completion model...",
  exportCompletionModel: "Export completion model...",
  importCompletionModel: "Import completion model...",

  // Model actions for Chat
  selectStartChatModel: "Select/start chat model...",
  deselectStopChatModel: "Deselect/stop chat model",
  addLocalChatModel: "Add local chat model...",
  addExternalChatModel: "Add external chat model...",
  addChatModelFromHuggingface: "Add chat model from huggingface...",
  addChatOpenAiCompModel: "Add chat model from OpenAI compatible provider...",
  viewChatModelDetails: "View chat model details...",
  deleteChatModel: "Delete chat model...",
  exportChatModel: "Export chat model...",
  importChatModel: "Import chat model...",

  // Model actions for Embeddings
  selectStartEmbeddingsModel: "Select/start embeddings model...",
  deselectStopEmbeddingsModel: "Deselect/stop embeddings model",
  addLocalEmbeddingsModel: "Add local embeddings model...",
  addExternalEmbeddingsModel: "Add external embeddings model...",
  addEmbeddingsModelFromHuggingface: "Add embeddings model from huggingface...",
  addEmbeddingsOpenAiCompModel: "Add embeddings model from OpenAI compatible provider...",
  viewEmbeddingsModelDetails: "View embeddings model details...",
  deleteEmbeddingsModel: "Delete embeddings model...",
  exportEmbeddingsModel: "Export embeddings model...",
  importEmbeddingsModel: "Import embeddings model...",

  // Model actions for Tools
  selectStartToolsModel: "Select/start tools model...",
  deselectStopToolsModel: "Deselect/stop tools model",
  addLocalToolsModel: "Add local tools model...",
  addExternalToolsModel: "Add external tools model...",
  addToolsModelFromHuggingface: "Add tools model from huggingface...",
  addToolsOpenAiCompModel: "Add tools model from OpenAI compatible provider...",
  viewToolsModelDetails: "View tools model details...",
  deleteToolsModel: "Delete tools model...",
  exportToolsModel: "Export tools model...",
  importToolsModel: "Import tools model...",

  // Telegram bot
  telegramTheUser: "the user",
  telegramUserNotAuthorized: "is not authorized to access the agent. Add the user ID in setting telegram_bot_users of llama-vscode extension. You could find your telegram user ID by sending command /start to @userinfobot.",
  telegramStopRequestSent: "Stop request is sent to the agent.",
  telegramAgentRunningWait: "The agent is already running. Please wait for it to finish.",
  telegramAgentRunning: "The agent is running",
  telegramAgentNotRunnin: "The agent is NOT running",
  telegramHelpSendPrompt: "Send a prompt to the bot in this chat and it will be forwarded to your llama-vscode agent.",
  telegramHelpConfigure: "You could also configure the agent and get additional information with bot commands (starting with '/').",
  telegramHelpAgentCommands: "You could execute llama-vscode agent commands - use prefix '//' for example //about .",
  telegramEnterCorrectAgent: "Please enter correct agent number. (see the numbers with /agents command).",
  telegramAgentSetTo: "Agent set to",
  telegramAgentNotFound: "Agent not found.",
  telegramEnterAgentNumber: "Please enter agent number.",
  telegramEnterCorrectModel: "Please enter correct model number. (see the numbers with /models command).",
  telegramModelSetTo: "Model set to",
  telegramEnterCorrectLanguage: "Please enter correct language.", 
  telegramAvailableLanguages: "The available languages are:",
  telegramLanguageSetTo: "The language is set to",
  telegramUnknownCommand: "Unknown command",
  telegramCmdEnvDesc: "shows the current tools model and agent",
  telegramCmdModelsDesc: "shows the available models",
  telegramCmdAgentsDesc: "shows the available agents",
  telegramCmdSetModelDesc: "sets the model to the n-th model. (models numbers are available from command /models)",
  telegramCmdSetAgentDesc: "sets the agent to the n-th agent. (agents numbers are available from command /agents)",
  telegramCmdStopDesc: "stops the agent",
  telegramCmdStatusDesc: "shows the current status of the agent",
  telegramCmdChatDesc: "gets the last n characters of the current chat. If n is not specified, the last 1000 characters are returned.",
  telegramCmdHelpDesc: "gets help for using this bot",
  telegramCmdShowCommandsDesc: "shows the available bot commands",
  telegramCmdShowAgentCommandsDesc: "shows the available agent commands",
  telegramCmdSetLangDesc: "Sets the bot language to the provided language.",
  telegramCmdNewChatDesc: "Stops the current chat and starts a new one.",
  telegramNewChatRequested: "New chat is requested.",
  telegramAvailableCommands: "The available bot commands are:",
  telegramCurrentChat: "Current chat:",
  telegramCmdToolsDesc: "shows all tools, active with a ✓ prefix",
  telegramCmdAddToolsDesc: "adds the provided tools. (tools numbers are available from command /tools)",
  telegramCmdRemoveToolsDesc: "removes the provided tools. (tools numbers are available from command /tools)",
  telegramAvailableModels: "Available models:",
  telegramAvailableAgents: "Available agents:",
  telegramAvailableTools: "Available tools:",
  telegramEnterCorrectTools: "Please enter correct tools numbers (see the numbers with /tools command).",
  telegramToolsIncorrectNumbers: "Tools with incorrect numbers:",
  telegramRemovedTools:  "Removed tools:",
  telegramAddedTools: "Added tools:",
  telegramAnswerExactly: "Answer exacly with one of the following:",
  telegramAnswerFirst: "Answer the question first.",
  telegramCmdTokensDesc: "shows the tokens used in the last request and in the current chat, with their price if available",
  telegramTokensTitle: "Tokens:",
  telegramTokensLastRequest: "Last request",
  telegramTokensChatTotal: "Chat total",
  telegramTokensInput: "input",
  telegramTokensCached: "cached",
  telegramTokensOutput: "output",
  telegramTokensPriceNotAvailable: "price not available",
  telegramTokensPriceNote: "Price works only for OpenRouter and OrcaRouter; not finished/stopped requests are not included but are taxed.",
  telegramTokensNone: "No tokens have been used yet in this chat.",
  telegramTokensUnit: "tokens",
  telegramCmdPermissionsDesc: "shows the current tools permissions mode and the available modes",
  telegramCmdSetPermissionDesc: "sets the tools permissions mode by number or name. (the modes are available from command /permissions)",
  telegramAvailablePermissions: "Available permissions modes:",
  telegramPermissionSetTo: "Permissions mode set to",
  telegramEnterCorrectPermission: "Please enter correct permissions mode. (see the modes with /permissions command).",


  // Other
  fileUpdated: "The file is updated",
  extensionName: "llama-vscode"
} as const;

export const PERSISTENCE_KEYS = {
  SELECTED_CHAT: 'selectedChat' as const,
  SELECTED_AGENT: 'selectedAgent' as const,
  SELECTED_ENV: 'selectedEnv' as const,
  LAST_USED_ENV: 'lastUsedEnv' as const,
  DEFAULT_COMPL_MODEL: 'defaulComplModel' as const,
  DEFAULT_CHAT_MODEL: 'defaulChatModel' as const,
  DEFAULT_EMBS_MODEL: 'defaulEmbsModel' as const,
  DEFAULT_TOOLS_MODEL: 'defaulToolsModel' as const,
  EXTENSION_VERSION: 'extensionVersion' as const,
} as const;

export const CONFIRMATION_STATE = {
  INACTIVE: 'inactive' as const,
  WAITING: 'waiting' as const,
  YES: 'yes' as const,
  NO: 'no' as const,
  YES_DONT_ASK: "yes, don't ask again" as const,
} as const;

export const SETTING_NAME_FOR_LIST = {
  COMPLETION_MODELS: MODEL_TYPE_CONFIG[ModelType.Completion].settingName,
  CHAT_MODELS: MODEL_TYPE_CONFIG[ModelType.Chat].settingName,
  EMBEDDINGS_MODELS: MODEL_TYPE_CONFIG[ModelType.Embeddings].settingName,
  TOOLS_MODELS: MODEL_TYPE_CONFIG[ModelType.Tools].settingName,
  ENVS: 'envs_list' as const,
  AGENTS: 'agents_list' as const,
  AGENT_COMMANDS: 'agent_commands' as const
} as const;

export const PREDEFINED_LISTS_KEYS = {
  COMPLETIONS: ModelType.Completion as const,
  CHATS: ModelType.Chat as const,
  EMBEDDINGS: ModelType.Embeddings as const,
  TOOLS: ModelType.Tools as const,
  ENVS: SETTING_NAME_FOR_LIST.ENVS,
  AGENTS: SETTING_NAME_FOR_LIST.AGENTS,
  AGENT_COMMANDS: SETTING_NAME_FOR_LIST.AGENT_COMMANDS,
} as const;

export const TELEGRAM_BOT_COMMANDS = {
  SHOW_CHAT: "/chat" as const,
  SHOW_ENVIRONMENT: "/env" as const,
  SHOW_MODELS: "/models" as const,
  SHOW_AGENTS: "/agents" as const,
  SET_MODEL: "/setmodel" as const,
  SET_AGENT: "/setagent" as const,
  STOP_AGENT: "/stop" as const,
  SET_LANGUAGE: "/setlang" as const,
  NEW_CHAT: "/newchat" as const,
  NEW_CHAT_SHORT: "/new" as const,
  SHOW_AGENT_STATUS: "/status" as const,
  SHOW_BOT_COMMANDS: "/" as const,
  SHOW_AGENT_COMMANDS: "//" as const,
  SHOW_TOOLS: "/tools" as const,
  ADD_TOOLS: "/addtools" as const,
  REMOVE_TOOLS: "/removetools" as const,
  SHOW_TOKENS: "/tokens" as const,
  SHOW_PERMISSIONS: "/permissions" as const,
  SET_PERMISSION: "/setpermission" as const,
  SHOW_HELP: "/help" as const,
} as const;

export enum OpenAiProvidersKeys {
  OpenRouter = 'OpenRouter...',
  LlamaApp = 'Llama app...',
  OrcaRouter = 'OrcaRouter...',
  ApiRoute = 'API Route...',
  CloudGPU = 'CloudGPU...',
  AtlasCloud = 'Atlas Cloud...',
  Runcrate = 'Runcrate...',
  LlmBuzz = 'llm.buzz...',
  Cheapaimodel = 'cheapaimodel...',
  UberLLM = 'MartLLM...',
  StandardCompute = 'Standard Compute...',
  Requesty = 'Requesty...',
  Lunomi = 'Lunomi...',
  LLMTR = 'LLMTR...', 
  TeamoRouter = 'TeamoRouter...',
  Onomeo = 'onomeo...',
  Lazu = 'Lazu...',
  Aigrow = 'AIGROW...',
  WorldRouter = 'WorldRouter...',
  Airub = 'airub...',
  Nodecode = 'Nodecode...',
  Atlara = 'Atlara...',
  ImpactRelay = 'Impact Relay...',
  AtmoRouter = 'AtmoRouter...',
  Morse = 'Morse...',
  Straitly = 'Straitly...',
  Bf16 = 'bf16.ai...',
  Infer = 'Infer...',
  Scrokroad = 'Scrokroad...',
  NiceAI = 'NiceAI...',
  OpenLux = 'OpenLux...',
  Hopscotch = 'Hopscotch...',
  MoonshotAI = 'Moonshot AI...',
  Kunavo = 'Kunavo...',
  Fluence = 'Fluence Inference...',
  GutsVerse = 'Guts Verse...',
  HaryAI = 'HaryAI...',
  Infron = 'Infron...',
  GmiCloud = 'GMI Cloud...',
  Voight = 'Voight...',
  Flatkey = 'Flatkey...',
  DropRouter = 'DropRouter...',
  AiApi = 'AI API (aiapi.network)...',
  RapidMlx = 'Rapid-MLX...',
  Custom = 'Custom...'
}
// The "Llama app" provider is available only on Windows and macOS.
export const IS_LLAMA_APP_SUPPORTED = process.platform === 'win32' || process.platform === 'darwin';
// The "Rapid-MLX" provider (local MLX server, Apple Silicon) is available only on macOS.
export const IS_RAPID_MLX_SUPPORTED = process.platform === 'darwin';

export const OPENAI_COMP_PROVIDERS: Record<OpenAiProvidersKeys, string> = {
  ...(IS_LLAMA_APP_SUPPORTED ? { [OpenAiProvidersKeys.LlamaApp]: "http://localhost:9931" } : {}),
  [OpenAiProvidersKeys.OpenRouter]: "https://openrouter.ai/api",
  [OpenAiProvidersKeys.OrcaRouter]: "https://api.orcarouter.ai",
  [OpenAiProvidersKeys.AtlasCloud]: "https://api.atlascloud.ai",
  [OpenAiProvidersKeys.ApiRoute]: "https://global.api-route.com",
  [OpenAiProvidersKeys.CloudGPU]: "https://cloudgpu.app",
  [OpenAiProvidersKeys.Runcrate]: "https://api.runcrate.ai",
  [OpenAiProvidersKeys.LlmBuzz]: "https://api.llm.buzz/api",
  [OpenAiProvidersKeys.Cheapaimodel]: "https://api.cheapaimodel.ai",
  [OpenAiProvidersKeys.UberLLM]: "https://api.martllm.com",
  [OpenAiProvidersKeys.StandardCompute]: "https://api.stdcmpt.com",
  [OpenAiProvidersKeys.Requesty]: "https://router.requesty.ai",
  [OpenAiProvidersKeys.Lunomi]: "https://api.lunomi.io",
  [OpenAiProvidersKeys.LLMTR]: "https://llmtr.com",
  [OpenAiProvidersKeys.Morse]: "https://inference.trymorse.ai",
  [OpenAiProvidersKeys.TeamoRouter]: "https://api.teamorouter.com",
  [OpenAiProvidersKeys.Straitly]: "https://api.straitly.ai",
  [OpenAiProvidersKeys.Onomeo]: "https://onomeo.com",
  [OpenAiProvidersKeys.Lazu]: "https://api.lazu.ai",
  [OpenAiProvidersKeys.Aigrow]: "https://aigrow.gg",
  [OpenAiProvidersKeys.WorldRouter]: "https://inference-api.worldrouter.ai",
  [OpenAiProvidersKeys.Airub]: "https://api.airub.ru",
  [OpenAiProvidersKeys.Nodecode]: "https://api.nodecode.ai",
  [OpenAiProvidersKeys.Atlara]: "https://api.atlara.ai",
  [OpenAiProvidersKeys.ImpactRelay]: "https://api.impact-relay.com",
  [OpenAiProvidersKeys.AtmoRouter]: "https://atmorouter.dev",
  [OpenAiProvidersKeys.Bf16]: "https://api.bf16.ai",
  [OpenAiProvidersKeys.Infer]: "https://infer.flow7.org",
  [OpenAiProvidersKeys.Scrokroad]: "https://api.scrokroad.com",
  [OpenAiProvidersKeys.NiceAI]: "https://api.niceai.dev",
  [OpenAiProvidersKeys.OpenLux]: "https://api.openlux.ai",
  [OpenAiProvidersKeys.Hopscotch]: "https://api.hopscotchlabs.ai",
  [OpenAiProvidersKeys.MoonshotAI]: "https://api.moonshot.ai",
  [OpenAiProvidersKeys.Kunavo]: "https://api.kunavo.com",
  [OpenAiProvidersKeys.Fluence]: "https://api.fluence.cloud",
  [OpenAiProvidersKeys.GutsVerse]: "https://api.gutsverse.com",
  [OpenAiProvidersKeys.HaryAI]: "https://api.haryai.com",
  [OpenAiProvidersKeys.Infron]: "https://llm.onerouter.pro",
  [OpenAiProvidersKeys.GmiCloud]: "https://api.gmi-serving.com",
  [OpenAiProvidersKeys.Voight]: "https://gateway.voight.xyz",
  [OpenAiProvidersKeys.Flatkey]: "https://router.flatkey.ai",
  [OpenAiProvidersKeys.DropRouter]: "https://droprouter.com",
  [OpenAiProvidersKeys.AiApi]: "https://api.aiapi.network",
  ...(IS_RAPID_MLX_SUPPORTED ? { [OpenAiProvidersKeys.RapidMlx]: "http://localhost:8000" } : {}),
  [OpenAiProvidersKeys.Custom]: ""
} as Record<OpenAiProvidersKeys, string>

// Provider specific rules for the model discovery call
// `GET <endpoint>/v1/models` used by "Add ... model from OpenAI compatible
// provider...". Keyed by the provider endpoint (the same string that is stored
// in the added model as `endpoint` and used as the api key id), so a provider
// row is added here instead of special-casing it in the strategy.
export interface OpenAiCompDiscoveryOptions {
  // An api key is needed even before a model is selected: ask for it before
  // the discovery request instead of letting the request fail without it.
  requireKey?: boolean;
  // The provider is offered only for this model type (the provider is hidden
  // from the picker of every other model type).
  modelType?: ModelType;
  // Keeps only the catalog rows which are usable models. Some providers list
  // image, video and audio models in the same catalog as the chat models.
  includeModel?: (model: unknown) => boolean;
}

// Inlcude the provider ONLY if a key is required for showing the models list or if models list should be filtered
export const OPENAI_COMP_DISCOVERY: Partial<Record<string, OpenAiCompDiscoveryOptions>> = {
  [OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.ApiRoute]]: { requireKey: true },
  [OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.Cheapaimodel]]: { requireKey: true },
  [OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.Lunomi]]: { requireKey: true },
  [OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.Onomeo]]: { requireKey: true },
  [OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.WorldRouter]]: { requireKey: true },
  [OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.Airub]]: { requireKey: true },
  [OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.Atlara]]: { requireKey: true },
  [OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.Infer]]: { requireKey: true },
  [OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.Scrokroad]]: { requireKey: true },
  [OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.NiceAI]]: { requireKey: true },
  [OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.OpenLux]]: { requireKey: true },
  [OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.Hopscotch]]: { requireKey: true },
  [OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.MoonshotAI]]: { requireKey: true },
  [OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.Fluence]]: { requireKey: true },
  [OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.GmiCloud]]: { requireKey: true },
  [OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.Kunavo]]: {
    requireKey: true,
    modelType: ModelType.Tools,
    // The same catalog also lists image, video and audio models.
    includeModel: model => (model as { kunavo?: { endpoint?: string } } | null)?.kunavo?.endpoint === "chat",
  },
  [OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.HaryAI]]: {
    requireKey: true,
    // The same catalog also lists image, video and audio models.
    includeModel: model => (model as { model_type?: string } | null)?.model_type === "text",
  },
  [OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.Infron]]: {
    modelType: ModelType.Chat,
    // This public catalog includes media, embeddings and Responses-only models.
    includeModel: model => {
      const row = model as {
        id?: string;
        category_type?: string;
        supported_endpoint_types?: string[];
        deprecated?: boolean;
        is_display_only?: boolean;
      } | null;
      return row?.category_type === "LLM" && typeof row.id === "string" && !!row.id.trim() &&
        !row.deprecated && !row.is_display_only &&
        Array.isArray(row.supported_endpoint_types) && row.supported_endpoint_types.includes("openai");
    },
  },
  [OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.Flatkey]]: {
    requireKey: true,
    // The same catalog also lists image, video and audio models, and a few text
    // models that answer only another API format than chat completions.
    includeModel: model => {
      const row = model as { type?: string; supported_endpoint_types?: string[] | null } | null;
      return row?.type === "text" && (row.supported_endpoint_types ?? []).includes("openai");
    },
  },
  [OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.AiApi]]: {
    requireKey: true,
    // The same catalog also lists image, video and audio models.
    includeModel: model => ["text", "embeddings"].includes((model as { type?: string } | null)?.type ?? ""),
  },
};

// Looks up the discovery options of an endpoint, ignoring a trailing slash
// (a custom endpoint may be typed with one).
export function getOpenAiCompDiscovery(endpoint: string | undefined): OpenAiCompDiscoveryOptions | undefined {
  const base = (endpoint ?? "").trim().replace(/\/+$/, "");
  return base ? OPENAI_COMP_DISCOVERY[base] : undefined;
}

// A provider with a `modelType` is offered only for that model type; a provider
// without one (and the Custom endpoint) is offered for all model types.
export function isOpenAiCompProviderAvailableForModelType(endpoint: string | undefined, modelType: ModelType | undefined): boolean {
  const requiredType = getOpenAiCompDiscovery(endpoint)?.modelType;
  return requiredType ? requiredType === modelType : true;
}

export const SUPPORTED_IMG_FILE_EXTS: { [key: string]: string } = {
    '.jpeg': 'image/jpeg',
    '.jpg': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp'
} as const;

// Audio containers the agent can attach as context. The `input_audio.format`
// sent to the provider (and the dialog filters) are derived from these keys, so
// adding a row is enough - never hardcode the format elsewhere.
export const SUPPORTED_AUDIO_FILE_EXTS: { [key: string]: string } = {
    '.wav': 'audio/wav',
    '.mp3': 'audio/mpeg',
} as const;

// Text file extensions the agent can read as context. Mirrors
// ALLOWED_DROP_EXTENSIONS in ui/src/utils/dropFiles.ts and is used to build the
// filters of the "choose a file" dialog that replaces VS Code internal drags
// (VS Code does not deliver a payload for Explorer -> webview drags).
export const SUPPORTED_TEXT_FILE_EXTS: string[] = [
    'ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'py', 'java', 'cpp', 'c', 'h', 'hpp',
    'rs', 'go', 'rb', 'css', 'scss', 'less', 'html', 'json', 'jsonc', 'xml',
    'md', 'mdx', 'txt', 'rst', 'sh', 'bat', 'ps1', 'yaml', 'yml', 'toml', 'ini',
    'cfg', 'conf', 'env', 'sql', 'graphql', 'vue', 'svelte', 'astro', 'php', 'swift',
    'kt', 'scala', 'dart', 'lua', 'r', 'm', 'mm', 'zig', 'nim', 'v', 'cs'
];
