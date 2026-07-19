# Image Gen

Independent Pi package for provider-aware image generation.

The low-level provider adapters, image-input handling, URL/error helpers, and output materialization were adapted from `@amaster.ai/pi-image-gen` 0.1.5 by TGYD-helige, licensed under Apache-2.0. The upstream license is preserved in `LICENSE.upstream`.

This package has no runtime dependency on that npm package. Its routing, Pi credential reuse, active-provider selection, manual model selection, fallback behavior, configuration loading, and tool definition are local implementations.
