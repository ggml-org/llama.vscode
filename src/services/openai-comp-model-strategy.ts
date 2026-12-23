import * as vscode from "vscode";
import { QuickPickItem } from "vscode";
import { Application } from "../application";
import { IAddStrategy, LlmModel, ModelTypeDetails } from "../types";
import { Utils } from "../utils";
import * as axios from "axios";
import { getOpenAiCompDiscovery, isOpenAiCompProviderAvailableForModelType, OPENAI_COMP_PROVIDERS, OpenAiProvidersKeys, SETTING_TO_MODEL_TYPE } from "../constants";
import { ServiceUtils } from "./service-utils";
import { formatOpenAiCompModelItem, OpenAiCompModel } from "./openai-comp-model-item";

export class OpenAiCompModelStrategy implements IAddStrategy {
    private app: Application;

    constructor(app: Application) {
        this.app = app;
    }

    add = async (details: ModelTypeDetails): Promise<void> => {
        const modelType = SETTING_TO_MODEL_TYPE[details.modelsListSettingName];
        const openAiCompProviders: QuickPickItem[] = [];
        for (const [key, value] of Object.entries(OPENAI_COMP_PROVIDERS)) {
                // A provider configured for one model type is not offered for the others
                if (!isOpenAiCompProviderAvailableForModelType(value, modelType)) { continue; }
                openAiCompProviders.push({
                    label: key,
                    description: value
                });
        }
        const selProvider = await vscode.window.showQuickPick(openAiCompProviders);
        if (selProvider && selProvider.label) {
            //if custom - ask for endpoint
            let endpoint = selProvider.description??""
            let isKeyRequired = true;
            if (endpoint == OPENAI_COMP_PROVIDERS[OpenAiProvidersKeys.LlamaApp]) isKeyRequired = false
            if (selProvider.label == OpenAiProvidersKeys.Custom){
                endpoint = await vscode.window.showInputBox({
                    placeHolder: 'endpoint (URL to the API) of an OpenAI compatible provider',
                    prompt: 'example: http://localhost:8080 or https://openrouter.ai/api'
                })??""
                isKeyRequired = await this.app.dialogs.confirmAction(`Is API key required for this endpoint (${endpoint})?`, "");
            }
            if (!endpoint){
                vscode.window.showWarningMessage("Endpoint is not provided!")
                return;
            }
            await this.addModleFromEndpoint(endpoint, isKeyRequired, selProvider.label, details);
        }
    }

    addModleFromEndpoint = async (endpoint: string, isKeyRequired: boolean, providerName: string, details: ModelTypeDetails, selectTempModel: boolean = false) => {
        // A provider configured for another model type must not be added here
        const modelType = details.modelType ?? SETTING_TO_MODEL_TYPE[details.modelsListSettingName];
        if (!isOpenAiCompProviderAvailableForModelType(endpoint, modelType)) {
            vscode.window.showWarningMessage("This provider is not available for the selected model type.");
            return;
        }
        const providerModels: QuickPickItem[] = [];
        const models = await this.getModels(endpoint, isKeyRequired);
        let selModel: vscode.QuickPickItem | undefined;
        let modelsAvailable = true;
        if (models.length == 0) {
            modelsAvailable = false;
        } else {
            for (let mdl of models) {
                providerModels.push(formatOpenAiCompModelItem(mdl));
            }
            selModel = await vscode.window.showQuickPick(providerModels);
        }
        if (modelsAvailable && selModel) {
            let aiModel = selModel.detail;
            if (aiModel) aiModel = aiModel.split("|").slice(-1)[0]?.trim();
            let provider = providerName;
            if (provider.endsWith("...")) provider = provider.slice(0, -3);
            let newModel: LlmModel = {
                name: provider + ": " + selModel.label,
                localStartCommand: "",
                endpoint: endpoint,
                aiModel: aiModel == "undefined" ? "" : aiModel ?? "",
                isKeyRequired: isKeyRequired
            };

            if (selectTempModel && details.modelType){
                await this.app.modelService.selectStartModel(newModel, details.modelType, details);
                return;
            }

            const shouldAddModel = await this.app.dialogs.confirmAction("You have entered:",
                ServiceUtils.getModelDetailsAsString(newModel) +
                "\n\nDo you want to add a model with these properties?"
            );

            if (shouldAddModel) {
                await ServiceUtils.addPersistModel(newModel, details, this.app);
            }
        } else {
            if (!modelsAvailable) vscode.window.showInformationMessage("No models are found.");
            else vscode.window.showWarningMessage("No model is selected!");
        }
    }

    public async getModels(endpoint: string, isKeyRequired: boolean): Promise<OpenAiCompModel[]> {
        const base = Utils.trimTrailingSlash(endpoint);
        const hfEndpoint = base + "/v1/models";
        const discovery = getOpenAiCompDiscovery(base);

        // Create a request configuration
        let requestConfig: any = {};

        if (isKeyRequired) {
            // We get the saved key for this specific endpoint
            let apiKey = this.app.persistence.getApiKey(endpoint);
            if (!apiKey && discovery?.requireKey) {
                let result = await vscode.window.showInputBox({
                    placeHolder: 'Enter your api key for ' + endpoint,
                    prompt: 'your api key for ' + endpoint,
                    password: true,
                    value: ''
                });
                apiKey = result ? result.trim() : '';
                if (!apiKey) { return []; }
                this.app.persistence.setApiKey(endpoint ?? "", apiKey);
                vscode.window.showInformationMessage("Your API key for " + endpoint + " was saved.")
            }
            if (apiKey) {
                requestConfig = {
                    headers: {
                        'Authorization': `Bearer ${apiKey}`,
                        'Content-Type': 'application/json'
                    }
                };
            }
        }

        try {
            const result = await axios.default.get(
                `${Utils.trimTrailingSlash(hfEndpoint)}`,
                requestConfig
            );

            let modelsList: OpenAiCompModel[] = [];

            if (result && result.data && result.data.models) modelsList = result.data.models;
            else if (result && result.data && result.data.data) modelsList = result.data.data;

            if (!Array.isArray(modelsList) || modelsList.length == 0) { return []; }
            // Some providers list more than the usable models in the same catalog
            return discovery?.includeModel ? modelsList.filter(discovery.includeModel) : modelsList;
        } catch (error) {
            vscode.window.showErrorMessage("Error getting provider models: " + error);
            return [];
        }
    }
}
