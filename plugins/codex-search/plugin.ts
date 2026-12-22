import { admin, obj, plugin, viewer } from "@earendil-works/pi-roam/v1";
import { AgentTools } from "@earendil-works/pi-roam/v1/harness";

export const codexSearch = plugin("my-pi-roam.codex-search");
export const messages = codexSearch.messages({ en: { title: "Codex Web Search", read: "Read", use: "Use Codex Web Search" } });
export const SearchKind = codexSearch.thing("tools", {
	version: 1,
	implements: AgentTools,
	make: { atLeast: admin },
	input: obj({}),
	ticks: {
		read: { label: messages.message("read"), atLeast: viewer },
		use: { label: messages.message("use"), for: "agents", atLeast: viewer },
	},
});
