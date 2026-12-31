
import TelegramBotApi, { Message } from "node-telegram-bot-api";
import {Application} from "./application";
import { CONFIRMATION_STATE, ModelType, PREDEFINED_LISTS_KEYS, TELEGRAM_BOT_COMMANDS, UI_TEXT_KEYS } from "./constants";
import { PREDEFINED_LISTS } from "./lists";
import { Agent, LlmModel } from "./types";
import { buildTokenStatsMessage, DEFAULT_TOKEN_STATS_LABELS, TokenStatsLabels } from "./services/token-stats";
import { buildPermissionsModesMessage, resolveToolsPermissionsModeArgument } from "./services/permissions-mode";

export class TelegramBot {
    private app: Application
    private bot: TelegramBotApi | null = null
    private lastChatId: number | null = null
    private pollingStopped: Promise<unknown> = Promise.resolve()

    constructor(application: Application) {
        this.app = application;
        if (this.app.configuration.telegram_bot_enabled) {
            this.createBot(this.app.configuration.telegram_api_token)
        }
    }

    getAvailableLanguagesMsg = () => {
        return this.app.configuration.getUiText(UI_TEXT_KEYS.telegramAvailableLanguages) +
                    " bg - Bulgarian (Български), cn - Chinese (中文), en - English, fr - French (Français), de - German (Deutsch), ru - Russian (Русский), es - Spanish (Español)"
    }

    // The token labels are translated strings; the /tokens report itself is built
    // by the pure helper services/token-stats.ts (the same numbers the agent view
    // shows in its status line). A missing translation row returns undefined, so
    // the English default from the helper is used instead of the literal 'undefined'.
    private getTokenStatsLabels = (): TokenStatsLabels => {
        const text = (key: string, fallback: string) => this.app.configuration.getUiText(key) ?? fallback;
        return {
            title: text(UI_TEXT_KEYS.telegramTokensTitle, DEFAULT_TOKEN_STATS_LABELS.title),
            lastRequest: text(UI_TEXT_KEYS.telegramTokensLastRequest, DEFAULT_TOKEN_STATS_LABELS.lastRequest),
            chatTotal: text(UI_TEXT_KEYS.telegramTokensChatTotal, DEFAULT_TOKEN_STATS_LABELS.chatTotal),
            input: text(UI_TEXT_KEYS.telegramTokensInput, DEFAULT_TOKEN_STATS_LABELS.input),
            cached: text(UI_TEXT_KEYS.telegramTokensCached, DEFAULT_TOKEN_STATS_LABELS.cached),
            output: text(UI_TEXT_KEYS.telegramTokensOutput, DEFAULT_TOKEN_STATS_LABELS.output),
            unit: text(UI_TEXT_KEYS.telegramTokensUnit, DEFAULT_TOKEN_STATS_LABELS.unit),
            priceNotAvailable: text(UI_TEXT_KEYS.telegramTokensPriceNotAvailable, DEFAULT_TOKEN_STATS_LABELS.priceNotAvailable),
            none: text(UI_TEXT_KEYS.telegramTokensNone, DEFAULT_TOKEN_STATS_LABELS.none),
            note: text(UI_TEXT_KEYS.telegramTokensPriceNote, DEFAULT_TOKEN_STATS_LABELS.note)
        };
    }

    getTokensMsg = (): string => {
        return buildTokenStatsMessage(this.app.getChat()?.tokenDetails, this.getTokenStatsLabels());
    }

    createBot = (token: string) => {
        this.closeBot();
        try {
            if (this.app.configuration.telegram_bot_enabled && token) {
                const bot = new TelegramBotApi(token, {polling: {autoStart: false}});
                
                bot.on("message", this.handleMessage);
                this.bot = bot;
                // Telegram allows only one getUpdates request per token, so the old bot
                // has to finish first. Skipped if this bot is replaced or closed meanwhile.
                this.pollingStopped.then(() => {
                    if (this.bot === bot) bot.startPolling();
                });
                this.app.logger.addEventLog("TELEGRAM", "BOT_CREATED", "Telegram bot created and polling started.");
            }
        } catch (error) {
            this.app.logger.addEventLog("TELEGRAM", "BOT_CREATE_ERROR", "Failed to create telegram bot: " + error);
        }
    }

