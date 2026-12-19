![DATBOX](header.png)

# DATBOX

Early-stage production — runs. A local archive of cards organized into decks, bins, and houses. Exported in its current working condition.

A Pocket ROM by CC (SKU `cc.dbx`), shared as part of [me & grok](https://github.com/meandgrok).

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
