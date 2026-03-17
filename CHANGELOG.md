# Changelog

## 0.1.1

- Fix `/prompt` rewriting for `openai-codex` models such as `gpt-5.4` by sending the meta-prompt as Codex instructions
- Report provider errors directly instead of mislabeling them as empty responses
- Add TypeScript regression coverage for Codex-specific rewrite context handling

## 0.1.0 (initial release)

- `/prompt <task>` command rewrites a task description using a meta-prompt
- Bundled `default` meta-prompt (principal-engineer style)
- Three-tier discovery: bundled → user-global → project-local (project wins)
- Action picker: use in session, use in new session, copy to clipboard, edit
- Generated prompt displayed as a Markdown message in the session before the action picker
