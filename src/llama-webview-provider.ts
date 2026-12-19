import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import { Application } from './application';
import { LlmModel, Env, Agent, ContextCustom, AgentCommand } from './types';
import { Configuration } from './configuration';
import { Plugin } from './plugin';
import { Utils } from './utils';
import { AGENT_COMMAND, ModelType, PREDEFINED_LISTS_KEYS, SETTING_NAME_FOR_LIST, PERSISTENCE_KEYS, SUPPORTED_TEXT_FILE_EXTS, OPENAI_COMP_PROVIDERS, OpenAiProvidersKeys, IS_LLAMA_APP_SUPPORTED, UiView } from './constants';
import { PREDEFINED_LISTS } from './lists';
import { WorkspaceFileCatalog } from './services/workspace-file-catalog';
import {
    TOOLS_PERMISSIONS_MODES,
    getToolsPermissionsModeInfo,
    isToolsPermissionsMode,
    normalizeToolsPermissionsMode
} from './services/permissions-mode';

export class LlamaWebviewProvider implements vscode.WebviewViewProvider {
    public static readonly viewType = 'llama-vscode.webview';
    private _webview: vscode.WebviewView | undefined;
    private readonly workspaceFileCatalog = new WorkspaceFileCatalog();
    private fileListCancellation: vscode.CancellationTokenSource | undefined;
    private fileListRequestSequence = 0;
    private commandHandlers: Map<string, (message: any, webviewView: vscode.WebviewView) => Promise<void>>;
    // Used by setState() to keep state updates of an older, finished session
    // from overwriting the state of the session that replaced it.
    private lastStateSessionId: number = -1;
    private lastStateFinished: boolean = true;
    // True while the default tools model is being started for the agent page, so
    // the UI shows "starting <default model>" instead of the empty state.
    private startingDefaultToolsModel: boolean = false;

    constructor(
        private readonly _extensionUri: vscode.Uri,
        private readonly app: Application,
        private readonly context: vscode.ExtensionContext
    ) { 
        this.commandHandlers = new Map([
                    ["sendText", this.sendText],
                    ["sendInSessionText", this.sendInSessionText],
                    ["sendAgentCommand", this.sendAgentCommand],
                    ["clearText", this.clearText],
                    ["showChatsHistory", this.showChatsHistory],
                    ["deleteCurrentChat", this.deleteCurrentChat],
                    ["configureTools", this.configureTools],
                    ["configureEditTools", this.configureEditTools],
                    ["stopSession", this.stopSession],
                    ["selectModelWithTools", this.selectModelWithTools],
                    ["selectModelForChat", this.selectModelForChat],
                    ["selectModelForEmbeddings", this.selectModelForEmbeddings],
                    ["selectModelForCompletion", this.selectModelForCompletion],
                    ["deselectCompletionModel", this.deselectCompletionModel],
                    ["moreCompletionModel", this.moreCompletionModel],
                    ["checkModelHealth", this.checkModelHealth],
                    ["selectAgentModel", this.selectAgentModel],
                    ["moreChatModel", this.moreChatModel],
                    ["moreEmbeddingsModel", this.moreEmbeddingsModel],
                    ["moreToolsModel", this.moreToolsModel],
                    ["moreAgent", this.moreAgent],
                    ["deselectChatModel", this.deselectChatModel],
                    ["deselectEmbsModel", this.deselectEmbsModel],
                    ["deselectToolsModel", this.deselectToolsModel],
                    ["deselectAgentModel   ", this.deselectAgentModel   ],
                    ["deselectAgent", this.deselectAgent],
                    ["selectEditAgent", this.selectEditAgent],
                    ["showCompletionModel", this.showCompletionModel],
                    ["showChatModel", this.showChatModel],
                    ["showEmbsModel", this.showEmbsModel],
                    ["showToolsModel", this.showToolsModel],
                    ["showAgentDetails", this.showAgentDetails],
                    ["selectAgent", this.selectAgent],
                    ["chatWithAI ", this.chatWithAI ],
                    ["installLlamacpp", this.installLlamacpp],
                    ["addHuggingfaceModel", this.addHuggingfaceModel],
                    ["addModelFromLlamaApp", this.addModelFromLlamaApp],
                    ["addModelFromOpenAiCompProvider", this.addModelFromOpenAiCompProvider],
                    ["selectEnv", this.selectEnv],
                    ["stopEnv", this.stopEnv],
                    ["showEnvView", this.showEnvView],
                    ["showAgentView", this.showAgentView],
                    ["showAgentEditor", this.showAgentEditor],
                    ["showAgentCommandEditor", this.showAgentCommandEditor],
                    ["selectEditAgentCommand", this.selectEditAgentCommand],
                    ["addEditAgentCommand", this.addEditAgentCommand],
                    ["copyAsNewAgentCommand", this.copyAsNewAgentCommand],
                    ["saveEditAgentCommand", this.saveEditAgentCommand],
                    ["resetExecutedTimes", this.resetExecutedTimes],
                    ["deleteEditAgentCommand", this.deleteEditAgentCommand],
                    // Per-command execution profile (Agent Command Editor).
                    ["selectAgentCommandToolsModel", this.selectAgentCommandToolsModel],
                    ["deselectAgentCommandToolsModel", this.deselectAgentCommandToolsModel],
                    ["moreAgentCommandToolsModel", this.moreAgentCommandToolsModel],
                    ["showAgentCommandToolsModel", this.showAgentCommandToolsModel],
                    ["selectAgentCommandAgent", this.selectAgentCommandAgent],
                    ["deselectAgentCommandAgent", this.deselectAgentCommandAgent],
                    ["showAgentCommandAgentDetails", this.showAgentCommandAgentDetails],
                    ["configureAgentCommandTools", this.configureAgentCommandTools],
                    ["removeAgentCommandTool", this.removeAgentCommandTool],
                    ["showAgentViewLocation", this.showAgentViewLocation],
                    ["showSelectedModels", this.showSelectedModels],
                    ["getFileList", this.getFileList],
                    ["cancelFileList", this.cancelFileList],
                    ["getAgentCommands", this.getAgentCommands],
                    ["getAgentTools", this.getAgentTools],
                    ["addContextProjectFile", this.addContextProjectFile],
                    ["removeContextProjectFile", this.removeContextProjectFile],
                    ["selectImageFile", this.selectImageFile],
                    ["addContextProjectImage", this.addContextProjectImage],
                    ["removeContextProjectImage", this.removeContextProjectImage],
                    // DAA: Audio Input
                    ["selectAudioFile", this.selectAudioFile],
                    ["addContextProjectAudio", this.addContextProjectAudio],
                    ["removeContextProjectAudio", this.removeContextProjectAudio],
                    //
                    ["addEditedAgentTool", this.addEditedAgentTool],
                    ["removeEditedAgentTool", this.removeEditedAgentTool],
                    ["saveEditAgent", this.saveEditAgent],
                    ["refreshEditedAgentTool", this.refreshEditedAgentTool],
                    ["editSelectedAgent", this.editSelectedAgent],
                    ["addEditAgent", this.addEditAgent],
                    ["copyAsNewAgent", this.copyAsNewAgent],
                    ["deleteAgent", this.deleteAgent],
                    ["openContextFile", this.openContextFile          ],
                    ["addContextDroppedFile", this.addContextDroppedFile],
                    ["importDroppedFile", this.importDroppedFile],
                    ["addContextFileDialog", this.addContextFileDialog],
                    ["addEnv", this.addEnv],
                    ["toggleCompletionsEnabled", this.toggleCompletionsEnabled],
                    ["toggleRagEnabled", this.toggleRagEnabled],
                    ["toggleAutoStartEnv", this.toggleAutoStartEnv],
                    ["setPermissionsMode", this.setPermissionsMode],
                    ["getVscodeSetting ", this.getVscodeSetting ],
                    ["setAsDefault", this.setAsDefault],
                    ["removeDefaultModel", this.removeDefaultModel],
                ]);
    }

    public get webview(): vscode.WebviewView | undefined {
        return this._webview;
    }

    configureEditTools = async (message: any, webviewView: vscode.WebviewView) => {
        const selectedTools = await this.app.agentService.selectTools(message.tools)
        this.app.agentService.resetEditedAgentTools();
        selectedTools.map(toolName => this.app.agentService.addEditedAgentTools(toolName,""))
        const selAgentTools = this.app.agentService.getEditedAgentTools();
        webviewView.webview.postMessage({
            command: 'updateAgentTools',
            files: Array.from(selAgentTools.entries())
        });
    }

