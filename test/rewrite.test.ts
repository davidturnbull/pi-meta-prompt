import test from "node:test";
import assert from "node:assert/strict";

import { createRewriteContext, extractRewriteText, getRewriteFailure, runRewriteCompletion } from "../rewrite.ts";

function createResponse({ content = [], stopReason = "stop", errorMessage } = {}) {
	return {
		role: "assistant",
		content,
		api: "openai-codex-responses",
		provider: "openai-codex",
		model: "gpt-5.4",
		usage: {
			input: 0,
			output: 0,
			cacheRead: 0,
			cacheWrite: 0,
			totalTokens: 0,
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
		},
		stopReason,
		errorMessage,
		timestamp: Date.now(),
	};
}

test("createRewriteContext uses codex instructions + trigger message for openai-codex", () => {
	const context = createRewriteContext(
		{ api: "openai-codex-responses" },
		"rewrite the task into a better prompt",
	);

	assert.equal(context.systemPrompt, "rewrite the task into a better prompt");
	assert.equal(context.messages.length, 1);
	assert.deepEqual(context.messages[0].content, [
		{ type: "text", text: "Apply the instructions above and return only the rewritten prompt." },
	]);
});

test("createRewriteContext uses a direct user prompt for non-codex models", () => {
	const context = createRewriteContext({ api: "anthropic-messages" }, "refactor auth module");

	assert.equal(context.systemPrompt, undefined);
	assert.equal(context.messages.length, 1);
	assert.deepEqual(context.messages[0].content, [{ type: "text", text: "refactor auth module" }]);
});

test("runRewriteCompletion requests minimal reasoning via completeSimple-style options", async () => {
	let captured;
	const fakeModel = { id: "gpt-5.4", api: "openai-codex-responses" };
	const fakeResponse = createResponse({ content: [{ type: "text", text: "rewritten prompt" }] });

	const response = await runRewriteCompletion(
		fakeModel,
		"rewrite this task",
		{ apiKey: "test-key", signal: undefined },
		async (model, context, options) => {
			captured = { model, context, options };
			return fakeResponse;
		},
	);

	assert.equal(response, fakeResponse);
	assert.equal(captured.model, fakeModel);
	assert.equal(captured.context.systemPrompt, "rewrite this task");
	assert.deepEqual(captured.options, {
		apiKey: "test-key",
		signal: undefined,
		reasoning: "minimal",
	});
});

test("extractRewriteText joins text blocks and ignores non-text blocks", () => {
	const text = extractRewriteText(
		createResponse({
			content: [
				{ type: "thinking", thinking: "hidden" },
				{ type: "text", text: "first" },
				{ type: "toolCall", id: "1", name: "ignored", arguments: {} },
				{ type: "text", text: "second" },
			],
		}),
	);

	assert.equal(text, "first\nsecond");
});

test("getRewriteFailure surfaces provider errors instead of claiming the response was empty", () => {
	const failure = getRewriteFailure(createResponse({ stopReason: "error", errorMessage: "Instructions are required" }));
	assert.equal(failure, "Instructions are required");
});

test("getRewriteFailure reports output-limit failures clearly", () => {
	const failure = getRewriteFailure(createResponse({ stopReason: "length" }));
	assert.equal(failure, "Model returned no text before hitting the output limit");
});

test("getRewriteFailure accepts non-empty text responses", () => {
	const failure = getRewriteFailure(createResponse({ content: [{ type: "text", text: "ok" }] }));
	assert.equal(failure, null);
});
