// Starts the tool on Render. The SQLite file lives on the persistent disk next
// to the uploads. The disk is not mounted during build and pre-deploy, so the
// schema is applied here, right before the server starts.
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import path from "node:path";

const storage = path.resolve(process.env.STORAGE_DIR ?? "./storage");
mkdirSync(storage, { recursive: true });
process.env.DATABASE_URL = `file:${path.join(storage, "referenzen.db")}`;

const push = spawnSync(
  "npx",
  ["--no-install", "prisma", "db", "push", "--skip-generate"],
  { stdio: "inherit", env: process.env },
);
if (push.status !== 0) process.exit(push.status ?? 1);

const server = spawn(
  process.execPath,
  ["node_modules/next/dist/bin/next", "start", "-p", process.env.PORT ?? "3000"],
  { stdio: "inherit", env: process.env },
);
for (const signal of ["SIGTERM", "SIGINT"]) {
  process.on(signal, () => server.kill(signal));
}
server.on("exit", (code) => process.exit(code ?? 0));
