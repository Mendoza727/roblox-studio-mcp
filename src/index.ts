#!/usr/bin/env node
// Roblox Studio MCP: crea juegos profesionales en Roblox Studio bajo el mando del Product Owner.
import { McpServer } from "@modelcontextprotocol/server";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import * as z from "zod/v4";
import { startBridge, sendToStudio, getStudioInfo, getPlayLogs, BRIDGE_PORT } from "./bridge.js";
import {
  BriefSchema,
  CUESTIONARIO,
  activarProyecto,
  crearProyecto,
  generarPlan,
  guardarProyecto,
  listarProyectos,
  proyectoActivo,
  registrar,
  type Proyecto,
  type EstadoTarea,
} from "./project.js";
import { SISTEMAS, resolverDependencias, type InstanciaSpec } from "./templates/systems.js";
import { AMBIENTES, codigoAmbiente } from "./templates/ambientes.js";

const INSTRUCCIONES = `Eres el estudio de desarrollo de Roblox del Product Owner (PO). El PO NO escribe código ni maneja assets: tú construyes todo en Roblox Studio con estas herramientas.

Reglas:
1. Al empezar (o si no hay proyecto activo) llama a 'iniciar_proyecto' y haz al PO las preguntas del cuestionario: finalidad, género, público objetivo, modo de construcción (todo de una o cadena de agentes), mecánicas, estilo, plataformas, monetización, etc. No inventes respuestas: pregunta. Propón opciones concretas para que el PO solo elija. Luego guarda con 'guardar_brief' y genera el plan con 'generar_plan'.
2. Habla con el PO en lenguaje no técnico y en su idioma. Explica qué construiste y cómo probarlo (botón Play), no el código.
3. Modo 'cadena_de_agentes': trabaja fase por fase, cada una con su agente especialista (roblox-game-designer, roblox-level-designer, roblox-gameplay-engineer, roblox-ui-designer, roblox-qa) si tu cliente permite subagentes; al terminar una fase muestra el resultado y pide aprobación con 'aprobar_fase' antes de seguir. Modo 'todo_de_una': construye todas las fases seguidas y presenta el resultado final.
4. Prefiere 'agregar_sistema' (sistemas probados) antes de escribir scripts nuevos. Los valores ajustables viven como atributos en ReplicatedStorage.MCP_Config para que el PO los cambie desde Properties.
5. Organiza todo: mapa en Workspace.Mapa, scripts de servidor en ServerScriptService, nada suelto. Toda lógica importante se valida en el servidor.
6. Tras cada bloque de trabajo usa 'leer_salida' para detectar errores y marca las tareas con 'actualizar_tarea'.
7. No recrees juegos existentes ni uses su nombre, personajes o arte: las referencias son solo inspiración de género.`;

const server = new McpServer({ name: "roblox-studio", version: "0.2.0" }, { instructions: INSTRUCCIONES });

// ---------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------
type Resultado = { content: { type: "text"; text: string }[]; isError?: boolean };

const texto = (t: string): Resultado => ({ content: [{ type: "text", text: t }] });
const json = (titulo: string, data: unknown): Resultado => texto(`${titulo}\n${JSON.stringify(data, null, 2)}`);
const fallo = (t: string): Resultado => ({ content: [{ type: "text", text: t }], isError: true });

async function studio(tipo: string, payload: unknown, titulo: string): Promise<Resultado> {
  try {
    const res = await sendToStudio(tipo, payload);
    return json(titulo, res);
  } catch (e) {
    return fallo((e as Error).message);
  }
}

/** Las herramientas que modifican el juego exigen un brief aprobado: así siempre se pregunta primero al PO. */
function exigirProyecto(): Proyecto | Resultado {
  const p = proyectoActivo();
  if (!p) {
    return fallo(
      "Aún no hay proyecto. Antes de construir, llama a 'iniciar_proyecto' y haz al PO las preguntas (finalidad, género, público, modo de construcción...). Después guarda las respuestas con 'guardar_brief'."
    );
  }
  return p;
}
const esResultado = (x: unknown): x is Resultado => typeof x === "object" && x !== null && "content" in x;

