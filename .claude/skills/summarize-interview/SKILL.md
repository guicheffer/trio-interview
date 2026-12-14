---
name: summarize-interview
description: Write the end to end summary of a finished interview from what was logged: what was asked, what the assistant generated, what ran and what the code became.
---

# Summarize an interview

Input: an export of the interview from `make export` (a folder or the unzipped zip). It holds `README.md`, `data.json` (candidate, exercise, dates, files, terminal output), `code/` (the candidate's final files), and `conversations/*.md` (every exchange with the AI assistant, in order). If you are only given a candidate name, run `make export CANDIDATE=<name> EXERCISE=<id>` first and use the newest folder in `exports/`.

Nobody records audio, so there is no transcript of what interviewer and candidate said to each other. The logs are all there is: say that once, in one line, and never invent what was said aloud.

Read `data.json` and the README first, then `conversations/` in order, then the terminal output, then `code/` next to the exercise template in `exercises/<id>/` when it exists (`git diff --no-index` shows exactly what the candidate changed).

Write the summary in Markdown (English, concise, no em dashes), with these sections:

- **Overview**: three or four lines. The exercise, how far the candidate got, how long it took (first and last timestamp in the logs), which assistants were used and how many conversations.
- **Timeline**: bullets in time order (`HH:MM` when the log has it). For each stretch: what the candidate asked the assistant for, what the assistant generated or changed (file names), what ran in the terminal (commands, test results) and what the code looked like after.
- **What was built**: per phase or per goal, what works, what is missing, what is broken. Test results from the terminal output (passed and failed counts). File references.
- **How the assistant was used**: specific or vague prompts, whether they read and checked what came back, whether they corrected it, how much of the final code is theirs.
- **Worth a question in the debrief**: three to five points, each tied to evidence (file, conversation, time).
- **Not in the logs**: what cannot be known (speech, thinking aloud, what happened outside the browser).

Be evidence based: every claim points at something in the export. No hire or no hire verdict unless asked. If you are asked to save the summary, save it as `summary.md` next to the export; when the person who asked wants the text itself, print it as your final answer and create no files.

Works the same with Claude Code, OpenCode, Pi or any agent that can read files: point it at this file and the export folder. The Trio page does the same with Claude Code when the interviewer presses Write the summary after ending the interview.
