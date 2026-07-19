---
name: module-name
kind: extension | package
category: category/subcategory
description: One sentence describing what it does and when it is useful.
provides: tool:example_tool, command:example-command
conflicts: optional-other-module
---

# Module name

## Provides

List tools, commands, providers, skills, prompts, or themes.

## Configuration

Document the module-local ignored `config.json`, committed `config.example.json`, optional `resourceRef` into `~/.agents/resources.json`, and environment variables. Never commit real credentials.

## Usage

Show user-facing commands and examples.

## Runtime and distribution

Explain whether this is a direct extension or an installable package, plus conflicts and requirements.
