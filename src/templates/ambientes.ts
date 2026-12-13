// Presets de iluminación y atmósfera. Generan código Luau que se ejecuta en Studio.

interface Preset {
  descripcion: string;
  lighting: Record<string, string>; // valores ya en sintaxis Luau
  atmosfera?: Record<string, string>;
  bloom?: Record<string, string>;
  color?: Record<string, string>;
  rayos?: Record<string, string>;
}

const rgb = (r: number, g: number, b: number) => `Color3.fromRGB(${r}, ${g}, ${b})`;

export const AMBIENTES: Record<string, Preset> = {
  soleado: {
    descripcion: "Día brillante y alegre, ideal para cartoon, obby y simuladores.",
    lighting: { ClockTime: "13", Brightness: "3", Ambient: rgb(70, 70, 80), OutdoorAmbient: rgb(140, 140, 150), EnvironmentDiffuseScale: "1", EnvironmentSpecularScale: "1", GlobalShadows: "true", ExposureCompensation: "0" },
    atmosfera: { Density: "0.3", Offset: "0.1", Color: rgb(199, 220, 255), Decay: rgb(106, 140, 180), Glare: "0.2", Haze: "1" },
    bloom: { Intensity: "0.6", Size: "24", Threshold: "1.6" },
    color: { Brightness: "0.02", Contrast: "0.08", Saturation: "0.15", TintColor: rgb(255, 255, 255) },
    rayos: { Intensity: "0.08", Spread: "0.6" },
  },
  atardecer: {
    descripcion: "Luz cálida naranja, sombras largas. Aventuras y roleplay.",
    lighting: { ClockTime: "17.6", Brightness: "2.2", Ambient: rgb(90, 60, 50), OutdoorAmbient: rgb(150, 110, 90), EnvironmentDiffuseScale: "1", EnvironmentSpecularScale: "1", GlobalShadows: "true", ExposureCompensation: "0.1" },
    atmosfera: { Density: "0.38", Offset: "0.2", Color: rgb(255, 190, 150), Decay: rgb(170, 90, 80), Glare: "0.6", Haze: "2" },
    bloom: { Intensity: "0.8", Size: "30", Threshold: "1.3" },
    color: { Brightness: "0", Contrast: "0.12", Saturation: "0.1", TintColor: rgb(255, 236, 220) },
    rayos: { Intensity: "0.15", Spread: "0.8" },
  },
  noche: {
    descripcion: "Noche azulada con luna; buena para exploración tranquila.",
    lighting: { ClockTime: "0", Brightness: "1", Ambient: rgb(40, 45, 70), OutdoorAmbient: rgb(60, 70, 110), EnvironmentDiffuseScale: "0.6", EnvironmentSpecularScale: "0.6", GlobalShadows: "true", ExposureCompensation: "0.3" },
    atmosfera: { Density: "0.35", Offset: "0", Color: rgb(80, 95, 140), Decay: rgb(30, 35, 60), Glare: "0", Haze: "1.5" },
    bloom: { Intensity: "1", Size: "28", Threshold: "0.9" },
    color: { Brightness: "0", Contrast: "0.1", Saturation: "-0.1", TintColor: rgb(210, 220, 255) },
  },
  terror: {
    descripcion: "Oscuro, niebla densa y colores apagados. Juegos de miedo.",
    lighting: { ClockTime: "2", Brightness: "0.5", Ambient: rgb(15, 15, 20), OutdoorAmbient: rgb(25, 25, 30), EnvironmentDiffuseScale: "0.2", EnvironmentSpecularScale: "0.4", GlobalShadows: "true", ExposureCompensation: "-0.3" },
    atmosfera: { Density: "0.6", Offset: "0", Color: rgb(60, 60, 65), Decay: rgb(20, 20, 25), Glare: "0", Haze: "3" },
    bloom: { Intensity: "0.4", Size: "20", Threshold: "1.5" },
    color: { Brightness: "-0.05", Contrast: "0.2", Saturation: "-0.45", TintColor: rgb(220, 225, 235) },
  },
  neon: {
    descripcion: "Ciudad nocturna sci-fi con brillo intenso para materiales Neon.",
    lighting: { ClockTime: "22", Brightness: "1", Ambient: rgb(40, 20, 60), OutdoorAmbient: rgb(60, 40, 100), EnvironmentDiffuseScale: "0.8", EnvironmentSpecularScale: "1", GlobalShadows: "true", ExposureCompensation: "0.2" },
    atmosfera: { Density: "0.4", Offset: "0", Color: rgb(120, 60, 200), Decay: rgb(40, 10, 80), Glare: "0.3", Haze: "2" },
    bloom: { Intensity: "1.4", Size: "36", Threshold: "0.8" },
    color: { Brightness: "0", Contrast: "0.15", Saturation: "0.35", TintColor: rgb(235, 220, 255) },
  },
  cartoon: {
    descripcion: "Colores muy saturados, sin sombras duras. Público infantil.",
    lighting: { ClockTime: "12", Brightness: "2.5", Ambient: rgb(120, 120, 130), OutdoorAmbient: rgb(170, 170, 180), EnvironmentDiffuseScale: "0.5", EnvironmentSpecularScale: "0.2", GlobalShadows: "true", ExposureCompensation: "0.1" },
    atmosfera: { Density: "0.25", Offset: "0.25", Color: rgb(200, 230, 255), Decay: rgb(140, 190, 255), Glare: "0", Haze: "0.5" },
    bloom: { Intensity: "0.4", Size: "20", Threshold: "1.8" },
    color: { Brightness: "0.04", Contrast: "0.05", Saturation: "0.35", TintColor: rgb(255, 255, 255) },
  },
  invierno: {
    descripcion: "Luz fría y blanca, neblina suave. Mapas nevados.",
    lighting: { ClockTime: "11", Brightness: "2.6", Ambient: rgb(110, 120, 140), OutdoorAmbient: rgb(170, 180, 200), EnvironmentDiffuseScale: "1", EnvironmentSpecularScale: "1", GlobalShadows: "true", ExposureCompensation: "0.1" },
    atmosfera: { Density: "0.45", Offset: "0.15", Color: rgb(225, 235, 250), Decay: rgb(170, 190, 220), Glare: "0.1", Haze: "2" },
    bloom: { Intensity: "0.7", Size: "26", Threshold: "1.4" },
    color: { Brightness: "0.03", Contrast: "0.05", Saturation: "-0.15", TintColor: rgb(235, 245, 255) },
  },
};

