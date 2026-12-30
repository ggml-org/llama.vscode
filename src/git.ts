import { Application } from "./application";
import * as path from "path";
import vscode from "vscode";
import { Utils } from "./utils";
import { ModelType, PERSISTENCE_KEYS } from "./constants";


export class Git {
    private app: Application

    constructor(application: Application) {
        this.app = application;
    }

    // sourceControl is the repository whose button was clicked in the Source Control view
    generateCommitMessage = async (sourceControl?: vscode.SourceControl): Promise<void> => {
        let chatUrl = this.app.configuration.endpoint_chat
        if (!chatUrl) chatUrl = this.app.configuration.endpoint_tools;
        let chatModel = this.app.getChatModel();    
        if (!this.app.isChatModelSelected() && !this.app.configuration.endpoint_chat) chatModel = this.app.getToolsModel();
        if (!chatModel.endpoint) {
            await this.app.modelService.selectDefaultModel(ModelType.Chat, PERSISTENCE_KEYS.DEFAULT_CHAT_MODEL);
            chatModel = this.app.getChatModel();
        }
        if (chatModel.endpoint) {
            const chatEndpoint = Utils.trimTrailingSlash(chatModel.endpoint)
            chatUrl = chatEndpoint ? chatEndpoint + "/" : "";
        }
        if (!chatUrl) {
            await this.app.dialogs.suggestModelSelection(
                "Select a chat or tools model or an env with chat or tools model to generate a commit message.",
                "After the chat/tools model is loaded, try again generating commit message.",
                "No endpoint for the chat model. Select a chat or tools model or an env with chat or tools model or enter the endpoint of a server with chat model in setting endpoint_chat.",
                this.app
            );

            return
        }

        const gitExtension = vscode.extensions.getExtension('vscode.git')?.exports;
        const git = gitExtension?.getAPI(1);
        if (!git) {
            vscode.window.showErrorMessage('extension vscode.git not found');
            return;
        }

        if (git.repositories.length === 0) {
            vscode.window.showErrorMessage('can`t use on non git dir');
            return;
        }
        const repo = await this.selectRepository(git.repositories, sourceControl);
        if (!repo) return;

        try {
            let diff = await repo.diff(true);

            if (!diff || diff.trim() === '') {
                // use unstaged change
                diff = await repo.diff(false);
                if (!diff || diff.trim() === '') {
                    vscode.window.showWarningMessage('git diff is empty');
                    return;
                }
                vscode.window.showWarningMessage('git staged change is empty, using unstaged change');
            }

            const prompt = this.app.prompts.replaceOnePlaceholder(this.app.prompts.CREATE_GIT_DIFF_COMMIT, "diff", diff);
            vscode.window.withProgress({
                location: vscode.ProgressLocation.SourceControl,
                title: 'llama.vscode is generating a commit message...',
                cancellable: false
            }, async (progress) => {
                try {
                    // TODO stream output the commit message, need for llamaServer with stream output support
                    const completion = await this.app.llamaServer.getChatCompletion(prompt)
                    const commitMessage = completion?.choices?.[0]?.message?.content

                    if (commitMessage) {
                        repo.inputBox.value = commitMessage;
                    } else {
                        vscode.window.showErrorMessage('unexpected error for generating commit message is empty');
                    }
                } catch (error) {
                    vscode.window.showErrorMessage(`errors in generateCommitMessage: ${error instanceof Error ? error.message : String(error)}`);
                }
                progress.report({ increment: 100 });
            });
        } catch (error) {
            vscode.window.showErrorMessage(`errors in generateCommitMessage: ${error instanceof Error ? error.message : String(error)}`);
        }
    }

    private selectRepository = async (repositories: any[], sourceControl?: vscode.SourceControl, title?: string): Promise<any | undefined> => {
        if (sourceControl) {
            const rootUri = sourceControl.rootUri?.toString();
            if (!rootUri) {
                // A source control registered without a root folder (or an argument
                // coming from another extension) cannot be mapped to a repository,
                // so say so instead of reporting a repository that was not found.
                vscode.window.showErrorMessage('the selected source control has no root folder');
                return undefined;
            }
            const repo = repositories.find(repository => repository.rootUri.toString() === rootUri);
            if (!repo) {
                vscode.window.showErrorMessage('git repository not found');
            }
            return repo;
        }
        if (repositories.length === 1) return repositories[0];

        const items = repositories.map(repository => ({
            label: path.basename(repository.rootUri.fsPath),
            description: repository.rootUri.fsPath,
            repository
        }));
        const selected = await vscode.window.showQuickPick(items, {
            title: title ?? 'Select a repository to generate a commit message for'
        });
        return selected?.repository;
    }

    getLatestChanges = async (): Promise<string> => {
        const gitExtension = vscode.extensions.getExtension('vscode.git')?.exports;
        const git = gitExtension?.getAPI(1);
        if (!git) {
            vscode.window.showErrorMessage('extension vscode.git not found');
            return "";
        }

        if (git.repositories.length === 0) {
            vscode.window.showErrorMessage('can`t use on non git dir');
            return "";
        }
        // The agent tool has no repository button to click, so ask when the
        // workspace holds several repositories instead of silently using the first one.
        const repo = await this.selectRepository(git.repositories, undefined, 'Select a repository to get the diff for');
        if (!repo) return "";

        try {
            let diff = await repo.diff(true);

            if (!diff || diff.trim() === '') {
                // use unstaged change
                diff = await repo.diff(false);
                if (!diff || diff.trim() === '') {
                    vscode.window.showWarningMessage('git diff is empty');
                    return "";
                }
                vscode.window.showWarningMessage('git staged change is empty, using unstaged change');
            }


            return diff??"";
            
        } catch (error) {
            vscode.window.showErrorMessage(`errors in getLatestChanges: ${error instanceof Error ? error.message : String(error)}`);
            return "";
        }
    }

    /**
     * Name of the current branch of the first repository, "" when git is not
     * installed / the folder is not a repo / HEAD is detached or unborn.
     * Never throws: the value only feeds a prompt variable.
     */
    getCurrentBranch = async (): Promise<string> => {
        try {
            const git = vscode.extensions.getExtension('vscode.git')?.exports?.getAPI(1);
            const repo = git?.repositories?.[0];
            return repo?.state?.HEAD?.name ?? "";
        } catch (error) {
            console.error("Failed to read the git branch:", error);
            return "";
        }
    };
}
