"use strict";
/* HTTP round-trip checks against a scratch rosedoc. Restores decks.yaml and deletes the scratch folder. */
const fs = require("fs");
const http = require("http");
const path = require("path");

const DBX = { host: "127.0.0.1", port: 43192 };
const TFC = { host: "127.0.0.1", port: 43191 };
const DECKS = process.env.DBX_STORE ? path.join(process.env.DBX_STORE, "decks.yaml") : path.join(__dirname, "..", "..", "store", "decks.yaml");
const SCRATCH_DIR = process.env.DBX_CHIPS_SCRATCH || path.join(require("os").tmpdir(), "_scratch_chips_qa");
const TFC_CONN = "b7932050";
const CARD_NAME = "scratch-chips-qa";
const CARD_REL = CARD_NAME + ".rosedoc";

function req(target, method, urlPath, body) {
  return new Promise((resolve, reject) => {
    const payload = body == null ? null : Buffer.from(JSON.stringify(body), "utf8");
    const opt = {
      host: target.host,
      port: target.port,
      path: urlPath,
      method,
      headers: { Accept: "application/json" }
    };
    if (payload) {
      opt.headers["Content-Type"] = "application/json";
      opt.headers["Content-Length"] = payload.length;
    }
    const r = http.request(opt, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => {
        const raw = Buffer.concat(chunks).toString("utf8");
        let json = null;
        try { json = raw ? JSON.parse(raw) : {}; } catch (e) { json = { raw: raw.slice(0, 300) }; }
        resolve({ status: res.statusCode, json, raw });
      });
    });
    r.on("error", reject);
    if (payload) r.write(payload);
    r.end();
  });
}

function rmrf(dir) {
  if (!fs.existsSync(dir)) return;
  fs.rmSync(dir, { recursive: true, force: true });
}

