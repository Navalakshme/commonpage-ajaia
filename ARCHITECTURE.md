# Architecture

## Product choice

Commonpage focuses on one round trip: write a document, save it, give an editor access, and see their saved changes. A second profile and an uninvited third profile make the access rules easy to verify. Owner and editor are the only roles. Both can edit the name and content. The owner grants or removes access.

## Request and storage model

- The browser uses semantic HTML, CSS, and a small JavaScript editor built on browser editing commands. It normalizes paragraphs, headings, lists, and supported inline marks into a JSON tree. The API validates the tree and the browser reconstructs it with DOM elements and text nodes. The persisted format has no raw HTML or element attributes.
- Each request includes the workspace ID and selected demo profile. The API checks document ownership or an explicit share using SQL. The browser starts with a random workspace ID. The copyable review link moves that ID to a second browser so it can select a demo profile and see the same server-side records.
- Local development uses Node's SQLite module. The hosted Worker uses Cloudflare D1. Both run the same API and schema. The `documents` primary key is workspace plus document ID. The `shares` primary key adds the collaborator ID.
- After a short pause in editing, the client saves the current title and content in one request. A manual Save uses the same path. The update checks the version and current access in the same SQL statement. A stale save returns a conflict, keeps the local draft on screen, and offers to reload the saved copy.
- The browser reads uploaded text as UTF-8 and sends the filename and content to the API. The API validates both, converts supported Markdown syntax, and inserts a new document. There is no separate file bucket for imported text.

## Tradeoffs and next steps

The mock identity picker deliberately makes review immediate. It allows every visitor who knows a workspace ID to act as any demo profile within that workspace. It therefore models document authorization without authenticating actual people. Editing is asynchronous. Open editors see each other's changes after re-opening or refreshing and receive a conflict if they save an older copy. The Markdown importer and editing controls cover the formats shown in the UI. The editor uses the legacy browser formatting command API to keep this implementation small and preserve native undo. Chrome was verified. I would replace the legacy API with a model-based editor when broadening browser support.

With 2–4 more hours, I would add real sessions first, then test the account and invite flow across separate browsers. If time remained, I would improve the conflict experience by letting users compare their draft with the saved version before they choose which changes to keep. Comments, presence, and real-time merging were outside this slice.
