# Token Speed

A Pi Roam composer indicator inspired by `pi-token-speed`. During generation it estimates tokens per second over one second from the streamed text, visible reasoning, and partial tool-call arguments (four UTF-16 code units per token), without calling an API or adding dependencies. Streaming values are marked `≈`; batching and language can affect accuracy. `TTFT` measures time from observing the run start to receiving its first content in the open tab, not provider-side latency. After a successful reply it shows the provider-reported output tokens divided by the recorded full request duration (including first-token latency), when both values are available.

When tools are running, the badge shows the preceding model request’s average speed if reported. The tool’s own output is not counted as model generation.
