# AI workflow

- **Tool used** · OpenAI Codex in ChatGPT Work Mode assisted with scoping, the implementation, test design, browser verification, and submission drafts.
- **Where it saved time** · Codex drafted the shared Worker and Node API scaffolding, the responsive editor layout, and integration tests exercising the same SQLite schema used by the app. It also helped prepare a repeatable walkthrough of the seeded profiles.
- **Output changed or rejected** · The working design discarded browser-local document storage and raw HTML persistence. Workspace preferences stay in the browser, while documents and access grants live in SQLite or D1. The API stores a restricted JSON tree and checks access and the document version on writes. Simple UTF-8 import and deliberate profile switching kept the review flow small.
- **Verification** · The automated suite checks formatting after a database reopen, owner/editor boundaries, cross-workspace isolation, access revocation, stale updates, and input validation. Browser verification exercises the actual editor, file picker, and share dialog. The walkthrough uses sample data and synthetic narration.

This note describes the assisted build. Add any checks or implementation decisions you personally made before submitting.
