// Gestión del proyecto: cuestionario inicial del PO, brief de diseño y plan de construcción.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as z from "zod/v4";

const DATA_DIR = process.env.ROBLOX_MCP_DATA ?? path.join(os.homedir(), ".roblox-studio-mcp");
const PROJECTS_DIR = path.join(DATA_DIR, "proyectos");
const ACTIVE_FILE = path.join(DATA_DIR, "activo.txt");

export const GENEROS = [
  "obby",
  "tycoon",
  "simulador",
  "rpg_aventura",
  "shooter",
  "terror",
  "carreras",
  "roleplay",
  "tower_defense",
  "battle_royale",
  "party_minijuegos",
  "puzzle",
  "otro",
] as const;

export const MODOS = ["todo_de_una", "cadena_de_agentes"] as const;

export const BriefSchema = z.object({
  nombre: z.string().min(1).describe("Nombre del juego"),
  finalidad: z
    .string()
    .min(1)
    .describe("Para qué existe el juego: entretener, monetizar, educar, marca/evento, portafolio, etc."),
  genero: z.enum(GENEROS).describe("Género principal"),
  subgenero_o_tematica: z.string().optional().describe("Temática o mezcla: 'obby espacial', 'tycoon de pizzería'..."),
  publico_objetivo: z.string().min(1).describe("Para quién: edades, perfil de jugador, casual/competitivo"),
  modo_construccion: z
    .enum(MODOS)
    .describe("todo_de_una: se construye todo seguido. cadena_de_agentes: fases con agentes especialistas y aprobación del PO entre fases"),
  mecanicas_clave: z.array(z.string()).min(1).describe("Las 3-6 mecánicas que definen la experiencia"),
  bucle_principal: z.string().optional().describe("Qué hace el jugador minuto a minuto (core loop)"),
  estilo_visual: z.string().min(1).describe("Low poly, cartoon, realista, neón, pixel, terror oscuro..."),
  plataformas: z.array(z.enum(["pc", "movil", "consola", "vr"])).min(1),
  jugadores_por_servidor: z.number().int().min(1).max(200).default(12),
  monetizacion: z
    .array(z.enum(["ninguna", "game_passes", "productos_desarrollador", "suscripciones", "anuncios", "ugc"]))
    .default(["ninguna"]),
  progresion_y_guardado: z.string().optional().describe("Qué se guarda entre sesiones: monedas, niveles, inventario..."),
  alcance: z.enum(["prototipo", "mvp", "juego_completo"]).default("mvp"),
  idioma: z.string().default("es"),
  referencias: z.array(z.string()).optional().describe("Juegos de referencia SOLO como inspiración de género, no para copiar"),
  restricciones: z.string().optional().describe("Fechas, presupuesto, cosas a evitar, requisitos de marca"),
});
export type Brief = z.infer<typeof BriefSchema>;

export type EstadoTarea = "pendiente" | "en_progreso" | "hecha" | "bloqueada";
export interface Tarea {
  id: string;
  titulo: string;
  detalle: string;
  estado: EstadoTarea;
  sistemas?: string[];
  notas?: string;
}
export interface Fase {
  id: string;
  nombre: string;
  agente: string;
  objetivo: string;
  requiere_aprobacion_po: boolean;
  aprobada: boolean;
  tareas: Tarea[];
}
export interface Proyecto {
  slug: string;
  creado: string;
  actualizado: string;
  brief: Brief;
  plan?: Fase[];
  bitacora: { fecha: string; texto: string }[];
}

