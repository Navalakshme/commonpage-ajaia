# Architecture

## Product choice

Commonpage focuses on one round trip: write a document, save it, give an editor access, and see their saved changes. A second profile and an uninvited third profile make the access rules easy to verify. Owner and editor are the only roles. Both can edit the name and content. The owner grants or removes access.

## Request and storage model

- The browser uses semantic HTML, CSS, and a small JavaScript editor built on browser editing commands. It normalizes paragraphs, headings, lists, and supported inline marks into a JSON tree. The API validates the tree and the browser reconstructs it with DOM elements and text nodes. The persisted format has no raw HTML or element attributes.
- Each request includes the workspace ID and selected demo profile. The API checks document ownership or an explicit share using SQL. The browser starts with a random workspace ID. The copyable review link moves that ID to a second browser so it can select a demo profile and see the same server-side records.
- Local development uses Node's SQLite module. The hosted Worker uses Cloudflare D1. Both run the same API and schema. The `documents` primary key is workspace plus document ID. The `shares` primary key adds the collaborator ID.
- After a short pause in editing, the client saves the current title and content in one request. A manual Save uses the same path. The update checks the version and current access in the same SQL statement. A stale save returns a conflict, keeps the local draft on screen, and offers to reload the saved copy.
- The browser reads uploaded text as UTF-8 and sends the filename and content to the API. The API validates both, converts supported Markdown syntax, and inserts a new document. There is no separate file bucket for imported text.

## Fonts

Font choices are saved as validated marks with a fixed set of family IDs. The browser loads the font files from the app origin. Existing open tabs can still read the document text and will prompt for a refresh before saving over custom fonts.

## Page layout

The browser lays out content in fixed A4-proportioned sheets and reflows it as you edit or resize the viewport. When a paragraph or list crosses a page boundary, the client rejoins its parts before saving so the stored document keeps its original structure.

## Email invitations

The **Email workspace** uses its own member, document, share, invitation, and session tables. The mock reviewer profiles continue to use the seeded demo tables. The two modes use separate access paths.

The owner supplies an email address and optional name. The server creates a random one-time invite, stores its hash, and returns the raw token once. The client puts the token in the URL fragment and can prefill an email draft. Redemption runs in a transaction that consumes the invite, grants editor access, and creates a browser session. Invites expire in seven days. Sessions use HttpOnly, SameSite cookies and expire in 30 days. Published HTTPS responses also mark the cookie Secure. A private sign-in link lets a member return on another device. Creating a new sign-in link replaces the previous link.

Access is based on possession of the invitation link. The email assigned to the invitation is shown to the recipient. Mailbox verification and automatic email delivery are outside this slice. The app retains the demo mode for reviewers.

## Deployment

Vercel builds the browser app from the public GitHub repository’s `main` branch. Its same-origin `/api/*` routes forward to the existing Cloudflare Worker and D1 database. This keeps the persisted data in place. Local development serves the same code against SQLite and applies both migrations on startup.

## Tradeoffs and next steps

In demo mode, the identity picker makes review immediate. It allows every visitor who knows a workspace ID to act as any demo profile within that workspace. It therefore models document authorization without authenticating actual people. Editing is asynchronous. Open editors see each other's changes after re-opening or refreshing and receive a conflict if they save an older copy. The Markdown importer and editing controls cover the formats shown in the UI. The editor uses the legacy browser formatting command API to keep this implementation small and preserve native undo. Chrome was verified. I would replace the legacy API with a model-based editor when broadening browser support.

With 2–4 more hours, I would add verified mailbox sign-in and server-side email delivery first. If time remained, I would improve the conflict experience by letting users compare their draft with the saved version before they choose which changes to keep. Comments, presence, and real-time merging were outside this slice.
