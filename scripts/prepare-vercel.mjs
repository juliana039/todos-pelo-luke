import fs from "node:fs/promises";
import path from "node:path";

const root = process.cwd();
const source = path.join(root, "dist");
const target = path.join(root, "public");

await fs.rm(target, { recursive: true, force: true });
await fs.cp(source, target, { recursive: true });
console.log("Arquivos públicos preparados em public/.");