    stopSession = async (message: any, webviewView: vscode.WebviewView) => {
        this.app.llamaAgent.stopAgent()
    }

    configureTools = async (message: any, webviewView: vscode.WebviewView) => {
        this.app.tools.selectTools()
    }

    showChatsHistory = async (message: any, webviewView: vscode.WebviewView) => {
        this.app.chatService.selectChatFromList()
    }

    clearText = async (message: any, webviewView: vscode.WebviewView) => {
        await this.clearChatText(webviewView)
    }

    sendAgentCommand = async (message: any, webviewView: vscode.WebviewView) => {
        const agentCommand = this.app.agentCommandService.removePreffix(message.agentCommand)
        this.app.llamaAgent.run(agentCommand, agentCommand)
    }

    sendInSessionText = async (message: any, webviewView: vscode.WebviewView) => {
        const accepted = await this.app.llamaAgent.setInSessionText(message.text ?? "");
        if (!accepted) {
            // No foreground session is listening (the run finished between the
            // click and this handler): hand the text back so the composer can
            // restore it instead of losing what the user typed.
            webviewView.webview.postMessage({
                command: 'inSessionTextRejected',
                text: message.text ?? "",
                // Context files travel with the message on the host side, so a
                // restored draft needs them back as chips as well.
                files: this.app.llamaAgent.getContextProjectFilesInfo()
            });
        }
    }

    sendText = async (message: any, webviewView: vscode.WebviewView) => {
        this.app.llamaAgent.run(message.text)
    }

    selectModelWithTools = async (message: any, webviewView: vscode.WebviewView) => {
        await this.app.modelService.selectAndSetModel(ModelType.Tools, this.app.configuration.tools_models_list);
    }
    
    selectModelForChat = async (message: any, webviewView: vscode.WebviewView) => {
        await this.app.modelService.selectAndSetModel(ModelType.Chat, this.app.configuration.chat_models_list);
    }
    
    selectModelForEmbeddings = async (message: any, webviewView: vscode.WebviewView) => {
        await this.app.modelService.selectAndSetModel(ModelType.Embeddings, this.app.configuration.embeddings_models_list);
    }
    
    selectModelForCompletion = async (message: any, webviewView: vscode.WebviewView) => {
        await this.app.modelService.selectAndSetModel(ModelType.Completion, this.app.configuration.completion_models_list);
    }
    
    deselectCompletionModel = async (message: any, webviewView: vscode.WebviewView) => {
        await this.app.modelService.deselectAndClearModel(ModelType.Completion);
    }
    
    moreCompletionModel = async (message: any, webviewView: vscode.WebviewView) => {
        await this.app.modelService.processModelActions(ModelType.Completion);
    }
    
    checkModelHealth = async (message: any, webviewView: vscode.WebviewView) => {
        await this.app.modelService.checkModelHealth(message.model);
    }
    
    selectAgentModel = async (message: any, webviewView: vscode.WebviewView) => {
        await this.app.modelService.selectAgentModel(ModelType.Tools, this.app.configuration.tools_models_list);                        
    }
    
    moreChatModel = async (message: any, webviewView: vscode.WebviewView) => {
        await this.app.modelService.processModelActions(ModelType.Chat);
    }
    
    moreEmbeddingsModel = async (message: any, webviewView: vscode.WebviewView) => {
        await this.app.modelService.processModelActions(ModelType.Embeddings);
    }
    
    moreToolsModel = async (message: any, webviewView: vscode.WebviewView) => {
        await this.app.modelService.processModelActions(ModelType.Tools);
    }
    
    moreAgent = async (message: any, webviewView: vscode.WebviewView) => {
        await this.app.agentService.processActions();
    }
    
    deselectChatModel = async (message: any, webviewView: vscode.WebviewView) => {
        await this.app.modelService.deselectAndClearModel(ModelType.Chat);
    }
    
    deselectEmbsModel = async (message: any, webviewView: vscode.WebviewView) => {
        await this.app.modelService.deselectAndClearModel(ModelType.Embeddings);
    }
    
    deselectToolsModel = async (message: any, webviewView: vscode.WebviewView) => {
        await this.app.modelService.deselectAndClearModel(ModelType.Tools);
    }
    
    deselectAgentModel = async (message: any, webviewView: vscode.WebviewView) => {
        this.app.setAgentModel(undefined);
        this.updateLlamaView();
    }
                    
    deselectAgent = async (message: any, webviewView: vscode.WebviewView) => {
        await this.app.agentService.deselectAgent();
    }
    
    selectEditAgent = async (message: any, webviewView: vscode.WebviewView) => {
        let agentsList = this.app.configuration.agents_list
        await this.app.agentService.editAgent(agentsList)
    }
    
    showCompletionModel = async (message: any, webviewView: vscode.WebviewView) => {
        this.app.modelService.showModelDetails(this.app.getComplModel());
    }
    
    showChatModel = async (message: any, webviewView: vscode.WebviewView) => {
        this.app.modelService.showModelDetails(this.app.getChatModel());
    }
    
    showEmbsModel = async (message: any, webviewView: vscode.WebviewView) => {
        this.app.modelService.showModelDetails(this.app.getEmbeddingsModel());
    }
    
    showToolsModel = async (message: any, webviewView: vscode.WebviewView) => {
        this.app.modelService.showModelDetails(this.app.getToolsModel());
    }
    
    showAgentDetails = async (message: any, webviewView: vscode.WebviewView) => {
        this.app.agentService.showAgentDetails(this.app.getAgent())
    }
    
    selectAgent = async (message: any, webviewView: vscode.WebviewView) => {
        let agentsList = this.app.configuration.agents_list
        agentsList = agentsList.concat(PREDEFINED_LISTS.get(PREDEFINED_LISTS_KEYS.AGENTS) as Agent[]);
        let shouldContinue = await this.app.dialogs.showYesNoDialog("This will remove the current conversation. Do you want to continue?")
        if (shouldContinue) {
            await this.app.agentService.pickAndSelectAgent(agentsList)
            await this.clearChatText(webviewView);
        }
    }
         
    chatWithAI = async (message: any, webviewView: vscode.WebviewView) => {
        this.app.askAi.closeChatWithAi(false);
        this.app.askAi.showChatWithAi(false, this.context);
    }
                    
    installLlamacpp = async (message: any, webviewView: vscode.WebviewView) => {
        this.app.menu.installLlamacpp();
    }
    
    addHuggingfaceModel = async (message: any, webviewView: vscode.WebviewView) => {
        await this.app.modelService.addModel(ModelType.Chat, "hf");
    }