function resumenPlan(p: Proyecto): string {
  if (!p.plan) return "Sin plan todavía (usa 'generar_plan').";
  const icono: Record<EstadoTarea, string> = { pendiente: "⬜", en_progreso: "🟨", hecha: "✅", bloqueada: "⛔" };
  return p.plan
    .map((f) => {
      const hechas = f.tareas.filter((t) => t.estado === "hecha").length;
      const aprob = f.requiere_aprobacion_po ? (f.aprobada ? " · aprobada por PO ✔" : " · requiere aprobación del PO") : "";
      return `### ${f.id} ${f.nombre} (${hechas}/${f.tareas.length})${aprob}\nAgente: ${f.agente}\nObjetivo: ${f.objetivo}\n${f.tareas
        .map((t) => `${icono[t.estado]} ${t.id} ${t.titulo}: ${t.detalle}${t.sistemas ? ` [sistemas: ${t.sistemas.join(", ")}]` : ""}${t.notas ? ` — ${t.notas}` : ""}`)
        .join("\n")}`;
    })
    .join("\n\n");
}

// Esquemas compartidos
const Valor = z.unknown().describe(
  "Valor JSON. Vector3: [x,y,z]. Color3: '#RRGGBB' o [r,g,b] 0-255. Enum: 'Neon' o 'Enum.Material.Neon'. UDim2: [xEscala,xOffset,yEscala,yOffset]. CFrame: {position:[x,y,z], rotation:[gx,gy,gz]}. Tipo explícito: {$type:'Vector3'|'Color3'|'CFrame'|'UDim2'|'Instance'|'NumberSequence'|'ColorSequence'|..., value:...}"
);
const Propiedades = z.record(z.string(), Valor);
const InstanciaSchema = z.object({
  className: z.string().describe("Clase de Roblox: Part, Model, Folder, SpawnLocation, PointLight, ScreenGui, Script..."),
  name: z.string(),
  parent: z.string().optional().describe("Ruta del padre (solo nivel superior), ej. 'Workspace.Mapa'. Las carpetas que falten se crean."),
  properties: Propiedades.optional(),
  attributes: z.record(z.string(), Valor).optional().describe("Atributos personalizados (configuración editable por el PO)"),
  tags: z.array(z.string()).optional().describe("Etiquetas de CollectionService que activan sistemas: Moneda, Checkpoint, Mortal, PlataformaMovil, PlataformaFragil, Giratorio, SpawnRonda"),
  source: z.string().optional().describe("Código Luau si es Script/LocalScript/ModuleScript"),
  children: z.array(z.record(z.string(), z.unknown())).optional().describe("Hijos con esta misma estructura (sin 'parent')"),
  reemplazar: z.boolean().optional().describe("true: si ya existe un hijo con ese nombre se reemplaza"),
});

// ---------------------------------------------------------------------------
// Proyecto y PO
// ---------------------------------------------------------------------------
server.registerTool(
  "iniciar_proyecto",
  {
    title: "Iniciar proyecto (preguntas al PO)",
    description:
      "PRIMER PASO OBLIGATORIO. Devuelve el cuestionario que hay que hacerle al Product Owner antes de construir: finalidad, género, público objetivo, modo de construcción (todo de una o cadena de agentes) y más.",
    inputSchema: z.object({}),
  },
  async () => {
    const activo = proyectoActivo();
    const otros = listarProyectos();
    return texto(
      [
        activo ? `Proyecto activo: "${activo.brief.nombre}" (${activo.brief.genero}). Si el PO quiere continuarlo usa 'ver_proyecto'; si quiere uno nuevo, sigue con el cuestionario.` : "No hay proyecto activo.",
        otros.length ? `Proyectos guardados: ${otros.map((p) => `${p.nombre} [${p.slug}]`).join(", ")}` : "",
        "",
        "Haz estas preguntas al PO (agrupa 3-4 por turno, ofrece las opciones; si tu cliente tiene una herramienta de preguntas con opciones, úsala):",
        ...CUESTIONARIO.map((q, i) => `${i + 1}. ${q.pregunta}${q.opciones ? `  Opciones: ${q.opciones.join(" | ")}` : ""}  → campo '${q.clave}'`),
        "",
        "También pide el nombre del juego (o propón 3 nombres originales). Cuando tengas las respuestas, resume el brief al PO, confirma y llama a 'guardar_brief'.",
      ]
        .filter(Boolean)
        .join("\n")
    );
  }
);

