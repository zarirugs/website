import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout } from "node:timers/promises";
import { unstable_readConfig } from "wrangler";

const migrationsDirectory = path.resolve("db/catalogue-releases");
const migrationsTable = "d1_catalogue_releases";
const siteUrl = "https://zarirugs.com";

const config = unstable_readConfig({ config: "wrangler.jsonc" });
const database = config.d1_databases.find(({ binding }) => binding === "ZARI_DB");
if (!database) throw new Error("The ZARI catalogue database is missing from wrangler.jsonc.");

const tempDirectory = await mkdtemp(path.join(tmpdir(), "zari-catalogue-"));
const configFile = path.join(tempDirectory, "wrangler.json");
const wrangler = path.resolve("node_modules/.bin/wrangler");

function query(sql) {
  const output = execFileSync(wrangler, [
    "d1", "execute", database.binding, "--config", configFile, "--remote", "--json", "--command", sql,
  ], { encoding: "utf8" });
  const response = JSON.parse(output);
  if (!Array.isArray(response) || !response[0]?.success) throw new Error("Could not read the catalogue release state.");
  return response[0].results;
}

async function verifyPhoto(url) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const response = await fetch(new URL(url, siteUrl), {
      method: "HEAD", redirect: "error", signal: AbortSignal.timeout(8000),
    }).catch(() => null);
    if (response?.ok && response.headers.get("content-type")?.startsWith("image/webp")) return;
    if (attempt < 4) await setTimeout(3500);
  }
  throw new Error(`Published photograph is unavailable: ${url}`);
}

try {
  await writeFile(configFile, JSON.stringify({
    name: config.name,
    d1_databases: [{ ...database, migrations_dir: migrationsDirectory, migrations_table: migrationsTable }],
  }));
  const migrationFiles = (await readdir(migrationsDirectory)).filter((file) => file.endsWith(".sql"));
  const hasCatalogueMigrations = query(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = '${migrationsTable}'`).length > 0;
  const applied = new Set(hasCatalogueMigrations ? query(`SELECT name FROM ${migrationsTable}`).map(({ name }) => name) : []);
  const pending = migrationFiles.filter((file) => !applied.has(file));
  if (!pending.length) {
    console.log("The published catalogue is current.");
  } else {
    const sql = await Promise.all(pending.map((file) => readFile(path.join(migrationsDirectory, file), "utf8")));
    const photos = [...new Set(sql.flatMap((statement) => statement.match(/\/images\/shop\/rugs\/[a-z0-9-]+\.webp/g) ?? []))];
    for (let index = 0; index < photos.length; index += 8) {
      await Promise.all(photos.slice(index, index + 8).map(verifyPhoto));
    }
    console.log(`Verified ${photos.length} published photographs.`);
    execFileSync(wrangler, ["d1", "migrations", "apply", database.binding, "--config", configFile, "--remote"], { stdio: "inherit" });
  }
} finally {
  await rm(tempDirectory, { recursive: true, force: true });
}
