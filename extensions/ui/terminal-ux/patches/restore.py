"""Preserve a Codex selection without changing native discovery for other providers."""
from pathlib import Path


def build(packages: Path):
    target = '@earendil-works/pi-coding-agent/dist/core/sdk.js'
    before = '''if (!model) {
        const result = await findInitialModel({'''
    after = '''if (!model && hasExistingSession && sessionModel?.provider === "openai-codex") {
        const {provider, modelId} = sessionModel;
        let restoredModel = modelRuntime.getModel(provider, modelId);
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
    } else if (!model) {
        const result = await findInitialModel({'''
    return [(target, before, after)]
