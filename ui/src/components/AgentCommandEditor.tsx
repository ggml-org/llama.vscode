import React, { useEffect, useRef } from 'react';
import { vscode } from '../types/vscode';
import {
  AgentCommandEditDetails,
  AgentCommandToolChip,
  PeriodParts,
  emptyAgentCommandEditDetails,
  emptyPeriodParts,
  isoToLocalInputValue,
  localInputValueToIso,
  parsePartValue,
  partsToSeconds,
  toolsLabel
} from '../utils/agentCommandEditor';

// The Days/Hours/Minutes/Seconds input fields used to edit the period.
const PERIOD_PART_FIELDS = [
  { key: 'days', label: 'Days', title: 'Days (24 hours)' },
  { key: 'hours', label: 'Hours', title: 'Hours' },
  { key: 'minutes', label: 'Minutes', title: 'Minutes' },
  { key: 'seconds', label: 'Seconds', title: 'Seconds' }
] as const;

interface AgentCommandEditorProps {
  /**
   * The edited form, owned by App.tsx. It must NOT be component state: App.tsx
   * unmounts this component whenever another view is selected, so local state
   * would lose the selected agent command on every view switch.
   */
  agentCommandEditDetails: AgentCommandEditDetails;
  setAgentCommandEditDetails: React.Dispatch<React.SetStateAction<AgentCommandEditDetails>>;
  periodParts: PeriodParts;
  setPeriodParts: React.Dispatch<React.SetStateAction<PeriodParts>>;
  /**
   * Tool chips (name + description) of the command's own tool list.
   * `undefined` = the command inherits the tools enabled in the settings.
   * Owned by App.tsx for the same reason as the form itself.
   */
  agentCommandTools: AgentCommandToolChip[] | undefined;
  setAgentCommandTools: React.Dispatch<React.SetStateAction<AgentCommandToolChip[] | undefined>>;
}