    addModelFromLlamaApp = async (message: any, webviewView: vscode.WebviewView) => {
        // The UI hides the entry point outside Windows/macOS, but a stale UI or
        // an old bundle must not reach an endpoint that does not exist there.
        if (!IS_LLAMA_APP_SUPPORTED) {
            vscode.window.showWarningMessage('Llama app models are available on Windows and macOS only.');
            return;
        }
        await this.app.openAiCompModelStrategy.addModleFromEndpoint(
            OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.LlamaApp],
            false,
            OpenAiProvidersKeys.LlamaApp,
            this.app.modelService.getTypeDetails(ModelType.Tools)
        );
    }

    // Shortcut from the agent view menu: adds a tools model from an OpenAI
    // compatible provider without going through "Manage Tools Model..." first.
    // Same code path as that menu action (modelService.addModel -> 'oaiComp').
    addModelFromOpenAiCompProvider = async (message: any, webviewView: vscode.WebviewView) => {
        await this.app.modelService.addModel(ModelType.Tools, "oaiComp");
    }
    
    selectEnv = async (message: any, webviewView: vscode.WebviewView) => {
        await this.app.envService.selectEnv(this.app.configuration.envs_list, true);    
    }

    stopEnv = async (message: any, webviewView: vscode.WebviewView) => {
        await this.app.envService.stopEnv();    
    }
    
    showEnvView = async (message: any, webviewView: vscode.WebviewView) => {
        this.showEnvViewInUi();
    }

    
    
    showAgentView = async (message: any, webviewView: vscode.WebviewView) => {
        this.showAgentViewInUi();
    }
    
    showAgentEditor = async (message: any, webviewView: vscode.WebviewView) => {
        this.showAgentEditorInUi();
    }

    showAgentCommandEditor = async (message: any, webviewView: vscode.WebviewView) => {
        this.showAgentCommandEditorInUi();
    }

    selectEditAgentCommand = async (message: any, webviewView: vscode.WebviewView) => {
        const agentCommands = this.app.configuration.agent_commands as AgentCommand[];
        await this.app.agentCommandService.editAgentCommandFromList(agentCommands)
    }

    addEditAgentCommand = async (message: any, webviewView: vscode.WebviewView) => {
        const newAgentCommand: AgentCommand = {
            name: message.name ?? "",
            description: message.description ?? "",
            prompt: message.prompt ? message.prompt.split(/\r?\n/) : [],
            context: message.context ? message.context.split(/\r?\n/) : [],
            noPrompt: Boolean(message.noPrompt),
            isScript: Boolean(message.isScript),
            executePeriodically: Boolean(message.executePeriodically),
            startTime: message.startTime ?? "",
            period: message.period !== undefined && message.period !== "" ? Number(message.period) : undefined,
            totalExecutionTimes: message.totalExecutionTimes !== undefined && message.totalExecutionTimes !== "" ? Number(message.totalExecutionTimes) : undefined,
            // A brand-new command starts with a fresh budget.
            executedTimes: 0,
            ...this.getAgentCommandProfileFields(message)
        };
        this.addEditAgentCommandToUi(newAgentCommand);
    }

    /**
     * Normalises the per-command execution profile fields of an editor message.
     * A blank model / agent means "use the selected one", so the key is dropped
     * instead of persisting an empty value. `tools` keeps its three states:
     * absent (inherit), [] (no tools) and a list.
     */
    private getAgentCommandProfileFields(message: any): Pick<AgentCommand, "toolsModel" | "agent" | "tools"> {
        const result: Pick<AgentCommand, "toolsModel" | "agent" | "tools"> = {};
        const model = message?.toolsModel as LlmModel | null | undefined;
        if (model && typeof model.name === "string" && model.name.trim() !== "") {
            result.toolsModel = model;
        }
        const agent = typeof message?.agent === "string" ? message.agent.trim() : "";
        if (agent !== "") {
            result.agent = agent;
        }
        if (message?.tools !== undefined) {
            result.tools = Array.isArray(message.tools) ? message.tools.map((name: any) => String(name)) : undefined;
        }
        return result;
    }

    copyAsNewAgentCommand = async (message: any, webviewView: vscode.WebviewView) => {
        // const selectedCommand = this.app.agentCommandService.getAgentCommand(message.commandName);
        // if (selectedCommand) {
        //     const copy: AgentCommand = {
        //         ...selectedCommand,
        //         name: "Copy of " + selectedCommand.name
        //     };
        //     this.addEditAgentCommandToUi(copy);
        // }
        this.app.agentCommandService.copyAgentCommand()
    }

    saveEditAgentCommand = async (message: any, webviewView: vscode.WebviewView) => {
        if (!message.name || message.name.trim() === "") {
            vscode.window.showErrorMessage("Agent command should have a name!");
            return;
        }
        const agentCommandToSave: AgentCommand = {
            name: message.name,
            description: message.description ?? "",
            prompt: message.prompt ? message.prompt.split(/\r?\n/) : [],
            context: message.context ? message.context.split(/\r?\n/) : [],
            noPrompt: Boolean(message.noPrompt),
            isScript: Boolean(message.isScript),
            executePeriodically: Boolean(message.executePeriodically),
            startTime: message.startTime ?? "",
            period: message.period !== undefined && message.period !== "" ? Number(message.period) : undefined,
            totalExecutionTimes: message.totalExecutionTimes !== undefined && message.totalExecutionTimes !== "" ? Number(message.totalExecutionTimes) : undefined,
            ...this.getAgentCommandProfileFields(message)
        };
        await this.app.agentCommandService.addUpdateAgentCommand(agentCommandToSave);
    }

    deleteEditAgentCommand = async (message: any, webviewView: vscode.WebviewView) => {
        await this.app.agentCommandService.deleteAgentCommandByName(message.commandName);
        this.addEditAgentCommandToUi (null as any)
    }

    // ---- Per-command execution profile (Agent Command Editor) ----------------
    // Every handler here edits ONLY the editor state in the webview. Nothing is
    // persisted and no model is started: a scheduled run must never change the
    // user's currently selected tools model / agent / tools.

    selectAgentCommandToolsModel = async (message: any, webviewView: vscode.WebviewView) => {
        // `shoudStartModel = false`: starting a local model would hijack the
        // foreground and persist a global selection.
        const model = await this.app.modelService.selectModel(ModelType.Tools, this.app.configuration.tools_models_list, false);
        // Cancelling the picker keeps the current value (undefined != "remove").
        if (!model) return;
        webviewView.webview.postMessage({
            command: 'updateAgentCommandToolsModel',
            model
        });
    }

    deselectAgentCommandToolsModel = async (message: any, webviewView: vscode.WebviewView) => {
        webviewView.webview.postMessage({
            command: 'updateAgentCommandToolsModel',
            model: null
        });
    }

    moreAgentCommandToolsModel = async (message: any, webviewView: vscode.WebviewView) => {
        await this.app.modelService.processModelActions(ModelType.Tools);
    }

    showAgentCommandToolsModel = async (message: any, webviewView: vscode.WebviewView) => {
        // `message.model` is the command's model. `app.getToolsModel()` would show
        // the SELECTED model, which is not what the editor displays.
        const model = message?.model as LlmModel | undefined;
        if (!model) {
            vscode.window.showWarningMessage("The agent command has no tools model. The selected tools model is used.");
            return;
        }
        await this.app.dialogs.showOkDialog("Model details: \n\n" + this.app.modelService.getDetails(model));
    }

    selectAgentCommandAgent = async (message: any, webviewView: vscode.WebviewView) => {
        // Same list and index parsing as AgentService.pickAndSelectAgent(), but
        // without selecting the agent globally.
        const agentsList = this.app.configuration.agents_list as Agent[];
        const predefinedAgents = PREDEFINED_LISTS.get(PREDEFINED_LISTS_KEYS.AGENTS) as Agent[];
        const allAgents = agentsList.concat(predefinedAgents);

        const agentItems: vscode.QuickPickItem[] = [];
        let i = 0;
        for (const agent of agentsList) {
            i++;
            agentItems.push({ label: i + ". " + agent.name, description: agent.description });
        }
        for (const agent of predefinedAgents) {
            i++;
            agentItems.push({ label: i + ". (predefined) " + agent.name, description: agent.description });
        }
        agentItems.push({ label: (agentItems.length + 1) + ". Use the selected agent", description: "" });

        const agentItem = await vscode.window.showQuickPick(agentItems);
        if (!agentItem) return;

        let selectedAgent: Agent | undefined;
        const index = parseInt(agentItem.label.split(". ")[0], 10) - 1;
        if (index === allAgents.length) {
            // "Use the selected agent" -> no per-command agent.
            webviewView.webview.postMessage({ command: 'updateAgentCommandAgent', name: "" });
            return;
        }
        selectedAgent = allAgents[index];
        if (!selectedAgent) return;

        webviewView.webview.postMessage({
            command: 'updateAgentCommandAgent',
            name: selectedAgent.name
        });
    }

    deselectAgentCommandAgent = async (message: any, webviewView: vscode.WebviewView) => {
        webviewView.webview.postMessage({
            command: 'updateAgentCommandAgent',
            name: ""
        });
    }

    showAgentCommandAgentDetails = async (message: any, webviewView: vscode.WebviewView) => {
        const name = String(message?.name ?? "").trim();
        if (name === "") {
            vscode.window.showWarningMessage("The agent command has no agent. The selected agent is used.");
            return;
        }
        const agents = (this.app.configuration.agents_list as Agent[])
            .concat(PREDEFINED_LISTS.get(PREDEFINED_LISTS_KEYS.AGENTS) as Agent[]);
        const agent = agents.find(candidate => candidate?.name === name);
        if (!agent) {
            vscode.window.showWarningMessage(`Agent "${name}" was not found.`);
            return;
        }
        await this.app.dialogs.showOkDialog("Agent details: \n\n" + this.app.agentService.getAgentDetailsAsString(agent));
    }

    configureAgentCommandTools = async (message: any, webviewView: vscode.WebviewView) => {
        // Reuses the agent editor picker, which already pre-selects `picked:`.
        const names = await this.app.agentService.selectTools(message?.tools ?? []);
        webviewView.webview.postMessage({
            command: 'updateAgentCommandTools',
            // getToolDescriptions() also covers disabled and custom tools, which
            // getTools() (the globally enabled set) does not.
            files: this.app.tools.getToolDescriptions(names)
        });
    }

    removeAgentCommandTool = async (message: any, webviewView: vscode.WebviewView) => {
        const current = Array.isArray(message?.tools) ? message.tools.map((name: any) => String(name)) : [];
        const remaining = current.filter((name: string) => name !== message?.toolName);
        webviewView.webview.postMessage({
            command: 'updateAgentCommandTools',
            files: this.app.tools.getToolDescriptions(remaining)
        });
    }

    resetExecutedTimes = async (message: any, webviewView: vscode.WebviewView) => {
        const commandName = String(message?.name ?? "").trim();
        if (!commandName) {
            vscode.window.showWarningMessage("Select an agent command before resetting the executed times.");
            return;
        }
        try {
            // Only user commands may be written - predefined ones live in lists.ts
            // and never exist in the setting (getAgentCommand() would return them).
            const stored = (this.app.configuration.agent_commands as AgentCommand[]).find(cmd => cmd.name === commandName);
            if (!stored) {
                vscode.window.showWarningMessage(`The agent command "${commandName}" is not saved yet - nothing to reset.`);
                return;
            }
            const changed = await this.app.agentCommandService.setExecutedTimes(commandName, 0);
            if (!changed) {
                vscode.window.showWarningMessage(`The executed times of "${commandName}" are already 0.`);
            }
            // Patch ONLY the counter in the editor - re-posting the whole command
            // would discard unsaved edits in the other fields. The settings write
            // re-arms an exhausted periodic command via agentCommandScheduler.reschedule().
            webviewView.webview.postMessage({
                command: 'executedTimesReset',
                name: commandName,
                executedTimes: 0
            });
        } catch (error) {
            vscode.window.showErrorMessage(`Could not reset the executed times: ${error instanceof Error ? error.message : String(error)}`);
        }
    }

    showAgentViewLocation = async (message: any, webviewView: vscode.WebviewView) => {
        const location: 'left' | 'right' = message?.location === 'right' ? 'right' : 'left';
        // View container ids generated by VS Code for the containers contributed in package.json.
        //  - left:  "llama-vscode-sidebar" (activity bar / primary side bar)
        //  - right: "llama-vscode-right"   (secondary side bar)
        const destinationId = location === 'right'
            ? 'workbench.view.extension.llama-vscode-right'
            : 'workbench.view.extension.llama-vscode-sidebar';
        try {
            // Internal command that relocates the existing webview view between sidebar containers.
            // The webview instance (and with it the React state / chat text) is preserved across the move,
            // because the agent conversation itself lives in the extension host (LlamaAgent).
            await vscode.commands.executeCommand("vscode.moveViews", {
                viewIds: [LlamaWebviewProvider.viewType],
                destinationId: destinationId
            });
            // Reveal/focus the (now relocated) webview and make sure the agent view is active in the UI.
            setTimeout(() => {
                vscode.commands.executeCommand('llama-vscode.webview.focus');
                if (this._webview) {
                    this.setView("agent");
                }
            }, 200);
        } catch (err) {
            vscode.window.showErrorMessage("Could not move the agent view: " + (err instanceof Error ? err.message : String(err)));
        }
    }
    
    showSelectedModels = async (message: any, webviewView: vscode.WebviewView) => {
        await this.app.envService.showCurrentEnv();    
    }
    
    getFileList = async (message: any, webviewView: vscode.WebviewView) => {
        const requestId = typeof message.requestId === 'number' ? message.requestId : ++this.fileListRequestSequence;
        let requestKind: 'workspace' | 'custom' = 'workspace';
        let fileKeys: string[] = [];
        let fileDetails: Record<string, string> = {};
        let truncated = false;
        let workspaceEmpty = false;
        let error = '';
        let cancellation: vscode.CancellationTokenSource | undefined;

        try {
            const contextCustom = this.app.configuration.context_custom as ContextCustom;
            if (contextCustom && contextCustom.get_list) {
                requestKind = 'custom';
                if (fs.existsSync(contextCustom.get_list)) {
                    const toolFunction = await Utils.getFunctionFromFile(contextCustom.get_list);
                    fileKeys = await toolFunction();
                } else {
                    fileKeys = (await Plugin.execute(contextCustom.get_list as keyof typeof Plugin.methods)) as string[];
                }
                fileKeys = Array.isArray(fileKeys) ? fileKeys : [];
            } else {
                this.fileListCancellation?.cancel();
                this.fileListCancellation?.dispose();
                cancellation = new vscode.CancellationTokenSource();
                this.fileListCancellation = cancellation;
                const result = await this.workspaceFileCatalog.search(
                    typeof message.query === 'string' ? message.query : '',
                    cancellation.token
                );
                fileKeys = result.files;
                fileDetails = result.fileDetails;
                truncated = result.truncated;
                workspaceEmpty = result.workspaceEmpty;
            }
        } catch (err) {
            // A cancelled, superseded request must not replace the new picker's
            // loading state with an error. Its response is ignored in the UI too.
            if (cancellation?.token.isCancellationRequested) return;
            console.error('Failed to get file list:', err);
            error = 'Could not load the file list. Choose Retry to try again.';
        } finally {
            if (cancellation && this.fileListCancellation === cancellation) {
                this.fileListCancellation = undefined;
                cancellation.dispose();
            }
        }

        webviewView.webview.postMessage({
            command: 'updateFileList',
            requestId,
            kind: requestKind,
            files: fileKeys,
            fileDetails,
            truncated,
            workspaceEmpty,
            error
        });
    }

    cancelFileList = async (_message: any, _webviewView: vscode.WebviewView) => {
        // getFileList's finally block owns disposal. Leaving the source in place
        // also lets a subsequent search supersede the same in-flight operation.
        this.fileListCancellation?.cancel();
    }
    
    getAgentCommands = async (message: any, webviewView: vscode.WebviewView) => {
        const agentCommands = this.app.agentCommandService.getAgentCommandsList()
        
        webviewView.webview.postMessage({
            command: 'updateFileList',
            requestId: message.requestId,
            kind: 'commands',
            files: agentCommands
        });
    }
           
    getAgentTools = async (message: any, webviewView: vscode.WebviewView) => {
        let agentTools = this.app.tools.getTools().map(tool => tool.function.name +  " | " + tool.function.description)
        webviewView.webview.postMessage({
            command: 'updateFileList',
            files: agentTools
        });
    }
     
    addContextProjectFile = async (message: any, webviewView: vscode.WebviewView) => {
        let fileNames = message.fileLongName.split("|");
        this.app.llamaAgent.addContextProjectFile(fileNames[1].trim(),fileNames[0].trim());
        this.postContextFiles(webviewView);
    }
    
    addContextDroppedFile = async (message: any, webviewView: vscode.WebviewView) => {
        let filePath = message.filePath;
        const fileName = message.fileName;
        // A drop may only carry a workspace-relative label ("src/app.ts") when
        // the drag exposed no absolute payload. `vscode.Uri.file()` would resolve
        // that against the extension host CWD and `openTextDocument` would fail,
        // so resolve it against the workspace folder first.
        if (filePath && !path.isAbsolute(filePath)) {
            const folder = vscode.workspace.workspaceFolders?.[0];
            if (folder) filePath = path.join(folder.uri.fsPath, filePath);
        }
        if (filePath && fileName) {
            this.app.llamaAgent.addContextProjectFile(filePath, fileName);
            this.postContextFiles(webviewView);
        }
    }

    // A file dropped from outside VS Code arrives as a `File` object whose real
    // path is no longer exposed to a webview (Electron removed `File.path`), so
    // the UI sends the content instead. It is stored in the extension's global
    // storage and registered like any other context file, which keeps the rest
    // of the agent pipeline (openTextDocument + line ranges) unchanged.
    importDroppedFile = async (message: any, webviewView: vscode.WebviewView) => {
        const fileName: string = message.fileName;
        const text: string = message.text;
        if (!fileName || typeof text !== 'string') return;

        try {
            const folder = path.join(this.context.globalStorageUri.fsPath, 'dropped');
            await fs.promises.mkdir(folder, { recursive: true });
            // Keep the original name (it is shown in the context chip) but make
            // it unique so dropping the same file twice cannot collide.
            const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
            const filePath = path.join(folder, `${unique}-${path.basename(fileName)}`);
            await fs.promises.writeFile(filePath, text, 'utf8');
            this.app.llamaAgent.addContextProjectFile(filePath, fileName);
        } catch (error) {
            vscode.window.showErrorMessage(`Could not import the dropped file: ${error}`);
        }
        this.postContextFiles(webviewView);
    }

    // VS Code blocks data for drags that start inside the workbench (Explorer ->
    // webview arrives without a payload), so the agent view offers a file dialog
    // instead. `fileName` is a best-effort hint from the drag: when VS Code leaked
    // a name it is used to pre-select the extension filter and to name the dialog.
    addContextFileDialog = async (message: any, webviewView: vscode.WebviewView) => {
        const hintName: string = typeof message.fileName === 'string' ? path.basename(message.fileName) : '';

        // Filters: one entry for the dropped file's own extension (so the dialog
        // opens on the right kind of file), then the generic text groups.
        const filters: { [name: string]: string[] } = {};
        const hintExt = hintName.includes('.') ? path.extname(hintName).toLowerCase() : '';
        if (hintExt && hintExt.length > 1) {
            filters[`${hintExt.slice(1).toUpperCase()} files`] = [hintExt.slice(1)];
        }
        filters['Supported text files'] = SUPPORTED_TEXT_FILE_EXTS;
        filters['All files'] = ['*'];

        const root = vscode.workspace.workspaceFolders?.[0]?.uri;
        const uris = await vscode.window.showOpenDialog({
            canSelectMany: true,
            openLabel: 'Add to Context',
            defaultUri: root,
            filters
        });
        if (!uris || uris.length === 0) return;

        for (const uri of uris) {
            this.app.llamaAgent.addContextProjectFile(uri.fsPath, path.basename(uri.fsPath));
        }
        this.postContextFiles(webviewView);
    }

    private postContextFiles(webviewView: vscode.WebviewView) {
        const contextFiles = this.app.llamaAgent.getContextProjectFiles();
        webviewView.webview.postMessage({
            command: 'updateContextFiles',
            files: Array.from(contextFiles.entries())
        });
    }

    // The files imported from an OS drop are copies in the extension storage.
    // Remove the ones that are no longer attached so a long session does not
    // accumulate them (they are only read while they are in the context).
    public async cleanImportedDropFiles() {
        const folder = path.join(this.context.globalStorageUri.fsPath, 'dropped');
        try {
            if (!fs.existsSync(folder)) return;
            const attached = new Set(this.app.llamaAgent.getContextProjectFiles().keys());
            for (const entry of await fs.promises.readdir(folder)) {
                const full = path.join(folder, entry);
                if (!attached.has(full)) await fs.promises.unlink(full);
            }
        } catch (error) {
            console.warn('Could not clean the imported drop files:', error);
        }
    }
        
    removeContextProjectFile = async (message: any, webviewView: vscode.WebviewView) => {
        this.app.llamaAgent.removeContextProjectFile(message.fileLongName);
        const updatedContextFiles = this.app.llamaAgent.getContextProjectFiles();
        webviewView.webview.postMessage({
            command: 'updateContextFiles',
            files: Array.from(updatedContextFiles.entries())
        });
    }
    
    selectImageFile = async (message: any, webviewView: vscode.WebviewView) => {
        var selImgPath = await this.app.llamaAgent.selectImageFile();
        this.app.llamaAgent.addContextProjectImage(selImgPath)
        webviewView.webview.postMessage({
            command: 'updateContextImage',
            image: selImgPath
        });
    }

    selectAudioFile = async (message: any, webviewView: vscode.WebviewView) => {
        const selAudioPath = await this.app.llamaAgent.selectAudioFile();
        this.app.llamaAgent.addContextProjectAudio(selAudioPath);
        webviewView.webview.postMessage({ command: 'updateContextAudio', audio: selAudioPath }); };
     
    addContextProjectImage = async (message: any, webviewView: vscode.WebviewView) => {
        let imagePath = message.image;
        this.app.llamaAgent.addContextProjectImage(imagePath);
        const contextImage = this.app.llamaAgent.getContextProjecImage();
        webviewView.webview.postMessage({
            command: 'updateContextImage',
            image: contextImage
        });
    }

    addContextProjectAudio = async (message: any, webviewView: vscode.WebviewView) => {
        let audioPath = message.audio;
        this.app.llamaAgent.addContextProjectAudio(audioPath);
        const contextAudio = this.app.llamaAgent.getContextProjectAudio();
        webviewView.webview.postMessage({
            command: 'updateContextAudio',
            audio: contextAudio,
        });
    };
     
    removeContextProjectImage = async (message: any, webviewView: vscode.WebviewView) => {
        this.app.llamaAgent.removeContextProjectImage();
        webviewView.webview.postMessage({
            command: 'updateContextImage',
            files: ""
        });
    }

    removeContextProjectAudio = async (message: any, webviewView: vscode.WebviewView) => {
        this.app.llamaAgent.removeContextProjectAudio();
        webviewView.webview.postMessage({
            command: 'updateContextAudio',
            audio: "",
        });
    };
     
    addEditedAgentTool = async (message: any, webviewView: vscode.WebviewView) => {
        let toolsNames = message.fileLongName.split("|");
        this.app.agentService.addEditedAgentTools(toolsNames[0].trim(),toolsNames[1].trim());
        const editedAgentTools = this.app.agentService.getEditedAgentTools();
        webviewView.webview.postMessage({
            command: 'updateAgentTools',
            files: Array.from(editedAgentTools.entries())
        });
    }
     
    removeEditedAgentTool = async (message: any, webviewView: vscode.WebviewView) => {
        this.app.agentService.removeEditedAgentTools(message.fileLongName);
        const updatedTools = this.app.agentService.getEditedAgentTools();
        webviewView.webview.postMessage({
            command: 'updateAgentTools',
            files: Array.from(updatedTools.entries())
        });
    }
 
    saveEditAgent = async (message: any, webviewView: vscode.WebviewView) => {
        if (!message.name) {
            vscode.window.showErrorMessage("Agent should have a name!")
            return;
        }
        let agentModelToSave: LlmModel | undefined = undefined
        if (message.toolsModel) agentModelToSave = this.app.getTmpAgentModel();
        let agentToSave: Agent = {
            name: message.name, 
            description: message.description,
            subagentEnabled: message.subagentEnabled,
            systemInstruction: message.systemInstruction.split(/\r?\n/),
            toolsModel: agentModelToSave,
            tools: message.tools
        } 
        await this.app.agentService.addUpdateAgent(agentToSave)
    }
     
    refreshEditedAgentTool = async (message: any, webviewView: vscode.WebviewView) => {
        const refreshedTols = this.app.agentService.getEditedAgentTools();
        webviewView.webview.postMessage({
            command: 'updateAgentTools',
            files: Array.from(refreshedTols.entries())
        });
    }
     
    editSelectedAgent = async (message: any, webviewView: vscode.WebviewView) => {
        const selectedAgent = this.app.getAgent()
        this.addEditAgnt(selectedAgent);
    }
                    
    addEditAgent = async (message: any, webviewView: vscode.WebviewView) => {
        let toolsModel = Application.emptyModel
        if (message.toolsModel) toolsModel = this.app.getTmpAgentModel();
        const newAgent: Agent = {
            name: message.name, 
            description: message.description,
            subagentEnabled: message.subagentEnabled,
            systemInstruction: message.systemInstruction, 
            toolsModel: toolsModel,
            tools: message.tools
        }
        this.addEditAgnt(newAgent);
    }
     
    copyAsNewAgent = async (message: any, webviewView: vscode.WebviewView) => {
        this.app.agentService.copyAgent()
    }
    
    deleteAgent = async (message: any, webviewView: vscode.WebviewView) => {
        this.app.agentService.deleteAgent()
    }
    
    openContextFile = async (message: any, webviewView: vscode.WebviewView) => {
        const fileParts = message.fileLongName.split("|");
        const fileLongName = fileParts[0].trim();
        const uri = vscode.Uri.file(fileLongName);
        const document = await vscode.workspace.openTextDocument(uri);
        await vscode.window.showTextDocument(document);
        if (fileLongName.length >=3) {
            const firstLine = parseInt(fileParts[1].trim());
            const secondLine = parseInt(fileParts[2].trim());
            const editor = vscode.window.activeTextEditor;
            if (editor) {
                const range = new vscode.Range(firstLine - 1, 0, secondLine - 1, Number.MAX_SAFE_INTEGER);
                editor.selection = new vscode.Selection(range.start, range.end);
                editor.revealRange(range, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
            }
        }
    }
                    
    addEnv = async (message: any, webviewView: vscode.WebviewView) => {
        this.app.envService.addEnv(this.app.configuration.envs_list, SETTING_NAME_FOR_LIST.ENVS)
    }
    
    toggleCompletionsEnabled = async (message: any, webviewView: vscode.WebviewView) => {
        this.app.configuration.updateConfigValue("enabled", message.enabled)
    }
    
    toggleRagEnabled = async (message: any, webviewView: vscode.WebviewView) => {
        this.app.configuration.updateConfigValue("rag_enabled", message.enabled)
    }
    
    toggleAutoStartEnv = async (message: any, webviewView: vscode.WebviewView) => {
        await this.app.configuration.updateEnvStartLastUsed(message.enabled)
    }

    // The composer footer button writes the setting. The value is validated
    // here (not only in the UI) because a stale bundle, a hand-written message
    // or a future mode must never end up in the setting: an unknown value would
    // silently fall back to the "ask"-less branch in tools.ts.
    setPermissionsMode = async (message: any, webviewView: vscode.WebviewView) => {
        const mode = message?.mode;
        if (!isToolsPermissionsMode(mode)) {
            console.warn('Ignoring an unknown tools permissions mode:', mode);
            // Still refresh the UI: it may be showing a value the extension does
            // not have (e.g. after the setting was reset by hand).
            this.updatePermissionsModeInView();
            return;
        }
        await this.app.configuration.updateConfigValue("tools_permissions_mode", mode);
        // `updateConfigValue` does not refresh the webview by itself, so post the
        // new value explicitly. Posting it unconditionally keeps this correct even
        // when the setting already had that value (no configuration change event).
        this.updatePermissionsModeInView();
    }

    // The composer footer shows the current permissions mode and offers the
    // other ones. Both the value and the list come from the extension, so the
    // labels/explanations in the UI cannot drift from package.json.
    public updatePermissionsModeInView() {
        const mode = normalizeToolsPermissionsMode(this.app.configuration.tools_permissions_mode);
        this._webview?.webview?.postMessage({
            command: 'updatePermissionsMode',
            mode,
            // Short label used by the footer button ("ask", "auto ask", ...).
            shortLabel: getToolsPermissionsModeInfo(mode).shortLabel,
            modes: TOOLS_PERMISSIONS_MODES
        });
    }
        
    getVscodeSetting = async (message: any, webviewView: vscode.WebviewView) => {
        const settingValue = this.app.configuration[message.key as keyof Configuration];
        this.updateSettingInEnvView(message.key, settingValue);
    }
                    
    deleteCurrentChat = async (message: any, webviewView: vscode.WebviewView) => {
        try {
            await this.app.chatService.deleteCurrentChat();
            console.log('Chat deleted successfully');
            await this.clearChatText(webviewView);
        } catch (error) {
            console.error('Error deleting chat:', error);
            vscode.window.showErrorMessage('Error deleting chat: ' + (error instanceof Error ? error.message : String(error)));
        }
    }


    setAsDefault = async (message: any, webviewView: vscode.WebviewView) => {
        const modelName = message.modelName;
        const modelType = message.modelType as ModelType;
        
        if (!modelName || !modelType) {
            console.error('Missing modelName or modelType in setAsDefault message');
            return;
        }

        let allModels: LlmModel[] = [];
        switch (modelType) {
            case ModelType.Completion:
                allModels = this.app.configuration.completion_models_list.concat(PREDEFINED_LISTS.get(ModelType.Completion) as LlmModel[]);
                break;
            case ModelType.Chat:
                allModels = this.app.configuration.chat_models_list.concat(PREDEFINED_LISTS.get(ModelType.Chat) as LlmModel[]);
                break;
            case ModelType.Embeddings:
                allModels = this.app.configuration.embeddings_models_list.concat(PREDEFINED_LISTS.get(ModelType.Embeddings) as LlmModel[]);
                break;
            case ModelType.Tools:
                allModels = this.app.configuration.tools_models_list.concat(PREDEFINED_LISTS.get(ModelType.Tools) as LlmModel[]);
                break;
        }

        const model = allModels.find(m => m.name === modelName);
        if (!model) {
            console.error(`Model ${modelName} not found for type ${modelType}`);
            return;
        }

        switch (modelType) {
            case ModelType.Completion:
                this.app.persistence.setGlobalValue(PERSISTENCE_KEYS.DEFAULT_COMPL_MODEL, model);
                break;
            case ModelType.Chat:
                this.app.persistence.setGlobalValue(PERSISTENCE_KEYS.DEFAULT_CHAT_MODEL, model);
                break;
            case ModelType.Embeddings:
                this.app.persistence.setGlobalValue(PERSISTENCE_KEYS.DEFAULT_EMBS_MODEL, model);
                break;
            case ModelType.Tools:
                this.app.persistence.setGlobalValue(PERSISTENCE_KEYS.DEFAULT_TOOLS_MODEL, model);
                break;
        }

        this.updateDefaultModelsInView();
        vscode.window.showInformationMessage(`Model "${modelName}" set as default for ${modelType}`);
    }


    removeDefaultModel = async (message: any, webviewView: vscode.WebviewView) => {
        const modelType = message.modelType;
        
        if (!modelType) {
            console.error('Missing modelType in removeDefaultModel message');
            return;
        }

        switch (modelType) {
            case ModelType.Completion:
                this.app.persistence.setGlobalValue(PERSISTENCE_KEYS.DEFAULT_COMPL_MODEL, null);
                break;
            case ModelType.Chat:
                this.app.persistence.setGlobalValue(PERSISTENCE_KEYS.DEFAULT_CHAT_MODEL, null);
                break;
            case ModelType.Embeddings:
                this.app.persistence.setGlobalValue(PERSISTENCE_KEYS.DEFAULT_EMBS_MODEL, null);
                break;
            case ModelType.Tools:
                this.app.persistence.setGlobalValue(PERSISTENCE_KEYS.DEFAULT_TOOLS_MODEL, null);
                break;
        }

        this.updateDefaultModelsInView();
        vscode.window.showInformationMessage(`Default model removed for ${modelType}`);
    }
    public resolveWebviewView(
        webviewView: vscode.WebviewView,
        context: vscode.WebviewViewResolveContext,
        _token: vscode.CancellationToken,
    ) {
        this._webview = webviewView;
        
        webviewView.webview.options = {
            // Allow scripts in the webview
            enableScripts: true,
            // Allow command: links (e.g. "Files changes" in the agent log) to
            // invoke the corresponding VS Code command when clicked.
            enableCommandUris: ['llama-vscode.openChangedFile'],
            localResourceRoots: [
                this._extensionUri,
                vscode.Uri.file(path.join(this._extensionUri.fsPath, 'ui', 'dist'))
            ]
        } as any;

        webviewView.webview.html = this._getHtmlForWebview(webviewView.webview);

        // Handle messages from the webview
        webviewView.webview.onDidReceiveMessage(
            async (message) => {
                

                console.log('Webview received message:', message);
                console.log('Message command:', message.command);

                const handler = this.commandHandlers.get(message.command);
                if (handler) {
                    return await handler(message, webviewView);
                } else {
                    console.log('Unknown command:', message.command);
                }
            }
        );

        // Send initial welcome message when webview is ready
        setTimeout(() => {
            webviewView.webview.postMessage({
                command: 'updateText',
                text: 'Welcome to Llama Agent'
            });
            
            this.updateLlamaView();

            // Send initial context files
            const contextFiles = this.app.llamaAgent.getContextProjectFiles();
            webviewView.webview.postMessage({
                command: 'updateContextFiles',
                files: Array.from(contextFiles.entries())
            });

            // The agent page is what is shown by default when the sidebar opens,
            // so the default tools model has to be picked up here as well - this
            // is the path taken when the user just clicks the llama icon and never
            // goes through showAgentViewInUi().
            void this.selectDefaultToolsModelForAgentView();
        }, 1000);

        // Refresh context files when the webview becomes visible again
        // (handles 2nd, 3rd, etc. clicks on the sidebar icon)
        webviewView.onDidChangeVisibility(() => {
            if (webviewView.visible) {
                console.log('Webview became visible - refreshing context files');
                const contextFiles = this.app.llamaAgent.getContextProjectFiles();
                webviewView.webview.postMessage({
                    command: 'updateContextFiles',
                    files: Array.from(contextFiles.entries())
                });
                // The user may have configured a default tools model (or an
                // endpoint_tools) while the panel was hidden, so retry here. The
                // call is a no-op once a model is selected.
                void this.selectDefaultToolsModelForAgentView();
            }
        });
    }    

    private async clearChatText(webviewView: vscode.WebviewView) {
        this.app.llamaAgent.resetMessages();
        this.app.llamaAgent.resetContext();
        await this.app.chatService.selectUpdateChat({ name: "", id: "" });
        this._webview?.webview?.postMessage({
            command: 'updateText',
            text: ''
        });
        webviewView.webview.postMessage({
            command: 'updateContextImage',
            image: ""
        });
        webviewView.webview.postMessage({
            command: 'updateContextAudio',
            audio: ""
        })
    }

    public addEditAgnt(agent: Agent) {
        this.app.agentService.resetEditedAgentTools();
        agent.tools?.map(tool => this.app.agentService.addEditedAgentTools(tool, ""));
        const edAgtools = this.app.agentService.getEditedAgentTools();
        this.app.setAgentModel(agent.toolsModel);
        this._webview?.webview?.postMessage({
            command: 'loadAgent',
            name: agent?.name,
            description: agent?.description,
            subagentEnabled: agent?.subagentEnabled,
            systemInstruction: agent?.systemInstruction.join("\n"),
            toolsModel: agent?.toolsModel?.name??'',
            tools: Array.from(edAgtools.entries())
        });
    }

    private updateSettingInEnvView(key: string, settingValue: any) {
        this._webview?.webview?.postMessage({
            command: 'vscodeSettingValue',
            key: key,
            value: settingValue
        });
    }

    public updateSettingsInView(){
        this.updateSettingInEnvView('enabled', this.app.configuration.enabled);
        this.updateSettingInEnvView('rag_enabled', this.app.configuration.rag_enabled);
        this.updateSettingInEnvView('env_start_last_used', this.app.configuration.env_start_last_used);
        this.updateSettingInEnvView('health_check_compl_enabled', this.app.configuration.health_check_compl_enabled);
        this.updateSettingInEnvView('health_check_chat_enabled', this.app.configuration.health_check_chat_enabled);
        this.updateSettingInEnvView('health_check_embs_enabled', this.app.configuration.health_check_embs_enabled);
        this.updateSettingInEnvView('health_check_tools_enabled', this.app.configuration.health_check_tools_enabled);
    }

    private updateDefaultModelsInView() {
        const defaultComplModel = this.app.persistence.getGlobalValue(PERSISTENCE_KEYS.DEFAULT_COMPL_MODEL) as LlmModel | undefined;
        const defaultChatModel = this.app.persistence.getGlobalValue(PERSISTENCE_KEYS.DEFAULT_CHAT_MODEL) as LlmModel | undefined;
        const defaultEmbsModel = this.app.persistence.getGlobalValue(PERSISTENCE_KEYS.DEFAULT_EMBS_MODEL) as LlmModel | undefined;
        const defaultToolsModel = this.app.persistence.getGlobalValue(PERSISTENCE_KEYS.DEFAULT_TOOLS_MODEL) as LlmModel | undefined;

        this._webview?.webview?.postMessage({
            command: 'updateDefaultModels',
            completionModel: defaultComplModel?.name || '',
            chatModel: defaultChatModel?.name || '',
            embeddingsModel: defaultEmbsModel?.name || '',
            toolsModel: defaultToolsModel?.name || ''
        });
    }

    updateRequestsInfoInView = () => {
        const chat = this.app.getChat()
        this._webview?.webview?.postMessage({
            // Historical name was 'updateRquestsStats' (typo); the UI accepts both.
            command: 'updateRequestsStats',
            totalTokens: chat?.tokenDetails?.lastReqTokens??0,
            inputTokens: chat?.tokenDetails?.inputTokens??0,
            outputTokens: chat?.tokenDetails?.outputTokens??0,
            cachedTokens: chat?.tokenDetails?.cachedTokens??0,
            price: chat?.tokenDetails?.price??0,
            chatTotalTokens: chat?.tokenDetails?.chatTokens??0,
            chatInputTokens: chat?.tokenDetails?.chatInputTokens??0,
            chatOutputTokens: chat?.tokenDetails?.chatOutputTokens??0,
            chatCachedTokens: chat?.tokenDetails?.chatCachedTokens??0,
            chatPrice: chat?.tokenDetails?.chatPrice??0,
        });
    }

    private updateEmbsModel(status: string = "") {
        const currentEmbeddingsModel: LlmModel = this.app.getEmbeddingsModel();
        let modelName = currentEmbeddingsModel.name
        if (this.app.configuration.health_check_embs_enabled  && status && status.toLowerCase() != "ok")
            modelName += ": " + status;
        this._webview?.webview?.postMessage({
            command: 'updateEmbeddingsModel',
            model: modelName || 'No model selected'
        });
    }

    private updateChatModel(status: string = "") {
        const currentChatModel: LlmModel = this.app.getModel(ModelType.Chat);
        let modelName = currentChatModel.name
        if (this.app.configuration.health_check_chat_enabled  && status && status.toLowerCase() != "ok")
            modelName += ": " + status;
        this._webview?.webview?.postMessage({
            command: 'updateChatModel',
            model: modelName || 'No model selected'
        });
    }

    private updateToolsModel(status: string = "") {
        const currentToolsModel: LlmModel = this.app.getToolsModel();
        let modelName = currentToolsModel.name
        if (this.app.configuration.health_check_tools_enabled  && status && status.toLowerCase() != "ok")
            modelName += ": " + status;
        this._webview?.webview?.postMessage({
            command: 'updateToolsModel',
            model: modelName || 'No model selected',
            // A configured endpoint_tools makes the agent usable without any
            // selected model (llama-agent.ts accepts that combination), so the UI
            // must not show the "no tools model" empty state in that case.
            toolsEndpoint: this.app.modelService.hasToolsEndpoint(),
            // True while the default tools model is being started, so the page can
            // show progress instead of the empty state for a few seconds.
            startingDefault: this.startingDefaultToolsModel,
            // The default model is worth naming: it explains why the page is busy
            // and where the selection comes from.
            defaultModel: this.app.modelService.getDefaultToolsModel()?.name ?? ''
        });
    }

    private updateTmpAgentModel() {
        const currentTmpAgentModel: LlmModel = this.app.getTmpAgentModel();
        this._webview?.webview?.postMessage({
            command: 'updateTmpAgentModel',
            model: currentTmpAgentModel.name || ''
        });
    }

    public updateComplsModel(status: string = "") {
        const currentComplModel: LlmModel = this.app.getModel(ModelType.Completion);
        let modelName = currentComplModel.name
        if (this.app.configuration.health_check_compl_enabled  && status && status.toLowerCase() != "ok")
            modelName += ": " + status;
        this._webview?.webview?.postMessage({
            command: 'updateCompletionModel',
            model: modelName || 'No model selected'
        });
    }

    private updateAgent() {
        const currentAgent: Agent = this.app.getAgent();
        this._webview?.webview?.postMessage({
            command: 'updateAgent',
            agent: currentAgent.name || 'No agent selected'
        });
    }

    private updateEnv() {
        const currentEnv: Env = this.app.getEnv();
        this._webview?.webview?.postMessage({
            command: 'updateEnv',
            model: currentEnv.name || 'No env selected'
        });
    }

    public logInUi(logText: string) {
        this._webview?.webview?.postMessage({
            command: 'updateText',
            text: logText
        });
    }

    // Sends the human readable state plus the authoritative "is a session
    // running" flag. The UI must not have to string-match "working".
    //
    // Session aware: a session that supersedes the previous one always forwards
    // its state, and the updates that follow its "finished" state are still
    // shown. Without this the not-yet-current session swallowed the
    // stopping/stopped updates, which is what made the Stop button look
    // unresponsive while a request was in flight.
    public setState(stateText: string, sessionId?: number) {
        const isNewSession = sessionId !== undefined && sessionId > this.lastStateSessionId;
        // A session that is already finished must not overwrite a newer state.
        if (sessionId !== undefined && !isNewSession && this.lastStateFinished) {
            return;
        }
        if (sessionId !== undefined) {
            this.lastStateSessionId = sessionId;
            this.lastStateFinished = /finish|stopped|error|exceeded|not responding/i.test(stateText);
        }

        this._webview?.webview?.postMessage({
            command: 'updateCurrentState',
            text: stateText,
            // Only a terminal wording means the run is over. Everything else -
            // including "Stopping session..." - keeps the run alive, so the UI
            // keeps showing the busy Stop button until the session unwinds.
            inProgress: this.app.llamaAgent.isAgentInProgress() && !/finished|stopped|error|exceeded|not responding/i.test(stateText)
        });
    }

    public setView(view: string) {
        this._webview?.webview?.postMessage({
            command: 'updateView',
            text: view
        });
        // Single funnel for "the agent chat page is now open" (the sidebar icon,
        // Ctrl+Shift+A, the URI handler, moving the view to the other side, ...).
        // Picking the default tools model here keeps every entry point covered
        // without repeating the call at each one.
        if (view === UiView.Agent) {
            void this.selectDefaultToolsModelForAgentView();
        }
    }

    public set(view: string) {
        this.setView(view);
    }

    public showEnvViewInUi() {
        vscode.commands.executeCommand('extension.showLlamaWebview');
        setTimeout(() => this.setView("addenv"), 500);
        // Wait 500 ms before setting the view
        setTimeout(() => this.updateLlamaView(), 500);
        
    }

    public async showAgentViewInUi(prompt: string = "") {
        vscode.commands.executeCommand('extension.showLlamaWebview');
        this.updateLlamaView();
        setTimeout(() => {
            if (this.webview) {
                this.webview.webview.postMessage({
                    command: 'focusTextarea',
                    text: prompt
                });
            }
        }, 100);
        // `extension.showLlamaWebview` already calls setView(UiView.Agent), which
        // selects the default tools model. This call keeps the behaviour when the
        // command is not registered (e.g. a bare provider in a test or a host that
        // opens the view some other way); it is a guarded no-op otherwise.
        void this.selectDefaultToolsModelForAgentView();
    }

    // The default tools model is the reason the env view offers a "set as
    // default" button: opening the agent chat has to pick it up on its own, so a
    // user with a default configured never sees the "no tools model" state.
    // Guarded inside ModelService, so being called from several entry points (the
    // page opening, the sidebar becoming visible, a starting session) is safe.
    public async selectDefaultToolsModelForAgentView() {
        // Nothing to do: already usable (a model is selected or endpoint_tools is
        // configured) or no default configured. Keeping this cheap matters because
        // it also runs on every visibility change.
        if (!this.app.modelService.shouldStartDefaultToolsModel()) {
            this.updateModels();
            return;
        }
        this.startingDefaultToolsModel = true;
        // Immediately, so the page shows progress before the (possibly slow)
        // model start begins.
        this.updateModels();
        try {
            await this.app.modelService.selectDefaultToolsModelIfNone();
        } catch (error) {
            // A failed default selection must not break opening the agent page:
            // the empty state with the "Select Tools Model" button is the fallback.
            console.error('Failed to select the default tools model:', error);
        } finally {
            this.startingDefaultToolsModel = false;
            // Reports the outcome (new model, or back to the empty state).
            this.updateModels();
        }
    }

     

    public showAgentEditorInUi() {
        vscode.commands.executeCommand('extension.showLlamaWebview');
        setTimeout(() => this.setView("agenteditor"), 400);
    }

    public showAgentCommandEditorInUi() {
        vscode.commands.executeCommand('extension.showLlamaWebview');
        setTimeout(() => this.setView("agentcommandeditor"), 400);
    }

    public addEditAgentCommandToUi(agentCommand: AgentCommand) {
        this.showAgentCommandEditorInUi();
        // Delay sending the command data so the AgentCommandEditor component is mounted
        // in the webview first. showAgentCommandEditorInUi switches the view after ~400ms;
        // posting immediately would lose the message because the editor is not mounted yet
        // (App.tsx renders AgentCommandEditor only when view === "agentcommandeditor").
        setTimeout(() => {
            this._webview?.webview?.postMessage({
                command: 'loadAgentCommand',
                name: agentCommand?.name ?? "",
                description: agentCommand?.description ?? "",
                prompt: agentCommand?.prompt ? agentCommand.prompt.join("\n") : "",
                context: agentCommand?.context ? agentCommand.context.join("\n") : "",
                noPrompt: Boolean(agentCommand?.noPrompt),
                isScript: Boolean(agentCommand?.isScript),
                executePeriodically: Boolean(agentCommand?.executePeriodically),
                startTime: agentCommand?.startTime ?? "",
                period: agentCommand?.period ?? "",
                totalExecutionTimes: agentCommand?.totalExecutionTimes ?? "",
                executedTimes: agentCommand?.executedTimes ?? 0,
                // Per-command execution profile. `tools` stays undefined when the
                // command inherits the enabled tools - the UI distinguishes it
                // from an explicit empty list ("no tools"). The descriptions are
                // posted alongside so the editor can render the chips without a
                // second round trip.
                toolsModel: agentCommand?.toolsModel ?? null,
                agent: agentCommand?.agent ?? "",
                tools: agentCommand?.tools,
                toolDescriptions: agentCommand?.tools
                    ? this.app.tools.getToolDescriptions(agentCommand.tools)
                    : undefined
            });
        }, 500);
    }

    public updateLlamaView() {
        this.updateHostInfoInView();
        this.updateModels();
        this.updateTmpAgentModel();
        this.updateAgent();
        this.updateEnv();
        this.updateSettingsInView();
        // The composer footer shows the permissions mode, so it is part of the
        // full refresh as well (it is also posted on every setting change).
        this.updatePermissionsModeInView();
        this.updateDefaultModelsInView();
        this.updateRequestsInfoInView()
        this.logInUi(this.app.llamaAgent.getAgentLogText())
    }

    // Tells the UI which host-only features to offer. `IS_LLAMA_APP_SUPPORTED`
    // (process.platform win32/darwin) is the same flag that decides whether the
    // "Llama app" OpenAI-compatible provider exists at all, so the menu entry
    // and the provider list can never disagree.
    public updateHostInfoInView() {
        this._webview?.webview?.postMessage({
            command: 'updateHostInfo',
            llamaAppSupported: IS_LLAMA_APP_SUPPORTED
        });
    }

    public updateModels() {
        this.updateToolsModel(this.app.getModelState(ModelType.Tools));
        this.updateChatModel(this.app.getModelState(ModelType.Chat));
        this.updateEmbsModel(this.app.getModelState(ModelType.Embeddings));
        this.updateComplsModel(this.app.getModelState(ModelType.Completion));
    }

    // Clears the attached context files in the UI (called after a chat reset).
    public updateContextFilesInfo() {
        this._webview?.webview?.postMessage({
            command: 'updateContextFiles',
            files: []
        });
    }

    public _getHtmlForWebview(webview: vscode.Webview) {
        // Get the path to the built React app
        const uiPath = path.join(this._extensionUri.fsPath, 'ui', 'dist');
        const indexPath = path.join(uiPath, 'index.html');
        
        // Check if the React app is built
        if (!fs.existsSync(indexPath)) {
            return this._getErrorHtml('React app not built. Please run "npm run build" in the ui folder.');
        }

        // Read the built HTML file
        let html = fs.readFileSync(indexPath, 'utf8');
        
        // Update resource paths to use webview.asWebviewUri with proper security
        const bundleUri = webview.asWebviewUri(vscode.Uri.file(path.join(uiPath, 'bundle.js')));
        
        // Replace the bundle.js reference with the secure URI
        html = html.replace(/src="bundle\.js"/g, `src="${bundleUri}"`);
        
        return html;
    }

    private _getErrorHtml(message: string): string {
        return `<!DOCTYPE html>
        <html lang="en">
        <head>
            <meta charset="UTF-8">
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
            <title>Error</title>
            <style>
                body {
                    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Roboto', sans-serif;
                    padding: 20px;
                    background-color: var(--vscode-editor-background);
                    color: var(--vscode-editor-foreground);
                }
                .error {
                    background-color: #d73a49;
                    color: white;
                    padding: 16px;
                    border-radius: 4px;
                    margin: 20px 0;
                }
                .instructions {
                    background-color: var(--vscode-input-background);
                    padding: 16px;
                    border-radius: 4px;
                    margin: 20px 0;
                }
            </style>
        </head>
        <body>
            <h1>Llama VS Code UI</h1>
            <div class="error">
                <strong>Error:</strong> ${message}
            </div>
            <div class="instructions">
                <h3>To fix this:</h3>
                <ol>
                    <li>Open a terminal in the <code>ui</code> folder</li>
                    <li>Run <code>npm install</code></li>
                    <li>Run <code>npm run build</code></li>
                    <li>Reload the VS Code window</li>
                </ol>
            </div>
        </body>
        </html>`;
    }
}
