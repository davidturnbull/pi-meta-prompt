import type { AssistantMessage, Context, Model, SimpleStreamOptions } from "@mariozechner/pi-ai";

const CODEX_REWRITE_TRIGGER = "Apply the instructions above and return only the rewritten prompt.";

export function createRewriteContext(model: Model<any>, expandedBody: string): Context {
	if (model.api === "openai-codex-responses") {
		return {
			systemPrompt: expandedBody,
			messages: [
				{
					role: "user",
					content: [{ type: "text", text: CODEX_REWRITE_TRIGGER }],
					timestamp: Date.now(),
				},
			],
		};
	}

	return {
		messages: [
			{
				role: "user",
				content: [{ type: "text", text: expandedBody }],
				timestamp: Date.now(),
			},
		],
	};
}

export async function runRewriteCompletion(
	model: Model<any>,
	expandedBody: string,
	options: Pick<SimpleStreamOptions, "apiKey" | "signal">,
	completeSimple: (
		model: Model<any>,
		context: Context,
		options?: SimpleStreamOptions,
	) => Promise<AssistantMessage>,
): Promise<AssistantMessage> {
	return completeSimple(model, createRewriteContext(model, expandedBody), {
		apiKey: options.apiKey,
		signal: options.signal,
		reasoning: "minimal",
	});
}

export function extractRewriteText(response: AssistantMessage): string {
	return response.content
		.filter((item): item is { type: "text"; text: string } => item.type === "text")
		.map((item) => item.text)
		.join("\n")
		.trim();
}

export function getRewriteFailure(response: AssistantMessage): string | null {
	if (response.stopReason === "error") {
		return response.errorMessage?.trim() || "Model returned an error";
	}

	const text = extractRewriteText(response);
	if (text.length > 0) return null;

	if (response.stopReason === "length") {
		return "Model returned no text before hitting the output limit";
	}

	if (response.stopReason === "toolUse") {
		return "Model returned tool calls instead of prompt text";
	}

	return "Model returned an empty response";
}
