---
name: anti-provider
kind: extension
category: providers
description: Register an Antigravity/Anti proxy as a dynamic Pi model provider.
provides: provider:anti
---

# Anti Provider

## Provides

- Provider: `anti`
- Dynamic model discovery from `<baseUrl>/v1/models`
- Pi OAuth/key reuse through the registered provider

## Local configuration

Copy this module's `config.example.json` to `config.json`. The real file is ignored by git. Prefer `resourceRef: llm.antigravity2api.local` so credentials stay in `~/.agents/resources.json`; environment variables remain supported.

Never commit the real `config.json` or credentials.

## Runtime

Declared in `catalog.yaml`. When selected in the user's ignored `registry.yaml`, `pictl sync` links it into `~/.pi/agent/extensions/anti-provider`.