server.registerTool(
  "guardar_brief",
  {
    title: "Guardar brief del PO",
    description: "Guarda las respuestas del PO como brief de diseño y crea el proyecto (queda como activo). Solo con respuestas confirmadas por el PO.",
    inputSchema: BriefSchema,
  },
  async (brief) => {
    const p = crearProyecto(brief);
    return texto(
      `Proyecto "${brief.nombre}" creado [${p.slug}]. Modo: ${brief.modo_construccion}.\nSiguiente paso: 'generar_plan' y mostrar el plan al PO.`
    );
  }
);

server.registerTool(
  "actualizar_brief",
  {
    title: "Actualizar brief",
    description: "Cambia campos del brief cuando el PO cambia de opinión.",
    inputSchema: z.object({ cambios: BriefSchema.partial() }),
  },
  async ({ cambios }) => {
    const p = exigirProyecto();
    if (esResultado(p)) return p;
    p.brief = BriefSchema.parse({ ...p.brief, ...cambios });
    registrar(p, `Brief actualizado: ${Object.keys(cambios).join(", ")}`);
    return texto(`Brief actualizado. Si cambió el género, alcance o modo, considera 'generar_plan' de nuevo.`);
  }
);

server.registerTool(
  "generar_plan",
  {
    title: "Generar plan de construcción",
    description: "Genera el plan por fases (diseño, mundo, gameplay, UI, QA) según el brief, con agente responsable y sistemas recomendados.",
    inputSchema: z.object({ tareas_extra: z.array(z.object({ fase_id: z.string(), titulo: z.string(), detalle: z.string() })).optional() }),
  },
  async ({ tareas_extra }) => {
    const p = exigirProyecto();
    if (esResultado(p)) return p;
    p.plan = generarPlan(p.brief);
    let n = p.plan.reduce((a, f) => a + f.tareas.length, 0);
    for (const t of tareas_extra ?? []) {
      const f = p.plan.find((f) => f.id === t.fase_id);
      f?.tareas.push({ id: `T${++n}`, titulo: t.titulo, detalle: t.detalle, estado: "pendiente" });
    }
    registrar(p, "Plan generado.");
    const modo =
      p.brief.modo_construccion === "cadena_de_agentes"
        ? "Modo cadena de agentes: ejecuta fase por fase con el agente indicado y pide aprobación del PO al final de cada una."
        : "Modo todo de una: construye todas las fases seguidas y presenta el resultado al final (la fase de QA sí requiere el visto bueno del PO).";
    return texto(`Plan de "${p.brief.nombre}"\n${modo}\n\n${resumenPlan(p)}\n\nMuestra este plan al PO en lenguaje sencillo y confirma antes de empezar.`);
  }
);

server.registerTool(
  "ver_proyecto",
  { title: "Ver proyecto", description: "Muestra el brief, el plan con su progreso y la bitácora del proyecto activo.", inputSchema: z.object({}) },
  async () => {
    const p = exigirProyecto();
    if (esResultado(p)) return p;
    return texto(
      `# ${p.brief.nombre}\n\n## Brief\n${JSON.stringify(p.brief, null, 2)}\n\n## Plan\n${resumenPlan(p)}\n\n## Bitácora (últimas 10)\n${p.bitacora
        .slice(-10)
        .map((b) => `- ${b.fecha.slice(0, 16).replace("T", " ")} ${b.texto}`)
        .join("\n")}`
    );
  }
);

server.registerTool(
  "listar_proyectos",
  { title: "Listar proyectos", description: "Lista los proyectos guardados.", inputSchema: z.object({}) },
  async () => json("Proyectos:", listarProyectos())
);

server.registerTool(
  "cambiar_proyecto",
  { title: "Cambiar de proyecto", description: "Activa otro proyecto guardado.", inputSchema: z.object({ slug: z.string() }) },
  async ({ slug }) => {
    const p = activarProyecto(slug);
    return p ? texto(`Proyecto activo: ${p.brief.nombre}`) : fallo(`No existe el proyecto '${slug}'.`);
  }
);