    closeBot = () => {
        if (this.bot) {
            // stopPolling() lets the open getUpdates request finish. A message it still
            // delivers is not confirmed, so Telegram sends it again to the next bot.
            this.bot.removeListener("message", this.handleMessage);
            this.pollingStopped = Promise.all([this.pollingStopped, this.bot.stopPolling()]);
            this.bot = null;
        }
    }

    private handleMessage = async (msg: Message) => {
        const receivedMessage = msg.text;
        this.lastChatId = msg.chat.id;
        if (!this.app.configuration.telegram_bot_users.split(",").map(item => item.trim()).includes(msg.chat?.id.toString()??"")) {
            this.sendResponse(
                this.app.configuration.getUiText(UI_TEXT_KEYS.telegramTheUser) + 
                " " + msg.from?.first_name + " " + 
                this.app.configuration.getUiText(UI_TEXT_KEYS.telegramUserNotAuthorized)
            )
            return;
        }
        if (!receivedMessage 
            || receivedMessage == "/start") {
                return;
        }

        if (receivedMessage.toLowerCase().startsWith(TELEGRAM_BOT_COMMANDS.SHOW_CHAT)){
            const chatSize = receivedMessage.split(" ")[1];
            let maxChatChars = 1000
            if (chatSize){
                maxChatChars = Number(chatSize);
                if (isNaN(maxChatChars)) {
                    maxChatChars = 1000;
                }
            }
            const msgChat = this.app.configuration.getUiText(UI_TEXT_KEYS.telegramCurrentChat) + " \n" + this.app.llamaAgent.getAgentLogText().slice(-maxChatChars);
            await this.sendResponse(msgChat);
            return;
        }

        if (this.app.llamaAgent.isAgentInProgress() && this.app.llamaAgent.getConfirmationState() != CONFIRMATION_STATE.WAITING) {
            if (receivedMessage.toLocaleLowerCase().trim() =="/stop") {
                this.app.llamaAgent.stopAgent()
                this.sendResponse(this.app.configuration.getUiText(UI_TEXT_KEYS.telegramStopRequestSent)??"");
                return;
            }
            this.sendResponse(this.app.configuration.getUiText(UI_TEXT_KEYS.telegramAgentRunningWait)??"");
            return;
        }

        switch (receivedMessage.toLocaleLowerCase().trim()) {
            case TELEGRAM_BOT_COMMANDS.SHOW_ENVIRONMENT:
                const msgEnv = "tools model: \n" + this.app.getToolsModel()?.name + "\nagent: " + this.app.getAgent()?.name;
                this.sendResponse(msgEnv);
                return; 
            case TELEGRAM_BOT_COMMANDS.SHOW_TOKENS:
                this.sendResponse(this.getTokensMsg());
                return;
            case TELEGRAM_BOT_COMMANDS.SHOW_PERMISSIONS:
                // The list itself is built by the pure helper, the same one the
                // unit test covers. The mode names are the (untranslated) labels
                // from package.json - only the heading is translated.
                this.sendResponse(buildPermissionsModesMessage(
                    this.app.configuration.tools_permissions_mode,
                    { title: this.app.configuration.getUiText(UI_TEXT_KEYS.telegramAvailablePermissions) ?? "Available permissions modes:" }
                ));
                return;
            case TELEGRAM_BOT_COMMANDS.SHOW_MODELS:
                const propModelsCount = this.app.configuration.tools_models_list.length
                const msgModels = this.app.configuration.getUiText(UI_TEXT_KEYS.telegramAvailableModels) + " \n" +
                                    this.app.modelService.getAllToolsModelsList()
                                    .map((mdl, index) => `${index + 1}. ${index >= propModelsCount ? "(predefined) " + mdl.name : mdl.name}`)
                                    .join("\n ");
                this.sendResponse(msgModels); 
                return;
            case TELEGRAM_BOT_COMMANDS.SHOW_AGENTS:
                const propAgentsCount = this.app.configuration.agents_list.length
                const allAgents = this.app.agentService.getAllAgentsList();
                const msgAgents = this.app.configuration.getUiText(UI_TEXT_KEYS.telegramAvailableAgents) + " \n" +
                        allAgents.map((agent, index) => `${index+1}. ${index >= propAgentsCount ? "(predefined) " + agent.name : agent.name}`)
                        .join("\n ");
                this.sendResponse(msgAgents);
                return;
            case TELEGRAM_BOT_COMMANDS.SHOW_TOOLS:
                const toolsList: Map<string, boolean> = this.app.tools.getLlamaVscodeToolsMap();
                const msgTools = this.app.configuration.getUiText(UI_TEXT_KEYS.telegramAvailableTools) + " \n" +
                    Array.from(toolsList.keys()).map((tool, index) => `${index+1}. ${toolsList.get(tool) ? "✓ " + tool : tool}`)
                        .join("\n ")
                this.sendResponse(msgTools);
                return;
            case TELEGRAM_BOT_COMMANDS.STOP_AGENT:
                this.app.llamaAgent.stopAgent()
                this.sendResponse(this.app.configuration.getUiText(UI_TEXT_KEYS.telegramStopRequestSent)??"");
                return;
            case TELEGRAM_BOT_COMMANDS.NEW_CHAT_SHORT:
            case TELEGRAM_BOT_COMMANDS.NEW_CHAT:
                this.app.llamaAgent.stopAgent()
                this.app.llamaAgent.resetMessages();
                this.app.llamaAgent.resetContext();
                await this.app.chatService.selectUpdateChat({ name: "", id: "" });
                this.sendResponse(this.app.configuration.getUiText(UI_TEXT_KEYS.telegramNewChatRequested)??"");
                return;
            case TELEGRAM_BOT_COMMANDS.SHOW_AGENT_STATUS:
                if (this.app.llamaAgent.isAgentInProgress()) {
                    this.sendResponse(this.app.configuration.getUiText(UI_TEXT_KEYS.telegramAgentRunning)??"");
                } else {
                    this.sendResponse(this.app.configuration.getUiText(UI_TEXT_KEYS.telegramAgentNotRunnin)??"");
                }
                return; 
            case TELEGRAM_BOT_COMMANDS.SHOW_BOT_COMMANDS:
                this.sendResponse(this.getCommandsHelp());
                return;
            case TELEGRAM_BOT_COMMANDS.SHOW_AGENT_COMMANDS:
                let agentCommands = this.app.agentCommandService.getAgentCmdsListForTelegram()
                agentCommands = agentCommands.map(cmd => `${cmd.endsWith(".lvs [s]")?cmd.replace(".lvs [s]", "_lvs [s]"):cmd}`)
                this.sendResponse(agentCommands.join("\n"));
                return;   
            case TELEGRAM_BOT_COMMANDS.SHOW_HELP:
                this.sendResponse(
                    this.app.configuration.getUiText(UI_TEXT_KEYS.telegramHelpSendPrompt) + " \n" +
                    this.app.configuration.getUiText(UI_TEXT_KEYS.telegramHelpConfigure) + " \n" +
                    this.app.configuration.getUiText(UI_TEXT_KEYS.telegramHelpAgentCommands) + "\n" +
                    this.getCommandsHelp()
                );
                return;
        }

        

        if (receivedMessage.toLowerCase().startsWith(TELEGRAM_BOT_COMMANDS.SET_AGENT)){
            const agentNumber = receivedMessage.split(" ")[1];
            if (agentNumber){
                let agentIndex = Number(agentNumber);
                if (!isNaN(agentIndex)) {
                    agentIndex -= 1;
                } else {
                    this.sendResponse(this.app.configuration.getUiText(UI_TEXT_KEYS.telegramEnterCorrectAgent)??"");
                    return;
                }
                const agent = this.app.agentService.getAllAgentsList()[agentIndex];
                if (agent) {
                    await this.app.agentService.selectAgent(agent)
                    this.sendResponse(this.app.configuration.getUiText(UI_TEXT_KEYS.telegramAgentSetTo) + " " + agent.name);
                    return;
                } else {
                    this.sendResponse(this.app.configuration.getUiText(UI_TEXT_KEYS.telegramEnterCorrectAgent)??"");
                    return;
                }
            } else {
                this.sendResponse(this.app.configuration.getUiText(UI_TEXT_KEYS.telegramEnterCorrectAgent)??"");
                return;
            }
        }

        if (receivedMessage.toLowerCase().startsWith(TELEGRAM_BOT_COMMANDS.SET_PERMISSION)){
            // The whole rest of the message is the argument, because a mode can be
            // typed with spaces ("auto ask if unsure"): number, setting value or
            // label. The parsing lives in services/permissions-mode.ts.
            const mode = resolveToolsPermissionsModeArgument(receivedMessage.slice(TELEGRAM_BOT_COMMANDS.SET_PERMISSION.length));
            if (mode) {
                // Validated above, so an unknown (e.g. misspelled) mode can never
                // be written into the setting.
                await this.app.configuration.updateConfigValue("tools_permissions_mode", mode);
                this.sendResponse(this.app.configuration.getUiText(UI_TEXT_KEYS.telegramPermissionSetTo) + " " + mode);
                return;
            } else {
                this.sendResponse(this.app.configuration.getUiText(UI_TEXT_KEYS.telegramEnterCorrectPermission)??"");
                return;
            }
        }

        if (receivedMessage.toLowerCase().startsWith(TELEGRAM_BOT_COMMANDS.SET_MODEL)){
            const modelNumber = receivedMessage.split(" ")[1];
            if (modelNumber){
                let modelIndex = Number(modelNumber);
                if (!isNaN(modelIndex)) {
                    modelIndex -= 1;
                } else {
                    this.sendResponse(this.app.configuration.getUiText(UI_TEXT_KEYS.telegramEnterCorrectModel)??"");
                    return;
                }
                const model = this.app.modelService.getAllToolsModelsList()[modelIndex];
                if (model) {
                    await this.app.modelService.selectStartModel(model, ModelType.Tools, this.app.modelService.getTypeDetails(ModelType.Tools))
                    this.sendResponse(this.app.configuration.getUiText(UI_TEXT_KEYS.telegramModelSetTo) + " " + model.name);
                    return;
                } else {
                    this.sendResponse(this.app.configuration.getUiText(UI_TEXT_KEYS.telegramEnterCorrectModel)??"");
                    return;
                }
            } else {
                this.sendResponse(this.app.configuration.getUiText(UI_TEXT_KEYS.telegramEnterCorrectModel)??"");
                return;
            }
        }

        if (receivedMessage.toLowerCase().startsWith(TELEGRAM_BOT_COMMANDS.ADD_TOOLS)){
            const toolNumbers = receivedMessage.slice(TELEGRAM_BOT_COMMANDS.ADD_TOOLS.length).split(",");
            let msgAddedTools = this.app.configuration.getUiText(UI_TEXT_KEYS.telegramAddedTools)??""
            let msgNotAddedToolsNubers = []
            if (toolNumbers){
                const allTools = Array.from(this.app.tools.getLlamaVscodeToolsMap().keys());
                let toolsToAdd  = [];
                for (const number of toolNumbers){
                    const toolNumber = Number(number);
                    if (!isNaN(toolNumber) && toolNumber > 0 && toolNumber <= allTools.length) {
                        const toolName = allTools[toolNumber-1] 
                        toolsToAdd.push(toolName);
                        this.app.tools.addLlamaVscodeTools(toolsToAdd);
                        msgAddedTools += "\n" +  toolName
                    } else {
                        msgNotAddedToolsNubers.push(toolNumber)
                    }
                }
                let finalResponse = msgAddedTools;
                if (msgNotAddedToolsNubers.length > 0) {
                    finalResponse += "\n\n" + this.app.configuration.getUiText(UI_TEXT_KEYS.telegramToolsIncorrectNumbers) + " " + msgNotAddedToolsNubers.join(",") + " "  + this.app.configuration.getUiText(UI_TEXT_KEYS.telegramEnterCorrectTools);
                }
                this.sendResponse(finalResponse);
                return;
            } else {
                this.sendResponse(this.app.configuration.getUiText(UI_TEXT_KEYS.telegramEnterCorrectTools)??"");
                return;
            }
        }

        if (receivedMessage.toLowerCase().startsWith(TELEGRAM_BOT_COMMANDS.REMOVE_TOOLS)){
            const toolNumbers = receivedMessage.slice(TELEGRAM_BOT_COMMANDS.REMOVE_TOOLS.length).split(",");
            let msgRemovedTools = this.app.configuration.getUiText(UI_TEXT_KEYS.telegramRemovedTools)??""
            let msgNotRemovedToolsNubers = []
            if (toolNumbers){
                const allTools = Array.from(this.app.tools.getLlamaVscodeToolsMap().keys());
                let toolsToRemove  = [];
                for (const number of toolNumbers){
                    const toolNumber = Number(number);
                    if (!isNaN(toolNumber) && toolNumber > 0 && toolNumber <= allTools.length) {
                        const toolName = allTools[toolNumber-1] 
                        toolsToRemove.push(toolName);
                        this.app.tools.removeLlamaVscodeTools(toolsToRemove);
                        msgRemovedTools += "\n" +  toolName
                    } else {
                        msgNotRemovedToolsNubers.push(toolNumber)
                    }
                }
                let finalResponse = msgRemovedTools;
                if (msgNotRemovedToolsNubers.length > 0) {
                    finalResponse += "\n\n" + this.app.configuration.getUiText(UI_TEXT_KEYS.telegramToolsIncorrectNumbers) + " " + msgNotRemovedToolsNubers.join(",") + " "  + this.app.configuration.getUiText(UI_TEXT_KEYS.telegramEnterCorrectTools);
                }
                this.sendResponse(finalResponse);
                return;
            } else {
                this.sendResponse(this.app.configuration.getUiText(UI_TEXT_KEYS.telegramEnterCorrectTools)??"");
                return;
            }
        }

        if (receivedMessage.toLowerCase().startsWith(TELEGRAM_BOT_COMMANDS.SET_LANGUAGE)){
            let language = receivedMessage.split(" ")[1];
            const acceptedLanguages = ['bg', 'en', 'ru', 'de', 'es', 'fr', 'cn']
            const enterLanguageMsg =  `${this.app.configuration.getUiText(UI_TEXT_KEYS.telegramEnterCorrectLanguage)??""} ${this.getAvailableLanguagesMsg()}`
            if (language){
                language = language.trim().toLowerCase()
                if (acceptedLanguages.includes(language)) {
                    await this.app.configuration.updateConfigValue("language" ,language);
                    this.sendResponse(this.app.configuration.getUiText(UI_TEXT_KEYS.telegramLanguageSetTo) + " " + language);
                    return;
                } else {
                    
                    this.sendResponse(enterLanguageMsg);
                    return;
                }
            } else {
                this.sendResponse(enterLanguageMsg);
                return;
            }
        }

        let command = ""
        if (receivedMessage.toLowerCase().startsWith("/")){
            command = receivedMessage.slice(1)
            command = command.endsWith(" [s]") ? command.replace(" [s]", "") : command
            command = command.endsWith(" [p]") ? command.replace(" [p]", "") : command
            command = command.endsWith("_lvs") ? command.replace("_lvs", ".lvs") : command
            if (!this.app.agentCommandService.isAgentCommand(command)){
                this.sendResponse(this.app.configuration.getUiText(UI_TEXT_KEYS.telegramUnknownCommand) + ": " + receivedMessage + "\n" +
                    this.getCommandsHelp()
                );
                return;
            }
        }



        if (this.app.llamaAgent.getConfirmationState() == CONFIRMATION_STATE.WAITING){
            const answer = receivedMessage.toLowerCase().trim();
            if (answer == CONFIRMATION_STATE.YES) {
                this.app.llamaAgent.setConfirmationState(CONFIRMATION_STATE.YES);
                return;
            } else if (answer == CONFIRMATION_STATE.NO) {
                this.app.llamaAgent.setConfirmationState(CONFIRMATION_STATE.NO);
                return;
            } else if (answer == CONFIRMATION_STATE.YES_DONT_ASK) {
                this.app.llamaAgent.setConfirmationState(CONFIRMATION_STATE.YES_DONT_ASK);
                return;
            } else{ 
                this.sendResponse(this.app.configuration.getUiText(UI_TEXT_KEYS.telegramAnswerFirst) + "\n" +
                                    this.app.configuration.getUiText(UI_TEXT_KEYS.telegramAnswerExactly)) 
                this.sendResponse(CONFIRMATION_STATE.YES);
                this.sendResponse(CONFIRMATION_STATE.NO);
                this.sendResponse(CONFIRMATION_STATE.YES_DONT_ASK);
                return;
            }
        }

        try {
            await this.app.llamaAgent.run(receivedMessage, command, true);
        } catch (error) {
            this.app.logger.addEventLog("TELEGRAM", "AGENT_RUN_ERROR", "Failed to run llama agent: " + error);
        }
    }

