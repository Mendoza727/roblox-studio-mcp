// Instala el plugin de Studio y/o los agentes de la cadena para Claude Code.
// Uso: node scripts/instalar.mjs [plugin|agentes|todo]
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const que = process.argv[2] ?? "todo";

function carpetaPlugins() {
  if (process.platform === "win32") return path.join(process.env.LOCALAPPDATA ?? path.join(os.homedir(), "AppData", "Local"), "Roblox", "Plugins");
  if (process.platform === "darwin") return path.join(os.homedir(), "Documents", "Roblox", "Plugins");
  throw new Error("Roblox Studio solo existe en Windows y macOS.");
}

if (que === "plugin" || que === "todo") {
  const destino = carpetaPlugins();
  fs.mkdirSync(destino, { recursive: true });
  fs.copyFileSync(path.join(raiz, "plugin", "RobloxStudioMCP.server.lua"), path.join(destino, "RobloxStudioMCP.server.lua"));
  console.log(`✔ Plugin instalado en ${destino}. Reinicia Roblox Studio si estaba abierto.`);
}

if (que === "agentes" || que === "todo") {
  const destino = path.join(os.homedir(), ".claude", "agents");
  fs.mkdirSync(destino, { recursive: true });
  for (const f of fs.readdirSync(path.join(raiz, "agents"))) {
    fs.copyFileSync(path.join(raiz, "agents", f), path.join(destino, f));
    console.log(`✔ Agente ${f} → ${destino}`);
  }
}