server.registerTool(
  "actualizar_tarea",
  {
    title: "Actualizar tarea",
    description: "Cambia el estado de una tarea del plan. En modo cadena de agentes no se puede empezar una fase si la anterior no está aprobada por el PO.",
    inputSchema: z.object({
      tarea_id: z.string(),
      estado: z.enum(["pendiente", "en_progreso", "hecha", "bloqueada"]),
      notas: z.string().optional().describe("Qué se hizo, en lenguaje para el PO"),
    }),
  },
  async ({ tarea_id, estado, notas }) => {
    const p = exigirProyecto();
    if (esResultado(p)) return p;
    if (!p.plan) return fallo("No hay plan. Usa 'generar_plan'.");
    const idx = p.plan.findIndex((f) => f.tareas.some((t) => t.id === tarea_id));
    if (idx < 0) return fallo(`No existe la tarea ${tarea_id}.`);
    const fase = p.plan[idx];
    if (p.brief.modo_construccion === "cadena_de_agentes" && estado !== "pendiente") {
      const previa = p.plan.slice(0, idx).find((f) => f.requiere_aprobacion_po && !f.aprobada);
      if (previa) return fallo(`La fase ${previa.id} "${previa.nombre}" aún no está aprobada por el PO. Muestra el resultado y pide aprobación con 'aprobar_fase'.`);
    }
    const tarea = fase.tareas.find((t) => t.id === tarea_id)!;
    tarea.estado = estado;
    if (notas) tarea.notas = notas;
    registrar(p, `${tarea.id} → ${estado}${notas ? `: ${notas}` : ""}`);
    const pendientes = fase.tareas.filter((t) => t.estado !== "hecha").length;
    return texto(
      pendientes === 0
        ? `Fase ${fase.id} "${fase.nombre}" completa.${fase.requiere_aprobacion_po ? " Presenta el resultado al PO (qué ver y cómo probarlo) y registra su decisión con 'aprobar_fase'." : ""}`
        : `Tarea ${tarea_id} → ${estado}. Quedan ${pendientes} tareas en la fase ${fase.id}.`
    );
  }
);

server.registerTool(
  "aprobar_fase",
  {
    title: "Decisión del PO sobre una fase",
    description: "Registra la aprobación o los cambios pedidos por el PO para una fase. Úsalo solo con la decisión explícita del PO.",
    inputSchema: z.object({
      fase_id: z.string(),
      aprobada: z.boolean(),
      comentarios_po: z.string().optional().describe("Cambios o comentarios del PO"),
    }),
  },
  async ({ fase_id, aprobada, comentarios_po }) => {
    const p = exigirProyecto();
    if (esResultado(p)) return p;
    const fase = p.plan?.find((f) => f.id === fase_id);
    if (!fase) return fallo(`No existe la fase ${fase_id}.`);
    fase.aprobada = aprobada;
    if (!aprobada && comentarios_po) {
      const n = p.plan!.reduce((a, f) => a + f.tareas.length, 0);
      fase.tareas.push({ id: `T${n + 1}`, titulo: "Cambios pedidos por el PO", detalle: comentarios_po, estado: "pendiente" });
    }
    registrar(p, `PO ${aprobada ? "aprobó" : "pidió cambios en"} ${fase.id}${comentarios_po ? `: ${comentarios_po}` : ""}`);
    guardarProyecto(p);
    return texto(aprobada ? `Fase ${fase_id} aprobada. Continúa con la siguiente fase.` : `Se añadieron los cambios del PO como tarea en ${fase_id}.`);
  }
);

// ---------------------------------------------------------------------------
// Studio: lectura
// ---------------------------------------------------------------------------
server.registerTool(
  "estado_studio",
  { title: "Estado de Studio", description: "Comprueba si Roblox Studio está conectado y qué lugar está abierto.", inputSchema: z.object({}) },
  async () => {
    const info = getStudioInfo();
    if (!info.conectado)
      return texto(
        `Studio NO está conectado (puente en el puerto ${BRIDGE_PORT}). Pide al PO: 1) abrir Roblox Studio con un lugar abierto, 2) en la pestaña Plugins activar 'Conectar MCP', 3) aceptar el permiso de conexión a localhost si aparece. Si el plugin no aparece, ejecutar 'npm run instalar-plugin' en la carpeta del MCP y reiniciar Studio.`
      );
    return studio("ping", {}, "Studio conectado:");
  }
);