    getCommandsHelp = (): string => {
        return this.app.configuration.getUiText(UI_TEXT_KEYS.telegramAvailableCommands) +"\n" +
                TELEGRAM_BOT_COMMANDS.SHOW_ENVIRONMENT + " - " + this.app.configuration.getUiText(UI_TEXT_KEYS.telegramCmdEnvDesc) + "\n" + 
                TELEGRAM_BOT_COMMANDS.SHOW_TOKENS + " - " + this.app.configuration.getUiText(UI_TEXT_KEYS.telegramCmdTokensDesc) + "\n" + 
                TELEGRAM_BOT_COMMANDS.SHOW_MODELS + " - " + this.app.configuration.getUiText(UI_TEXT_KEYS.telegramCmdModelsDesc)+ "\n" + 
                TELEGRAM_BOT_COMMANDS.SHOW_AGENTS + " - " + this.app.configuration.getUiText(UI_TEXT_KEYS.telegramCmdAgentsDesc) + "\n" + 
                TELEGRAM_BOT_COMMANDS.SET_MODEL + " n - " + this.app.configuration.getUiText(UI_TEXT_KEYS.telegramCmdSetModelDesc) + "\n" + 
                TELEGRAM_BOT_COMMANDS.SET_AGENT + " n - " + this.app.configuration.getUiText(UI_TEXT_KEYS.telegramCmdSetAgentDesc) + "\n" + 
                TELEGRAM_BOT_COMMANDS.SHOW_PERMISSIONS + " - " + this.app.configuration.getUiText(UI_TEXT_KEYS.telegramCmdPermissionsDesc) + "\n" + 
                TELEGRAM_BOT_COMMANDS.SET_PERMISSION + " n - " + this.app.configuration.getUiText(UI_TEXT_KEYS.telegramCmdSetPermissionDesc) + "\n" + 
                TELEGRAM_BOT_COMMANDS.STOP_AGENT + " - " + this.app.configuration.getUiText(UI_TEXT_KEYS.telegramCmdStopDesc) + "\n" + 
                TELEGRAM_BOT_COMMANDS.SHOW_AGENT_STATUS + " - " + this.app.configuration.getUiText(UI_TEXT_KEYS.telegramCmdStatusDesc) + "\n" + 
                TELEGRAM_BOT_COMMANDS.SHOW_CHAT + " n - " + this.app.configuration.getUiText(UI_TEXT_KEYS.telegramCmdChatDesc) + "\n" +
                TELEGRAM_BOT_COMMANDS.NEW_CHAT + ", " + TELEGRAM_BOT_COMMANDS.NEW_CHAT_SHORT + " - " 
                    + this.app.configuration.getUiText(UI_TEXT_KEYS.telegramCmdNewChatDesc) + "\n" + 
                TELEGRAM_BOT_COMMANDS.SET_LANGUAGE + " xx - " + this.app.configuration.getUiText(UI_TEXT_KEYS.telegramCmdSetLangDesc) +
                    " " + this.getAvailableLanguagesMsg() + "\n" + 
                TELEGRAM_BOT_COMMANDS.SHOW_BOT_COMMANDS + " - " + this.app.configuration.getUiText(UI_TEXT_KEYS.telegramCmdShowCommandsDesc) + "\n" +
                TELEGRAM_BOT_COMMANDS.SHOW_AGENT_COMMANDS + " - " + this.app.configuration.getUiText(UI_TEXT_KEYS.telegramCmdShowAgentCommandsDesc) + "\n" +
                TELEGRAM_BOT_COMMANDS.SHOW_TOOLS + " - " + this.app.configuration.getUiText(UI_TEXT_KEYS.telegramCmdToolsDesc) + "\n" + 
                TELEGRAM_BOT_COMMANDS.ADD_TOOLS + " x,y,z - " + this.app.configuration.getUiText(UI_TEXT_KEYS.telegramCmdAddToolsDesc) + "\n" + 
                TELEGRAM_BOT_COMMANDS.REMOVE_TOOLS + " x,y,z - " + this.app.configuration.getUiText(UI_TEXT_KEYS.telegramCmdRemoveToolsDesc) + "\n" +
                TELEGRAM_BOT_COMMANDS.SHOW_HELP + " - " + this.app.configuration.getUiText(UI_TEXT_KEYS.telegramCmdHelpDesc)
                
    }

    sendResponse = async (response: string) => {
        if (!this.bot) {
            this.app.logger.addEventLog("TELEGRAM", "SEND_RESPONSE_NO_BOT", "Telegram bot is not created.");
            return;
        }
        if (this.lastChatId === null) {
            this.app.logger.addEventLog("TELEGRAM", "SEND_RESPONSE_NO_CHAT", "No chat available to send the response to.");
            return;
        }
        try {
            await this.bot.sendMessage(this.lastChatId, response);
        } catch (error) {
            this.app.logger.addEventLog("TELEGRAM", "SEND_RESPONSE_ERROR", "Failed to send bot response: " + error);
        }
    }

    
}