const AgentCommandEditor: React.FC<AgentCommandEditorProps> = ({
  agentCommandEditDetails,
  setAgentCommandEditDetails,
  periodParts,
  setPeriodParts,
  agentCommandTools,
  setAgentCommandTools
}) => {
  // Refs
  const elemNameRef = useRef<HTMLTextAreaElement>(null);

  // Auto-focus the name textarea when the component mounts
  useEffect(() => {
    if (elemNameRef.current) {
      elemNameRef.current.focus();
    }
  }, []);

  // NOTE: the extension messages `loadAgentCommand` / `executedTimesReset` are
  // handled in App.tsx, which is mounted for the whole life of the webview. This
  // component is unmounted on every view switch, so a listener here would drop
  // the message that selects a command (see handleMessage in App.tsx).

  const updateDetails = (patch: Partial<AgentCommandEditDetails>) => {
    setAgentCommandEditDetails((prev: AgentCommandEditDetails) => ({ ...prev, ...patch }));
  };

  const handlePeriodPartChange = (part: keyof typeof periodParts, value: string) => {
    const nextParts = { ...periodParts, [part]: value };
    setPeriodParts(nextParts);
    const total = partsToSeconds(
      parsePartValue(nextParts.days),
      parsePartValue(nextParts.hours),
      parsePartValue(nextParts.minutes),
      parsePartValue(nextParts.seconds)
    );
    updateDetails({ period: total > 0 ? String(total) : "" });
  };

  const totalPeriodSeconds = partsToSeconds(
    parsePartValue(periodParts.days),
    parsePartValue(periodParts.hours),
    parsePartValue(periodParts.minutes),
    parsePartValue(periodParts.seconds)
  );

  const executedTimesNumber = parsePartValue(agentCommandEditDetails.executedTimes);
  const totalExecutionTimesNumber = parsePartValue(agentCommandEditDetails.totalExecutionTimes);

  const handleSaveAgentCommand = () => {
    vscode.postMessage({
      command: 'saveEditAgentCommand',
      name: agentCommandEditDetails.name,
      description: agentCommandEditDetails.description,
      prompt: agentCommandEditDetails.prompt,
      noPrompt: agentCommandEditDetails.noPrompt,
      isScript: agentCommandEditDetails.isScript,
      executePeriodically: agentCommandEditDetails.executePeriodically,
      startTime: agentCommandEditDetails.startTime,
      period: agentCommandEditDetails.period,
      totalExecutionTimes: agentCommandEditDetails.totalExecutionTimes,
      // Per-command execution profile. `undefined` = use the selected value.
      toolsModel: agentCommandEditDetails.toolsModel ?? undefined,
      agent: agentCommandEditDetails.agent,
      tools: agentCommandEditDetails.tools
    });
  };

  const handleSelectEditAgentCommand = () => {
    vscode.postMessage({
      command: 'selectEditAgentCommand'
    });
  };

  const handleNewAgentCommand = () => {
    // Reset the form in App.tsx (the owner of the state) - this component would
    // lose the empty form on the next view switch otherwise.
    setAgentCommandEditDetails({ ...emptyAgentCommandEditDetails });
    setPeriodParts({ ...emptyPeriodParts });
    setAgentCommandTools(undefined);
    vscode.postMessage({
      command: 'addEditAgentCommand',
      name: "",
      description: "",
      prompt: "",
      noPrompt: false,
      isScript: false,
      executePeriodically: false,
      startTime: "",
      period: "",
      totalExecutionTimes: "",
      executedTimes: "0",
      toolsModel: undefined,
      agent: "",
      tools: undefined
    });
  };

  const handleCopyAgentCommand = () => {
    vscode.postMessage({
      command: 'copyAsNewAgentCommand',
      commandName: agentCommandEditDetails.name
    });
  };

  const handleDeleteAgentCommand = () => {
    vscode.postMessage({
      command: 'deleteEditAgentCommand',
      commandName: agentCommandEditDetails.name
    });
  };

  // ---- Per-command execution profile (model / agent / tools) ---------------
  // These messages only edit the editor state in the extension; no model is
  // started and no global selection is changed.

  const handleSelectToolsModel = () => {
    vscode.postMessage({ command: 'selectAgentCommandToolsModel' });
  };

  const handleDeselectToolsModel = () => {
    vscode.postMessage({ command: 'deselectAgentCommandToolsModel' });
  };

  const handleMoreToolsModel = () => {
    vscode.postMessage({ command: 'moreAgentCommandToolsModel' });
  };

  const handleShowToolsModel = () => {
    vscode.postMessage({
      command: 'showAgentCommandToolsModel',
      model: agentCommandEditDetails.toolsModel
    });
  };

  const handleSelectAgent = () => {
    vscode.postMessage({ command: 'selectAgentCommandAgent' });
  };

  const handleDeselectAgent = () => {
    vscode.postMessage({ command: 'deselectAgentCommandAgent' });
  };

  const handleShowAgentDetails = () => {
    vscode.postMessage({
      command: 'showAgentCommandAgentDetails',
      name: agentCommandEditDetails.agent
    });
  };

  const handleConfigureTools = () => {
    vscode.postMessage({
      command: 'configureAgentCommandTools',
      tools: agentCommandEditDetails.tools ?? []
    });
  };

  const handleRemoveTool = (toolName: string) => {
    // Optimistic local update; the extension echoes the authoritative chip list
    // back in `updateAgentCommandTools`.
    setAgentCommandTools((prev) => {
      const next = (prev ?? []).filter(([name]: AgentCommandToolChip) => name !== toolName);
      return next;
    });
    setAgentCommandEditDetails((prev: AgentCommandEditDetails) => {
      const next = (prev.tools ?? []).filter((name: string) => name !== toolName);
      return { ...prev, tools: next };
    });
    vscode.postMessage({
      command: 'removeAgentCommandTool',
      toolName,
      tools: (agentCommandEditDetails.tools ?? []).filter((name: string) => name !== toolName)
    });
  };

  // Clears the override: back to the tools enabled in the settings.
  const handleUseSelectedTools = () => {
    setAgentCommandTools(undefined);
    updateDetails({ tools: undefined });
  };

  // Resets the persisted execution counter of the SAVED command. The extension
  // persists the new value immediately (it is runtime state, not part of the
  // edited form), so no Save is needed. The local value is updated optimistically
  // because the confirmation message can be lost if the view is re-mounted - the
  // setting remains the authoritative value.
  const handleResetExecutedTimes = () => {
    const name = agentCommandEditDetails.name?.trim();
    if (!name) {
      vscode.postMessage({ command: 'resetExecutedTimes', name: "" });  // extension shows the warning
      return;
    }
    setAgentCommandEditDetails((prev: AgentCommandEditDetails) => ({ ...prev, executedTimes: "0" }));
    vscode.postMessage({ command: 'resetExecutedTimes', name });
  };

  return (
    <div style={{ height: '100vh', display: 'flex', flexDirection: 'column' }}>
      <div className="content" style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
        <div className="input-section" style={{ flexShrink: 0 }}>
          <div className="input-container">
            <h1 style={{ margin: '0 0 20px 0', fontSize: '24px', fontWeight: 'bold' }}>Agent Command Editor</h1>
            <div style={{ display: 'flex', gap: '10px', marginBottom: '20px', flexWrap: 'wrap' }}>
              <button
                onClick={handleSelectEditAgentCommand}
                title="Select Agent Command to Edit"
                className="modern-btn secondary"
              >
                Select
              </button>
              <button
                onClick={handleNewAgentCommand}
                title="New Agent Command"
                className="modern-btn secondary"
              >
                New
              </button>
              <button
                onClick={handleCopyAgentCommand}
                title="Copy Existing Agent Command as New"
                className="modern-btn secondary"
              >
                Copy as New
              </button>
              <button
                onClick={handleDeleteAgentCommand}
                title="Select and Delete Existing Agent Command"
                className="modern-btn secondary"
              >
                Delete
              </button>
            </div>

            <span style={{ display: 'block', marginTop: '20px', marginBottom: '10px', fontWeight: 'bold' }}>{'Name (agent command identifier)'}</span>
            <textarea
              ref={elemNameRef}
              value={agentCommandEditDetails.name}
              onChange={(e) => updateDetails({ name: e.target.value })}
              placeholder="Enter agent command name."
              className="modern-textarea"
              rows={1}
              style={{ height: 'auto', minHeight: '1.5em', resize: 'none' }}
            />

            <span style={{ display: 'block', marginTop: '20px', marginBottom: '10px', fontWeight: 'bold' }}>{'Description'}</span>
            <textarea
              value={agentCommandEditDetails.description}
              onChange={(e) => updateDetails({ description: e.target.value })}
              placeholder="Enter agent command description."
              className="modern-textarea"
              rows={2}
              style={{ height: 'auto', minHeight: '3em', resize: 'none' }}
            />

            <span style={{ display: 'block', marginTop: '20px', marginBottom: '10px', fontWeight: 'bold' }}>{'Prompt/Script'}</span>
            <textarea
              value={agentCommandEditDetails.prompt}
              onChange={(e) => updateDetails({ prompt: e.target.value })}
              placeholder="Enter the prompt for the agent."
              className="modern-textarea"
              rows={8}
              style={{ height: 'auto', minHeight: '12em', resize: 'vertical' }}
            />
            <span style={{ display: 'block', marginTop: '6px', fontSize: '0.85em', opacity: 0.8 }}>
              {'Variables: {{today}}, {{now}}, {{workspace_folder}}, {{git_branch}} - replaced before the prompt is sent.'}
            </span>

            <div style={{ marginBottom: '10px', marginTop: '10px' }}>
              <label className="checkbox-label" title="If enabled, the command does not send a prompt to the agent - for example it just sets a model or a setting.">
                <input
                  type="checkbox"
                  checked={agentCommandEditDetails.noPrompt}
                  onChange={(e) => updateDetails({ noPrompt: e.target.checked })}
                />
                <span style={{ marginLeft: '8px' }}>No prompt to the agent</span>
              </label>
            </div>
            <div style={{ marginBottom: '20px' }}>
              <label className="checkbox-label" title="If enabled, the prompt field content is interpreted as a script.">
                <input
                  type="checkbox"
                  checked={agentCommandEditDetails.isScript}
                  onChange={(e) => updateDetails({ isScript: e.target.checked })}
                />
                <span style={{ marginLeft: '8px' }}>Is script</span>
              </label>
            </div>

            {/*
              Execution profile: which model / agent / tools this command runs
              with. Anything left empty falls back to the selected value at the
              time of execution, so existing commands behave exactly as before.
            */}
            <div className="single-button-frame">
              <div className="frame-label">Tools Model (Optional)</div>
              {agentCommandEditDetails.toolsModel == null ? (
                <button
                  onClick={handleSelectToolsModel}
                  title="Select a tools model that is used only by this command (it is not started and does not change the selected model)."
                  className="modern-btn secondary"
                >
                  Select
                </button>
              ) : (
                <button
                  onClick={handleDeselectToolsModel}
                  title="Remove the command's tools model (the selected tools model is used again)."
                  className="modern-btn secondary"
                >
                  Remove
                </button>
              )}
              <span className="model-text">{agentCommandEditDetails.toolsModel?.name ?? ""}</span>
              {agentCommandEditDetails.toolsModel == null ? (
                <button
                  onClick={handleMoreToolsModel}
                  title="Add / delete / view / export / import tools models"
                  className="modern-btn secondary"
                >
                  More
                </button>
              ) : (
                <button
                  onClick={handleShowToolsModel}
                  title="Show the command's tools model details"
                  className="modern-btn secondary"
                >
                  ...
                </button>
              )}
            </div>
            <div style={{ marginTop: '4px', marginBottom: '10px', fontSize: '12px', opacity: 0.7 }}>
              Empty = the selected tools model.
            </div>

            <div className="single-button-frame">
              <div className="frame-label">Agent (Optional)</div>
              <button
                onClick={handleSelectAgent}
                title="Select the agent this command runs with (the selected agent is not changed)."
                className="modern-btn secondary"
              >
                Select
              </button>
              {agentCommandEditDetails.agent !== "" && (
                <button
                  onClick={handleDeselectAgent}
                  title="Remove the command's agent (the selected agent is used again)."
                  className="modern-btn secondary"
                >
                  Remove
                </button>
              )}
              <span className="model-text">
                {agentCommandEditDetails.agent !== "" ? agentCommandEditDetails.agent : "(selected agent)"}
              </span>
              {agentCommandEditDetails.agent !== "" && (
                <button
                  onClick={handleShowAgentDetails}
                  title="Show the command's agent details"
                  className="modern-btn secondary"
                >
                  ...
                </button>
              )}
            </div>
            <div style={{ marginTop: '4px', marginBottom: '10px', fontSize: '12px', opacity: 0.7 }}>
              Empty = the selected agent.
            </div>

            <div className="single-button-frame" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
              <div className="frame-label">Tools (Optional)</div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                <button
                  onClick={handleConfigureTools}
                  title="Add or remove tools for this command"
                  className="modern-btn secondary"
                >
                  Add/Remove Tools
                </button>
                <button
                  onClick={handleUseSelectedTools}
                  title="Clear the command's tool list - the tools enabled in the settings are used."
                  className="modern-btn secondary"
                >
                  Use selected tools
                </button>
                <span className="model-text">{toolsLabel(agentCommandEditDetails.tools)}</span>
              </div>
              {agentCommandTools !== undefined && agentCommandTools.length > 0 && (
                <div className="context-chips" style={{ marginTop: '10px', marginBottom: 0 }}>
                  {agentCommandTools.map(([toolName, toolDescription]) => (
                    <span className="context-chip" key={toolName} title={toolDescription || toolName}>
                      <span className="chip-label">{toolName}</span>
                      <button
                        type="button"
                        className="chip-remove"
                        onClick={() => handleRemoveTool(toolName)}
                        title={`Remove ${toolName} from this command`}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}
              <div style={{ marginTop: '6px', fontSize: '12px', opacity: 0.7 }}>
                {agentCommandEditDetails.tools === undefined
                  ? 'Using the tools enabled in the settings.'
                  : (agentCommandEditDetails.tools.length === 0
                    ? 'No tools for this command.'
                    : 'This command can only call the tools listed above.')}
              </div>
            </div>

            <span style={{ display: 'block', marginTop: '20px', marginBottom: '10px', fontWeight: 'bold' }}>{'Periodic Execution'}</span>
            <div style={{ marginBottom: '10px' }}>
              <label className="checkbox-label" title="If enabled, the command is executed periodically by the scheduler in background agent sessions.">
                <input
                  type="checkbox"
                  checked={agentCommandEditDetails.executePeriodically}
                  onChange={(e) => updateDetails({ executePeriodically: e.target.checked })}
                />
                <span style={{ marginLeft: '8px' }}>Execute periodically</span>
              </label>
            </div>
            {agentCommandEditDetails.executePeriodically && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '20px' }}>
                <div>
                  <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold' }}>
                    Start Time (ISO datetime, optional)
                  </label>
                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                    <input
                      type="datetime-local"
                      step="1"
                      value={isoToLocalInputValue(agentCommandEditDetails.startTime)}
                      onChange={(e) => updateDetails({ startTime: localInputValueToIso(e.target.value) })}
                      title="Pick the date/time when the command should first run (empty = start immediately)"
                      className="modern-input"
                      style={{ flex: 1, minWidth: 0 }}
                    />
                    <button
                      type="button"
                      onClick={() => updateDetails({ startTime: "" })}
                      title="Clear start time (start immediately)"
                      className="modern-btn secondary"
                      style={{ padding: '6px 12px', fontSize: '13px', flexShrink: 0, whiteSpace: 'nowrap' }}
                    >
                      Clear
                    </button>
                  </div>
                  {agentCommandEditDetails.startTime && (
                    <div style={{ marginTop: '4px', fontSize: '12px', opacity: 0.7, fontFamily: 'SF Mono, Monaco, monospace' }}>
                      ISO: {agentCommandEditDetails.startTime}
                    </div>
                  )}
                </div>
                <div>
                  <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold' }}>
                    Period (Days / Hours / Minutes / Seconds)
                  </label>
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    {PERIOD_PART_FIELDS.map((field) => (
                      <div key={field.key} style={{ flex: '1 1 70px', minWidth: '70px' }}>
                        <input
                          type="number"
                          min={0}
                          value={periodParts[field.key]}
                          onChange={(e) => handlePeriodPartChange(field.key, e.target.value)}
                          placeholder="0"
                          title={field.title}
                          className="modern-input"
                        />
                        <div style={{ fontSize: '11px', opacity: 0.7, marginTop: '2px', textAlign: 'center' }}>{field.label}</div>
                      </div>
                    ))}
                  </div>
                  {totalPeriodSeconds > 0 && (
                    <div style={{ marginTop: '4px', fontSize: '12px', opacity: 0.7 }}>
                      Total: {totalPeriodSeconds} seconds (empty = default 3600 seconds)
                    </div>
                  )}
                </div>
                <div>
                  <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold' }}>
                    Total Execution Times (empty = infinite)
                  </label>
                  <input
                    type="number"
                    value={agentCommandEditDetails.totalExecutionTimes}
                    onChange={(e) => updateDetails({ totalExecutionTimes: e.target.value })}
                    placeholder="e.g. 10 (empty = infinite)"
                    className="modern-input"
                    style={{ width: '100%', boxSizing: 'border-box' }}
                  />
                </div>
                <div style={{ marginTop: '10px' }}>
                  <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold' }}
                         title="Number of periodic executions already performed. Persisted with the agent command, so it survives a VS Code restart.">
                    Executed (empty = 0)
                  </label>
                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                    <input
                      type="number"
                      min={0}
                      value={agentCommandEditDetails.executedTimes}
                      readOnly
                      title="Managed by the extension - use Reset to clear it."
                      className="modern-input"
                      style={{ flex: 1, minWidth: 0, opacity: 0.8 }}
                    />
                    <button
                      type="button"
                      onClick={handleResetExecutedTimes}
                      title="Set the executed times back to 0 (the command can run totalExecutionTimes times again)."
                      className="modern-btn secondary"
                      style={{ padding: '6px 12px', fontSize: '13px', flexShrink: 0, whiteSpace: 'nowrap' }}
                    >
                      Reset
                    </button>
                  </div>
                  {totalExecutionTimesNumber > 0 && (
                    <div style={{ marginTop: '4px', fontSize: '12px', opacity: 0.7 }}>
                      Remaining: {Math.max(0, totalExecutionTimesNumber - executedTimesNumber)} of {totalExecutionTimesNumber}
                    </div>
                  )}
                </div>
              </div>
            )}

            <div className="input-actions">
              <div className="input-buttons">
                <button
                  onClick={handleSaveAgentCommand}
                  className="modern-btn secondary"
                  title="Saves the agent command changes or creates a new agent command if the name does not exist."
                >
                  Save
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AgentCommandEditor;