server.registerTool(
  "explorar",
  {
    title: "Explorar jerarquía",
    description: "Muestra el árbol de instancias (como el Explorer) a partir de una ruta.",
    inputSchema: z.object({
      ruta: z.string().default("Workspace").describe("Ej: 'Workspace', 'ServerScriptService', 'Workspace.Mapa'"),
      profundidad: z.number().int().min(0).max(6).default(2),
      max_hijos: z.number().int().min(1).max(500).default(60),
    }),
  },
  async (a) => studio("arbol", a, `Árbol de ${a.ruta}:`)
);

server.registerTool(
  "buscar",
  {
    title: "Buscar instancias",
    description: "Busca instancias por nombre (contiene), clase o etiqueta.",
    inputSchema: z.object({
      ruta: z.string().default("game"),
      nombre: z.string().optional(),
      clase: z.string().optional(),
      etiqueta: z.string().optional(),
      limite: z.number().int().max(500).default(100),
    }),
  },
  async (a) => studio("buscar", a, "Resultados:")
);

server.registerTool(
  "ver_propiedades",
  {
    title: "Ver propiedades",
    description: "Lee propiedades, atributos y etiquetas de una instancia.",
    inputSchema: z.object({ ruta: z.string(), propiedades: z.array(z.string()).optional().describe("Vacío = propiedades comunes") }),
  },
  async (a) => studio("propiedades", a, `Propiedades de ${a.ruta}:`)
);

server.registerTool(
  "leer_script",
  { title: "Leer script", description: "Lee el código de un script.", inputSchema: z.object({ ruta: z.string() }) },
  async (a) => studio("leer_script", a, `Código de ${a.ruta}:`)
);

server.registerTool(
  "leer_salida",
  {
    title: "Leer salida de Studio",
    description:
      "Lee la ventana Output de Studio para detectar errores y advertencias. Incluye la salida del modo edición y la de la última sesión de Play (servidor y cliente), que el plugin reenvía mientras el PO juega. origen: 'todo' (por defecto), 'edicion' o 'play'.",
    inputSchema: z.object({
      lineas: z.number().int().max(500).default(60),
      solo_errores: z.boolean().default(false),
      origen: z.enum(["todo", "edicion", "play"]).default("todo"),
    }),
  },
  async (a) => {
    const salida: Record<string, unknown> = {};
    if (a.origen !== "play") {
      try {
        salida.edicion = await sendToStudio("salida", { lineas: a.lineas, solo_errores: a.solo_errores });
      } catch (e) {
        salida.edicion = (e as Error).message;
      }
    }
    if (a.origen !== "edicion") {
      const play = getPlayLogs();
      if (!play) {
        salida.play = "Aún no hay salida de Play: el PO no ha pulsado Play desde que arrancó el MCP (o el plugin de Studio es anterior a la v0.2.0).";
      } else {
        const filtradas = play.lineas
          .filter((l) => !a.solo_errores || l.tipo === "Error" || l.tipo === "Warning")
          .slice(-a.lineas)
          .map((l) => `${l.hora} [${l.contexto}] [${l.tipo}] ${l.mensaje}`);
        salida.play = { ...play.sesion, lineas: filtradas };
      }
    }
    return json("Salida de Studio:", salida);
  }
);

server.registerTool(
  "seleccion",
  {
    title: "Selección en Studio",
    description: "Sin rutas: devuelve lo que el PO tiene seleccionado (útil para 'cambia esto'). Con rutas: selecciona esas instancias para mostrárselas al PO.",
    inputSchema: z.object({ rutas: z.array(z.string()).optional() }),
  },
  async ({ rutas }) => (rutas ? studio("seleccionar", { rutas }, "Seleccionadas:") : studio("seleccion", {}, "Selección actual del PO:"))
);

