/**
 * pi-meta-prompt
 *
 * Rewrites your task description as an optimized prompt using a meta-prompt.
 *
 * Usage:
 *   /prompt <describe your task>
 *
 * Meta-prompts are .md files with name + description frontmatter and $ARGUMENTS
 * as the task placeholder. Discovered in priority order (highest wins):
 *   .pi/meta-prompts/*.md           project-local
 *   ~/.pi/agent/meta-prompts/*.md   user-global
 *   <package>/meta-prompts/*.md     bundled (lowest priority)
 */

import { complete } from "@mariozechner/pi-ai";
import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";
import { BorderedLoader, DynamicBorder, getAgentDir, getMarkdownTheme } from "@mariozechner/pi-coding-agent";
import { setText as setClipboardText } from "@mariozechner/clipboard";
import { Container, Markdown, type SelectItem, SelectList, Text } from "@mariozechner/pi-tui";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// ─── Constants ────────────────────────────────────────────────────────────────

const MESSAGE_TYPE = "meta-prompt-result";
const PACKAGE_META_PROMPTS_DIR = join(dirname(fileURLToPath(import.meta.url)), "meta-prompts");

// ─── Types ────────────────────────────────────────────────────────────────────

interface MetaPrompt {
	name: string;
	description: string;
	body: string;
	source: "bundled" | "user" | "project";
}

// ─── Frontmatter parsing ──────────────────────────────────────────────────────

function parseFrontmatter(raw: string): { name?: string; description?: string; body: string } {
	// Normalize line endings once up front
	const content = raw.replace(/\r\n/g, "\n");

	if (!content.startsWith("---\n")) return { body: content };

	const endIndex = content.indexOf("\n---\n", 4);
	if (endIndex === -1) return { body: content };

	const fm: Record<string, string> = {};
	for (const line of content.slice(4, endIndex).split("\n")) {
		const colonIdx = line.indexOf(":");
		if (colonIdx <= 0) continue;
		const key = line.slice(0, colonIdx).trim();
		let value = line.slice(colonIdx + 1).trim();
		// Strip surrounding quotes
		if (
			(value.startsWith('"') && value.endsWith('"')) ||
			(value.startsWith("'") && value.endsWith("'"))
		) {
			value = value.slice(1, -1);
		}
		fm[key] = value;
	}

	return { name: fm["name"], description: fm["description"], body: content.slice(endIndex + 5) };
}

// ─── Discovery ────────────────────────────────────────────────────────────────

function loadFromDir(dir: string, source: MetaPrompt["source"]): MetaPrompt[] {
	if (!existsSync(dir)) return [];

	let entries: string[];
	try {
		entries = readdirSync(dir).filter((f) => f.endsWith(".md"));
	} catch {
		return [];
	}

	const results: MetaPrompt[] = [];
	for (const entry of entries) {
		try {
			const raw = readFileSync(join(dir, entry), "utf-8");
			const { name, description, body } = parseFrontmatter(raw);
			if (!description) continue; // description required for picker display
			results.push({ name: name ?? entry.slice(0, -3), description, body, source });
		} catch {
			// skip unreadable files
		}
	}
	return results;
}

function discoverMetaPrompts(cwd: string): MetaPrompt[] {
	const byName = new Map<string, MetaPrompt>();

	// Lowest priority first so higher-priority sources overwrite
	for (const mp of loadFromDir(PACKAGE_META_PROMPTS_DIR, "bundled"))
		byName.set(mp.name, mp);
	for (const mp of loadFromDir(join(getAgentDir(), "meta-prompts"), "user"))
		byName.set(mp.name, mp);
	for (const mp of loadFromDir(join(cwd, ".pi", "meta-prompts"), "project"))
		byName.set(mp.name, mp);

	return [...byName.values()];
}

// ─── UI helpers ───────────────────────────────────────────────────────────────

type AnyTui = { requestRender(): void };
type AnyTheme = { fg(color: string, text: string): string; bold(text: string): string };

function buildSelectList(
	tui: AnyTui,
	theme: AnyTheme,
	title: string,
	items: SelectItem[],
	onSelect: (value: string) => void,
	onCancel: () => void,
) {
	const container = new Container();
	container.addChild(new DynamicBorder((s: string) => theme.fg("accent", s)));
	container.addChild(new Text(theme.fg("accent", theme.bold(title)), 1, 0));

	const list = new SelectList(items, Math.min(items.length, 10), {
		selectedPrefix: (t: string) => theme.fg("accent", t),
		selectedText: (t: string) => theme.fg("accent", t),
		description: (t: string) => theme.fg("muted", t),
		scrollInfo: (t: string) => theme.fg("dim", t),
		noMatch: (t: string) => theme.fg("warning", t),
	});
	list.onSelect = (item: SelectItem) => onSelect(item.value);
	list.onCancel = onCancel;

	container.addChild(list);
	container.addChild(new Text(theme.fg("dim", "↑↓ navigate  enter select  esc cancel"), 1, 0));
	container.addChild(new DynamicBorder((s: string) => theme.fg("accent", s)));

	return {
		render: (w: number) => container.render(w),
		invalidate: () => container.invalidate(),
		handleInput: (data: string) => {
			list.handleInput(data);
			tui.requestRender();
		},
	};
}

// ─── Extension entry point ────────────────────────────────────────────────────