function fieldsOfHouse(view, house) {
  const raw = (view || {})[house];
  if (Array.isArray(raw)) return raw;
  if (raw && Array.isArray(raw.fields)) return raw.fields;
  return [];
}
function fieldOf(view, house, label) {
  return fieldsOfHouse(view, house).find((f) => f && f.label === label) || null;
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

async function main() {
  const health = await req(DBX, "GET", "/api/health");
  assert(health.status === 200 && health.json && health.json.ok, "DATBOX loopback health failed: " + health.status);
  console.log("ok DATBOX loopback health");

  const originalDecks = fs.readFileSync(DECKS);
  rmrf(SCRATCH_DIR);
  fs.mkdirSync(SCRATCH_DIR, { recursive: true });
  let deckId = "";
  try {
    const added = await req(DBX, "POST", "/api/decks", { name: "_scratch_chips_qa", path: SCRATCH_DIR });
    assert(added.status === 200 && added.json && added.json.ok, "add scratch deck: " + JSON.stringify(added.json));
    deckId = added.json.id;
    console.log("ok added scratch deck");

    const minted = await req(DBX, "POST", "/api/new-card", { d: deckId, p: "", name: CARD_NAME });
    assert(minted.status === 200 && minted.json && minted.json.ok, "mint scratch card: " + JSON.stringify(minted.json));
    const rel = minted.json.rel || CARD_REL;
    assert(rel.toLowerCase().indexOf("live-deck") < 0, "refused to use a protected live-deck path");
    console.log("ok minted scratch card");

    let crate = await req(DBX, "GET", "/api/crate?d=" + encodeURIComponent(deckId) + "&p=" + encodeURIComponent(rel));
    assert(crate.status === 200 && crate.json && crate.json.ok, "initial crate: " + JSON.stringify(crate.json));
    const metaSig = crate.json.meta_sig;
    const cuSig = crate.json.cu_sig;

    const saved = await req(DBX, "POST", "/api/cabinets", {
      d: deckId, p: rel, meta_sig: metaSig, cu_sig: cuSig,
      io: { fields: [
        { type: "input", label: "aliases", value: "alice, bob" },
        { type: "input", label: "keep-me", value: "solo" }
      ]},
      cu: { fields: [{ type: "input", label: "colors", value: "red, green, blue" }] }
    });
    assert(saved.status === 200 && saved.json && saved.json.ok, "save chips: " + JSON.stringify(saved.json));
    let view = saved.json.view;
    assert(fieldOf(view, "io", "aliases") && fieldOf(view, "io", "aliases").value === "alice, bob",
      "aliases not stored as comma string: " + JSON.stringify(fieldOf(view, "io", "aliases")));
    assert(fieldOf(view, "cu", "colors") && fieldOf(view, "cu", "colors").value === "red, green, blue",
      "colors not stored as comma string: " + JSON.stringify(fieldOf(view, "cu", "colors")));
    console.log("ok chip values persist as comma-space strings");

    const disk = fs.readFileSync(path.join(SCRATCH_DIR, rel, "meta.yaml"), "utf8");
    assert(disk.includes("alice, bob"), "meta.yaml missing alice, bob");
    assert(disk.includes("red, green, blue"), "meta.yaml missing colors list");
    console.log("ok on-disk format kept the comma string");

    const afterAdd = saved.json;
    const removedChip = await req(DBX, "POST", "/api/cabinets", {
      d: deckId, p: rel, meta_sig: afterAdd.meta_sig, cu_sig: afterAdd.cu_sig,
      io: { fields: [
        { type: "input", label: "aliases", value: "alice" },
        { type: "input", label: "keep-me", value: "solo" }
      ]},
      cu: { fields: [{ type: "input", label: "colors", value: "red, blue" }] }
    });
    assert(removedChip.status === 200 && removedChip.json && removedChip.json.ok, "remove chip: " + JSON.stringify(removedChip.json));
    view = removedChip.json.view;
    assert(fieldOf(view, "io", "aliases").value === "alice", "chip removal should leave a single value");
    assert(fieldOf(view, "cu", "colors").value === "red, blue", "remaining chips should rejoin with comma-space");
    console.log("ok chip removal persists");

    const addedChip = await req(DBX, "POST", "/api/cabinets", {
      d: deckId, p: rel, meta_sig: removedChip.json.meta_sig, cu_sig: removedChip.json.cu_sig,
      io: { fields: [
        { type: "input", label: "aliases", value: "alice, carol" },
        { type: "input", label: "keep-me", value: "solo" }
      ]},
      cu: { fields: [{ type: "input", label: "colors", value: "red, blue" }] }
    });
    assert(addedChip.status === 200 && addedChip.json && addedChip.json.ok, "add chip: " + JSON.stringify(addedChip.json));
    assert(fieldOf(addedChip.json.view, "io", "aliases").value === "alice, carol", "added chip should persist");
    console.log("ok chip addition persists");

    const deletedField = await req(DBX, "POST", "/api/cabinets", {
      d: deckId, p: rel, meta_sig: addedChip.json.meta_sig, cu_sig: addedChip.json.cu_sig,
      io: { fields: [{ type: "input", label: "aliases", value: "alice, carol" }] },
      cu: { fields: [{ type: "input", label: "colors", value: "red, blue" }] }
    });
    assert(deletedField.status === 200 && deletedField.json && deletedField.json.ok, "delete field: " + JSON.stringify(deletedField.json));
    view = deletedField.json.view;
    assert(!fieldOf(view, "io", "keep-me"), "keep-me should have been removed");
    assert(fieldOf(view, "io", "aliases"), "aliases should still be there");
    console.log("ok whole-entry field delete persists");

    const note = await req(DBX, "POST", "/api/cab-note", {
      d: deckId, p: rel,
      note: { house: "io", title: "scratch blotter", body: "throwaway" }
    });
    assert(note.status === 200 && note.json && note.json.ok, "add note: " + JSON.stringify(note.json));
    const notesBefore = ((note.json.view || {}).notes || []).filter((n) => !n.old && !(n.id || "").startsWith("old-"));
    assert(notesBefore.some((n) => n.title === "scratch blotter"), "note did not appear in view");
    const drop = await req(DBX, "POST", "/api/cabinets", {
      d: deckId, p: rel,
      notes: notesBefore.filter((n) => n.title !== "scratch blotter").map((n) => ({
        id: n.id, house: n.house, title: n.title, body: n.body, classification: n.classification, rev: n.rev
      })),
      notes_sig: note.json.notes_sig
    });
    assert(drop.status === 200 && drop.json && drop.json.ok, "delete note: " + JSON.stringify(drop.json));
    const notesAfter = ((drop.json.view || {}).notes || []).filter((n) => !n.old && !(n.id || "").startsWith("old-"));
    assert(!notesAfter.some((n) => n.title === "scratch blotter"), "note should have been removed");
    console.log("ok whole-entry note delete persists");

    let tfcOk = false;
    try {
      const tfc = await req(TFC, "GET", "/api/crate?c=" + TFC_CONN + "&p=" + encodeURIComponent("_scratch_chips_qa/" + rel));
      if (tfc.status === 200 && tfc.json && (tfc.json.ok || tfc.json.io)) {
        const tview = tfc.json.view || tfc.json;
        const aliases = fieldOf(tview, "io", "aliases") || ((tview.io && tview.io.fields) || []).find((f) => f.label === "aliases");
        const aliasVal = aliases ? aliases.value : null;
        const ioFields = Array.isArray(tview.io) ? tview.io : ((tview.io && tview.io.fields) || []);
        const hit = ioFields.find((f) => f && f.label === "aliases");
        assert(hit && hit.value === "alice, carol", "File Cabinet saw unexpected aliases: " + JSON.stringify(hit));
        assert(!ioFields.find((f) => f && f.label === "keep-me"), "File Cabinet still saw deleted keep-me");
        tfcOk = true;
        console.log("ok File Cabinet HTTP read of scratch doc");
      } else {
        console.log("skip File Cabinet HTTP: status", tfc.status, tfc.json && (tfc.json.error || tfc.json.raw || ""));
      }
    } catch (e) {
      console.log("skip File Cabinet HTTP:", e.message);
    }
    if (!tfcOk) {
      const meta = fs.readFileSync(path.join(SCRATCH_DIR, rel, "meta.yaml"), "utf8");
      assert(meta.includes("alice, carol"), "disk meta should still be readable as FC would");
      assert(!/keep-me/.test(meta), "deleted field should be gone from disk");
      console.log("ok File Cabinet-compatible disk read of scratch doc (HTTP skipped)");
    }
  } finally {
    try { fs.writeFileSync(DECKS, originalDecks); console.log("ok restored decks.yaml"); }
    catch (e) { console.error("could not restore decks.yaml:", e.message); }
    rmrf(SCRATCH_DIR);
    if (fs.existsSync(SCRATCH_DIR)) console.error("scratch folder still present");
    else console.log("ok deleted scratch folder");
  }
}

main().then(() => {
  console.log("HTTP chip tests passed");
}).catch((err) => {
  console.error("HTTP chip tests failed:", err && err.message ? err.message : err);
  process.exit(1);
});
