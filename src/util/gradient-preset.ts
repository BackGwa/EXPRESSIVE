export interface GradientStop {
  position: number;
  midpoint: number;
  color: number[];
  opacity: number;
}

export interface PresetPathSegment {
  matchName: string;
  index: number | null;
}

const HEAD = "00000003000000620000000900000000";
const DESCRIPTION = "00000001000000010000000000007800001e0000000000040001000101f401f43ff00000000000003ff000000000000000000000ffffffff";
const COLORS_HEADER =
  "db99000100070000ffffffff000078003f1a36e2eb1c432d3ff00000000000003ff00000000000003ff00000000000003ff00000000000000001000800000000000000000000000000000000000000010000000000000000000000000000000000000000000000000000000000000000000000000000000000000000";
const COLORS_MATCH_NAME = "ADBE Vector Grad Colors";
const PATH_END = "ADBE End of path sentinel";
const GROUP_END = "ADBE Group End";
const UNNAMED = "-_0_/-";
const MATCH_NAME_BYTES = 40;
const NOT_INDEXED = 0xffffffff;

function fromHex(hex: string): Uint8Array {
  return Uint8Array.from(hex.match(/../g)!, (byte) => parseInt(byte, 16));
}

function uint32(value: number): Uint8Array {
  const bytes = new Uint8Array(4);
  new DataView(bytes.buffer).setUint32(0, value);
  return bytes;
}

function join(parts: Uint8Array[]): Uint8Array {
  const joined = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    joined.set(part, offset);
    offset += part.length;
  }
  return joined;
}

function ascii(text: string): Uint8Array {
  return Uint8Array.from(text, (char) => char.charCodeAt(0));
}

function chunk(tag: string, body: Uint8Array): Uint8Array {
  return join([ascii(tag), uint32(body.length), body, new Uint8Array(body.length % 2)]);
}

function list(kind: string, children: Uint8Array[]): Uint8Array {
  return chunk("LIST", join([ascii(kind), ...children]));
}

function text(value: string): Uint8Array {
  return chunk("Utf8", new TextEncoder().encode(value));
}

function matchName(name: string): Uint8Array {
  const bytes = new Uint8Array(MATCH_NAME_BYTES);
  bytes.set(ascii(name));
  return chunk("tdmn", bytes);
}

function propertyPath(segments: PresetPathSegment[]): Uint8Array {
  return list("tdsp", [
    chunk("tdot", uint32(NOT_INDEXED)),
    chunk("tdpl", uint32(segments.length)),
    ...segments.map((segment) => list("tdsi", [chunk("tdix", uint32(segment.index ?? NOT_INDEXED)), matchName(segment.matchName)])),
  ]);
}

function decimal(value: number): string {
  return String(Math.round(value * 1e6) / 1e6);
}

function stopList(key: string, stops: number[][]): string {
  const entries = stops
    .map(
      (values, index) =>
        `<prop.pair>\n<key>Stop-${index}</key>\n<prop.list>\n<prop.pair>\n<key>${key}</key>\n<array>\n<array.type><float/></array.type>\n${values.map((value) => `<float>${decimal(value)}</float>\n`).join("")}</array>\n</prop.pair>\n</prop.list>\n</prop.pair>\n`,
    )
    .join("");
  return `<prop.list>\n<prop.pair>\n<key>Stops List</key>\n<prop.list>\n${entries}</prop.list>\n</prop.pair>\n<prop.pair>\n<key>Stops Size</key>\n<int type='unsigned' size='32'>${stops.length}</int>\n</prop.pair>\n</prop.list>\n`;
}

function gradientXml(stops: GradientStop[]): string {
  const colors = stops.map((stop) => [stop.position, stop.midpoint, stop.color[0]!, stop.color[1]!, stop.color[2]!, 1]);
  const opacities = stops.map((stop) => [stop.position, stop.midpoint, stop.opacity]);
  return `<?xml version='1.0'?>\n<prop.map version='4'>\n<prop.list>\n<prop.pair>\n<key>Gradient Color Data</key>\n<prop.list>\n<prop.pair>\n<key>Alpha Stops</key>\n${stopList("Stops Alpha", opacities)}</prop.pair>\n<prop.pair>\n<key>Color Stops</key>\n${stopList("Stops Color", colors)}</prop.pair>\n</prop.list>\n</prop.pair>\n<prop.pair>\n<key>Gradient Colors</key>\n<string>1.0</string>\n</prop.pair>\n</prop.list>\n</prop.map>\n`;
}

export function buildGradientPreset(path: PresetPathSegment[], groupName: string, stops: GradientStop[]): Uint8Array {
  const name = chunk("tdsn", text(groupName));
  const colors = list("GCst", [
    list("tdbs", [chunk("tdsb", uint32(1)), chunk("tdsn", text(UNNAMED)), chunk("tdb4", fromHex(COLORS_HEADER)), chunk("cdat", uint32(0))]),
    list("GCky", [text(gradientXml(stops))]),
  ]);
  const description = list("besc", [
    chunk("beso", fromHex(DESCRIPTION)),
    propertyPath(path),
    name,
    propertyPath([{ matchName: PATH_END, index: null }]),
    list("tdgp", [chunk("tdsb", uint32(1)), name, matchName(COLORS_MATCH_NAME), colors, matchName(GROUP_END)]),
  ]);
  return chunk("RIFX", join([ascii("FaFX"), chunk("head", fromHex(HEAD)), description]));
}
