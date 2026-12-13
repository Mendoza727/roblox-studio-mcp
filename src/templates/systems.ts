// Sistemas de juego listos para producción, escritos en Luau.
// Cada sistema se instala como instancias (scripts + objetos Configuration con atributos).
// El PO ajusta valores desde el panel Properties de Studio, sin tocar código.

export interface InstanciaSpec {
  className: string;
  name: string;
  parent?: string; // solo en el nivel superior: ruta tipo "ServerScriptService.MCP_Sistemas"
  properties?: Record<string, unknown>;
  attributes?: Record<string, unknown>;
  tags?: string[];
  source?: string;
  children?: InstanciaSpec[];
  reemplazar?: boolean;
}

export interface Sistema {
  id: string;
  nombre: string;
  descripcion: string;
  depende: string[];
  comoUsar: string;
  instancias: (opciones: Record<string, unknown>) => InstanciaSpec[];
}

const SSS = "ServerScriptService.MCP_Sistemas";
const CFG = "ReplicatedStorage.MCP_Config";
const CLIENTE = "StarterPlayer.StarterPlayerScripts";

const cfg = (name: string, attributes: Record<string, unknown>, children?: InstanciaSpec[]): InstanciaSpec => ({
  className: "Configuration",
  name,
  parent: CFG,
  attributes,
  children,
  reemplazar: true,
});
const servidor = (name: string, source: string, className = "Script"): InstanciaSpec => ({
  className,
  name,
  parent: SSS,
  source,
  reemplazar: true,
});

// ---------------------------------------------------------------------------
const DATOS_MODULE = String.raw`--!strict
-- DatosJugador: estadísticas visibles (leaderstats) + datos privados, con guardado en DataStore.
-- Las estadísticas se definen como atributos en ReplicatedStorage.MCP_Config.Estadisticas.
local Players = game:GetService("Players")
local DataStoreService = game:GetService("DataStoreService")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")

local carpetaConfig = ReplicatedStorage:WaitForChild("MCP_Config")
local config = carpetaConfig:WaitForChild("DatosJugador")
local estadisticas = carpetaConfig:WaitForChild("Estadisticas")

local Datos = {}
local cargados: { [Player]: boolean } = {}
local store: DataStore? = nil

do
	local ok, res = pcall(function()
		return DataStoreService:GetDataStore(config:GetAttribute("NombreDataStore") or "JugadoresV1")
	end)
	if ok then
		store = res
	else
		warn("[DatosJugador] DataStores no disponibles. En Studio activa Game Settings > Security > 'Enable Studio Access to API Services'.")
	end
end

local function clave(jugador: Player): string
	return "j_" .. jugador.UserId
end

local function crearValor(nombre: string, valor: any, padre: Instance)
	local v: ValueBase
	if type(valor) == "number" then
		v = if valor == math.floor(valor) then Instance.new("IntValue") else Instance.new("NumberValue")
	elseif type(valor) == "boolean" then
		v = Instance.new("BoolValue")
	else
		v = Instance.new("StringValue")
		valor = tostring(valor)
	end
	v.Name = nombre;
	(v :: any).Value = valor
	v.Parent = padre
end

local function cargar(jugador: Player)
	local guardado: any = nil
	local s = store
	if s then
		for intento = 1, 3 do
			local ok, res = pcall(function()
				return s:GetAsync(clave(jugador))
			end)
			if ok then
				guardado = res
				break
			end
			warn("[DatosJugador] Error cargando datos:", res)
			task.wait(intento)
		end
	end
	guardado = guardado or {}

	local leaderstats = Instance.new("Folder")
	leaderstats.Name = "leaderstats"
	for nombre, inicial in pairs(estadisticas:GetAttributes()) do
		local valor = guardado[nombre]
		if valor == nil then
			valor = inicial
		end
		crearValor(nombre, valor, leaderstats)
	end

	local privados = Instance.new("Folder")
	privados.Name = "DatosPrivados"
	for nombre, valor in pairs(guardado._privado or {}) do
		crearValor(nombre, valor, privados)
	end

	if not jugador.Parent then
		return
	end
	leaderstats.Parent = jugador
	privados.Parent = jugador
	cargados[jugador] = true
	jugador:SetAttribute("DatosCargados", true)
end

local function guardar(jugador: Player)
	local s = store
	if not s or not cargados[jugador] then
		return
	end
	local datos: { [string]: any } = { _privado = {} }
	local leaderstats = jugador:FindFirstChild("leaderstats")
	local privados = jugador:FindFirstChild("DatosPrivados")
	if leaderstats then
		for _, v in ipairs(leaderstats:GetChildren()) do
			if v:IsA("ValueBase") then
				datos[v.Name] = (v :: any).Value
			end
		end
	end
	if privados then
		for _, v in ipairs(privados:GetChildren()) do
			if v:IsA("ValueBase") then
				datos._privado[v.Name] = (v :: any).Value
			end
		end
	end
	for intento = 1, 3 do
		local ok, err = pcall(function()
			s:SetAsync(clave(jugador), datos, { jugador.UserId })
		end)
		if ok then
			return
		end
		warn("[DatosJugador] Error guardando datos:", err)
		task.wait(intento)
	end
end

local function valor(jugador: Player, carpeta: string, nombre: string): ValueBase?
	local f = jugador:FindFirstChild(carpeta)
	local v = f and f:FindFirstChild(nombre)
	return if v and v:IsA("ValueBase") then v else nil
end

function Datos.EsperarCarga(jugador: Player): boolean
	while jugador.Parent and not jugador:GetAttribute("DatosCargados") do
		jugador:GetAttributeChangedSignal("DatosCargados"):Wait()
	end
	return jugador.Parent ~= nil
end

function Datos.Obtener(jugador: Player, nombre: string): any
	local v = valor(jugador, "leaderstats", nombre)
	return v and (v :: any).Value
end

function Datos.Establecer(jugador: Player, nombre: string, nuevo: any)
	local v = valor(jugador, "leaderstats", nombre)
	if v then
		(v :: any).Value = nuevo
	end
end

-- Suma a una estadística. Si aplicarMultiplicador es true, usa el atributo "Multiplicador" del jugador (ej. pase x2).
function Datos.Sumar(jugador: Player, nombre: string, cantidad: number, aplicarMultiplicador: boolean?): number?
	local v = valor(jugador, "leaderstats", nombre)
	if not v then
		return nil
	end
	if aplicarMultiplicador then
		cantidad *= (jugador:GetAttribute("Multiplicador") or 1)
	end
	(v :: any).Value += cantidad
	return (v :: any).Value
end

-- Intenta gastar; devuelve true si había suficiente.
function Datos.Gastar(jugador: Player, nombre: string, cantidad: number): boolean
	local v = valor(jugador, "leaderstats", nombre)
	if not v or (v :: any).Value < cantidad then
		return false
	end
	(v :: any).Value -= cantidad
	return true
end

function Datos.ObtenerPrivado(jugador: Player, nombre: string): any
	local v = valor(jugador, "DatosPrivados", nombre)
	return v and (v :: any).Value
end

function Datos.EstablecerPrivado(jugador: Player, nombre: string, nuevo: any)
	local v = valor(jugador, "DatosPrivados", nombre)
	if v then
		(v :: any).Value = nuevo
	else
		local f = jugador:FindFirstChild("DatosPrivados")
		if f then
			crearValor(nombre, nuevo, f)
		end
	end
end

local iniciado = false
function Datos.Iniciar()
	if iniciado then
		return
	end
	iniciado = true
	Players.PlayerAdded:Connect(cargar)
	for _, j in ipairs(Players:GetPlayers()) do
		task.spawn(cargar, j)
	end
	Players.PlayerRemoving:Connect(function(j)
		guardar(j)
		cargados[j] = nil
	end)
	game:BindToClose(function()
		local pendientes = 0
		for _, j in ipairs(Players:GetPlayers()) do
			pendientes += 1
			task.spawn(function()
				guardar(j)
				pendientes -= 1
			end)
		end
		local limite = os.clock() + (if RunService:IsStudio() then 5 else 25)
		while pendientes > 0 and os.clock() < limite do
			task.wait(0.1)
		end
	end)
	task.spawn(function()
		while true do
			task.wait(config:GetAttribute("AutoguardadoSegundos") or 120)
			for _, j in ipairs(Players:GetPlayers()) do
				task.spawn(guardar, j)
			end
		end
	end)
end

return Datos
`;

