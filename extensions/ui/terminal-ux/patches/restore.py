"""Recheck a temporarily unavailable Codex session without rerouting its history."""
from pathlib import Path


def build(packages: Path):
    target = '@earendil-works/pi-coding-agent/dist/core/sdk.js'
    before = '''        const restoredModel = modelRuntime.getModel(sessionModel.provider, sessionModel.modelId);
        if (restoredModel && modelRuntime.hasConfiguredAuth(restoredModel.provider)) {
            model = restoredModel;
        }
        if (!model) {
            modelFallbackMessage = `Could not restore model ${sessionModel.provider}/${sessionModel.modelId}`;
        }'''
    after = '''        const {provider, modelId} = sessionModel;
        let restoredModel = modelRuntime.getModel(provider, modelId);
        if (provider === "openai-codex") {
            for (const delay of [150, 350, 700]) {
                if (restoredModel && modelRuntime.hasConfiguredAuth(provider)) break;
                await new Promise(resolve => setTimeout(resolve, delay));
                try {
                    await modelRuntime.refresh({providers:[provider], allowNetwork:false, signal:AbortSignal.timeout(1000)});
                } catch { /* Recheck the local snapshot; do not refresh credentials. */ }
                restoredModel = modelRuntime.getModel(provider, modelId);
            }
            model = restoredModel;
            if (!model || !modelRuntime.hasConfiguredAuth(provider)) {
                modelFallbackMessage = `Cannot restore ${provider}/${modelId}: ${model ? 'authentication unavailable' : 'model unavailable'}. No provider switch. Check credentials or select a model with /model.`;
            }
        } else if (restoredModel && modelRuntime.hasConfiguredAuth(provider)) {
            model = restoredModel;
        } else {
            modelFallbackMessage = `Could not restore model ${provider}/${modelId}`;
        }'''
    return [(target, before, after),
            (target, 'if (!model) {\n        const result = await findInitialModel({',
             'if (!model && !(hasExistingSession && sessionModel?.provider === "openai-codex")) {\n        const result = await findInitialModel({')]
