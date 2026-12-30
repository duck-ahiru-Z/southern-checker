import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
const raw = JSON.stringify(JSON.parse(readFileSync("data.json", "utf8")));
const version = createHash("sha256").update(raw).digest("hex");
writeFileSync("dist/status.json", JSON.stringify({ version }));
writeFileSync("dist/" + version + ".json", raw);
