# Codex Usage

The session composer shows remaining percentages and approximate time to reset for the built-in **OpenAI Codex** OAuth provider. It shows the windows present in the response (5-hour, weekly, and Spark weekly, when offered). It does not show quota for API-key billing or for the distinct **OpenAI** provider, including its **Sign in with ChatGPT** mode. In Pi Roam, add **OpenAI Codex** in Models and select one of its models in a session.

The badge is visible to Pi owners only. Refreshes on model selection, on a final answer, and every 30 seconds in the visible tab. Server results are cached for 30 seconds per provider. The OAuth access token remains on the server and only goes to the fixed ChatGPT Codex usage endpoint; no redirects are followed. No token, account ID, or raw response is sent to the browser. The endpoint is not a public stability guarantee; failed queries display an unavailable status.

Inspired by the behavior of `@beyona/pi-zai-usage`; this plugin uses Pi Roam's own server and composer APIs and has no runtime dependencies of its own.