function bloque(clase: string, props?: Record<string, string>) {
  if (!props) return `limpiar("${clase}")\n`;
  const asign = Object.entries(props)
    .map(([k, v]) => `\to.${k} = ${v}`)
    .join("\n");
  return `do\n\tlocal o = obtener("${clase}")\n${asign}\nend\n`;
}

export function codigoAmbiente(nombre: string, hora?: number): string {
  const p = AMBIENTES[nombre];
  if (!p) throw new Error(`Ambiente desconocido: ${nombre}. Disponibles: ${Object.keys(AMBIENTES).join(", ")}`);
  const lighting: Record<string, string> = { ...p.lighting, Technology: "Enum.Technology.Future" };
  if (hora !== undefined) lighting.ClockTime = String(hora);
  return `local L = game:GetService("Lighting")
local function obtener(clase)
	local o = L:FindFirstChildOfClass(clase)
	if not o then
		o = Instance.new(clase)
		o.Parent = L
	end
	return o
end
local function limpiar(clase)
	local o = L:FindFirstChildOfClass(clase)
	if o then o:Destroy() end
end
${Object.entries(lighting)
  .map(([k, v]) => `pcall(function() L.${k} = ${v} end)`)
  .join("\n")}
${bloque("Atmosphere", p.atmosfera)}${bloque("BloomEffect", p.bloom)}${bloque("ColorCorrectionEffect", p.color)}${bloque("SunRaysEffect", p.rayos)}obtener("Sky")
L:SetAttribute("MCP_Ambiente", "${nombre}")
return "Ambiente '${nombre}' aplicado"
`;
}