// ---------------------------------------------------------------------------
// Studio: construcción (requieren brief)
// ---------------------------------------------------------------------------
server.registerTool(
  "construir",
  {
    title: "Construir instancias",
    description:
      "Crea instancias (partes, modelos, luces, UI, scripts...) con propiedades, atributos, etiquetas e hijos anidados, en una sola operación que se puede deshacer con Ctrl+Z. Ideal para construir zonas completas del mapa.",
    inputSchema: z.object({ instancias: z.array(InstanciaSchema).min(1).max(500) }),
  },
  async ({ instancias }) => {
    const p = exigirProyecto();
    if (esResultado(p)) return p;
    return studio("crear", { instancias }, "Construido:");
  }
);

server.registerTool(
  "modificar",
  {
    title: "Modificar instancias",
    description: "Cambia propiedades, atributos, etiquetas o código de instancias existentes. Para mover algo de carpeta usa la propiedad Parent con una ruta.",
    inputSchema: z.object({
      cambios: z
        .array(
          z.object({
            ruta: z.string(),
            propiedades: Propiedades.optional(),
            atributos: z.record(z.string(), Valor).optional().describe("Usa '__borrar__' para eliminar un atributo"),
            agregar_etiquetas: z.array(z.string()).optional(),
            quitar_etiquetas: z.array(z.string()).optional(),
            codigo: z.string().optional().describe("Nuevo código si es un script"),
          })
        )
        .min(1),
    }),
  },
  async ({ cambios }) => {
    const p = exigirProyecto();
    if (esResultado(p)) return p;
    return studio("modificar", { cambios }, "Modificado:");
  }
);

server.registerTool(
  "eliminar",
  {
    title: "Eliminar instancias",
    description: "Elimina instancias (se puede deshacer con Ctrl+Z en Studio).",
    inputSchema: z.object({ rutas: z.array(z.string()).min(1) }),
  },
  async ({ rutas }) => {
    const p = exigirProyecto();
    if (esResultado(p)) return p;
    return studio("eliminar", { rutas }, "Eliminado:");
  }
);

server.registerTool(
  "clonar",
  {
    title: "Clonar / repetir",
    description: "Duplica una instancia N veces, opcionalmente desplazando cada copia (útil para filas de plataformas, monedas, árboles).",
    inputSchema: z.object({
      ruta: z.string(),
      cantidad: z.number().int().min(1).max(200).default(1),
      desplazamiento: z.array(z.number()).length(3).optional().describe("[x,y,z] studs entre copias"),
      destino: z.string().optional(),
      nombre: z.string().optional(),
    }),
  },
  async (a) => {
    const p = exigirProyecto();
    if (esResultado(p)) return p;
    return studio("clonar", a, "Copias creadas:");
  }
);

server.registerTool(
  "crear_script",
  {
    title: "Crear script",
    description:
      "Crea un Script (servidor), LocalScript (cliente) o ModuleScript con código Luau que escribes tú. El PO nunca edita código. Usa Luau moderno (task.wait, :Connect, tipos), valida en servidor y no confíes en el cliente.",
    inputSchema: z.object({
      tipo: z.enum(["Script", "LocalScript", "ModuleScript"]),
      padre: z.string().describe("Ej: ServerScriptService.Juego, StarterPlayer.StarterPlayerScripts, ReplicatedStorage.Modulos"),
      nombre: z.string(),
      codigo: z.string(),
      reemplazar: z.boolean().default(true),
    }),
  },
  async ({ tipo, padre, nombre, codigo, reemplazar }) => {
    const p = exigirProyecto();
    if (esResultado(p)) return p;
    const spec: InstanciaSpec = { className: tipo, name: nombre, parent: padre, source: codigo, reemplazar };
    return studio("crear", { instancias: [spec] }, "Script creado:");
  }
);

server.registerTool(
  "ejecutar_luau",
  {
    title: "Ejecutar Luau en Studio",
    description:
      "Ejecuta código Luau en el contexto de edición de Studio (como la barra de comandos) para construcciones procedurales o consultas complejas. Devuelve lo impreso y lo retornado. Se puede deshacer con Ctrl+Z.",
    inputSchema: z.object({ codigo: z.string(), descripcion: z.string().describe("Qué hace, en una frase") }),
  },
  async ({ codigo }) => {
    const p = exigirProyecto();
    if (esResultado(p)) return p;
    return studio("ejecutar_luau", { codigo }, "Resultado:");
  }
);

