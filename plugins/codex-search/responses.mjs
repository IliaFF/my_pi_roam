export const endpoint = "https://chatgpt.com/backend-api/codex/responses";

export function searchPayload(body) {
	return {
		...body,
		tools: [{ type: "web_search" }],
		tool_choice: "required",
		include: ["web_search_call.action.sources"],
		stream: true,
		store: false,
	};
}

export function searchEvidence(sse) {
	let searched = false;
	const sources = new Map();
	function add(row) {
		if (typeof row?.url !== "string") return;
		let url;
		try { url = new URL(row.url); } catch { return; }
		if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) return;
		const title = typeof row.title === "string" ? row.title.trim().slice(0, 300) : "";
		if (sources.has(url.href)) {
			if (title) sources.set(url.href, { url: url.href, title });
		} else if (sources.size < 20 && url.href.length <= 2048) {
			sources.set(url.href, { url: url.href, title });
		}
	}
	function item(row) {
		if (row?.type === "web_search_call" && row.status === "completed") {
			searched = true;
			for (const source of row.action?.sources ?? []) add(source);
		}
		for (const part of row?.content ?? []) {
			for (const annotation of part.annotations ?? []) {
				if (annotation.type === "url_citation") add(annotation);
			}
		}
	}
	for (const frame of sse.split(/\r?\n\r?\n/)) {
		const data = frame.split(/\r?\n/).filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trimStart()).join("\n");
		if (!data || data === "[DONE]") continue;
		let event;
		try { event = JSON.parse(data); } catch { continue; }
		if (event?.type === "response.web_search_call.completed") searched = true;
		if (event?.type === "response.output_item.done") item(event.item);
		if (["response.completed", "response.done"].includes(event?.type)) {
			for (const row of event.response?.output ?? []) item(row);
		}
	}
	return { searched, sources: [...sources.values()] };
}

export async function boundedText(response, maxBytes = 2 * 1024 * 1024) {
	if (!response.body) return "";
	const reader = response.body.getReader();
	const decoder = new TextDecoder();
	let length = 0;
	let text = "";
	try {
		for (;;) {
			const { done, value } = await reader.read();
			if (done) return text + decoder.decode();
			length += value.byteLength;
			if (length > maxBytes) throw new Error("Search response exceeds size limit");
			text += decoder.decode(value, { stream: true });
		}
	} finally {
		// The other tee branch belongs to the provider decoder; never wait for it here.
		void reader.cancel().catch(() => {});
		reader.releaseLock();
	}
}
