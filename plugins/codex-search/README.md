# Codex Web Search

Opt-in Roam agent tool for public web search via the session's active OpenAI Codex model, without a separate API key. Uses the same Responses-hosted `web_search` mechanism as `pi-web-access` in Pi CLI. This does not replace `pi-web-access-mcp` for reading pages.

Install the `plugins/codex-search` folder as a local plugin source. In Settings at the intended place, an Admin can add **Codex Web Search** from the New menu. For agent setup in the intended session, with session Admin rights, call `my_pi_roam__codex_search__tools__make({})` once. For server-wide availability, pass the Global workspace ID as `workspace` when invoking `make`, with Admin at Global. No configuration is seeded. Select an OpenAI Codex model and call `my_pi_roam__codex_search__tools__web_search` with a public query. The worker uses Roam's own provider call; it does not read OAuth files or pass credentials to MCP. Requests are restricted to the official Codex Responses URL and cannot follow redirects. Ordinary model output without a web search event and source URLs is rejected.

From the repository root, run `node --test plugins/codex-search/responses.test.mjs` for offline request and parsing tests. To validate the live path, search for official documentation and verify the result has `sources`. Hosted search availability depends on the selected Codex model and account.