// ---------------------------------------------------------------------------
// Cuestionario inicial
// ---------------------------------------------------------------------------
export const CUESTIONARIO = [
  {
    clave: "finalidad",
    pregunta: "¿Cuál es la finalidad del juego?",
    opciones: ["Entretenimiento / crecer audiencia", "Monetizar", "Educativo", "Marca o evento", "Portafolio / aprendizaje"],
  },
  { clave: "genero", pregunta: "¿Qué género tendrá?", opciones: [...GENEROS] },
  { clave: "subgenero_o_tematica", pregunta: "¿Qué temática o ambientación? (ej: espacial, medieval, ciudad, océano)" },
  {
    clave: "publico_objetivo",
    pregunta: "¿Para qué tipo de gente va dirigido?",
    opciones: ["Niños 6-9", "Preadolescentes 9-12", "Adolescentes 13-17", "Mayores de 17", "Todas las edades"],
  },
  {
    clave: "modo_construccion",
    pregunta: "¿Cómo quieres que se construya?",
    opciones: [
      "todo_de_una: construyo todo seguido y te muestro el resultado",
      "cadena_de_agentes: especialistas por fases (diseño, mundo, gameplay, UI, QA) y apruebas cada fase",
    ],
  },
  { clave: "mecanicas_clave", pregunta: "¿Qué debe poder hacer el jugador? (3-6 mecánicas clave)" },
  { clave: "estilo_visual", pregunta: "¿Qué estilo visual?", opciones: ["Cartoon colorido", "Low poly", "Realista", "Neón / sci-fi", "Oscuro / terror"] },
  { clave: "plataformas", pregunta: "¿En qué plataformas se jugará?", opciones: ["pc", "movil", "consola", "vr"] },
  { clave: "jugadores_por_servidor", pregunta: "¿Cuántos jugadores por servidor?" },
  {
    clave: "monetizacion",
    pregunta: "¿Cómo se monetiza?",
    opciones: ["ninguna", "game_passes", "productos_desarrollador", "suscripciones", "anuncios", "ugc"],
  },
  { clave: "progresion_y_guardado", pregunta: "¿Qué progreso se guarda entre sesiones? (monedas, niveles, inventario...)" },
  { clave: "alcance", pregunta: "¿Qué alcance para esta primera versión?", opciones: ["prototipo", "mvp", "juego_completo"] },
  { clave: "referencias", pregunta: "¿Algún juego de referencia como inspiración? (opcional)" },
  { clave: "restricciones", pregunta: "¿Restricciones, fechas o cosas a evitar? (opcional)" },
];

// ---------------------------------------------------------------------------
// Perfiles de género: sistemas recomendados y elementos del mundo
// ---------------------------------------------------------------------------
const PERFIL_GENERO: Record<string, { sistemas: string[]; mundo: string[]; ui: string[] }> = {
  obby: {
    sistemas: ["datos_jugador", "checkpoints", "zonas_mortales", "plataformas_moviles", "monedas_coleccionables"],
    mundo: ["Lobby de inicio con SpawnLocation", "Etapas con dificultad creciente", "Checkpoint al inicio de cada etapa", "Meta final con recompensa"],
    ui: ["HUD con etapa actual y monedas", "Botón de saltar etapa (si hay monetización)"],
  },
  tycoon: {
    sistemas: ["datos_jugador", "monedas_coleccionables", "tienda", "hud"],
    mundo: ["Parcelas por jugador", "Generadores de dinero", "Botones de compra por mejora", "Zona central social"],
    ui: ["HUD de dinero", "Tienda de mejoras"],
  },
  simulador: {
    sistemas: ["datos_jugador", "monedas_coleccionables", "tienda", "hud"],
    mundo: ["Zona de recolección", "Zona de venta", "Áreas desbloqueables", "Tienda de mejoras"],
    ui: ["HUD de recursos", "Tienda", "Indicador de capacidad"],
  },
  rpg_aventura: {
    sistemas: ["datos_jugador", "zonas_mortales", "monedas_coleccionables", "tienda", "hud"],
    mundo: ["Pueblo inicial", "Rutas con enemigos/obstáculos", "Mazmorra o jefe final", "Puntos de interés"],
    ui: ["HUD de vida y oro", "Tienda", "Misión actual"],
  },
  shooter: {
    sistemas: ["datos_jugador", "sistema_rondas", "hud"],
    mundo: ["Lobby", "Mapa de combate con coberturas", "Spawns balanceados por equipo"],
    ui: ["HUD de ronda y temporizador", "Marcador"],
  },
  terror: {
    sistemas: ["datos_jugador", "sistema_rondas", "zonas_mortales", "hud"],
    mundo: ["Lobby seguro", "Mapa oscuro con iluminación ambiental", "Zonas de escondite", "Salida/objetivo"],
    ui: ["HUD minimalista", "Objetivo actual"],
  },
  carreras: {
    sistemas: ["datos_jugador", "checkpoints", "sistema_rondas", "hud"],
    mundo: ["Pista con checkpoints", "Línea de salida/meta", "Lobby"],
    ui: ["Temporizador", "Posición"],
  },
  roleplay: {
    sistemas: ["datos_jugador", "monedas_coleccionables", "tienda", "hud"],
    mundo: ["Ciudad/mapa social", "Casas o espacios personales", "Trabajos o actividades", "Vehículos/paseos"],
    ui: ["HUD de dinero", "Tienda", "Menú de rol"],
  },
  tower_defense: {
    sistemas: ["datos_jugador", "sistema_rondas", "tienda", "hud"],
    mundo: ["Camino de enemigos", "Zonas de colocación de torres", "Base a defender", "Lobby"],
    ui: ["Oleada y vida de la base", "Tienda de torres"],
  },
  battle_royale: {
    sistemas: ["datos_jugador", "sistema_rondas", "zonas_mortales", "hud"],
    mundo: ["Lobby", "Mapa grande con zonas de botín", "Zona que se cierra"],
    ui: ["Jugadores vivos", "Temporizador de zona"],
  },
  party_minijuegos: {
    sistemas: ["datos_jugador", "sistema_rondas", "monedas_coleccionables", "hud"],
    mundo: ["Lobby central", "Arenas de minijuegos intercambiables"],
    ui: ["Minijuego actual", "Puntuación", "Temporizador"],
  },
  puzzle: {
    sistemas: ["datos_jugador", "checkpoints", "hud"],
    mundo: ["Salas de puzzle progresivas", "Mecanismos (botones, puertas)", "Zona de pistas"],
    ui: ["Nivel actual", "Pistas"],
  },
  otro: {
    sistemas: ["datos_jugador", "hud"],
    mundo: ["Zona de inicio", "Área principal de juego"],
    ui: ["HUD básico"],
  },
};

