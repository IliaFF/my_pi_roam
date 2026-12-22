# OpenRouter Providers

Roam counterpart to [`/providers` in my_pi](https://github.com/IliaFF/my_pi/tree/main/extensions/providers). Open **OpenRouter: providers for this model (/providers)** from the session command palette (`Ctrl+K` / `Cmd+K`). It uses the current conversation’s built-in OpenRouter chat-completions model. It does not send a prompt or change the selected model.

- Inspect current/configured routes, USD per million input/cache-read/output tokens, quantization, and p50 tokens/s over the last 30 minutes when available. Refresh fetches a fresh endpoint catalog.
- The default shortlist consists of up to ten rows, with configured (or pinned) routes first, then candidates in cache/input/output price order. The CLI’s FP8/status/output-cap and tier filters are preserved. **All endpoints** includes excluded ones for inspection.
- **Pin** on a selectable shortlist row saves the endpoint for this conversation and exact account/model. An outgoing chat request carries a one-element `order` and `only`, and `allow_fallbacks: false`. Other OpenRouter restrictions are preserved; an existing `only` list is never widened. A model change does not apply the old pin to the new model. A fork starts without a pin. **Reset** deletes the pin and leaves the configured request unchanged.
- Read permission can inspect; Configure permission can pin/reset. No global, workspace or account configuration is modified.

## Roam 1.10 routing patch

Without the core patch only ordinary chat generation is pinned. To include native compaction and Keep cache warm, apply `patches/pi-roam-1.10.0-openrouter-route.patch` from this repository against the Roam 1.10.0 installation root with `git apply --check` then `git apply` and restart the server. Recheck after upgrades. The patch reads the same durable pin for the same conversation, account and model, aborts stale warming on route changes and rejects incompatible allowlists. Reset pins before removing the panel plugin: saved pins are honored by the patch independently. Model tools outside these paths and other accounts or models are not redirected. Displayed prices are informational.

For the offline patch regression tests, copy `patches/openrouter-route.test.mjs` into a temporary copy of the patched Roam root with dependencies available and run `node --import @earendil-works/pi-roam/v1/testing/register --test openrouter-route.test.mjs`.

The catalog uses the authorized account key if available through the worker’s ordinary grant and only to the same official OpenRouter API address, without redirects. A Roam provider with custom configuration can reject catalog-only authorization because it expects a model revision that its public definition API does not expose. In that case the panel uses the anonymous catalog, and speed can be missing. Credentials are not exported or saved by this plugin. Custom OpenRouter-compatible URLs and the Anthropic messages integration are not targeted.
