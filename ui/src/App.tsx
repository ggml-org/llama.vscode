import React, { useState, useEffect, useRef } from 'react';
import { AgentView, AIRunnerView, AddEnvView, AgentEditor, AgentCommandEditor } from './components';
import { vscode } from './types/vscode';
import { PermissionsModeInfo, parsePermissionsModes } from './utils/permissionsMode';
import {
  AgentCommandEditDetails,
  AgentCommandToolChip,
  PeriodParts,
  detailsFromLoadAgentCommandMessage,
  detailsFromPersistedState,
  normalizeToolsModel,
  periodPartsFromPersistedState,
  periodToParts
} from './utils/agentCommandEditor';

interface AppProps { }

const App: React.FC<AppProps> = () => {
  const noEnvSelected = 'No env selected';
  const noModelSelected = 'No model selected';
  const noAgentSelected = 'No agent selected';
  const noViewSet = 'agent';
  const viewAgentEditor = 'agenteditor'
  const viewAgentCommandEditor = 'agentcommandeditor'
  const viewAiRunner = "airunner"
  const viewAddEnv = "addenv"
  
  // Initialize state from VS Code's persisted state or defaults
  const initialState = vscode.getState() || {};
  const [displayText, setDisplayText] = useState<string>(
    initialState.displayText || ''
  );
  const [inputText, setInputText] = useState<string>(
    initialState.inputText || ''
  );
  const [currentToolsModel, setCurrentToolsModel] = useState<string>(
    initialState.currentToolsModel || noModelSelected
  );
  // A configured `endpoint_tools` makes the agent usable without a selected
  // model, so the view must not claim there is no tools model in that case.
  const [hasToolsEndpoint, setHasToolsEndpoint] = useState<boolean>(
    Boolean(initialState.hasToolsEndpoint)
  );
  // True while the extension is starting the default tools model. Shown as
  // progress instead of the empty state, which would flash for a few seconds.
  const [startingDefaultToolsModel, setStartingDefaultToolsModel] = useState<boolean>(false);
  const [defaultToolsModel, setDefaultToolsModel] = useState<string>(
    initialState.defaultToolsModel || ''
  );
  const [currentAgentModel, setCurrentAgentModel] = useState<string>(
    initialState.currentAgentModel || noModelSelected
  );
  const [currentChatModel, setCurrentChatModel] = useState<string>(
    initialState.currentChatModel || noModelSelected
  );
  const [currentEmbeddingsModel, setCurrentEmbeddingsModel] = useState<string>(
    initialState.currentEmbeddingsModel || noModelSelected
  );
  const [currentCompletionModel, setCurrentCompletionModel] = useState<string>(
    initialState.currentCompletionModel || noModelSelected
  );
  const [currentAgent, setCurrentAgent] = useState<string>(
    initialState.currentAgent || noAgentSelected
  );
  const [currentEnv, setCurrentEnv] = useState<string>(
    initialState.currentEnv || noEnvSelected
  );
  const [currentState, setCurrentState] = useState<string>(
    initialState.currentState || ''
  );
  const [view, setView] = useState<string>(
    initialState.view || noViewSet
  );
  const [contextFiles, setContextFiles] = useState<Map<string, string>>(new Map());
  const [imagePath, setContextImage] = useState<string>("");
  const [audioPath, setContextAudio] = useState<string>("");

  // Host-only features: the "Llama app" provider exists on Windows and macOS
  // only. Defaults to false, so the entry point simply appears once the
  // extension has confirmed support instead of being offered and then failing.
  const [llamaAppSupported, setLlamaAppSupported] = useState<boolean>(
    Boolean(initialState.llamaAppSupported)
  );
  // Current `tools_permissions_mode`. Kept in the webview state so a reload of
  // the panel does not show the "ask" default for a moment when the user
  // actually runs in another mode.
  const [permissionsMode, setPermissionsMode] = useState<string>(
    initialState.permissionsMode || 'Ask'
  );
  // Labels / explanations of the modes, sent by the extension so the composer
  // menu uses the same wording as package.json.
  const [permissionsModes, setPermissionsModes] = useState<PermissionsModeInfo[] | undefined>(undefined);
  const [agentEditTools, setAgentEditTools] = useState<Map<string, string>>(new Map());
  const [agentEditDetails, setAgentEditDetails] = useState<{name:string, description:string, systemInstruction:string, toolsModel: string, subagentEnabled: boolean}>({name:"", description:"", systemInstruction:"", toolsModel:"", subagentEnabled: false});
  // Agent Command Editor form. Owned here (and not by AgentCommandEditor) so the
  // selected agent command survives switching to another view and back:
  // <AgentCommandEditor /> is only rendered while the view is "agentcommandeditor"
  // and would lose its local state on every view switch. Initialized from the
  // persisted webview state so it also survives a webview reload.
  const [agentCommandEditDetails, setAgentCommandEditDetails] = useState<AgentCommandEditDetails>(
    detailsFromPersistedState(initialState.agentCommandEditDetails)
  );
  const [agentCommandPeriodParts, setAgentCommandPeriodParts] = useState<PeriodParts>(() => {
    const persisted = initialState.agentCommandPeriodParts;
    return persisted ? periodPartsFromPersistedState(persisted) : periodToParts(initialState.agentCommandEditDetails?.period);
  });
  // Tool chips of the agent command editor (name + description). Kept here for
  // the same reason as the form itself: the component unmounts on every view
  // switch. `undefined` = the command inherits the tools enabled in settings.
  const [agentCommandTools, setAgentCommandTools] = useState<AgentCommandToolChip[] | undefined>(() => {
    const persisted = initialState.agentCommandTools as AgentCommandToolChip[] | undefined;
    if (!Array.isArray(persisted)) return undefined;
    return persisted
      .filter((chip: any) => Array.isArray(chip) && chip.length > 0)
      .map((chip: any) => [String(chip[0]), String(chip[1] ?? "")] as AgentCommandToolChip);
  });

  // Save state to VS Code whenever it changes
  useEffect(() => {
    vscode.setState({
      displayText,
      inputText,
      currentToolsModel,
      currentChatModel,
      currentEmbeddingsModel,
      currentCompletionModel,
      currentAgentModel,
      currentAgent,
      currentEnv: currentEnv,
      currentState,
      llamaAppSupported,
      permissionsMode,
      // Kept so a webview reload does not show the "no tools model" empty state
      // for a page that is usable through endpoint_tools or a pending default.
      hasToolsEndpoint,
      defaultToolsModel,
      view,
      // The agent command editor form: persisted so the selected agent command
      // is still shown after a webview reload / panel reload.
      agentCommandEditDetails,
      agentCommandPeriodParts,
      agentCommandTools
    });
  }, [displayText, inputText, currentToolsModel, currentChatModel, currentEmbeddingsModel, currentCompletionModel, currentAgentModel, currentAgent, currentEnv, currentState, llamaAppSupported, hasToolsEndpoint, defaultToolsModel, view, permissionsMode, agentCommandEditDetails, agentCommandPeriodParts, agentCommandTools]);

  useEffect(() => {
    // Listen for messages from the extension
    const handleMessage = (event: MessageEvent) => {
      const message = event.data;
      switch (message.command) {
        case 'updateToolsModel':
          setCurrentToolsModel(message.model || noModelSelected);
          setHasToolsEndpoint(Boolean(message.toolsEndpoint));
          setStartingDefaultToolsModel(Boolean(message.startingDefault));
          setDefaultToolsModel(typeof message.defaultModel === 'string' ? message.defaultModel : '');
          break;
        case 'updateTmpAgentModel':
          setCurrentAgentModel(message.model || "");
          break;
        case 'updateChatModel':
          setCurrentChatModel(message.model || noModelSelected);
          break;
        case 'updateEmbeddingsModel':
          setCurrentEmbeddingsModel(message.model || noModelSelected);
          break;
        case 'updateCompletionModel':
          setCurrentCompletionModel(message.model || noModelSelected);
          break;
        case 'updateAgent':
          setCurrentAgent(message.agent || noAgentSelected);
          break;
        case 'updateEnv':
          setCurrentEnv(message.model || noEnvSelected);
          break;
        case 'updateView':
          setView(message.text || noViewSet);
          break;
        case 'updateContextFiles':
          setContextFiles(new Map(message.files || []));
          break;
        case 'updateContextImage':
          setContextImage(message.image || "");
          break;
        case 'updateContextAudio':
          setContextAudio(message.audio || "");
          break;
        case 'updateHostInfo':
          setLlamaAppSupported(Boolean(message.llamaAppSupported));
          break;
        case 'updatePermissionsMode': {
          // The extension is the source of truth: it posts the current value and
          // the list whenever the setting changes (including changes made in the
          // settings UI), so an unknown / missing value keeps the last known one.
          if (typeof message.mode === 'string' && message.mode) setPermissionsMode(message.mode);
          const modes = parsePermissionsModes(message.modes);
          if (modes.length > 0) setPermissionsModes(modes);
          break;
        }
        case 'updateAgentEdit':
          setAgentEditDetails({name: message.name, description: message.description, systemInstruction: message.systemInstruction, toolsModel: message.toolsModel,subagentEnabled: message.subagentEnabled});
          break;
        case 'loadAgent':
          setAgentEditDetails({name: message.name, description: message.description, systemInstruction: message.systemInstruction, toolsModel: message.toolsModel, subagentEnabled: message.subagentEnabled});
          setCurrentAgentModel(message.toolsModel);
          setAgentEditTools(new Map(message.tools || []));
          break;
        // Agent command editor messages are handled HERE and not in
        // <AgentCommandEditor />: that component is unmounted whenever another
        // view is selected, so a listener there would miss the message that
        // selects the command (the extension posts it ~100ms after switching
        // the view, and the view can change again before/while it arrives).
        case 'loadAgentCommand': {
          const details = detailsFromLoadAgentCommandMessage(message);
          setAgentCommandEditDetails(details);
          // Sync the Days/Hours/Minutes/Seconds inputs with the loaded period.
          setAgentCommandPeriodParts(periodToParts(details.period));
          // The extension posts the chips together with the form (one message),
          // so no second round trip is needed. `undefined` = inherit the tools.
          if (Array.isArray(message?.toolDescriptions)) {
            setAgentCommandTools(message.toolDescriptions.map((chip: any) => [String(chip[0]), String(chip[1] ?? "")] as AgentCommandToolChip));
          } else if (details.tools !== undefined) {
            // Defensive: a list without descriptions still renders as chips.
            setAgentCommandTools(details.tools.map((name: string) => [name, ""] as AgentCommandToolChip));
          } else {
            setAgentCommandTools(undefined);
          }
          break;
        }
        case 'updateAgentCommandToolsModel':
          setAgentCommandEditDetails((prev: AgentCommandEditDetails) => ({
            ...prev,
            toolsModel: normalizeToolsModel(message.model)
          }));
          break;
        case 'updateAgentCommandAgent':
          setAgentCommandEditDetails((prev: AgentCommandEditDetails) => ({
            ...prev,
            agent: typeof message.name === 'string' ? message.name : ""
          }));
          break;
        case 'updateAgentCommandTools': {
          const chips: AgentCommandToolChip[] = (message.files ?? [])
            .filter((chip: any) => Array.isArray(chip) && chip.length > 0)
            .map((chip: any) => [String(chip[0]), String(chip[1] ?? "")] as AgentCommandToolChip);
          setAgentCommandTools(chips);
          // The chips are authoritative: an empty list is `[]` ("no tools"),
          // never `undefined` ("inherit").
          setAgentCommandEditDetails((prev: AgentCommandEditDetails) => ({ ...prev, tools: chips.map((chip) => chip[0]) }));
          break;
        }
        case 'executedTimesReset':
          // Patch ONLY the counter - a full reload would discard unsaved edits.
          setAgentCommandEditDetails((prev: AgentCommandEditDetails) => ({ ...prev, executedTimes: String(message.executedTimes ?? 0) }));
          break;
        default:
          break;
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, []);

  const handleSelectEnv = () => {
    vscode.postMessage({
      command: 'selectEnv'
    });
  };

  const handleStopEnv = () => {
    vscode.postMessage({
      command: 'stopEnv'
    });
  };

  const handleShowAddEnvView = () => {
    vscode.postMessage({
      command: 'showEnvView'
    });
  };

  const handleShowAgentView = () => {
    vscode.postMessage({
      command: 'showAgentView'
    });
  };
  
  const handleShowAgentEditor = () => {
    vscode.postMessage({
      command: 'showAgentEditor'
    });
  };

  const handleShowAgentCommandEditor = () => {
    vscode.postMessage({
      command: 'showAgentCommandEditor'
    });
  };

  const [showLocationMenu, setShowLocationMenu] = useState<boolean>(false);
  const moreActionsRef = useRef<HTMLDivElement>(null);

  const handleShowMoreActions = () => {
    setShowLocationMenu(prev => !prev);
  };

  const handleMoveAgentView = (location: string) => {
    setShowLocationMenu(false);
    vscode.postMessage({
      command: 'showAgentViewLocation',
      location: location
    });
  };

  // Close the dropdown when clicking outside of it
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (moreActionsRef.current && !moreActionsRef.current.contains(event.target as Node)) {
        setShowLocationMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleSelectedModels = () => {
    vscode.postMessage({
      command: 'showSelectedModels'
    });
  };

  return (
    <div className="app">
      <div className="header">
            <div className="header-content">
              <div className="header-actions">
                  <button
                    onClick={handleShowAgentView}
                    className="header-btn secondary"
                    title="Show Llama Agent View"
                  >
                    {"💬"}
                  </button>
                  <button
                    onClick={handleShowAddEnvView}
                    className="header-btn secondary"
                    title="Show Current Environment"
                  >
                    {"\u{1F310}\uFE0E"}
                  </button>
                  <button
                    onClick={handleShowAgentEditor}
                    className="header-btn secondary"
                    title="Show Edit Agent View"
                  >
                    {"✎"}
                  </button>
                  <button
                    onClick={handleShowAgentCommandEditor}
                    className="header-btn secondary"
                    title="Show Edit Agent Command View"
                  >
                    {">_"}
                  </button>
                  <div>
                    <button
                      onClick={handleSelectEnv}
                      title={`Select/Start Env (Selected: ${currentEnv})`}
                      className="modern-btn secondary"
                    >
                      Select Env
                    </button>
                  </div>
                  <button
                    onClick={handleStopEnv}
                    title={`Deselect the environment and stop the local models`}
                    className="modern-btn secondary"
                  >
                    Deselect Env
                  </button>
                  <div className="more-actions-container" ref={moreActionsRef}>
                    <button
                      onClick={handleShowMoreActions}
                      className={`header-btn secondary ${showLocationMenu ? 'active' : ''}`}
                      title="More Actions..."
                    >
                      ...
                    </button>
                    {showLocationMenu && (
                      <div className="more-actions-menu" role="menu">
                        <button
                          role="menuitem"
                          className="more-actions-item"
                          onClick={() => handleMoveAgentView('left')}
                        >
                          Show on the Left Side
                        </button>
                        <button
                          role="menuitem"
                          className="more-actions-item"
                          onClick={() => handleMoveAgentView('right')}
                        >
                          Show on the Right Side
                        </button>
                      </div>
                    )}
                  </div>
              </div>
            </div>
          </div>
      {view === noViewSet && (
        <div className="view-host">
          {/* Agent chat: the only view that fills the remaining height */}
          <AgentView
            displayText={displayText}
            setDisplayText={setDisplayText}
            inputText={inputText}
            setInputText={setInputText}
            currentToolsModel={currentToolsModel}
            hasToolsEndpoint={hasToolsEndpoint}
            startingDefaultToolsModel={startingDefaultToolsModel}
            defaultToolsModel={defaultToolsModel}
            currentAgent={currentAgent}
            currentState={currentState}
            setCurrentState={setCurrentState}
            llamaAppSupported={llamaAppSupported}
            permissionsMode={permissionsMode}
            permissionsModes={permissionsModes}
            contextFiles={contextFiles}
            setContextFiles={setContextFiles}
            imagePath={imagePath}
            audioPath={audioPath}
            setContextAudio={setContextAudio}
            setContextImage={setContextImage}
          />
        </div>
      )}
      
      {view === viewAgentEditor && (
        <div>
          {/* Environment Selection Header for Agent View */}
          <AgentEditor
            inputText={inputText}
            setInputText={setInputText}
            currentAgentModel={currentAgentModel}
            currentAgent={currentAgent}
            currentState={currentState}
            setCurrentState={setCurrentState}
            contextFiles={agentEditTools}
            setContextFiles={setAgentEditTools}
            agentEditDetails={agentEditDetails}
            setAgentEditDetails = {setAgentEditDetails}
          />
        </div>
      )}

      {view === viewAgentCommandEditor && (
        <div>
          <AgentCommandEditor
            agentCommandEditDetails={agentCommandEditDetails}
            setAgentCommandEditDetails={setAgentCommandEditDetails}
            periodParts={agentCommandPeriodParts}
            setPeriodParts={setAgentCommandPeriodParts}
            agentCommandTools={agentCommandTools}
            setAgentCommandTools={setAgentCommandTools}
          />
        </div>
      )}

      {view === viewAiRunner && (
        <div className="content">
          <AIRunnerView currentChatModel={currentChatModel} />
        </div>
      )}
      
      {view === viewAddEnv && (
        <div className="content">
          <AddEnvView
            currentToolsModel={currentToolsModel}
            currentChatModel={currentChatModel}
            currentEmbeddingsModel={currentEmbeddingsModel}
            currentCompletionModel={currentCompletionModel}
            currentAgent={currentAgent}
          />
        </div>
      )}
    </div>
  );
};

export default App; 