let n = 0;
const t = (titulo: string, detalle: string, sistemas?: string[]): Tarea => ({
  id: `T${++n}`,
  titulo,
  detalle,
  estado: "pendiente",
  sistemas,
});

export function generarPlan(brief: Brief): Fase[] {
  n = 0;
  const perfil = PERFIL_GENERO[brief.genero] ?? PERFIL_GENERO.otro;
  const sistemas = new Set(perfil.sistemas);
  if (brief.monetizacion.some((m) => m === "game_passes" || m === "productos_desarrollador")) sistemas.add("monetizacion");
  if (brief.genero !== "otro") sistemas.add("hud");
  const conAprobacion = brief.modo_construccion === "cadena_de_agentes";
  const movil = brief.plataformas.includes("movil");

  const fases: Fase[] = [
    {
      id: "F1",
      nombre: "Diseño del juego",
      agente: "roblox-game-designer",
      objetivo: "Convertir el brief en un documento de diseño (GDD) claro y aprobado por el PO.",
      requiere_aprobacion_po: conAprobacion,
      aprobada: false,
      tareas: [
        t("Definir bucle principal", "Describir qué hace el jugador en los primeros 30 s, 5 min y 1 hora."),
        t("Lista de contenido", `Enumerar zonas/niveles para el alcance '${brief.alcance}'.`),
        t("Economía y progresión", `Definir monedas, precios y qué se guarda: ${brief.progresion_y_guardado ?? "decidir con el PO"}.`),
      ],
    },
    {
      id: "F2",
      nombre: "Mundo y ambientación",
      agente: "roblox-level-designer",
      objetivo: `Construir el mapa con estilo '${brief.estilo_visual}' y temática '${brief.subgenero_o_tematica ?? brief.genero}'.`,
      requiere_aprobacion_po: conAprobacion,
      aprobada: false,
      tareas: [
        t("Ambiente e iluminación", "Aplicar un preset de ambiente acorde al estilo visual (aplicar_ambiente)."),
        t("Terreno base", "Generar el terreno o plataforma base (generar_terreno / construir)."),
        ...perfil.mundo.map((m) => t(m, "Construir con piezas organizadas en Models/Folders con nombres claros.")),
        t("Organización del Explorer", "Todo el mapa dentro de Workspace/Mapa, sin piezas sueltas; Anchored donde corresponda."),
      ],
    },
    {
      id: "F3",
      nombre: "Gameplay y sistemas",
      agente: "roblox-gameplay-engineer",
      objetivo: "Instalar y configurar los sistemas de juego (sin que el PO toque código).",
      requiere_aprobacion_po: conAprobacion,
      aprobada: false,
      tareas: [
        ...[...sistemas].filter((s) => s !== "hud").map((s) => t(`Sistema: ${s}`, "Instalar con agregar_sistema y conectar con el mundo (etiquetas/atributos).", [s])),
        t("Mecánicas propias", `Implementar: ${brief.mecanicas_clave.join("; ")}.`),
        t("Multijugador", `Configurar Players.MaxPlayers = ${brief.jugadores_por_servidor} y validar todo en el servidor.`),
      ],
    },
    {
      id: "F4",
      nombre: "Interfaz (UI/UX)",
      agente: "roblox-ui-designer",
      objetivo: `Interfaz clara para '${brief.publico_objetivo}'${movil ? ", usable en móvil (botones grandes, escala relativa)" : ""}.`,
      requiere_aprobacion_po: conAprobacion,
      aprobada: false,
      tareas: [
        t("HUD", perfil.ui.join("; "), ["hud"]),
        t("Pantalla de bienvenida", `Título '${brief.nombre}' y cómo jugar en idioma '${brief.idioma}'.`),
        ...(movil ? [t("Adaptación móvil", "Revisar tamaños con escala (UDim2 Scale) y UIAspectRatioConstraint.")] : []),
      ],
    },
    {
      id: "F5",
      nombre: "QA y pulido",
      agente: "roblox-qa",
      objetivo: "Detectar errores, revisar rendimiento y preparar la publicación.",
      requiere_aprobacion_po: true,
      aprobada: false,
      tareas: [
        t("Revisión de errores", "Leer la salida de Studio (leer_salida) y corregir errores/advertencias."),
        t("Prueba de juego", "Pedir al PO que pulse Play y revise; recoger su feedback."),
        t("Rendimiento", "Contar partes, revisar CanCollide/Anchored y scripts duplicados."),
        t("Checklist de publicación", "Icono, miniaturas, descripción, clasificación de edad y ajustes de acceso a API/DataStores."),
      ],
    },
  ];
  return fases;
}