const REQUIRE_DATOS = `local Datos = require(game:GetService("ServerScriptService"):WaitForChild("MCP_Sistemas"):WaitForChild("DatosJugador"))`;

// Utilidad común: obtener jugador a partir de una parte tocada.
const JUGADOR_DE_PARTE = String.raw`local function jugadorDeParte(parte: BasePart): (Player?, Humanoid?)
	local modelo = parte:FindFirstAncestorOfClass("Model")
	while modelo do
		local jugador = Players:GetPlayerFromCharacter(modelo)
		if jugador then
			local hum = modelo:FindFirstChildOfClass("Humanoid")
			if hum and hum.Health > 0 then
				return jugador, hum
			end
			return nil, nil
		end
		modelo = modelo:FindFirstAncestorOfClass("Model")
	end
	return nil, nil
end`;

const conTag = (tag: string, fn: string) => String.raw`for _, obj in ipairs(CollectionService:GetTagged("${tag}")) do
	task.spawn(${fn}, obj)
end
CollectionService:GetInstanceAddedSignal("${tag}"):Connect(${fn})`;

// ---------------------------------------------------------------------------
export const SISTEMAS: Record<string, Sistema> = {
  datos_jugador: {
    id: "datos_jugador",
    nombre: "Datos del jugador y guardado",
    descripcion: "Tabla de puntuación (leaderstats) y guardado automático en DataStore con reintentos y cierre seguro.",
    depende: [],
    comoUsar:
      "Las estadísticas son atributos de ReplicatedStorage.MCP_Config.Estadisticas (nombre = estadística, valor = valor inicial). Para publicar con guardado activa 'Enable Studio Access to API Services'.",
    instancias: (o) => {
      const stats = (o.estadisticas as Record<string, unknown>) ?? { Monedas: 0 };
      return [
        { ...cfg("DatosJugador", { NombreDataStore: "JugadoresV1", AutoguardadoSegundos: 120 }) },
        { ...cfg("Estadisticas", stats), reemplazar: false },
        servidor("DatosJugador", DATOS_MODULE, "ModuleScript"),
        servidor("IniciarDatos", `${REQUIRE_DATOS}\nDatos.Iniciar()\n`),
      ];
    },
  },

  monedas_coleccionables: {
    id: "monedas_coleccionables",
    nombre: "Coleccionables",
    descripcion: "Cualquier parte con la etiqueta 'Moneda' se recoge al tocarla, suma a una estadística y reaparece.",
    depende: ["datos_jugador"],
    comoUsar:
      "Crea partes con la etiqueta 'Moneda'. Atributos opcionales por moneda: Valor (número), Reaparece (segundos). Valores por defecto en MCP_Config.Coleccionables.",
    instancias: () => [
      cfg("Coleccionables", { Estadistica: "Monedas", ValorPorDefecto: 1, ReapareceSegundos: 10, Girar: true }),
      servidor(
        "Coleccionables",
        String.raw`local Players = game:GetService("Players")
local CollectionService = game:GetService("CollectionService")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")
${REQUIRE_DATOS}
local config = ReplicatedStorage.MCP_Config:WaitForChild("Coleccionables")

${JUGADOR_DE_PARTE}

local girando: { BasePart } = {}

local function preparar(moneda: Instance)
	if not moneda:IsA("BasePart") then
		return
	end
	moneda.Anchored = true
	moneda.CanCollide = false
	local transparenciaOriginal = moneda.Transparency
	local disponible = true
	if config:GetAttribute("Girar") then
		table.insert(girando, moneda)
	end
	moneda.Touched:Connect(function(otra)
		if not disponible then
			return
		end
		local jugador = jugadorDeParte(otra)
		if not jugador then
			return
		end
		disponible = false
		local valor = moneda:GetAttribute("Valor") or config:GetAttribute("ValorPorDefecto") or 1
		Datos.Sumar(jugador, config:GetAttribute("Estadistica") or "Monedas", valor, true)
		moneda.Transparency = 1
		moneda.CanTouch = false
		task.delay(moneda:GetAttribute("Reaparece") or config:GetAttribute("ReapareceSegundos") or 10, function()
			moneda.Transparency = transparenciaOriginal
			moneda.CanTouch = true
			disponible = true
		end)
	end)
end

${conTag("Moneda", "preparar")}

RunService.Heartbeat:Connect(function(dt)
	for i = #girando, 1, -1 do
		local m = girando[i]
		if m.Parent then
			m.CFrame *= CFrame.Angles(0, dt * 2, 0)
		else
			table.remove(girando, i)
		end
	end
end)
`
      ),
    ],
  },

  checkpoints: {
    id: "checkpoints",
    nombre: "Checkpoints / etapas",
    descripcion: "Partes con la etiqueta 'Checkpoint' y atributo Etapa guardan el progreso; el jugador reaparece en su última etapa.",
    depende: ["datos_jugador"],
    comoUsar:
      "Crea partes con etiqueta 'Checkpoint' y atributo 'Etapa' (1, 2, 3...). La etapa 1 es el inicio. Ajustes en MCP_Config.Checkpoints.",
    instancias: () => [
      cfg("Checkpoints", { SoloEnOrden: false, MonedasPorEtapa: 5, ColorActivado: "#3CE57A" }),
      servidor(
        "Checkpoints",
        String.raw`local Players = game:GetService("Players")
local CollectionService = game:GetService("CollectionService")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
${REQUIRE_DATOS}
local config = ReplicatedStorage.MCP_Config:WaitForChild("Checkpoints")

${JUGADOR_DE_PARTE}

local function checkpointDeEtapa(etapa: number): BasePart?
	local mejor: BasePart? = nil
	for _, cp in ipairs(CollectionService:GetTagged("Checkpoint")) do
		if cp:IsA("BasePart") then
			local e = cp:GetAttribute("Etapa") or 1
			if e == etapa then
				return cp
			end
			if e < etapa and (not mejor or e > ((mejor :: BasePart):GetAttribute("Etapa") or 1)) then
				mejor = cp
			end
		end
	end
	return mejor
end

local function preparar(cp: Instance)
	if not cp:IsA("BasePart") then
		return
	end
	cp.Touched:Connect(function(otra)
		local jugador = jugadorDeParte(otra)
		if not jugador or not jugador:GetAttribute("DatosCargados") then
			return
		end
		local etapa = cp:GetAttribute("Etapa") or 1
		local actual = Datos.Obtener(jugador, "Etapa") or 1
		local valido = if config:GetAttribute("SoloEnOrden") then etapa == actual + 1 else etapa > actual
		if valido then
			Datos.Establecer(jugador, "Etapa", etapa)
			local premio = config:GetAttribute("MonedasPorEtapa") or 0
			if premio > 0 then
				Datos.Sumar(jugador, "Monedas", premio, true)
			end
		end
	end)
end

${conTag("Checkpoint", "preparar")}

local function alAparecer(jugador: Player, personaje: Model)
	if not Datos.EsperarCarga(jugador) then
		return
	end
	local cp = checkpointDeEtapa(Datos.Obtener(jugador, "Etapa") or 1)
	if cp then
		personaje:WaitForChild("HumanoidRootPart", 5)
		task.wait()
		personaje:PivotTo(cp.CFrame + Vector3.new(0, cp.Size.Y / 2 + 3, 0))
	end
end

local function alEntrar(jugador: Player)
	jugador.CharacterAdded:Connect(function(p)
		alAparecer(jugador, p)
	end)
	if jugador.Character then
		task.spawn(alAparecer, jugador, jugador.Character)
	end
end
Players.PlayerAdded:Connect(alEntrar)
for _, j in ipairs(Players:GetPlayers()) do
	alEntrar(j)
end
`
      ),
    ],
  },

  zonas_mortales: {
    id: "zonas_mortales",
    nombre: "Zonas mortales / daño",
    descripcion: "Partes con etiqueta 'Mortal' eliminan al jugador; si tienen atributo 'Dano', solo hacen ese daño.",
    depende: [],
    comoUsar: "Etiqueta 'Mortal' en lava, pinchos, vacío, etc. Atributo opcional 'Dano' (número) para daño parcial.",
    instancias: () => [
      servidor(
        "ZonasMortales",
        String.raw`local Players = game:GetService("Players")
local CollectionService = game:GetService("CollectionService")

${JUGADOR_DE_PARTE}

local enfriamiento: { [Humanoid]: number } = {}

local function preparar(parte: Instance)
	if not parte:IsA("BasePart") then
		return
	end
	parte.Touched:Connect(function(otra)
		local _, hum = jugadorDeParte(otra)
		if not hum then
			return
		end
		local dano = parte:GetAttribute("Dano")
		if dano then
			local ahora = os.clock()
			if (enfriamiento[hum] or 0) > ahora then
				return
			end
			enfriamiento[hum] = ahora + 0.5
			hum:TakeDamage(dano)
		else
			hum.Health = 0
		end
	end)
end

${conTag("Mortal", "preparar")}

Players.PlayerRemoving:Connect(function()
	for hum in pairs(enfriamiento) do
		if not hum.Parent then
			enfriamiento[hum] = nil
		end
	end
end)
`
      ),
    ],
  },

  obstaculos_dinamicos: {
    id: "obstaculos_dinamicos",
    nombre: "Obstáculos dinámicos",
    descripcion: "Plataformas móviles que transportan al jugador, plataformas frágiles que desaparecen y obstáculos giratorios.",
    depende: [],
    comoUsar:
      "Etiquetas: 'PlataformaMovil' (atributos Desplazamiento: Vector3, Duracion: segundos), 'PlataformaFragil' (Tiempo, Reaparece), 'Giratorio' (Velocidad en grados/seg, Eje: 'X'|'Y'|'Z').",
    instancias: () => [
      servidor(
        "ObstaculosDinamicos",
        String.raw`local Players = game:GetService("Players")
local CollectionService = game:GetService("CollectionService")
local RunService = game:GetService("RunService")
local TweenService = game:GetService("TweenService")

${JUGADOR_DE_PARTE}

-- Plataformas móviles: física con AlignPosition para que transporten al jugador.
local moviles: { { parte: BasePart, align: AlignPosition, origen: Vector3, desp: Vector3, dur: number, t0: number } } = {}

local function prepararMovil(p: Instance)
	if not p:IsA("BasePart") then
		return
	end
	local origen = p.Position
	local orientacion = p.CFrame - p.Position
	p.Anchored = false
	local att = Instance.new("Attachment")
	att.Name = "MCP_Movil"
	att.Parent = p
	local align = Instance.new("AlignPosition")
	align.Mode = Enum.PositionAlignmentMode.OneAttachment
	align.Attachment0 = att
	align.MaxForce = math.huge
	align.Responsiveness = 60
	align.Position = origen
	align.Parent = p
	local giro = Instance.new("AlignOrientation")
	giro.Mode = Enum.OrientationAlignmentMode.OneAttachment
	giro.Attachment0 = att
	giro.MaxTorque = math.huge
	giro.Responsiveness = 200
	giro.CFrame = orientacion
	giro.Parent = p
	p:SetNetworkOwner(nil)
	table.insert(moviles, {
		parte = p,
		align = align,
		origen = origen,
		desp = p:GetAttribute("Desplazamiento") or Vector3.new(0, 0, 20),
		dur = p:GetAttribute("Duracion") or 4,
		t0 = os.clock(),
	})
end

-- Plataformas frágiles: desaparecen al pisarlas.
local function prepararFragil(p: Instance)
	if not p:IsA("BasePart") then
		return
	end
	local activa = true
	local transparencia = p.Transparency
	p.Touched:Connect(function(otra)
		if not activa or not jugadorDeParte(otra) then
			return
		end
		activa = false
		local tiempo = p:GetAttribute("Tiempo") or 0.6
		TweenService:Create(p, TweenInfo.new(tiempo), { Transparency = 0.9 }):Play()
		task.wait(tiempo)
		p.CanCollide = false
		task.wait(p:GetAttribute("Reaparece") or 3)
		p.CanCollide = true
		p.Transparency = transparencia
		activa = true
	end)
end

local giratorios: { BasePart } = {}
local function prepararGiratorio(p: Instance)
	if p:IsA("BasePart") then
		p.Anchored = true
		table.insert(giratorios, p)
	end
end

${conTag("PlataformaMovil", "prepararMovil")}
${conTag("PlataformaFragil", "prepararFragil")}
${conTag("Giratorio", "prepararGiratorio")}

RunService.Heartbeat:Connect(function(dt)
	local ahora = os.clock()
	for i = #moviles, 1, -1 do
		local m = moviles[i]
		if not m.parte.Parent then
			table.remove(moviles, i)
		else
			local alfa = (1 - math.cos((ahora - m.t0) / m.dur * math.pi)) / 2
			m.align.Position = m.origen + m.desp * alfa
		end
	end
	for i = #giratorios, 1, -1 do
		local g = giratorios[i]
		if not g.Parent then
			table.remove(giratorios, i)
		else
			local vel = math.rad(g:GetAttribute("Velocidad") or 90) * dt
			local eje = g:GetAttribute("Eje") or "Y"
			local rot = if eje == "X" then CFrame.Angles(vel, 0, 0) elseif eje == "Z" then CFrame.Angles(0, 0, vel) else CFrame.Angles(0, vel, 0)
			g.CFrame *= rot
		end
	end
end)
`
      ),
    ],
  },

  sistema_rondas: {
    id: "sistema_rondas",
    nombre: "Sistema de rondas",
    descripcion: "Bucle intermedio → ronda → resultados, con teletransporte al mapa, ganadores y recompensas.",
    depende: ["datos_jugador"],
    comoUsar:
      "Coloca partes con etiqueta 'SpawnRonda' en el mapa de juego (invisibles, Anchored). El lobby usa la SpawnLocation normal. Ajustes en MCP_Config.Rondas. El estado se publica en ReplicatedStorage.MCP_Estado.",
    instancias: () => [
      cfg("Rondas", {
        DuracionIntermedio: 15,
        DuracionRonda: 90,
        JugadoresMinimos: 1,
        TerminaConUltimoEnPie: false,
        RecompensaGanador: 25,
        RecompensaParticipar: 5,
      }),
      {
        className: "Folder",
        name: "MCP_Estado",
        parent: "ReplicatedStorage",
        reemplazar: true,
        children: [
          { className: "StringValue", name: "Estado", properties: { Value: "Esperando jugadores" } },
          { className: "IntValue", name: "Tiempo", properties: { Value: 0 } },
          { className: "StringValue", name: "Mensaje", properties: { Value: "" } },
        ],
      },
      servidor(
        "Rondas",
        String.raw`local Players = game:GetService("Players")
local CollectionService = game:GetService("CollectionService")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
${REQUIRE_DATOS}
local config = ReplicatedStorage.MCP_Config:WaitForChild("Rondas")
local estadoFolder = ReplicatedStorage:WaitForChild("MCP_Estado")
local estado = estadoFolder:WaitForChild("Estado") :: StringValue
local tiempo = estadoFolder:WaitForChild("Tiempo") :: IntValue
local mensaje = estadoFolder:WaitForChild("Mensaje") :: StringValue

local participantes: { [Player]: boolean } = {}

local function contar(): number
	local n = 0
	for j in pairs(participantes) do
		if j.Parent then
			n += 1
		end
	end
	return n
end

Players.PlayerRemoving:Connect(function(j)
	participantes[j] = nil
end)

local function cuentaAtras(nombre: string, segundos: number, salirSi: (() -> boolean)?)
	estado.Value = nombre
	for s = segundos, 0, -1 do
		tiempo.Value = s
		if salirSi and salirSi() then
			return
		end
		task.wait(1)
	end
end

while true do
	mensaje.Value = ""
	while #Players:GetPlayers() < (config:GetAttribute("JugadoresMinimos") or 1) do
		estado.Value = "Esperando jugadores"
		tiempo.Value = 0
		task.wait(1)
	end

	cuentaAtras("Intermedio", config:GetAttribute("DuracionIntermedio") or 15)

	local spawns = CollectionService:GetTagged("SpawnRonda")
	if #spawns == 0 then
		warn("[Rondas] No hay partes con la etiqueta 'SpawnRonda'.")
		mensaje.Value = "Falta configurar el mapa"
		task.wait(5)
		continue
	end

	table.clear(participantes)
	for i, j in ipairs(Players:GetPlayers()) do
		local personaje = j.Character
		local hum = personaje and personaje:FindFirstChildOfClass("Humanoid")
		if personaje and hum and hum.Health > 0 then
			local s = spawns[(i - 1) % #spawns + 1] :: BasePart
			personaje:PivotTo(s.CFrame + Vector3.new(0, 4, 0))
			participantes[j] = true
			hum.Died:Once(function()
				participantes[j] = nil
			end)
			Datos.Sumar(j, "Monedas", config:GetAttribute("RecompensaParticipar") or 0, true)
		end
	end

	local ultimo = config:GetAttribute("TerminaConUltimoEnPie")
	cuentaAtras("En ronda", config:GetAttribute("DuracionRonda") or 90, function()
		local vivos = contar()
		return vivos == 0 or (ultimo and vivos <= 1 and #Players:GetPlayers() > 1)
	end)

	local ganadores = {}
	for j in pairs(participantes) do
		if j.Parent then
			table.insert(ganadores, j.DisplayName)
			Datos.Sumar(j, "Monedas", config:GetAttribute("RecompensaGanador") or 0, true)
		end
	end
	mensaje.Value = if #ganadores > 0 then "Ganadores: " .. table.concat(ganadores, ", ") else "Nadie sobrevivió"
	estado.Value = "Resultados"
	tiempo.Value = 0
	task.wait(4)

	for j in pairs(participantes) do
		if j.Parent then
			j:LoadCharacter()
		end
	end
	table.clear(participantes)
end
`
      ),
    ],
  },

  tienda: {
    id: "tienda",
    nombre: "Tienda",
    descripcion: "Tienda con interfaz, compras validadas en el servidor y objetos guardados (herramientas, velocidad, salto).",
    depende: ["datos_jugador"],
    comoUsar:
      "Cada artículo es un Configuration dentro de MCP_Config.Tienda con atributos: Precio, Moneda ('Monedas'), Tipo ('Herramienta'|'Velocidad'|'Salto'), Valor (número), Descripcion, Orden. Para 'Herramienta' coloca un Tool con el MISMO nombre en ServerStorage.MCP_Herramientas.",
    instancias: (o) => {
      const articulos =
        (o.articulos as { nombre: string; precio: number; tipo: string; valor?: number; descripcion?: string }[]) ?? [
          { nombre: "Zapatillas veloces", precio: 50, tipo: "Velocidad", valor: 24, descripcion: "Corre más rápido" },
          { nombre: "Super salto", precio: 75, tipo: "Salto", valor: 70, descripcion: "Salta más alto" },
        ];
      return [
        cfg(
          "Tienda",
          { Titulo: "Tienda" },
          articulos.map((a, i) => ({
            className: "Configuration",
            name: a.nombre,
            attributes: {
              Precio: a.precio,
              Moneda: "Monedas",
              Tipo: a.tipo,
              Valor: a.valor ?? 0,
              Descripcion: a.descripcion ?? "",
              Orden: i + 1,
            },
          }))
        ),
        { className: "Folder", name: "MCP_Herramientas", parent: "ServerStorage", reemplazar: false },
        {
          className: "Folder",
          name: "MCP_Remotos",
          parent: "ReplicatedStorage",
          reemplazar: false,
          children: [{ className: "RemoteFunction", name: "ComprarArticulo" }],
        },
        servidor(
          "Tienda",
          String.raw`local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local ServerStorage = game:GetService("ServerStorage")
${REQUIRE_DATOS}
local tienda = ReplicatedStorage.MCP_Config:WaitForChild("Tienda")
local remoto = ReplicatedStorage:WaitForChild("MCP_Remotos"):WaitForChild("ComprarArticulo") :: RemoteFunction

local function claveCompra(nombre: string): string
	return "Compra_" .. nombre
end

local function aplicar(jugador: Player, articulo: Configuration)
	local tipo = articulo:GetAttribute("Tipo")
	local valor = articulo:GetAttribute("Valor") or 0
	local personaje = jugador.Character
	local hum = personaje and personaje:FindFirstChildOfClass("Humanoid")
	if tipo == "Velocidad" and hum then
		hum.WalkSpeed = math.max(hum.WalkSpeed, valor)
	elseif tipo == "Salto" and hum then
		hum.UseJumpPower = true
		hum.JumpPower = math.max(hum.JumpPower, valor)
	elseif tipo == "Herramienta" then
		local carpeta = ServerStorage:FindFirstChild("MCP_Herramientas")
		local tool = carpeta and carpeta:FindFirstChild(articulo.Name)
		if tool and tool:IsA("Tool") then
			local mochila = jugador:FindFirstChildOfClass("Backpack")
			if mochila and not mochila:FindFirstChild(tool.Name) and not (personaje and personaje:FindFirstChild(tool.Name)) then
				tool:Clone().Parent = mochila
			end
		else
			warn("[Tienda] Falta el Tool '" .. articulo.Name .. "' en ServerStorage.MCP_Herramientas")
		end
	end
end

local function aplicarTodo(jugador: Player)
	for _, articulo in ipairs(tienda:GetChildren()) do
		if articulo:IsA("Configuration") and Datos.ObtenerPrivado(jugador, claveCompra(articulo.Name)) then
			aplicar(jugador, articulo)
		end
	end
end

remoto.OnServerInvoke = function(jugador: Player, nombre: any)
	if type(nombre) ~= "string" then
		return false, "Solicitud inválida"
	end
	local articulo = tienda:FindFirstChild(nombre)
	if not articulo or not articulo:IsA("Configuration") then
		return false, "Ese artículo no existe"
	end
	if not jugador:GetAttribute("DatosCargados") then
		return false, "Cargando datos..."
	end
	if Datos.ObtenerPrivado(jugador, claveCompra(nombre)) then
		return false, "Ya lo tienes"
	end
	local precio = articulo:GetAttribute("Precio") or 0
	if not Datos.Gastar(jugador, articulo:GetAttribute("Moneda") or "Monedas", precio) then
		return false, "No tienes suficientes monedas"
	end
	Datos.EstablecerPrivado(jugador, claveCompra(nombre), true)
	aplicar(jugador, articulo)
	return true, "¡Comprado!"
end

local function alEntrar(jugador: Player)
	jugador.CharacterAdded:Connect(function(personaje)
		personaje:WaitForChild("Humanoid")
		if Datos.EsperarCarga(jugador) then
			aplicarTodo(jugador)
		end
	end)
	if jugador.Character then
		task.spawn(function()
			if Datos.EsperarCarga(jugador) then
				aplicarTodo(jugador)
			end
		end)
	end
end
Players.PlayerAdded:Connect(alEntrar)
for _, j in ipairs(Players:GetPlayers()) do
	alEntrar(j)
end
`
        ),
        {
          className: "LocalScript",
          name: "TiendaUI",
          parent: CLIENTE,
          reemplazar: true,
          source: String.raw`local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local TweenService = game:GetService("TweenService")

local jugador = Players.LocalPlayer
local tienda = ReplicatedStorage:WaitForChild("MCP_Config"):WaitForChild("Tienda")
local remoto = ReplicatedStorage:WaitForChild("MCP_Remotos"):WaitForChild("ComprarArticulo") :: RemoteFunction
local estilo = ReplicatedStorage.MCP_Config:FindFirstChild("Estilo")

local function color(attr: string, defecto: Color3): Color3
	local v = estilo and estilo:GetAttribute(attr)
	return if typeof(v) == "Color3" then v else defecto
end
local PRINCIPAL = color("ColorPrincipal", Color3.fromRGB(255, 196, 0))
local FONDO = color("ColorFondo", Color3.fromRGB(24, 26, 38))
local TEXTO = Color3.new(1, 1, 1)

local function redondear(obj: GuiObject, radio: number)
	local c = Instance.new("UICorner")
	c.CornerRadius = UDim.new(0, radio)
	c.Parent = obj
end

local gui = Instance.new("ScreenGui")
gui.Name = "TiendaUI"
gui.ResetOnSpawn = false
gui.IgnoreGuiInset = false
gui.Parent = jugador:WaitForChild("PlayerGui")

local abrir = Instance.new("TextButton")
abrir.Name = "AbrirTienda"
abrir.AnchorPoint = Vector2.new(0, 0.5)
abrir.Position = UDim2.new(0, 12, 0.5, 0)
abrir.Size = UDim2.fromOffset(110, 48)
abrir.BackgroundColor3 = PRINCIPAL
abrir.Text = "🛒 " .. (tienda:GetAttribute("Titulo") or "Tienda")
abrir.TextColor3 = FONDO
abrir.Font = Enum.Font.GothamBold
abrir.TextScaled = true
abrir.Parent = gui
redondear(abrir, 12)

local panel = Instance.new("Frame")
panel.Name = "Panel"
panel.AnchorPoint = Vector2.new(0.5, 0.5)
panel.Position = UDim2.fromScale(0.5, 0.5)
panel.Size = UDim2.fromScale(0.5, 0.6)
panel.BackgroundColor3 = FONDO
panel.Visible = false
panel.Parent = gui
redondear(panel, 16)
local limite = Instance.new("UISizeConstraint")
limite.MinSize = Vector2.new(300, 260)
limite.MaxSize = Vector2.new(620, 520)
limite.Parent = panel
local borde = Instance.new("UIStroke")
borde.Color = PRINCIPAL
borde.Thickness = 2
borde.Parent = panel

local titulo = Instance.new("TextLabel")
titulo.BackgroundTransparency = 1
titulo.Size = UDim2.new(1, -60, 0, 48)
titulo.Position = UDim2.fromOffset(16, 8)
titulo.Text = tienda:GetAttribute("Titulo") or "Tienda"
titulo.TextColor3 = PRINCIPAL
titulo.Font = Enum.Font.GothamBlack
titulo.TextScaled = true
titulo.TextXAlignment = Enum.TextXAlignment.Left
titulo.Parent = panel

local cerrar = Instance.new("TextButton")
cerrar.AnchorPoint = Vector2.new(1, 0)
cerrar.Position = UDim2.new(1, -10, 0, 10)
cerrar.Size = UDim2.fromOffset(40, 40)
cerrar.BackgroundColor3 = Color3.fromRGB(220, 60, 60)
cerrar.Text = "X"
cerrar.TextColor3 = TEXTO
cerrar.Font = Enum.Font.GothamBold
cerrar.TextScaled = true
cerrar.Parent = panel
redondear(cerrar, 10)

local lista = Instance.new("ScrollingFrame")
lista.BackgroundTransparency = 1
lista.Position = UDim2.fromOffset(16, 64)
lista.Size = UDim2.new(1, -32, 1, -110)
lista.AutomaticCanvasSize = Enum.AutomaticSize.Y
lista.CanvasSize = UDim2.new()
lista.ScrollBarThickness = 6
lista.Parent = panel
local layout = Instance.new("UIListLayout")
layout.Padding = UDim.new(0, 8)
layout.SortOrder = Enum.SortOrder.LayoutOrder
layout.Parent = lista

local aviso = Instance.new("TextLabel")
aviso.BackgroundTransparency = 1
aviso.AnchorPoint = Vector2.new(0.5, 1)
aviso.Position = UDim2.new(0.5, 0, 1, -8)
aviso.Size = UDim2.new(1, -32, 0, 32)
aviso.Text = ""
aviso.TextColor3 = TEXTO
aviso.Font = Enum.Font.Gotham
aviso.TextScaled = true
aviso.Parent = panel

local function fila(articulo: Configuration)
	local f = Instance.new("Frame")
	f.Size = UDim2.new(1, -8, 0, 64)
	f.BackgroundColor3 = FONDO:Lerp(Color3.new(1, 1, 1), 0.08)
	f.LayoutOrder = articulo:GetAttribute("Orden") or 0
	f.Parent = lista
	redondear(f, 12)

	local nombre = Instance.new("TextLabel")
	nombre.BackgroundTransparency = 1
	nombre.Position = UDim2.fromOffset(12, 6)
	nombre.Size = UDim2.new(0.65, -12, 0, 28)
	nombre.Text = articulo.Name
	nombre.TextColor3 = TEXTO
	nombre.Font = Enum.Font.GothamBold
	nombre.TextScaled = true
	nombre.TextXAlignment = Enum.TextXAlignment.Left
	nombre.Parent = f

	local desc = Instance.new("TextLabel")
	desc.BackgroundTransparency = 1
	desc.Position = UDim2.fromOffset(12, 34)
	desc.Size = UDim2.new(0.65, -12, 0, 22)
	desc.Text = articulo:GetAttribute("Descripcion") or ""
	desc.TextColor3 = Color3.fromRGB(190, 190, 200)
	desc.Font = Enum.Font.Gotham
	desc.TextScaled = true
	desc.TextXAlignment = Enum.TextXAlignment.Left
	desc.Parent = f

	local boton = Instance.new("TextButton")
	boton.AnchorPoint = Vector2.new(1, 0.5)
	boton.Position = UDim2.new(1, -10, 0.5, 0)
	boton.Size = UDim2.new(0.32, 0, 0, 44)
	boton.BackgroundColor3 = PRINCIPAL
	boton.Text = "💰 " .. tostring(articulo:GetAttribute("Precio") or 0)
	boton.TextColor3 = FONDO
	boton.Font = Enum.Font.GothamBold
	boton.TextScaled = true
	boton.Parent = f
	redondear(boton, 10)

	local ocupado = false
	boton.Activated:Connect(function()
		if ocupado then
			return
		end
		ocupado = true
		local ok, texto = remoto:InvokeServer(articulo.Name)
		aviso.Text = texto or ""
		aviso.TextColor3 = if ok then Color3.fromRGB(80, 230, 120) else Color3.fromRGB(255, 110, 110)
		if ok then
			boton.Text = "✔"
		end
		ocupado = false
	end)
end

for _, a in ipairs(tienda:GetChildren()) do
	if a:IsA("Configuration") then
		fila(a)
	end
end

local function alternar()
	panel.Visible = not panel.Visible
	aviso.Text = ""
	if panel.Visible then
		local escala = Instance.new("UIScale")
		escala.Scale = 0.85
		escala.Parent = panel
		local tw = TweenService:Create(escala, TweenInfo.new(0.15, Enum.EasingStyle.Back), { Scale = 1 })
		tw:Play()
		tw.Completed:Once(function()
			escala:Destroy()
		end)
	end
end
abrir.Activated:Connect(alternar)
cerrar.Activated:Connect(alternar)
`,
        },
      ];
    },
  },

  hud: {
    id: "hud",
    nombre: "HUD",
    descripcion: "Interfaz superior con las estadísticas del jugador y, si existe, el estado y temporizador de ronda. Adaptada a móvil.",
    depende: [],
    comoUsar:
      "Muestra automáticamente las estadísticas de leaderstats. Colores en MCP_Config.Estilo (ColorPrincipal, ColorFondo). Atributo 'Ocultar' (texto separado por comas) para esconder estadísticas.",
    instancias: () => [
      { ...cfg("Estilo", { ColorPrincipal: { $type: "Color3", value: [255, 196, 0] }, ColorFondo: { $type: "Color3", value: [24, 26, 38] }, Ocultar: "" }), reemplazar: false },
      {
        className: "LocalScript",
        name: "HUD",
        parent: CLIENTE,
        reemplazar: true,
        source: String.raw`local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local TweenService = game:GetService("TweenService")

local jugador = Players.LocalPlayer
local estilo = ReplicatedStorage:WaitForChild("MCP_Config"):WaitForChild("Estilo")
local function color(attr: string, defecto: Color3): Color3
	local v = estilo:GetAttribute(attr)
	return if typeof(v) == "Color3" then v else defecto
end
local PRINCIPAL = color("ColorPrincipal", Color3.fromRGB(255, 196, 0))
local FONDO = color("ColorFondo", Color3.fromRGB(24, 26, 38))
local ocultas = {}
for nombre in string.gmatch(estilo:GetAttribute("Ocultar") or "", "[^,%s]+") do
	ocultas[nombre] = true
end

local gui = Instance.new("ScreenGui")
gui.Name = "HUD"
gui.ResetOnSpawn = false
gui.Parent = jugador:WaitForChild("PlayerGui")

local barra = Instance.new("Frame")
barra.Name = "Estadisticas"
barra.BackgroundTransparency = 1
barra.AnchorPoint = Vector2.new(0.5, 0)
barra.Position = UDim2.new(0.5, 0, 0, 8)
barra.Size = UDim2.new(0.9, 0, 0, 44)
barra.Parent = gui
local layout = Instance.new("UIListLayout")
layout.FillDirection = Enum.FillDirection.Horizontal
layout.HorizontalAlignment = Enum.HorizontalAlignment.Center
layout.Padding = UDim.new(0, 10)
layout.Parent = barra

local function chip(texto: string): TextLabel
	local l = Instance.new("TextLabel")
	l.AutomaticSize = Enum.AutomaticSize.X
	l.Size = UDim2.fromOffset(0, 44)
	l.BackgroundColor3 = FONDO
	l.BackgroundTransparency = 0.15
	l.TextColor3 = Color3.new(1, 1, 1)
	l.Font = Enum.Font.GothamBold
	l.TextSize = 22
	l.Text = texto
	local c = Instance.new("UICorner")
	c.CornerRadius = UDim.new(1, 0)
	c.Parent = l
	local p = Instance.new("UIPadding")
	p.PaddingLeft = UDim.new(0, 16)
	p.PaddingRight = UDim.new(0, 16)
	p.Parent = l
	local s = Instance.new("UIStroke")
	s.Color = PRINCIPAL
	s.Thickness = 2
	s.ApplyStrokeMode = Enum.ApplyStrokeMode.Border
	s.Parent = l
	l.Parent = barra
	return l
end

local function seguir(v: Instance)
	if not v:IsA("ValueBase") or ocultas[v.Name] then
		return
	end
	local l = chip("")
	local function actualizar()
		l.Text = v.Name .. ": " .. tostring((v :: any).Value)
		local escala = l:FindFirstChildOfClass("UIScale") or Instance.new("UIScale")
		escala.Scale = 1.15
		escala.Parent = l
		TweenService:Create(escala, TweenInfo.new(0.2), { Scale = 1 }):Play()
	end
	actualizar();
	(v :: any).Changed:Connect(actualizar)
	v.AncestryChanged:Connect(function()
		if not v.Parent then
			l:Destroy()
		end
	end)
end

task.spawn(function()
	local ls = jugador:WaitForChild("leaderstats")
	for _, v in ipairs(ls:GetChildren()) do
		seguir(v)
	end
	ls.ChildAdded:Connect(seguir)
end)

-- Estado de ronda (si el sistema de rondas está instalado)
task.spawn(function()
	local estado = ReplicatedStorage:WaitForChild("MCP_Estado", 30)
	if not estado then
		return
	end
	local e = estado:WaitForChild("Estado") :: StringValue
	local t = estado:WaitForChild("Tiempo") :: IntValue
	local m = estado:WaitForChild("Mensaje") :: StringValue
	local l = Instance.new("TextLabel")
	l.Name = "Ronda"
	l.AnchorPoint = Vector2.new(0.5, 0)
	l.Position = UDim2.new(0.5, 0, 0, 60)
	l.Size = UDim2.fromOffset(320, 36)
	l.BackgroundColor3 = PRINCIPAL
	l.TextColor3 = FONDO
	l.Font = Enum.Font.GothamBlack
	l.TextSize = 20
	l.Parent = gui
	local c = Instance.new("UICorner")
	c.CornerRadius = UDim.new(1, 0)
	c.Parent = l
	local function actualizar()
		local texto = e.Value
		if t.Value > 0 then
			texto ..= string.format("  %d:%02d", t.Value // 60, t.Value % 60)
		end
		if m.Value ~= "" then
			texto ..= "  •  " .. m.Value
		end
		l.Text = texto
	end
	e.Changed:Connect(actualizar)
	t.Changed:Connect(actualizar)
	m.Changed:Connect(actualizar)
	actualizar()
end)
`,
      },
    ],
  },

  monetizacion: {
    id: "monetizacion",
    nombre: "Monetización",
    descripcion: "Game Passes (beneficios permanentes) y Developer Products (compras repetibles) con entrega segura e idempotente.",
    depende: ["datos_jugador"],
    comoUsar:
      "En MCP_Config.Monetizacion crea Configurations: Pases (atributos Id, Beneficio: 'DobleMonedas'|'Velocidad'|'Salto', Valor) y Productos (atributos Id, Estadistica, Cantidad). Los Ids se obtienen al crear el pase/producto en el Creator Dashboard. Para pedir la compra desde un botón usa el RemoteEvent MCP_Remotos.PedirCompra con (tipo 'pase'|'producto', nombreConfig).",
    instancias: (o) => {
      const pases = (o.pases as { nombre: string; id: number; beneficio: string; valor?: number }[]) ?? [];
      const productos = (o.productos as { nombre: string; id: number; estadistica?: string; cantidad: number }[]) ?? [];
      return [
        cfg("Monetizacion", {}, [
          {
            className: "Folder",
            name: "Pases",
            children: pases.map((p) => ({
              className: "Configuration",
              name: p.nombre,
              attributes: { Id: p.id, Beneficio: p.beneficio, Valor: p.valor ?? 2 },
            })),
          },
          {
            className: "Folder",
            name: "Productos",
            children: productos.map((p) => ({
              className: "Configuration",
              name: p.nombre,
              attributes: { Id: p.id, Estadistica: p.estadistica ?? "Monedas", Cantidad: p.cantidad },
            })),
          },
        ]),
        {
          className: "Folder",
          name: "MCP_Remotos",
          parent: "ReplicatedStorage",
          reemplazar: false,
          children: [{ className: "RemoteEvent", name: "PedirCompra" }],
        },
        servidor(
          "Monetizacion",
          String.raw`local Players = game:GetService("Players")
local MarketplaceService = game:GetService("MarketplaceService")
local DataStoreService = game:GetService("DataStoreService")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
${REQUIRE_DATOS}
local config = ReplicatedStorage.MCP_Config:WaitForChild("Monetizacion")
local pases = config:WaitForChild("Pases")
local productos = config:WaitForChild("Productos")
local pedir = ReplicatedStorage:WaitForChild("MCP_Remotos"):WaitForChild("PedirCompra") :: RemoteEvent

local recibos: DataStore? = nil
pcall(function()
	recibos = DataStoreService:GetDataStore("RecibosV1")
end)

local function buscarPorId(carpeta: Instance, id: number): Configuration?
	for _, c in ipairs(carpeta:GetChildren()) do
		if c:IsA("Configuration") and c:GetAttribute("Id") == id then
			return c
		end
	end
	return nil
end

local function aplicarPase(jugador: Player, pase: Configuration)
	local beneficio = pase:GetAttribute("Beneficio")
	local valor = pase:GetAttribute("Valor") or 2
	if beneficio == "DobleMonedas" then
		jugador:SetAttribute("Multiplicador", math.max(jugador:GetAttribute("Multiplicador") or 1, valor))
	end
	local function alPersonaje(personaje: Model)
		local hum = personaje:WaitForChild("Humanoid") :: Humanoid
		if beneficio == "Velocidad" then
			hum.WalkSpeed = math.max(hum.WalkSpeed, valor)
		elseif beneficio == "Salto" then
			hum.UseJumpPower = true
			hum.JumpPower = math.max(hum.JumpPower, valor)
		end
	end
	jugador.CharacterAdded:Connect(alPersonaje)
	if jugador.Character then
		task.spawn(alPersonaje, jugador.Character)
	end
end

local function revisarPases(jugador: Player)
	for _, pase in ipairs(pases:GetChildren()) do
		if pase:IsA("Configuration") and (pase:GetAttribute("Id") or 0) > 0 then
			local ok, tiene = pcall(MarketplaceService.UserOwnsGamePassAsync, MarketplaceService, jugador.UserId, pase:GetAttribute("Id"))
			if ok and tiene then
				aplicarPase(jugador, pase)
			end
		end
	end
end
Players.PlayerAdded:Connect(revisarPases)
for _, j in ipairs(Players:GetPlayers()) do
	task.spawn(revisarPases, j)
end

MarketplaceService.PromptGamePassPurchaseFinished:Connect(function(jugador, id, comprado)
	if comprado then
		local pase = buscarPorId(pases, id)
		if pase then
			aplicarPase(jugador, pase)
		end
	end
end)

MarketplaceService.ProcessReceipt = function(info)
	local jugador = Players:GetPlayerByUserId(info.PlayerId)
	if not jugador or not Datos.EsperarCarga(jugador) then
		return Enum.ProductPurchaseDecision.NotProcessedYet
	end
	local producto = buscarPorId(productos, info.ProductId)
	if not producto then
		warn("[Monetizacion] Producto sin configurar:", info.ProductId)
		return Enum.ProductPurchaseDecision.NotProcessedYet
	end
	local s = recibos
	if s then
		local ok, yaEntregado = pcall(function()
			return s:GetAsync(info.PurchaseId)
		end)
		if not ok then
			return Enum.ProductPurchaseDecision.NotProcessedYet
		end
		if yaEntregado then
			return Enum.ProductPurchaseDecision.PurchaseGranted
		end
	end
	Datos.Sumar(jugador, producto:GetAttribute("Estadistica") or "Monedas", producto:GetAttribute("Cantidad") or 0)
	if s then
		local ok = pcall(function()
			s:SetAsync(info.PurchaseId, true)
		end)
		if not ok then
			return Enum.ProductPurchaseDecision.NotProcessedYet
		end
	end
	return Enum.ProductPurchaseDecision.PurchaseGranted
end

pedir.OnServerEvent:Connect(function(jugador, tipo, nombre)
	if type(nombre) ~= "string" then
		return
	end
	if tipo == "pase" then
		local pase = pases:FindFirstChild(nombre)
		if pase then
			MarketplaceService:PromptGamePassPurchase(jugador, pase:GetAttribute("Id"))
		end
	elseif tipo == "producto" then
		local producto = productos:FindFirstChild(nombre)
		if producto then
			MarketplaceService:PromptProductPurchase(jugador, producto:GetAttribute("Id"))
		end
	end
end)
`
        ),
      ];
    },
  },
};

/** Ordena los sistemas pedidos incluyendo dependencias. */
export function resolverDependencias(ids: string[]): string[] {
  const orden: string[] = [];
  const visitar = (id: string) => {
    const s = SISTEMAS[id];
    if (!s) throw new Error(`Sistema desconocido: ${id}. Disponibles: ${Object.keys(SISTEMAS).join(", ")}`);
    for (const d of s.depende) visitar(d);
    if (!orden.includes(id)) orden.push(id);
  };
  ids.forEach(visitar);
  return orden;
}
