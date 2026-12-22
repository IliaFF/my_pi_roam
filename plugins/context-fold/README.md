# Context Fold

A Pi Roam adaptation of `context-fold`. It changes only the outgoing model view, not conversation history. It replaces stale long text tool results with a literal preview and a transcript entry ID. Live tool-call pairs, the latest round, the recent tail, errored results, images, user messages, assistant replies, and signed or opaque reasoning remain untouched. Only large, old, unsigned thinking blocks are omitted from outgoing requests. If indexing fails, the request proceeds unmodified.

## Folding and recovery

- Cold / cache not observed: first fold at approximately 25% of the model's window. Warm cache: approximately 45%, with subsequent rewrites batched at 12% of the window in newly maskable content. The estimated 75% budget or 200k-token cap can trigger earlier. Estimates are not billing figures.
- The per-conversation durable ledger records fold events and result IDs, not copies of raw tool output. Model requests reapply matching old masks; unmatched or changed transcript content is not re-used. A fork starts with its own ledger.
- `recall_folded({entry})` reads the original in bounded pages, including after compaction. `search` searches the conversation from newest to oldest and returns up to 20 matching lines, while `grep`, `fromLine` and `toLine` filter one result. These tools read only the current conversation and return quoted data.
- `unfold({entry})` permanently exempts that result from this plugin's folding in this conversation. Already-compacted results can be read with `recall_folded` rather than restored into the original position.
- `context_fold_status` reports indexed results and estimates without calling another model. The number reported is not the size of the active context and not cost savings.

## Recovering truncated output

For new results, Context Fold archives eligible text that would otherwise be truncated at commit. For known shell and Code Mode spill files it reads the tool-reported temporary file, not paths found in stdout or supplied as recall arguments. `recall_folded` prefers archive text when available; `full: false` selects the retained transcript output. Archived copies are conversation-scoped and bounded (at most a 1 MiB prefix per spill, approximately two million UTF-16 code units per conversation; oldest copies are evicted). The tool tells you when it can only serve retained output or a capped prefix. Text discarded without an accessible spill file or before the plugin could capture it cannot be reconstructed. This does not read raw thinking back to the model.

## Settings and status

In the session command palette (`Cmd+K` / `Ctrl+K`), choose **Context Fold: settings and status**. The conversation panel displays the durable ledger totals, not billing savings. With Configure permission you can enable/disable folding and select native or extractive compaction, change the cold/warm trigger and warm ladder step, or set the protected tail size. **Save** persists settings for this conversation; **Restore defaults** fills the form without changing anything until saved. The protected tail is also clamped to half the configured fold budget. Other conversations are unchanged.

## Cache advisory

The composer warns after 30 minutes of inactivity by default if the last successful response for the selected provider and model carried at least 20,000 tokens. The timer survives reloads; errors and typing do not refresh it. Change the idle interval in **Context Fold: settings and status**, or enter **0** to disable the warning. No prediction is shown before a qualifying response. When pricing is known, the warning estimates the extra cost if that previously cached input is billed at the model's regular catalog input rate. It compares regular input with cache-read pricing and excludes cache writes, output, subscriptions and negotiated rates. Elapsed time is not proof of expiry, and the warning does not change folding behavior or send anything.

The optional confirmation (off by default) guards the built-in Send button, keyboard routes and Send menu items addressed to Pi while idle. Keep draft and Escape leave the original text and attachments in the composer. It does not intercept messages addressed to people, RPC, or automated submissions. The guard relies on Roam 1.10 composer markup and fails open if unavailable.

The full footer shows fold count, estimated tokens masked on the last request and the binding threshold or step. A separate notice reports a final response with at least 20k input tokens and no cache reads, once per cold streak, excluding the first observed response and fold requests. The status details compare estimated masked tokens to writes on fold requests, not actual billing. A full previous-prefix cache hit after a fold raises a diagnostic flag; this is a heuristic. Stats are per model and conversation. The aggressive policy sizes thresholds by budget. The optional time-based fold trigger uses a manual idle interval, not a guarantee of expiry; leave it off for providers with cache warming.

## Compaction and handoff

After a successful answer or tool-call response reaches the budget with no remaining fold candidates, the worker requests Roam compaction. It respects automatic/background compaction opt-outs and skips active compactions. A persistent per-model guard rearms below budget or after additional growth of 10% of the budget (minimum 4,096 tokens). Roam chooses the safe cut and can find nothing to compact. The footer reflects the last measured request until a new response arrives. Native summarization may incur provider charges.

Ordinary automatic compaction and `/compact` with no instructions use a deterministic index of the selected prefix, without a summarizing model call, when there is indexable material. `/compact <instructions>` still uses Roam's summarizer. This preserves manual control and keeps historical text out of the index's instruction section. The transcript retains all originals.

In the session's command palette (`Cmd+K` / `Ctrl+K`), choose **Fold handoff: export context seed**. Enter the next session's goal, generate the preview, and copy it or download `fold-handoff.md`. It indexes up to the latest 500 transcript entries and never starts a session or calls a model on its own. Choose **Open new private session** to open a sibling session and put the reviewed seed in its draft without sending, or copy/download if you prefer. This honors Roam’s permission check for creating a private session and does not fall back to a shared session. Until the target composer accepts the seed, a per-person, per-session handoff is kept in tab session storage for up to 24 hours (in-memory fallback if storage is unavailable). Closing the tab before insertion may lose the pending seed. Entry IDs reference the source conversation.

This is not a byte-compatible port: it uses the Roam transcript instead of CLI session files and does not reopen spill files from someone else’s CLI or rewrite signed reasoning. Disable the plugin to stop both folding and extractive compaction; the original history is unchanged.

Run the worker integration test with Pi Roam available: `node --import @earendil-works/pi-roam/v1/testing/register --test test/auto.integration.ts`.