export default function (pi: ExtensionAPI) {
	pi.registerMessageRenderer(MESSAGE_TYPE, (message, _options, _theme) =>
		new Markdown(message.content as string, 1, 1, getMarkdownTheme()),
	);

	pi.registerCommand("prompt", {
		description: "Rewrite your task as an optimized prompt using a meta-prompt",
		handler: async (args, ctx) => {
			const task = args?.trim() ?? "";

			if (!task) {
				ctx.ui.notify("Usage: /prompt <describe your task>", "info");
				return;
			}

			if (!ctx.hasUI) {
				ctx.ui.notify("/prompt requires interactive mode", "error");
				return;
			}

			if (!ctx.model) {
				ctx.ui.notify("No model selected", "error");
				return;
			}

			// ── 1. Resolve meta-prompt ────────────────────────────────────────

			const discovered = discoverMetaPrompts(ctx.cwd);

			let metaPrompt: MetaPrompt;
			if (discovered.length === 1) {
				metaPrompt = discovered[0];
			} else {
				// Always show picker when there are multiple; discovery always finds
				// at least the bundled default so length === 0 cannot happen.
				const items: SelectItem[] = discovered.map((mp) => ({
					value: mp.name,
					label: mp.name,
					description: mp.description,
				}));

				const chosen = await ctx.ui.custom<string | null>((tui, theme, _kb, done) =>
					buildSelectList(tui, theme, "Select meta-prompt", items, done, () => done(null)),
				);

				if (!chosen) {
					ctx.ui.notify("Cancelled", "info");
					return;
				}
				metaPrompt = discovered.find((mp) => mp.name === chosen) ?? discovered[0];
			}

			// ── 2. Expand $ARGUMENTS ──────────────────────────────────────────

			const expandedBody = metaPrompt.body.replace(/\$ARGUMENTS/g, task);

			// ── 3. Rewrite via LLM ────────────────────────────────────────────

			let generationError: string | null = null;

			const rewritten = await ctx.ui.custom<string | null>((tui, theme, _kb, done) => {
				const loader = new BorderedLoader(tui, theme, `Rewriting prompt using ${ctx.model!.id}…`);
				loader.onAbort = () => done(null);

				ctx.modelRegistry
					.getApiKey(ctx.model!)
					.then(async (apiKey) => {
						try {
							const response = await complete(
								ctx.model!,
								{
									messages: [
										{
											role: "user",
											content: [{ type: "text", text: expandedBody }],
											timestamp: Date.now(),
										},
									],
								},
								{ apiKey, signal: loader.signal },
							);

							if (response.stopReason === "aborted") {
								done(null);
								return;
							}

							const text = response.content
								.filter((c): c is { type: "text"; text: string } => c.type === "text")
								.map((c) => c.text)
								.join("\n");

							if (!text) {
								generationError = "Model returned an empty response";
								done(null);
								return;
							}

							done(text);
						} catch (err) {
							generationError = String(err);
							done(null);
						}
					})
					.catch((err) => {
						generationError = String(err);
						done(null);
					});

				return loader;
			});

			if (!rewritten) {
				if (generationError) {
					ctx.ui.notify(`Rewrite failed: ${generationError}`, "error");
				} else {
					ctx.ui.notify("Cancelled", "info");
				}
				return;
			}

			// ── 4. Display result ─────────────────────────────────────────────

			pi.sendMessage({ customType: MESSAGE_TYPE, content: rewritten, display: true });

			// ── 5. Action loop ────────────────────────────────────────────────

			type Action = "use-here" | "new-session" | "copy" | "edit" | "cancel";

			const ACTION_ITEMS: SelectItem[] = [
				{ value: "use-here", label: "Use in this session", description: "Load into editor" },
				{
					value: "new-session",
					label: "Use in a new session",
					description: "Open a fresh session and load into editor",
				},
				{ value: "copy", label: "Copy to clipboard", description: "Copy the rewritten prompt" },
				{ value: "edit", label: "Edit before using", description: "Open in multi-line editor first" },
				{ value: "cancel", label: "Cancel" },
			];

			let current = rewritten;

			while (true) {
				const action = await ctx.ui.custom<Action | null>((tui, theme, _kb, done) =>
					buildSelectList(
						tui,
						theme,
						"What would you like to do?",
						ACTION_ITEMS,
						(v) => done(v as Action),
						() => done(null),
					),
				);

				if (!action || action === "cancel") {
					ctx.ui.notify("Cancelled", "info");
					break;
				}

				if (action === "edit") {
					const edited = await ctx.ui.editor("Edit rewritten prompt", current);
					if (edited !== undefined) current = edited;
					continue; // loop back to action picker
				}

				if (action === "copy") {
					try {
						await setClipboardText(current);
						ctx.ui.notify("Copied to clipboard", "info");
					} catch (err) {
						ctx.ui.notify(`Copy failed: ${err}`, "error");
					}
					break;
				}

				if (action === "use-here") {
					ctx.ui.setEditorText(current);
					ctx.ui.notify("Prompt loaded into editor — submit when ready", "info");
					break;
				}

				if (action === "new-session") {
					const result = await ctx.newSession();
					if (result.cancelled) {
						ctx.ui.notify("New session cancelled", "info");
					} else {
						ctx.ui.setEditorText(current);
						ctx.ui.notify("Prompt loaded — submit when ready", "info");
					}
					break;
				}
			}
		},
	});
}
