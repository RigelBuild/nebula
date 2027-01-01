// `node dist/seat-record-offline-cli.js <build|recheck> ...` (RIG-22804). Prints seat and field
// names only.
import { parseArgs } from "node:util";
import { buildOfflineSeatRecords, recheckOfflineSeatRecords } from "./seat-record-offline.js";

const USAGE = "usage: seat-record-offline <build|recheck> --root <dir> --space <name> --ps <file> --export-failure <file> [--home-catalog <dir>] (--out <dir> | --live) [--preview]";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    root: { type: "string" },
    space: { type: "string" },
    ps: { type: "string" },
    "export-failure": { type: "string" },
    "home-catalog": { type: "string" },
    out: { type: "string" },
    live: { type: "boolean" },
    preview: { type: "boolean" },
  },
});
const [mode] = positionals;
const { root, space, ps, out, live, preview } = values;
const exportFailureFile = values["export-failure"];
const homeCatalog = values["home-catalog"];
const uid = process.getuid?.();
if ((mode !== "build" && mode !== "recheck") || positionals.length !== 1 || !root || !space || !ps || !exportFailureFile
  || Boolean(out) === Boolean(live) || uid === undefined) {
  console.error(USAGE);
  process.exit(2);
}
try {
  const run = mode === "build" ? buildOfflineSeatRecords : recheckOfflineSeatRecords;
  const result = run({
    root, space, psFile: ps, exportFailureFile, out: out ?? root, live, preview, homeCatalog,
    holderDir: `/run/user/${uid}/cotal-seats`,
  });
  for (const [seat, fields] of Object.entries(result.findings)) console.log(`refused ${seat}: ${fields.join(", ")}`);
  for (const seat of result.seats) console.log(`${mode === "recheck" ? "matched" : preview ? "would write" : "wrote"} ${seat}`);
  if (!result.ok) {
    console.log(mode === "build" ? "no records written" : "recheck failed");
    process.exit(1);
  }
} catch (error) {
  console.error(error instanceof Error && error.message === "writing into the live workspace root needs the live flag"
    ? error.message
    : "seat-record-offline: failed to read or write source files");
  process.exit(1);
}
