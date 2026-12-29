<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/banner/datbox-banner-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="docs/banner/datbox-banner-light.png">
  <img alt="datBOX: Notes arranged as bins you can browse like cards." src="docs/banner/datbox-banner-light.png" width="100%">
</picture>

# DATBOX

![Drive it with Grok!](https://img.shields.io/badge/%E2%9C%A6-Drive%20it%20with%20Grok%21-6d28d9?style=for-the-badge&labelColor=b45309)

Early-stage production — runs. A local archive of cards organized into decks, bins, and houses. Exported in its current working condition.

A Pocket ROM by CC (SKU `cc.dbx`), shared as part of [me & grok](https://github.com/meandgrok).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/datbox-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="docs/screenshots/datbox-light.png">
  <img alt="datBOX showing the Garden Notes deck, with cards grouped into Ideas, Kitchen, and Plants." src="docs/screenshots/datbox-light.png" width="100%">
</picture>

## What it is

DATBOX is a small local app for keeping notes and reference cards. Cards are plain folders (a `.rosedoc` folder holding a markdown page plus small YAML and notes files), so the files stay readable outside the app.

- **Decks** are folders of cards. Each deck is shown as columns of **bins** (subfolders), and picking a card opens it in the card view.
- A card has a markdown page you can read and edit, plus a **cabinet** strip at the bottom for structured details.
- The cabinet is split into five built-in **houses**: IO (Librarian), CU (Gamemaker), AB (Detective), DX (Developer), and TPS (Stamps). Each house holds its own fields, and notes can be filed in any house. CU also holds tags and threads between cards.
- Cards can link to each other by crate id or title, and each card lists what links to it.
- Deleting a card or bin never erases it: it is moved into the deck's `_trash` folder.
- A second, small page at `/pocket/` is made for a phone: quick capture, search, reading, light editing, and adding one cabinet note at a time.
- `dbx.py` is a command-line helper for reading and writing cards directly. Moving or trashing through it requires the `--owner-asked` flag.

A complete example card is included in `examples/how-to-write-a-card/`.

## Loose ends

**Loose ends** (Alt+L) lists names that have no matching card or page yet. It collects words from CU threads and explicit links in Cabinet metadata fields, such as `[[Harbour notes]]` or `[[Harbour notes|the harbour]]` in IO, CU, AB or DX input and textbox fields. Plain metadata values do not count.

Names match regardless of capitalization and extra spaces. Each entry says whether it comes from a thread, metadata, or both, and lists the cards that refer to it. A name referenced by two or more distinct cards, across either source, is **Called for**. Creating the missing card removes it from the list.

```sh
python dbx.py loose-ends
python dbx.py loose-ends --deck "Ideas" --json
```

## Drive it with Grok!

The full bot manual is [DRIVE.md](DRIVE.md): read-first rules, ground truth, every command, worked examples, and guardrails. A bot driving datBOX reads it first.

DATBOX can be driven hands-free by an AI agent. Talk to your agent in chat
("file a card about the lighthouse sketches in the Ideas bin", "link this
card to the harbour notes") and it can file, edit, pin tag words, link,
note, and stamp your cards through DATBOX's command-line helper, `dbx.py`.

And you can watch it happen. The DATBOX window has a **Follow** button (on
by default). While Follow is on, the open window goes to the card or bin the
agent just worked on, and when the agent changes the card you already have
open, the window refreshes to show it. If you are typing or editing at that
moment, the window waits and shows a small "agent → card" button instead of
jumping away from you. Click Follow to stop following. The agent can also ask
where your window is right now (`dbx.py here`) and point it somewhere
without changing anything (`dbx.py view goto`).

Grok is the agent this was built with, but it isn't tied to Grok: any AI
agent that can run commands in a terminal on your computer can drive it
the same way, using DATBOX's command-line helper.

A few things an agent can do from a terminal:

```
python dbx.py new "Ideas" --title "Lighthouse sketches" --body "Notes from the harbour walk"
python dbx.py write "Lighthouse sketches" --append "Try watercolour next time"
python dbx.py pin "Lighthouse sketches" watercolour
python dbx.py link "Lighthouse sketches" "Harbour notes"
python dbx.py note "Lighthouse sketches" --house io --title "Filed from chat"
python dbx.py stamp "Lighthouse sketches" --title "Started" --at now
python dbx.py view goto "Lighthouse sketches"
```

`dbx.py` works on the card files directly, whether or not the DATBOX server
is running. Writes move the open window unless the agent adds `--no-focus`.
Moving or trashing a card, bin, or deck through `dbx.py` only runs with the
`--owner-asked` flag, and trashing always moves things into the deck's
`_trash` folder rather than deleting them. `python dbx.py --help` lists
every command.

## Your data

A fresh copy starts with no decks. Saved decks, cards, and settings are written to a local `store/` folder (the deck list, deck aliases, templates, and window position) and to the deck folders you create or point DATBOX at. New decks made by name are created in a `DATBOX-decks/` folder next to the repository folder (deck folders are kept outside the DATBOX folder itself). `store/` is ignored by git and is not part of this repository, so your cards stay on your own computer.

## How to run standalone

DATBOX needs Python 3.10 or newer. The shared cabinet library it uses is bundled in `prod/dbx_sys/vendor/cabs/` (including a vendored copy of PyYAML), so nothing else needs to be installed. Showing picture thumbnails uses Pillow if it is installed; without Pillow the rest of DATBOX still runs.

From the repository root:

**Windows**

```bat
python prod\dbx_sys\server.py
```

**macOS / Linux**

```sh
python3 prod/dbx_sys/server.py
```

Then open `http://127.0.0.1:43186/` in your browser (the phone page is at `http://127.0.0.1:43186/pocket/`). The server listens on this computer only.

- `DBX_PORT` sets a different port.
- `DBX_HOST` sets a different listen address. The server refuses to listen beyond this computer unless `DBX_LAN_FILE` points at a passphrase file.
- `DBX_STORE` sets the folder where DATBOX keeps its local data (default: `store/` in the repository folder).
- `DBX_DECKS_HOME` sets where new decks made by name are created (default on a standalone copy: `DATBOX-decks/` next to the repository folder).

`run.bat` starts DATBOX inside the deck host window used by the Pocket ROM launcher on a shared Surface. It expects `ROM_DECK` to be present in the surrounding Pocket ROMs folder layout, so on a standalone copy use the commands above.

## Tests

Most tests run offline against scratch folders. From `prod/dbx_sys/`:

```sh
python -m unittest discover -p "test_*.py"
node test_viewedit.js
```

`test_chips_http.js` and `test_viewedit_e2e.js` expect an already running DATBOX server started on a scratch store, and the browser tests need Microsoft Edge.

## Current condition

Early-stage production — runs. DATBOX is shared as-is, in the state it is in now.
