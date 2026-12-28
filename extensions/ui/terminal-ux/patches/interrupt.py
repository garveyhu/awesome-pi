"""Ctrl+C stops just the current generation when user messages are queued."""
from pathlib import Path


def build(packages: Path):
    sdk = '@earendil-works/pi-coding-agent/dist/'
    ui = sdk + 'modes/interactive/'
    mode = ui + 'interactive-mode.js'
    rules = [
        (ui + 'components/custom-editor.js',
         '''const handler = this.onEscape ?? this.actionHandlers.get("app.interrupt");
                if (handler) {
                    handler();''',
         '''const handler = this.onEscape ?? this.actionHandlers.get("app.interrupt");
                if (handler) {
                    handler(data);'''),
        (mode, 'customEditor.onEscape = () => this.defaultEditor.onEscape?.();',
         'customEditor.onEscape = data => this.defaultEditor.onEscape?.(data);'),
        (mode, '''this.defaultEditor.onEscape = () => {
            if (this.session.isStreaming) {
                this.restoreQueuedMessagesToEditor({ abort: true });''',
         '''this.defaultEditor.onEscape = (data) => {
            if (this.session.isStreaming) {
                if (data && matchesKey(data, "ctrl+c") && this.session.pendingMessageCount > 0) {
                    // AgentSession._handlePostAgentRun resumes the intact native queues.
                    // A session-wide abort would suppress that continuation.
                    this.session.agent.abort();
                    return;
                }
                this.restoreQueuedMessagesToEditor({ abort: true });'''),
        (mode, '// If streaming, use prompt() with steer behavior',
         '''this.trackRecallInput(text);
            // If streaming, use prompt() with steer behavior'''),
        (mode, 'await this.session.prompt(text, { streamingBehavior: "followUp" });',
         '''this.trackRecallInput(text);
            await this.session.prompt(text, { streamingBehavior: "followUp" });'''),
        (mode, 'async handleEvent(event) {\n        if (!this.isInitialized)',
         '''async handleEvent(event) {
        this.trackRecallEvent(event);
        if (!this.isInitialized)'''),
        (mode, '    restoreQueuedMessagesToEditor(options) {',
         r'''    trackRecallInput(text) {
        const inputs = this.recallInputs ??= new Set();
        if (inputs.size >= 64) inputs.delete(inputs.values().next().value);
        inputs.add(text);
    }
    trackRecallEvent(event) {
        const m = event.message;
        if (event.type === "message_start" && m.role === "user") {
            const text = this.getUserMessageText(m);
            this.recallCandidate = this.recallInputs?.delete(text) ? {text, session:this.session} : undefined;
        } else if (event.type === "agent_settled") {
            this.recallCandidate = undefined;
            this.recallInputs?.clear();
        } else if (event.type === "tool_execution_start" || (m?.role === "assistant" &&
            m.content.some(b => b.type === "toolCall" || (b.type === "text" && b.text.trim())))) {
            this.recallCandidate = undefined;
        }
    }
    async recallBeforeOutput({session, text}) {
        await session.abort();
        if (session !== this.session || !session.isIdle || session.pendingMessageCount) return;
        const branch = session.sessionManager.getBranch();
        const i = branch.findLastIndex(e => e.type === "message" && e.message.role === "user");
        if (i < 0 || this.getUserMessageText(branch[i].message) !== text) return;
        // A response can race the keypress. Never rewind through real output or work.
        if (branch.slice(i+1).some(e => e.type === "message" && (e.message.role === "toolResult" ||
            (e.message.role === "assistant" && (e.message.stopReason !== "aborted" ||
            e.message.content.some(b => b.type === "toolCall" || (b.type === "text" && b.text.trim()))))))) return;
        const result = await session.navigateTree(branch[i].id, {summarize:false});
        if (result.cancelled || result.aborted || this.session !== session) return;
        const draft = this.editor.getExpandedText?.() ?? this.editor.getText();
        this.editor.setText([text,draft].filter(Boolean).join("\n\n"));
        this.rebuildChatFromMessages();
        this.updatePendingMessagesDisplay();
        this.ui.requestRender();
    }
    restoreQueuedMessagesToEditor(options) {'''),
        (mode, 'this.defaultEditor.onEscape = (data) => {\n            if (this.session.isStreaming) {',
         '''this.defaultEditor.onEscape = (data) => {
            if (this.session.isStreaming) {
                if (data && matchesKey(data,"ctrl+c") && !this.session.pendingMessageCount &&
                    !this.compactionQueuedMessages.length && this.recallCandidate?.session === this.session) {
                    if (this.recallInProgress) return;
                    this.recallInProgress = this.recallBeforeOutput(this.recallCandidate)
                        .catch(error => this.showError(String(error)))
                        .finally(() => { this.recallInProgress = undefined; });
                    return;
                }'''),
        # A cancelled tool batch must not consume the next input on its aborted signal.
        (sdk + 'core/agent-session.js', 'if (previousDecision?.action === "end")',
         'if (previousDecision?.action === "end" || (signal?.aborted && !this._agentRunAbortRequested && this.agent.hasQueuedMessages()))'),
    ]
    # Keep the handler a single replacement on clean installs and upgrades.
    _, old_start, new_start = rules.pop(-2)
    path, original, queued = rules[2]
    rules[2] = (path, queued if queued in (packages / mode).read_text() else original,
                queued.replace(old_start, new_start))
    return rules
