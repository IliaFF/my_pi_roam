import { strict as assert } from "node:assert";
import { test } from "node:test";
import { boundedText, searchEvidence, searchPayload } from "./responses.mjs";

const frame = (value) => `data: ${JSON.stringify(value)}\r\n\r\n`;

test("hosted search is required, with sources and no storage", () => {
	assert.deepEqual(searchPayload({ model: "test", tools: [] }), {
		model: "test", tools: [{ type: "web_search" }], tool_choice: "required",
		include: ["web_search_call.action.sources"], stream: true, store: false,
	});
});

test("completed Codex search and URL annotations return distinct HTTP sources", () => {
	const url = "https://example.com/doc";
	const stream = frame({ type: "response.web_search_call.completed" }) + frame({
		type: "response.completed",
		response: { output: [
			{ type: "web_search_call", status: "completed", action: { sources: [{ url }] } },
			{ type: "message", content: [{ annotations: [
				{ type: "url_citation", url, title: "Docs" },
				{ type: "url_citation", url: "javascript:alert(1)" },
			] }] },
		] },
	});
	assert.deepEqual(searchEvidence(stream), { searched: true, sources: [{ url, title: "Docs" }] });
});

test("a model answer or in-progress search is not search evidence", () => {
	assert.deepEqual(searchEvidence(frame({ type: "response.output_item.done", item: {
		type: "web_search_call", status: "in_progress", action: { sources: [{ url: "https://example.com/" }] },
	} })), { searched: false, sources: [] });
});

test("capture is bounded", async () => {
	assert.equal(await boundedText(new Response("abc"), 3), "abc");
	await assert.rejects(boundedText(new Response("abcd"), 3), /size limit/);
});