// ---------------------------------------------------------------------------
// Persistencia
// ---------------------------------------------------------------------------
function slugify(s: string) {
  return (
    s
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "juego"
  );
}

function ensureDirs() {
  fs.mkdirSync(PROJECTS_DIR, { recursive: true });
}

export function guardarProyecto(p: Proyecto) {
  ensureDirs();
  p.actualizado = new Date().toISOString();
  fs.writeFileSync(path.join(PROJECTS_DIR, `${p.slug}.json`), JSON.stringify(p, null, 2), "utf8");
  fs.writeFileSync(ACTIVE_FILE, p.slug, "utf8");
}

export function crearProyecto(brief: Brief): Proyecto {
  const ahora = new Date().toISOString();
  const p: Proyecto = {
    slug: slugify(brief.nombre),
    creado: ahora,
    actualizado: ahora,
    brief,
    bitacora: [{ fecha: ahora, texto: "Brief aprobado por el PO." }],
  };
  guardarProyecto(p);
  return p;
}

export function proyectoActivo(): Proyecto | null {
  try {
    const slug = fs.readFileSync(ACTIVE_FILE, "utf8").trim();
    return cargarProyecto(slug);
  } catch {
    return null;
  }
}

export function cargarProyecto(slug: string): Proyecto | null {
  try {
    return JSON.parse(fs.readFileSync(path.join(PROJECTS_DIR, `${slug}.json`), "utf8")) as Proyecto;
  } catch {
    return null;
  }
}

export function listarProyectos(): { slug: string; nombre: string; genero: string; actualizado: string }[] {
  ensureDirs();
  return fs
    .readdirSync(PROJECTS_DIR)
    .filter((f) => f.endsWith(".json"))
    .map((f) => cargarProyecto(f.replace(/\.json$/, "")))
    .filter((p): p is Proyecto => !!p)
    .map((p) => ({ slug: p.slug, nombre: p.brief.nombre, genero: p.brief.genero, actualizado: p.actualizado }));
}

export function activarProyecto(slug: string): Proyecto | null {
  const p = cargarProyecto(slug);
  if (p) {
    ensureDirs();
    fs.writeFileSync(ACTIVE_FILE, slug, "utf8");
  }
  return p;
}

export function registrar(p: Proyecto, texto: string) {
  p.bitacora.push({ fecha: new Date().toISOString(), texto });
  guardarProyecto(p);
}
