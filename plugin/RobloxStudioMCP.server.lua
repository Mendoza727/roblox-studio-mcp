--[[
	Roblox Studio MCP – plugin puente
	Conecta Roblox Studio con el servidor MCP local (http://127.0.0.1:44755).
	Lo instala "npm run instalar-plugin"; el PO no necesita editarlo.
]]

local HttpService = game:GetService("HttpService")
local ChangeHistoryService = game:GetService("ChangeHistoryService")
local CollectionService = game:GetService("CollectionService")
local LogService = game:GetService("LogService")
local Selection = game:GetService("Selection")
local InsertService = game:GetService("InsertService")
local RunService = game:GetService("RunService")

local VERSION = "0.2.0"
local PUERTO = 44755

if RunService:IsRunning() then
	-- Dentro de una sesión de Play (servidor o cliente) el plugin no ejecuta comandos:
	-- solo reenvía la salida (Output) al MCP para que el asistente vea los errores del juego.
	local contexto = if RunService:IsClient() then "cliente" else "servidor"
	local URL = "http://127.0.0.1:" .. PUERTO .. "/play_log"
	local cola = {}
	local descartadas = 0
	local function agregar(mensaje: string, tipo: Enum.MessageType)
		if string.find(mensaje, "[Roblox MCP]", 1, true) then
			return
		end
		if #cola >= 400 then
			descartadas += 1
			return
		end
		table.insert(cola, { tipo = (string.gsub(tipo.Name, "Message", "")), mensaje = string.sub(mensaje, 1, 2000) })
	end
	local function enviar(extra)
		local lote = cola
		cola = {}
		local cuerpo = { contexto = contexto, lineas = lote, descartadas = descartadas }
		descartadas = 0
		for k, v in pairs(extra or {}) do
			cuerpo[k] = v
		end
		local ok, json = pcall(HttpService.JSONEncode, HttpService, cuerpo)
		if ok then
			pcall(HttpService.RequestAsync, HttpService, {
				Url = URL,
				Method = "POST",
				Headers = { ["Content-Type"] = "application/json" },
				Body = json,
			})
		end
	end
	-- Lo que se imprimió antes de que cargara el plugin (errores de arranque) y lo que venga después
	for _, h in ipairs(LogService:GetLogHistory()) do
		agregar(h.message, h.messageType)
	end
	LogService.MessageOut:Connect(agregar)
	task.spawn(function()
		enviar({ inicio = true, lugar = game.Name })
		while true do
			task.wait(0.5)
			if #cola > 0 or descartadas > 0 then
				enviar()
			end
		end
	end)
	plugin.Unloading:Connect(function()
		enviar({ fin = true })
	end)
	return
end
local BASE = "http://127.0.0.1:" .. PUERTO

-------------------------------------------------------------------------------
-- Interfaz del plugin
-------------------------------------------------------------------------------
local toolbar = plugin:CreateToolbar("Roblox MCP")
local boton = toolbar:CreateButton("Conectar MCP", "Conecta Studio con el asistente de IA (MCP)", "rbxasset://textures/StudioToolbox/AssetPreview/play.png")
boton.ClickableWhenViewportHidden = true

local activo = plugin:GetSetting("MCP_Activo")
if activo == nil then
	activo = true
end
boton:SetActive(activo)

local function log(...)
	print("[Roblox MCP]", ...)
end

-------------------------------------------------------------------------------
-- Rutas
-------------------------------------------------------------------------------
local function separar(ruta)
	local partes = {}
	if type(ruta) == "table" then
		return ruta
	end
	for p in string.gmatch(ruta, "[^%.]+") do
		table.insert(partes, p)
	end
	if partes[1] == "game" then
		table.remove(partes, 1)
	end
	return partes
end

local function servicio(nombre)
	if nombre == "workspace" then
		return workspace
	end
	local ok, s = pcall(game.GetService, game, nombre)
	if ok and s then
		return s
	end
	return game:FindFirstChild(nombre)
end

local function resolver(ruta, crearCarpetas)
	if ruta == nil or ruta == "" or ruta == "game" then
		return game
	end
	local partes = separar(ruta)
	local actual = servicio(partes[1])
	if not actual then
		error("No existe el servicio '" .. tostring(partes[1]) .. "'")
	end
	for i = 2, #partes do
		local hijo = actual:FindFirstChild(partes[i])
		if not hijo then
			if crearCarpetas then
				hijo = Instance.new("Folder")
				hijo.Name = partes[i]
				hijo.Parent = actual
			else
				error("No se encontró '" .. partes[i] .. "' dentro de " .. actual:GetFullName())
			end
		end
		actual = hijo
	end
	return actual
end

-------------------------------------------------------------------------------
-- Conversión de valores JSON <-> Roblox
-------------------------------------------------------------------------------
local function color(v)
	if type(v) == "string" then
		if string.sub(v, 1, 1) == "#" then
			return Color3.fromHex(v)
		end
		return BrickColor.new(v).Color
	end
	if v[1] > 1 or v[2] > 1 or v[3] > 1 then
		return Color3.fromRGB(v[1], v[2], v[3])
	end
	return Color3.new(v[1], v[2], v[3])
end

local function enumDesde(texto, tipoEnum)
	local partes = separar(texto)
	if partes[1] == "Enum" then
		table.remove(partes, 1)
	end
	if #partes == 2 then
		return Enum[partes[1]][partes[2]]
	end
	if tipoEnum then
		for _, item in ipairs(tipoEnum:GetEnumItems()) do
			if item.Name == partes[1] then
				return item
			end
		end
	end
	error("Enum inválido: " .. texto)
end

local function cframe(v)
	if v.position or v.rotation then
		local p = v.position or { 0, 0, 0 }
		local r = v.rotation or { 0, 0, 0 }
		return CFrame.new(p[1], p[2], p[3]) * CFrame.fromOrientation(math.rad(r[1]), math.rad(r[2]), math.rad(r[3]))
	end
	if v.lookAt then
		local p, l = v.from, v.lookAt
		return CFrame.lookAt(Vector3.new(p[1], p[2], p[3]), Vector3.new(l[1], l[2], l[3]))
	end
	return CFrame.new(table.unpack(v))
end

local CONVERTIR = {
	Vector3 = function(v) return Vector3.new(v[1], v[2], v[3]) end,
	Vector2 = function(v) return Vector2.new(v[1], v[2]) end,
	Color3 = color,
	BrickColor = function(v) return BrickColor.new(v) end,
	CFrame = cframe,
	UDim2 = function(v) return UDim2.new(v[1], v[2], v[3], v[4]) end,
	UDim = function(v) return UDim.new(v[1], v[2]) end,
	NumberRange = function(v) return NumberRange.new(v[1], v[2] or v[1]) end,
	Rect = function(v) return Rect.new(v[1], v[2], v[3], v[4]) end,
	EnumItem = function(v) return enumDesde(v) end,
	Instance = function(v) return resolver(v) end,
	Font = function(v)
		return Font.new(v.family or v[1], v.weight and Enum.FontWeight[v.weight] or Enum.FontWeight.Regular, v.style and Enum.FontStyle[v.style] or Enum.FontStyle.Normal)
	end,
	NumberSequence = function(v)
		if type(v) == "number" then
			return NumberSequence.new(v)
		end
		local puntos = {}
		for _, k in ipairs(v) do
			table.insert(puntos, NumberSequenceKeypoint.new(k[1], k[2]))
		end
		return NumberSequence.new(puntos)
	end,
	ColorSequence = function(v)
		if type(v) == "string" or type(v[1]) == "number" then
			return ColorSequence.new(color(v))
		end
		local puntos = {}
		for _, k in ipairs(v) do
			table.insert(puntos, ColorSequenceKeypoint.new(k[1], color(k[2])))
		end
		return ColorSequence.new(puntos)
	end,
}

-- Convierte un valor JSON al tipo Roblox, usando el valor actual de la propiedad como pista.
local function decodificar(valor, actual)
	if type(valor) == "table" and valor["$type"] then
		local f = CONVERTIR[valor["$type"]]
		if not f then
			error("Tipo no soportado: " .. tostring(valor["$type"]))
		end
		return f(valor.value)
	end
	local tipo = typeof(actual)
	if tipo == "EnumItem" and type(valor) == "string" then
		return enumDesde(valor, actual.EnumType)
	end
	if tipo == "Instance" and type(valor) == "string" then
		return resolver(valor)
	end
	if CONVERTIR[tipo] and (type(valor) == "table" or (type(valor) == "string" and (tipo == "Color3" or tipo == "BrickColor"))) then
		return CONVERTIR[tipo](valor)
	end
	if type(valor) == "string" and string.sub(valor, 1, 5) == "Enum." then
		return enumDesde(valor)
	end
	return valor
end

local function redondo(n)
	return math.floor(n * 1000 + 0.5) / 1000
end

local function codificar(v)
	local t = typeof(v)
	if t == "Vector3" then
		return { redondo(v.X), redondo(v.Y), redondo(v.Z) }
	elseif t == "Vector2" then
		return { redondo(v.X), redondo(v.Y) }
	elseif t == "Color3" then
		return "#" .. v:ToHex()
	elseif t == "BrickColor" then
		return v.Name
	elseif t == "EnumItem" then
		return tostring(v)
	elseif t == "CFrame" then
		local rx, ry, rz = v:ToOrientation()
		return { position = codificar(v.Position), rotation = { redondo(math.deg(rx)), redondo(math.deg(ry)), redondo(math.deg(rz)) } }
	elseif t == "UDim2" then
		return { v.X.Scale, v.X.Offset, v.Y.Scale, v.Y.Offset }
	elseif t == "UDim" then
		return { v.Scale, v.Offset }
	elseif t == "Instance" then
		return v:GetFullName()
	elseif t == "number" then
		return redondo(v)
	elseif t == "string" or t == "boolean" or t == "nil" then
		return v
	end
	return tostring(v)
end

-------------------------------------------------------------------------------
-- Operaciones sobre instancias
-------------------------------------------------------------------------------
local function asignarPropiedades(inst, props)
	local errores = {}
	if not props then
		return errores
	end
	-- Parent al final para evitar replicar objetos incompletos
	local padre = props.Parent
	for nombre, valor in pairs(props) do
		if nombre ~= "Parent" then
			local ok, err = pcall(function()
				local actual = nil
				pcall(function()
					actual = inst[nombre]
				end)
				inst[nombre] = decodificar(valor, actual)
			end)
			if not ok then
				table.insert(errores, nombre .. ": " .. tostring(err))
			end
		end
	end
	if padre ~= nil then
		local ok, err = pcall(function()
			inst.Parent = resolver(padre)
		end)
		if not ok then
			table.insert(errores, "Parent: " .. tostring(err))
		end
	end
	return errores
end

local function asignarAtributos(inst, attrs, soloSiFalta)
	local errores = {}
	for nombre, valor in pairs(attrs or {}) do
		if not (soloSiFalta and inst:GetAttribute(nombre) ~= nil) then
			local ok, err = pcall(function()
				if valor == "__borrar__" then
					inst:SetAttribute(nombre, nil)
				elseif type(valor) == "table" and not valor["$type"] and #valor == 3 then
					inst:SetAttribute(nombre, Vector3.new(valor[1], valor[2], valor[3]))
				else
					inst:SetAttribute(nombre, decodificar(valor, nil))
				end
			end)
			if not ok then
				table.insert(errores, "atributo " .. nombre .. ": " .. tostring(err))
			end
		end
	end
	return errores
end

local function crear(spec, padre, resumen, nivel)
	local existente = padre:FindFirstChild(spec.name)
	local inst
	if existente and spec.reemplazar then
		existente:Destroy()
		existente = nil
	end
	if existente and spec.reemplazar == false then
		inst = existente
		for _, e in ipairs(asignarAtributos(inst, spec.attributes, true)) do
			table.insert(resumen.advertencias, inst:GetFullName() .. " " .. e)
		end
	else
		inst = Instance.new(spec.className)
		inst.Name = spec.name
		if spec.source and inst:IsA("LuaSourceContainer") then
			inst.Source = spec.source
		end
		for _, e in ipairs(asignarPropiedades(inst, spec.properties)) do
			table.insert(resumen.advertencias, spec.name .. " " .. e)
		end
		for _, e in ipairs(asignarAtributos(inst, spec.attributes, false)) do
			table.insert(resumen.advertencias, spec.name .. " " .. e)
		end
		for _, tag in ipairs(spec.tags or {}) do
			CollectionService:AddTag(inst, tag)
		end
	end
	if inst.Parent ~= padre and not (spec.properties and spec.properties.Parent) then
		inst.Parent = padre
	end
	for _, hijo in ipairs(spec.children or {}) do
		crear(hijo, inst, resumen, (nivel or 0) + 1)
	end
	resumen.creadas += 1
	if (nivel or 0) == 0 then
		table.insert(resumen.rutas, inst:GetFullName())
	end
	return inst
end

local function arbol(inst, profundidad, maxHijos)
	local nodo = { name = inst.Name, className = inst.ClassName }
	local hijos = inst:GetChildren()
	nodo.childCount = #hijos
	local etiquetas = CollectionService:GetTags(inst)
	if #etiquetas > 0 then
		nodo.tags = etiquetas
	end
	if profundidad > 0 and #hijos > 0 then
		nodo.children = {}
		for i, h in ipairs(hijos) do
			if i > maxHijos then
				table.insert(nodo.children, { name = "…", className = "(" .. (#hijos - maxHijos) .. " más)" })
				break
			end
			table.insert(nodo.children, arbol(h, profundidad - 1, maxHijos))
		end
	end
	return nodo
end

local PROPS_COMUNES = {
	"Name", "ClassName", "Parent", "Position", "Size", "CFrame", "Orientation", "Color", "BrickColor", "Material",
	"Transparency", "Anchored", "CanCollide", "CanTouch", "Shape", "Value", "Text", "TextColor3", "BackgroundColor3",
	"Visible", "Enabled", "Disabled", "RunContext", "PrimaryPart", "WalkSpeed", "JumpPower", "Health", "MaxHealth",
	"Brightness", "Range", "ClockTime", "Ambient", "OutdoorAmbient", "FogEnd", "FogColor", "Density", "Offset", "Haze",
	"SoundId", "Volume", "Looped", "Playing", "Texture", "Image", "MeshId", "TextureID", "Locked", "Archivable",
}

local function leerPropiedades(inst, nombres)
	local res = {}
	for _, n in ipairs(nombres or PROPS_COMUNES) do
		local ok, v = pcall(function()
			return inst[n]
		end)
		if ok and v ~= nil then
			res[n] = codificar(v)
		end
	end
	local attrs = {}
	for k, v in pairs(inst:GetAttributes()) do
		attrs[k] = codificar(v)
	end
	if next(attrs) then
		res.Atributos = attrs
	end
	local tags = CollectionService:GetTags(inst)
	if #tags > 0 then
		res.Etiquetas = tags
	end
	if inst:IsA("LuaSourceContainer") then
		res.LineasDeCodigo = select(2, string.gsub(inst.Source, "\n", "")) + 1
	end
	if inst:IsA("Model") then
		local ok, cf, tam = pcall(inst.GetBoundingBox, inst)
		if ok then
			res.CajaPosicion = codificar(cf.Position)
			res.CajaTamano = codificar(tam)
		end
	end
	return res
end

-------------------------------------------------------------------------------
-- Terreno
-------------------------------------------------------------------------------
local function material(nombre)
	return enumDesde(nombre or "Grass", Enum.Material)
end

local function terreno(p)
	local t = workspace.Terrain
	local op = p.op
	if op == "limpiar" then
		t:Clear()
		return "Terreno limpiado"
	elseif op == "bloque" then
		t:FillBlock(cframe(p.cframe or { position = p.posicion }), CONVERTIR.Vector3(p.tamano), material(p.material))
		return "Bloque de terreno creado"
	elseif op == "esfera" then
		t:FillBall(CONVERTIR.Vector3(p.posicion), p.radio, material(p.material))
		return "Esfera de terreno creada"
	elseif op == "cilindro" then
		t:FillCylinder(cframe(p.cframe or { position = p.posicion }), p.altura, p.radio, material(p.material))
		return "Cilindro de terreno creado"
	elseif op == "agua" then
		local tam = p.tamano or { 512, 8, 512 }
		local pos = p.posicion or { 0, -4, 0 }
		t:FillBlock(CFrame.new(pos[1], pos[2], pos[3]), Vector3.new(tam[1], tam[2], tam[3]), Enum.Material.Water)
		return "Agua creada"
	elseif op == "generar" then
		-- Paisaje procedural: colinas con capas de materiales, opcionalmente isla con agua.
		local ancho = p.tamano or 512
		local alturaMax = p.altura_max or 40
		local escala = p.escala or 120
		local celda = 8
		local semilla = p.semilla or math.random(1, 10000)
		local centro = CONVERTIR.Vector3(p.centro or { 0, 0, 0 })
		local esIsla = p.forma == "isla"
		local nivelAgua = p.nivel_agua or (esIsla and 6 or nil)
		local superficie = material(p.material_superficie or "Grass")
		local roca = material(p.material_base or "Rock")
		local arena = material(p.material_orilla or "Sand")
		local mitad = ancho / 2
		local n = 0
		for x = -mitad, mitad - celda, celda do
			for z = -mitad, mitad - celda, celda do
				local h = (math.noise((x + semilla) / escala, (z - semilla) / escala, semilla * 0.01) + 0.5)
				h += 0.35 * math.noise((x + semilla) / (escala / 3), (z + semilla) / (escala / 3), 1.7)
				h = math.clamp(h, 0, 1.4) * alturaMax
				if esIsla then
					local d = math.sqrt(x * x + z * z) / mitad
					h = h * math.clamp(1.25 - d * d * 1.6, 0, 1) + (1 - d) * 8 - 6
				end
				h = math.max(h, 2)
				local px, pz = centro.X + x + celda / 2, centro.Z + z + celda / 2
				local base = centro.Y - 8
				t:FillBlock(CFrame.new(px, base + (h - 2) / 2, pz), Vector3.new(celda, h + 6, celda), roca)
				local mat = superficie
				if nivelAgua and h < nivelAgua + 2 then
					mat = arena
				elseif h > alturaMax * 1.05 then
					mat = roca
				end
				t:FillBlock(CFrame.new(px, base + h + 1, pz), Vector3.new(celda, 4, celda), mat)
				n += 1
			end
			if n % 512 == 0 then
				task.wait()
			end
		end
		if nivelAgua then
			local alto = nivelAgua + 10
			t:FillBlock(CFrame.new(centro.X, centro.Y - 8 + alto / 2 - 2, centro.Z), Vector3.new(ancho * 1.5, alto, ancho * 1.5), Enum.Material.Water)
		end
		return string.format("Terreno generado (%d columnas, semilla %d)", n, semilla)
	end
	error("Operación de terreno desconocida: " .. tostring(op))
end

-------------------------------------------------------------------------------
-- Ejecutar código Luau (lo escribe el asistente, nunca el PO)
-------------------------------------------------------------------------------
local function ejecutarLuau(codigo)
	local fn, err = loadstring(codigo)
	if not fn then
		error("Error de sintaxis: " .. tostring(err))
	end
	local salida = {}
	local function capturar(prefijo)
		return function(...)
			local partes = {}
			for i = 1, select("#", ...) do
				table.insert(partes, tostring((select(i, ...))))
			end
			table.insert(salida, prefijo .. table.concat(partes, " "))
		end
	end
	local env = setmetatable({ print = capturar(""), warn = capturar("⚠ ") }, { __index = getfenv() })
	setfenv(fn, env)
	local resultados = table.pack(pcall(fn))
	if not resultados[1] then
		error("Error en ejecución: " .. tostring(resultados[2]) .. (#salida > 0 and ("\nSalida:\n" .. table.concat(salida, "\n")) or ""))
	end
	local retorno = {}
	for i = 2, resultados.n do
		table.insert(retorno, codificar(resultados[i]))
	end
	return { salida = salida, retorno = retorno }
end

-------------------------------------------------------------------------------
-- Despachador de comandos
-------------------------------------------------------------------------------
local MUTAN = {
	crear = true, modificar = true, eliminar = true, ejecutar_luau = true, terreno = true, insertar_asset = true, clonar = true,
}

local COMANDOS = {}

function COMANDOS.ping()
	return { lugar = game.Name, placeId = game.PlaceId, version = VERSION }
end

function COMANDOS.arbol(p)
	return arbol(resolver(p.ruta or "Workspace"), p.profundidad or 2, p.max_hijos or 60)
end

function COMANDOS.propiedades(p)
	return leerPropiedades(resolver(p.ruta), p.propiedades)
end

function COMANDOS.leer_script(p)
	local s = resolver(p.ruta)
	if not s:IsA("LuaSourceContainer") then
		error(p.ruta .. " no es un script")
	end
	return { clase = s.ClassName, codigo = s.Source }
end

function COMANDOS.buscar(p)
	local raiz = resolver(p.ruta or "game")
	local res = {}
	local limite = p.limite or 100
	local function coincide(inst)
		if p.clase and not inst:IsA(p.clase) then
			return false
		end
		if p.nombre and not string.find(string.lower(inst.Name), string.lower(p.nombre), 1, true) then
			return false
		end
		if p.etiqueta and not CollectionService:HasTag(inst, p.etiqueta) then
			return false
		end
		return true
	end
	local lista = p.etiqueta and CollectionService:GetTagged(p.etiqueta) or raiz:GetDescendants()
	for _, inst in ipairs(lista) do
		if (inst == raiz or inst:IsDescendantOf(raiz)) and coincide(inst) then
			table.insert(res, { ruta = inst:GetFullName(), clase = inst.ClassName })
			if #res >= limite then
				break
			end
		end
	end
	return res
end

function COMANDOS.crear(p)
	local resumen = { creadas = 0, rutas = {}, advertencias = {} }
	for _, spec in ipairs(p.instancias) do
		local padre = resolver(spec.parent or "Workspace", true)
		crear(spec, padre, resumen)
	end
	return resumen
end

function COMANDOS.modificar(p)
	local resultados = {}
	for _, cambio in ipairs(p.cambios) do
		local ok, err = pcall(function()
			local inst = resolver(cambio.ruta)
			local errores = asignarPropiedades(inst, cambio.propiedades)
			for _, e in ipairs(asignarAtributos(inst, cambio.atributos, false)) do
				table.insert(errores, e)
			end
			for _, tag in ipairs(cambio.agregar_etiquetas or {}) do
				CollectionService:AddTag(inst, tag)
			end
			for _, tag in ipairs(cambio.quitar_etiquetas or {}) do
				CollectionService:RemoveTag(inst, tag)
			end
			if cambio.codigo then
				if not inst:IsA("LuaSourceContainer") then
					error("no es un script")
				end
				inst.Source = cambio.codigo
			end
			table.insert(resultados, { ruta = inst:GetFullName(), errores = errores })
		end)
		if not ok then
			table.insert(resultados, { ruta = cambio.ruta, errores = { tostring(err) } })
		end
	end
	return resultados
end

function COMANDOS.eliminar(p)
	local eliminadas = {}
	for _, ruta in ipairs(p.rutas) do
		local inst = resolver(ruta)
		if inst == game or inst.Parent == game then
			error("No se puede eliminar un servicio: " .. ruta)
		end
		inst:Destroy()
		table.insert(eliminadas, ruta)
	end
	return eliminadas
end

function COMANDOS.clonar(p)
	local original = resolver(p.ruta)
	local rutas = {}
	for i = 1, p.cantidad or 1 do
		local copia = original:Clone()
		if p.nombre then
			copia.Name = p.cantidad and p.cantidad > 1 and (p.nombre .. i) or p.nombre
		end
		copia.Parent = p.destino and resolver(p.destino, true) or original.Parent
		if p.desplazamiento then
			local d = CONVERTIR.Vector3(p.desplazamiento) * i
			if copia:IsA("PVInstance") then
				copia:PivotTo(copia:GetPivot() + d)
			end
		end
		table.insert(rutas, copia:GetFullName())
	end
	return rutas
end

function COMANDOS.ejecutar_luau(p)
	return ejecutarLuau(p.codigo)
end

function COMANDOS.terreno(p)
	return terreno(p)
end

function COMANDOS.insertar_asset(p)
	local id = tonumber(p.asset_id)
	local objetos
	local ok = pcall(function()
		local modelo = InsertService:LoadAsset(id)
		objetos = modelo:GetChildren()
	end)
	if not ok then
		objetos = game:GetObjects("rbxassetid://" .. id)
	end
	local padre = resolver(p.padre or "Workspace", true)
	local rutas = {}
	for _, o in ipairs(objetos) do
		if p.nombre then
			o.Name = p.nombre
		end
		o.Parent = padre
		if p.posicion and o:IsA("PVInstance") then
			o:PivotTo(CFrame.new(CONVERTIR.Vector3(p.posicion)))
		end
		table.insert(rutas, o:GetFullName())
	end
	return rutas
end

function COMANDOS.salida(p)
	local historial = LogService:GetLogHistory()
	local res = {}
	local desde = math.max(1, #historial - (p.lineas or 50) + 1)
	for i = desde, #historial do
		local h = historial[i]
		local tipo = h.messageType.Name
		if not p.solo_errores or tipo == "MessageError" or tipo == "MessageWarning" then
			table.insert(res, string.format("[%s] %s", string.gsub(tipo, "Message", ""), h.message))
		end
	end
	return res
end

function COMANDOS.seleccion()
	local res = {}
	for _, inst in ipairs(Selection:Get()) do
		table.insert(res, inst:GetFullName())
	end
	return res
end

function COMANDOS.seleccionar(p)
	local insts = {}
	for _, ruta in ipairs(p.rutas) do
		table.insert(insts, resolver(ruta))
	end
	Selection:Set(insts)
	return #insts
end

local function despachar(cmd)
	local f = COMANDOS[cmd.type]
	if not f then
		error("Comando desconocido: " .. tostring(cmd.type))
	end
	if MUTAN[cmd.type] then
		local grabacion = ChangeHistoryService:TryBeginRecording("MCP: " .. cmd.type)
		local ok, res = pcall(f, cmd.payload or {})
		if grabacion then
			ChangeHistoryService:FinishRecording(grabacion, ok and Enum.FinishRecordingOperation.Commit or Enum.FinishRecordingOperation.Cancel)
		end
		if not ok then
			error(res, 0)
		end
		return res
	end
	return f(cmd.payload or {})
end

-------------------------------------------------------------------------------
-- Bucle de conexión (long polling)
-------------------------------------------------------------------------------
local enBucle = false
local avisadoDesconectado = false

local function responder(id, ok, resultado)
	local cuerpo = { id = id, ok = ok }
	if ok then
		cuerpo.result = resultado
	else
		cuerpo.error = tostring(resultado)
	end
	local exito, json = pcall(HttpService.JSONEncode, HttpService, cuerpo)
	if not exito then
		json = HttpService:JSONEncode({ id = id, ok = false, error = "No se pudo serializar el resultado: " .. tostring(json) })
	end
	pcall(HttpService.RequestAsync, HttpService, {
		Url = BASE .. "/result",
		Method = "POST",
		Headers = { ["Content-Type"] = "application/json" },
		Body = json,
	})
end

local function bucle()
	if enBucle then
		return
	end
	enBucle = true
	log("Conectando con el servidor MCP en " .. BASE .. " ...")
	while activo do
		local ok, res = pcall(HttpService.RequestAsync, HttpService, {
			Url = string.format("%s/poll?place=%s&placeId=%d", BASE, HttpService:UrlEncode(game.Name), game.PlaceId),
			Method = "GET",
		})
		if ok and res.StatusCode == 200 then
			if avisadoDesconectado then
				log("Conectado ✔")
				avisadoDesconectado = false
			end
			local cmd = HttpService:JSONDecode(res.Body)
			local exito, resultado = pcall(despachar, cmd)
			responder(cmd.id, exito, resultado)
		elseif ok and res.StatusCode == 204 then
			if avisadoDesconectado then
				log("Conectado ✔")
				avisadoDesconectado = false
			end
		else
			if not avisadoDesconectado then
				log("Servidor MCP no disponible; reintentando en segundo plano. (Abre tu asistente con el MCP 'roblox-studio' activo)")
				avisadoDesconectado = true
			end
			task.wait(3)
		end
	end
	enBucle = false
	log("Desconectado")
end

boton.Click:Connect(function()
	activo = not activo
	plugin:SetSetting("MCP_Activo", activo)
	boton:SetActive(activo)
	if activo then
		task.spawn(bucle)
	end
end)

if activo then
	task.spawn(bucle)
end