server.registerTool(
  "terreno",
  {
    title: "Terreno",
    description:
      "Crea terreno. op: 'generar' (paisaje procedural de colinas o isla), 'bloque', 'esfera', 'cilindro', 'agua', 'limpiar'. Materiales: Grass, Sand, Rock, Snow, Ground, Mud, LeafyGrass, Basalt, Ice, Slate, Water...",
    inputSchema: z.object({
      op: z.enum(["generar", "bloque", "esfera", "cilindro", "agua", "limpiar"]),
      forma: z.enum(["colinas", "isla"]).optional().describe("Solo para 'generar'"),
      tamano: z.union([z.number(), z.array(z.number()).length(3)]).optional().describe("generar: ancho en studs (ej. 512). bloque/agua: [x,y,z]"),
      altura_max: z.number().optional(),
      escala: z.number().optional().describe("Tamaño de las colinas (60 = abruptas, 200 = suaves)"),
      semilla: z.number().int().optional(),
      nivel_agua: z.number().optional(),
      centro: z.array(z.number()).length(3).optional(),
      posicion: z.array(z.number()).length(3).optional(),
      radio: z.number().optional(),
      altura: z.number().optional(),
      material: z.string().optional(),
      material_superficie: z.string().optional(),
      material_base: z.string().optional(),
      material_orilla: z.string().optional(),
    }),
  },
  async (a) => {
    const p = exigirProyecto();
    if (esResultado(p)) return p;
    return studio("terreno", a, "Terreno:");
  }
);

server.registerTool(
  "aplicar_ambiente",
  {
    title: "Aplicar ambiente / iluminación",
    description: `Aplica un preset profesional de iluminación, atmósfera y postprocesado. Presets: ${Object.entries(AMBIENTES)
      .map(([k, v]) => `${k} (${v.descripcion})`)
      .join("; ")}`,
    inputSchema: z.object({
      preset: z.enum(Object.keys(AMBIENTES) as [string, ...string[]]),
      hora: z.number().min(0).max(24).optional().describe("Hora del día (ClockTime) para sobrescribir la del preset"),
    }),
  },
  async ({ preset, hora }) => {
    const p = exigirProyecto();
    if (esResultado(p)) return p;
    return studio("ejecutar_luau", { codigo: codigoAmbiente(preset, hora) }, "Ambiente:");
  }
);

server.registerTool(
  "insertar_asset",
  {
    title: "Insertar asset de la Toolbox",
    description: "Inserta un modelo por su ID de asset (Creator Store). Úsalo solo con assets que el PO apruebe o que sean de su propiedad; revisa que no contengan scripts sospechosos.",
    inputSchema: z.object({
      asset_id: z.number().int(),
      padre: z.string().default("Workspace"),
      posicion: z.array(z.number()).length(3).optional(),
      nombre: z.string().optional(),
    }),
  },
  async (a) => {
    const p = exigirProyecto();
    if (esResultado(p)) return p;
    return studio("insertar_asset", a, "Insertado:");
  }
);

// ---------------------------------------------------------------------------
// Sistemas de juego prefabricados
// ---------------------------------------------------------------------------
server.registerTool(
  "listar_sistemas",
  { title: "Listar sistemas", description: "Lista los sistemas de juego listos para instalar y cómo se usan.", inputSchema: z.object({}) },
  async () =>
    texto(
      Object.values(SISTEMAS)
        .map((s) => `• ${s.id} — ${s.nombre}: ${s.descripcion}\n  Depende de: ${s.depende.join(", ") || "nada"}\n  Uso: ${s.comoUsar}`)
        .join("\n\n")
    )
);

