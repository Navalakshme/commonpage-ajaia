# Commonpage

Commonpage is a small full-stack document workspace for creating, formatting, importing, and sharing team documents. It was built for the Ajaia LLC AI-Native Full Stack Developer assignment.

[Open the live workspace](https://commonpage-ajaia.vercel.app)

## Run locally

Use Node.js 22.13 or newer. The application has no third-party runtime dependencies.

```sh
npm start
```

Open http://127.0.0.1:3000 in Chrome, Edge, or another current desktop browser. On Windows, use `npm.cmd start` or `node server/local.mjs` if PowerShell blocks the npm script shim. The server initializes SQLite on first run. Its default database is `.data/commonpage.sqlite`. Set `DATABASE_PATH` for a different file or `PORT` for a different port.

```sh
npm test
npm run build
```

The test suite uses SQLite and exercises the actual API. The build creates a standalone Worker entrypoint at `dist/server/index.js`. A hosted build needs a D1 database bound as `DB` with the SQL files under `migrations/` applied in order.

## Reviewer flow

1. Open the workspace. **Alex Morgan** starts with an owned **Launch brief**.
2. Choose **New document**. Edit the title and body. Select some text and use **Bold**, **Italic**, or **Underline**. Use **Text style** for headings and the list controls for bullets or numbering.
   Choose from 17 font families, including Tamil and Kannada options. Choose a font with text selected or before you start typing.
   Documents flow into separate A4-proportioned sheets as you type or import longer content.
3. Wait for **Saved**, or click **Save**, then refresh and reopen the document. The formatting and title persist.
4. Choose **Import file** and upload [Sprint_Checklist.md](demo/Sprint_Checklist.md). The import creates a new editable document.
5. As Alex, click **Share**, select **Priya Shah**, and click **Grant access**. Close the dialog and switch the **Demo profile** at the bottom of the sidebar to Priya. The document appears under **Shared with me**. Edit and save it.
6. Switch back to Alex and reopen the document to see Priya’s change. Switch to **Sam Rivera** to see the unshared view. Alex can remove Priya in the Share dialog.
7. For a second browser, use **Copy review link** and open the link there. Choose an invited demo profile to open and edit the same document.

No password is needed for the three demo profiles. A browser gets its own workspace by default. Anyone with a review link can switch between the demo profiles within that workspace, so use sample data.

## Share by email

1. Select **Email workspace** in the sidebar. Enter your name and email address to open a private workspace.
2. Create a document and choose **Share**. Enter the recipient’s email address and an optional name. Choose **Create invite link**.
3. Copy the link or use **Open email draft** to prepare a message in your mail app. Send it to the intended recipient.
4. Open the link in a separate browser and choose **Accept invitation**. The document appears under **Shared with me**. The recipient can edit and save it. The owner can revoke access from the Share dialog.
5. In **Account**, create and save a private sign-in link for a new device. Keep it private. A new sign-in link replaces the previous one.

An invite can be accepted once and expires after seven days. Anyone who obtains the link before it is used can accept it for the displayed email address. Commonpage prepares the email draft. Sending is done from your mail app.

## File import

Upload UTF-8 `.txt` and `.md` files up to 64 KB. Plain text preserves line breaks. Markdown recognizes headings, flat bullet and numbered lists, bold, and italics. Other Markdown syntax is kept as text. Pasting into the editor inserts plain text. Long documents and deeply nested formatting have additional validation limits.

## Delivery

[Architecture](ARCHITECTURE.md) · [AI workflow](AI_WORKFLOW.md) · [Submission inventory](SUBMISSION.md).
