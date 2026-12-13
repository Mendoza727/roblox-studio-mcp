# Roblox Studio MCP

Servidor MCP para crear juegos de Roblox **sin tocar código ni assets**. El Product Owner (PO) decide qué quiere y el asistente de IA construye todo en Roblox Studio: mapa, terreno, iluminación, sistemas de juego, interfaz y QA.

## Cómo funciona

```
Asistente IA (Claude Code, Claude Desktop…)
        │  MCP (stdio)
        ▼
Servidor roblox-studio-mcp (Node)  ──  guarda brief y plan en ~/.roblox-studio-mcp
        │  HTTP local 127.0.0.1:44755
        ▼
Plugin "Roblox MCP" dentro de Roblox Studio  ──  ejecuta los cambios (con Ctrl+Z)
```

## Flujo con el PO

1. **Entrevista inicial (obligatoria).** Antes de construir nada se le pregunta al PO:
   la finalidad del juego, el género, la temática, el público al que va dirigido, el **modo de construcción** (todo de una o cadena de agentes), las mecánicas clave, el estilo visual, las plataformas, los jugadores por servidor, la monetización, el progreso que se guarda, el alcance, las referencias y las restricciones.
   Mientras no exista un brief, las herramientas que modifican el juego no funcionan.
2. **Plan por fases**: Diseño → Mundo → Gameplay → UI → QA. Cada fase tiene un agente responsable.
3. **Construcción**:
   - `todo_de_una`: se construye todo seguido y se presenta el resultado.
   - `cadena_de_agentes`: cada fase la hace su agente especialista y **el PO aprueba antes de pasar a la siguiente**. El servidor no deja empezar una fase si la anterior no está aprobada.

## Instalación

```bash
npm install
npm run instalar        # compila, instala el plugin de Studio y los agentes de Claude Code
claude mcp add roblox-studio -s user -- node C:/Users/<tu-usuario>/roblox-studio-mcp/dist/index.js
```

En Roblox Studio: abre un lugar → pestaña **Plugins** → **Conectar MCP** (se activa solo). La primera vez acepta el permiso para conectarse a `localhost`.
Para que los datos se guarden durante las pruebas: *Game Settings → Security → Enable Studio Access to API Services*.

Después, en Claude Code escribe por ejemplo: *"Quiero crear un juego de Roblox"* (o usa el prompt `/mcp__roblox-studio__nuevo_juego`).

## Herramientas

| Grupo | Herramientas |
|---|---|
| Proyecto / PO | `iniciar_proyecto`, `guardar_brief`, `actualizar_brief`, `generar_plan`, `ver_proyecto`, `actualizar_tarea`, `aprobar_fase`, `listar_proyectos`, `cambiar_proyecto` |
| Leer Studio | `estado_studio`, `explorar`, `buscar`, `ver_propiedades`, `leer_script`, `leer_salida`, `seleccion` |
| Construir | `construir` (instancias anidadas con propiedades, atributos y etiquetas), `modificar`, `eliminar`, `clonar`, `crear_script`, `ejecutar_luau`, `terreno`, `aplicar_ambiente`, `insertar_asset` |
| Sistemas | `listar_sistemas`, `agregar_sistema` |

### Sistemas prefabricados

`datos_jugador` (leaderstats y DataStore con reintentos), `monedas_coleccionables`, `checkpoints`, `zonas_mortales`, `obstaculos_dinamicos` (plataformas móviles que transportan al jugador, plataformas frágiles y giratorios), `sistema_rondas`, `tienda` (con UI y compras validadas en el servidor), `hud` (adaptado a móvil) y `monetizacion` (Game Passes y Developer Products con entrega idempotente).

Funcionan por **etiquetas** (`Moneda`, `Checkpoint`, `Mortal`, `PlataformaMovil`, `PlataformaFragil`, `Giratorio`, `SpawnRonda`) y se configuran con **atributos** en `ReplicatedStorage.MCP_Config`: el PO cambia precios, tiempos o colores desde el panel Properties sin abrir un script.

### Ambientes

`soleado`, `atardecer`, `noche`, `terror`, `neon`, `cartoon`, `invierno`: iluminación Future, atmósfera, bloom, corrección de color y rayos de sol.

## Agentes de la cadena (Claude Code)

`roblox-game-designer`, `roblox-level-designer`, `roblox-gameplay-engineer`, `roblox-ui-designer`, `roblox-qa`. Se instalan en `~/.claude/agents` con `npm run instalar-agentes`.

## Configuración

- `ROBLOX_MCP_PORT`: puerto del puente (44755 por defecto; si lo cambias, cámbialo también en el plugin).
- `ROBLOX_MCP_DATA`: carpeta de los proyectos (`~/.roblox-studio-mcp` por defecto).