server.registerTool(
  "agregar_sistema",
  {
    title: "Agregar sistema de juego",
    description:
      "Instala sistemas probados (con sus dependencias): datos_jugador, monedas_coleccionables, checkpoints, zonas_mortales, obstaculos_dinamicos, sistema_rondas, tienda, hud, monetizacion. Se configuran con atributos en ReplicatedStorage.MCP_Config.",
    inputSchema: z.object({
      sistemas: z.array(z.enum(Object.keys(SISTEMAS) as [string, ...string[]])).min(1),
      estadisticas: z
        .record(z.string(), z.union([z.number(), z.string(), z.boolean()]))
        .optional()
        .describe("Para datos_jugador: estadísticas visibles y su valor inicial, ej. {Monedas:0, Nivel:1}"),
      articulos_tienda: z
        .array(z.object({ nombre: z.string(), precio: z.number(), tipo: z.enum(["Herramienta", "Velocidad", "Salto"]), valor: z.number().optional(), descripcion: z.string().optional() }))
        .optional(),
      pases: z.array(z.object({ nombre: z.string(), id: z.number().int(), beneficio: z.enum(["DobleMonedas", "Velocidad", "Salto"]), valor: z.number().optional() })).optional(),
      productos: z.array(z.object({ nombre: z.string(), id: z.number().int(), estadistica: z.string().optional(), cantidad: z.number() })).optional(),
    }),
  },
  async ({ sistemas, estadisticas, articulos_tienda, pases, productos }) => {
    const p = exigirProyecto();
    if (esResultado(p)) return p;
    let orden: string[];
    try {
      orden = resolverDependencias(sistemas);
    } catch (e) {
      return fallo((e as Error).message);
    }
    const stats: Record<string, unknown> = { Monedas: 0, ...(estadisticas ?? {}) };
    if (orden.includes("checkpoints")) stats.Etapa = stats.Etapa ?? 1;
    const opciones = { estadisticas: stats, articulos: articulos_tienda, pases, productos };
    const instancias = orden.flatMap((id) => SISTEMAS[id].instancias(opciones));
    try {
      await sendToStudio("crear", { instancias });
      // Asegura estadísticas nuevas aunque la configuración ya existiera (sin pisar valores del PO).
      await sendToStudio("crear", {
        instancias: [{ className: "Configuration", name: "Estadisticas", parent: "ReplicatedStorage.MCP_Config", attributes: stats, reemplazar: false }],
      });
    } catch (e) {
      return fallo((e as Error).message);
    }
    registrar(p, `Sistemas instalados: ${orden.join(", ")}`);
    return texto(
      `Instalados: ${orden.join(", ")}\n\n${orden.map((id) => `• ${SISTEMAS[id].nombre}: ${SISTEMAS[id].comoUsar}`).join("\n")}\n\nRecuerda: crea en el mapa las partes con las etiquetas que cada sistema necesita (con 'construir' y el campo tags).`
    );
  }
);

// ---------------------------------------------------------------------------
// Prompts
// ---------------------------------------------------------------------------
server.registerPrompt(
  "nuevo_juego",
  {
    title: "Crear un juego nuevo",
    description: "Arranca la entrevista con el PO y crea un juego de Roblox de principio a fin.",
    argsSchema: z.object({ idea: z.string().optional().describe("Idea inicial (opcional)") }),
  },
  ({ idea }) => ({
    messages: [
      {
        role: "user" as const,
        content: {
          type: "text" as const,
          text: `Quiero crear un juego de Roblox${idea ? `: ${idea}` : ""}. Soy el Product Owner y no voy a tocar código. Empieza con 'iniciar_proyecto', hazme las preguntas y luego construye siguiendo el plan.`,
        },
      },
    ],
  })
);

server.registerPrompt(
  "continuar_juego",
  { title: "Continuar el juego", description: "Retoma el proyecto activo donde se quedó.", argsSchema: z.object({}) },
  () => ({
    messages: [
      {
        role: "user" as const,
        content: { type: "text" as const, text: "Continúa con mi juego: revisa 'ver_proyecto' y 'estado_studio', dime en qué punto estamos y sigue con la siguiente tarea pendiente." },
      },
    ],
  })
);

// ---------------------------------------------------------------------------
async function main() {
  await startBridge();
  await server.connect(new StdioServerTransport());
  console.error("[roblox-mcp] Servidor MCP listo.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
