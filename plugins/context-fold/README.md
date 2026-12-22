# Context Fold

A Pi Roam adaptation of `context-fold`. It changes only the outgoing model view, not conversation history. It replaces stale long text tool results with a literal preview and a transcript entry ID. Live tool-call pairs, the latest round, the recent tail, errored results, images, user messages, assistant replies, and reasoning remain untouched. If indexing fails, the request proceeds unmodified.

## Folding and recovery

- Cold / cache not observed: first fold at approximately 25% of the model's window. Warm cache: approximately 45%, with subsequent rewrites batched at 12% of the window in newly maskable content. The estimated 75% budget or 200k-token cap can trigger earlier. Estimates are not billing figures.
- The per-conversation durable ledger records fold events and result IDs, not copies of raw tool output. Model requests reapply matching old masks; unmatched or changed transcript content is not re-used. A fork starts with its own ledger.
- `recall_folded({entry})` reads the original in bounded pages, including after compaction. `search` searches up to 1,000 recent transcript entries, while `grep`, `fromLine` and `toLine` filter one result. These tools read only the current conversation and return quoted data.
- `unfold({entry})` permanently exempts that result from this plugin's folding in this conversation. Already-compacted results can be read with `recall_folded` rather than restored into the original position.
- `context_fold_status` reports indexed results and estimates without calling another model. The number reported is not the size of the active context and not cost savings.

## Settings and status

In the session command palette (`Cmd+K` / `Ctrl+K`), choose **Context Fold: settings and status**. The conversation panel displays the durable ledger totals, not billing savings. With Configure permission you can enable/disable folding and select native or extractive compaction, change the cold/warm trigger and warm ladder step, or set the protected tail size. **Save** persists settings for this conversation; **Restore defaults** fills the form without changing anything until saved. The protected tail is also clamped to half the model window. Other conversations are unchanged.

## Compaction and handoff

Ordinary automatic compaction and `/compact` with no instructions use a deterministic index of the selected prefix, without a summarizing model call, when there is indexable material. `/compact <instructions>` still uses Roam's summarizer. This preserves manual control and keeps historical text out of the index's instruction section. The transcript retains all originals.

In the session's command palette (`Cmd+K` / `Ctrl+K`), choose **Fold handoff: export context seed**. Enter the next session's goal, generate the preview, and copy it or download `fold-handoff.md`. It indexes up to the latest 500 transcript entries and never starts a session or calls a model on its own. Paste the reviewed seed into a new session. Its entry IDs reference the source conversation.

This is not a byte-compatible port: it uses the Roam transcript instead of CLI session files and does not reopen a CLI-captured full-output file, rewrite signed reasoning, predict cache expiry, or auto-open a new session. Disable the plugin to stop both folding and extractive compaction; the original history is unchanged.
