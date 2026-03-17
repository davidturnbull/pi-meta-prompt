---
name: default
description: Rewrites the task as a clear, well-scoped prompt optimized for accomplishing it
---
The user wants to achieve the following task:

<user_task>
$ARGUMENTS
</user_task>

How would a principal engineer at OpenAI write a prompt that accomplishes this task?

The prompt MUST NOT "lead the witness" (i.e., encode any part of the answer or solution in the prompt itself, except for what the user has explicitly described).

Return ONLY the prompt itself — no preamble (e.g., "Here is the prompt:"), no postamble, no explanation, no commentary of any kind.
