// Puente HTTP local entre el servidor MCP y el plugin de Roblox Studio.
// El plugin hace long-polling a GET /poll, ejecuta el comando y responde con POST /result.
import http from "node:http";
import { randomUUID } from "node:crypto";

export const BRIDGE_PORT = Number(process.env.ROBLOX_MCP_PORT ?? 44755);
const POLL_WAIT_MS = 20_000;
const COMMAND_TIMEOUT_MS = 90_000;

interface Command {
  id: string;
  type: string;
  payload: unknown;
}

interface Pending {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

const queue: Command[] = [];
const pending = new Map<string, Pending>();
let waitingPoll: { res: http.ServerResponse; timer: NodeJS.Timeout } | null = null;
let lastSeen = 0;
let studioInfo: Record<string, unknown> = {};

export function studioConnected(): boolean {
  return Date.now() - lastSeen < POLL_WAIT_MS + 10_000;
}

export function getStudioInfo() {
  return { conectado: studioConnected(), ...studioInfo };
}

function flush() {
  if (!waitingPoll || queue.length === 0) return;
  const cmd = queue.shift()!;
  const { res, timer } = waitingPoll;
  clearTimeout(timer);
  waitingPoll = null;
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify(cmd));
}

/** Envía un comando a Studio y espera el resultado. */
export function sendToStudio<T = unknown>(type: string, payload: unknown = {}): Promise<T> {
  if (!studioConnected()) {
    return Promise.reject(
      new Error(
        "Roblox Studio no está conectado. Abre Studio con un lugar (place) abierto y verifica que el plugin 'Roblox MCP' esté activo (botón 'Conectar MCP' en la pestaña Plugins). La primera vez Studio pedirá permiso para acceder a localhost: acéptalo."
      )
    );
  }
  const id = randomUUID();
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`Studio no respondió al comando '${type}' en ${COMMAND_TIMEOUT_MS / 1000}s.`));
    }, COMMAND_TIMEOUT_MS);
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer });
    queue.push({ id, type, payload });
    flush();
  });
}

// ---------------------------------------------------------------------------
// Salida de las sesiones de Play (el plugin la reenvía desde el servidor y el cliente)
// ---------------------------------------------------------------------------
export interface LineaPlay {
  hora: string;
  contexto: string;
  tipo: string;
  mensaje: string;
}

interface SesionPlay {
  inicio: number;
  ultimo: number;
  activa: boolean;
  contextos: Set<string>;
  descartadas: number;
}

const MAX_LINEAS_PLAY = 3000;
let lineasPlay: LineaPlay[] = [];
let sesionPlay: SesionPlay | null = null;

function recibirPlayLog(body: {
  contexto?: string;
  inicio?: boolean;
  fin?: boolean;
  descartadas?: number;
  lineas?: { tipo?: string; mensaje?: string }[];
}) {
  const ahora = Date.now();
  const contexto = body.contexto === "cliente" ? "cliente" : "servidor";
  // Una sesión nueva empieza cuando arranca un contexto y la anterior ya terminó o lleva rato parada
  const caducada = !sesionPlay || !sesionPlay.activa || ahora - sesionPlay.ultimo > 15_000;
  if (body.inicio && (caducada || sesionPlay?.contextos.has(contexto))) {
    lineasPlay = [];
    sesionPlay = { inicio: ahora, ultimo: ahora, activa: true, contextos: new Set(), descartadas: 0 };
  }
  if (!sesionPlay) {
    sesionPlay = { inicio: ahora, ultimo: ahora, activa: true, contextos: new Set(), descartadas: 0 };
  }
  sesionPlay.contextos.add(contexto);
  sesionPlay.ultimo = ahora;
  sesionPlay.descartadas += Number(body.descartadas) || 0;
  if (body.fin) {
    sesionPlay.contextos.delete(contexto);
    if (sesionPlay.contextos.size === 0) sesionPlay.activa = false;
  }
  const hora = new Date(ahora).toLocaleTimeString("es-ES", { hour12: false });
  for (const l of body.lineas ?? []) {
    if (typeof l?.mensaje !== "string") continue;
    lineasPlay.push({ hora, contexto, tipo: String(l.tipo ?? "Output"), mensaje: l.mensaje });
  }
  if (lineasPlay.length > MAX_LINEAS_PLAY) lineasPlay = lineasPlay.slice(-MAX_LINEAS_PLAY);
}

/** Salida de la última sesión de Play (vacía si no se ha pulsado Play desde que arrancó el MCP). */
export function getPlayLogs() {
  if (!sesionPlay) return null;
  return {
    sesion: {
      activa: sesionPlay.activa && Date.now() - sesionPlay.ultimo < 15_000,
      inicio: new Date(sesionPlay.inicio).toLocaleTimeString("es-ES", { hour12: false }),
      contextos: [...sesionPlay.contextos],
      lineas_descartadas: sesionPlay.descartadas,
    },
    lineas: lineasPlay,
  };
}

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (c) => (data += c));
    req.on("end", () => resolve(data));
    req.on("error", reject);
  });
}

export function startBridge(): Promise<void> {
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://localhost");
      if (req.method === "GET" && url.pathname === "/poll") {
        lastSeen = Date.now();
        const place = url.searchParams.get("place");
        if (place) studioInfo = { lugar: place, placeId: url.searchParams.get("placeId") };
        if (waitingPoll) {
          // Solo una conexión de Studio a la vez: la anterior se libera.
          clearTimeout(waitingPoll.timer);
          waitingPoll.res.writeHead(204).end();
        }
        const timer = setTimeout(() => {
          if (waitingPoll?.res === res) waitingPoll = null;
          res.writeHead(204).end();
        }, POLL_WAIT_MS);
        waitingPoll = { res, timer };
        req.on("close", () => {
          if (waitingPoll?.res === res) {
            clearTimeout(timer);
            waitingPoll = null;
          }
        });
        flush();
        return;
      }
      if (req.method === "POST" && url.pathname === "/result") {
        lastSeen = Date.now();
        const body = JSON.parse(await readBody(req)) as {
          id: string;
          ok: boolean;
          result?: unknown;
          error?: string;
        };
        const p = pending.get(body.id);
        if (p) {
          clearTimeout(p.timer);
          pending.delete(body.id);
          if (body.ok) p.resolve(body.result);
          else p.reject(new Error(body.error ?? "Error desconocido en Studio"));
        }
        res.writeHead(200).end("ok");
        return;
      }
      if (req.method === "POST" && url.pathname === "/play_log") {
        recibirPlayLog(JSON.parse(await readBody(req)));
        res.writeHead(200).end("ok");
        return;
      }
      if (req.method === "GET" && url.pathname === "/health") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true, studio: studioConnected() }));
        return;
      }
      res.writeHead(404).end();
    } catch (err) {
      res.writeHead(500).end(String(err));
    }
  });

  return new Promise((resolve) => {
    server.on("error", (err: NodeJS.ErrnoException) => {
      // Si el puerto está ocupado (otra sesión), el MCP sigue funcionando para planificación.
      console.error(`[roblox-mcp] No se pudo abrir el puente en el puerto ${BRIDGE_PORT}: ${err.message}`);
      resolve();
    });
    server.listen(BRIDGE_PORT, "127.0.0.1", () => {
      console.error(`[roblox-mcp] Puente con Studio escuchando en http://127.0.0.1:${BRIDGE_PORT}`);
      resolve();
    });
  });
}
