type Vector = number[];
type Matrix = number[];

interface GltfNode {
  children?: number[];
  mesh?: number;
  matrix?: number[];
  translation?: number[];
  rotation?: number[];
  scale?: number[];
}

interface GltfAccessor {
  count: number;
  min?: number[];
  max?: number[];
}

interface GltfPrimitive {
  attributes: Record<string, number>;
  indices?: number;
  mode?: number;
}

interface GltfMaterial {
  name?: string;
  pbrMetallicRoughness?: { baseColorFactor?: number[]; metallicFactor?: number; roughnessFactor?: number; baseColorTexture?: unknown };
  emissiveFactor?: number[];
  alphaMode?: string;
  doubleSided?: boolean;
}

interface Gltf {
  asset?: { version?: string; generator?: string };
  scene?: number;
  scenes?: Array<{ nodes?: number[] }>;
  nodes?: GltfNode[];
  meshes?: Array<{ primitives: GltfPrimitive[] }>;
  accessors?: GltfAccessor[];
  materials?: GltfMaterial[];
  animations?: Array<{ name?: string; samplers: Array<{ input: number }> }>;
}

export interface ModelInfo {
  gltf_version: string | null;
  generator: string | null;
  bounds: { min: Vector; max: Vector; size: Vector; center: Vector } | null;
  mesh_count: number;
  vertex_count: number;
  triangle_count: number;
  materials: Array<Record<string, unknown>>;
  animations: Array<{ name: string | null; duration: number }>;
}

const GLB_MAGIC = 0x46546c67;
const JSON_CHUNK = 0x4e4f534a;
const TRIANGLES = 4;
const IDENTITY: Matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

function round(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function multiply(a: Matrix, b: Matrix): Matrix {
  const result = new Array<number>(16).fill(0);
  for (let column = 0; column < 4; column++) {
    for (let row = 0; row < 4; row++) {
      for (let k = 0; k < 4; k++) result[column * 4 + row]! += a[k * 4 + row]! * b[column * 4 + k]!;
    }
  }
  return result;
}

function localMatrix(node: GltfNode): Matrix {
  if (node.matrix) return node.matrix;
  const [tx, ty, tz] = node.translation ?? [0, 0, 0];
  const [x, y, z, w] = node.rotation ?? [0, 0, 0, 1];
  const [sx, sy, sz] = node.scale ?? [1, 1, 1];
  return [
    (1 - 2 * (y! * y! + z! * z!)) * sx!,
    2 * (x! * y! + z! * w!) * sx!,
    2 * (x! * z! - y! * w!) * sx!,
    0,
    2 * (x! * y! - z! * w!) * sy!,
    (1 - 2 * (x! * x! + z! * z!)) * sy!,
    2 * (y! * z! + x! * w!) * sy!,
    0,
    2 * (x! * z! + y! * w!) * sz!,
    2 * (y! * z! - x! * w!) * sz!,
    (1 - 2 * (x! * x! + y! * y!)) * sz!,
    0,
    tx!,
    ty!,
    tz!,
    1,
  ];
}

function transform(matrix: Matrix, point: Vector): Vector {
  return [0, 1, 2].map((row) => matrix[row]! * point[0]! + matrix[4 + row]! * point[1]! + matrix[8 + row]! * point[2]! + matrix[12 + row]!);
}

function parseJson(bytes: ArrayBuffer): Gltf {
  const view = new DataView(bytes);
  if (bytes.byteLength >= 20 && view.getUint32(0, true) === GLB_MAGIC) {
    const length = view.getUint32(12, true);
    if (view.getUint32(16, true) !== JSON_CHUNK) throw new Error("The GLB file does not start with a JSON chunk.");
    return JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 20, length))) as Gltf;
  }
  return JSON.parse(new TextDecoder().decode(new Uint8Array(bytes))) as Gltf;
}

function measure(gltf: Gltf) {
  const nodes = gltf.nodes ?? [];
  const accessors = gltf.accessors ?? [];
  const meshes = gltf.meshes ?? [];
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  let vertices = 0;
  let triangles = 0;
  let meshCount = 0;
  const visit = (index: number, parent: Matrix): void => {
    const node = nodes[index];
    if (!node) return;
    const world = multiply(parent, localMatrix(node));
    const mesh = node.mesh === undefined ? undefined : meshes[node.mesh];
    if (mesh) meshCount += 1;
    for (const primitive of mesh?.primitives ?? []) {
      const positions = accessors[primitive.attributes.POSITION ?? -1];
      if (!positions) continue;
      vertices += positions.count;
      if ((primitive.mode ?? TRIANGLES) === TRIANGLES) triangles += Math.floor((primitive.indices === undefined ? positions.count : (accessors[primitive.indices]?.count ?? 0)) / 3);
      if (!positions.min || !positions.max) continue;
      for (let corner = 0; corner < 8; corner++) {
        const point = transform(world, [0, 1, 2].map((axis) => ((corner >> axis) & 1 ? positions.max![axis]! : positions.min![axis]!)));
        for (let axis = 0; axis < 3; axis++) {
          min[axis] = Math.min(min[axis]!, point[axis]!);
          max[axis] = Math.max(max[axis]!, point[axis]!);
        }
      }
    }
    for (const child of node.children ?? []) visit(child, world);
  };
  for (const root of gltf.scenes?.[gltf.scene ?? 0]?.nodes ?? []) visit(root, IDENTITY);
  const measured = Number.isFinite(min[0]);
  return {
    bounds: measured
      ? { min: min.map(round), max: max.map(round), size: max.map((value, axis) => round(value - min[axis]!)), center: max.map((value, axis) => round((value + min[axis]!) / 2)) }
      : null,
    mesh_count: meshCount,
    vertex_count: vertices,
    triangle_count: triangles,
  };
}

function describeMaterial(material: GltfMaterial): Record<string, unknown> {
  const pbr = material.pbrMetallicRoughness ?? {};
  return {
    name: material.name ?? null,
    base_color: (pbr.baseColorFactor ?? [1, 1, 1, 1]).map(round),
    metallic: round(pbr.metallicFactor ?? 1),
    roughness: round(pbr.roughnessFactor ?? 1),
    emissive: (material.emissiveFactor ?? [0, 0, 0]).map(round),
    textured: pbr.baseColorTexture !== undefined,
    alpha_mode: material.alphaMode ?? "OPAQUE",
    double_sided: material.doubleSided ?? false,
  };
}

export function readModelInfo(bytes: ArrayBuffer): ModelInfo {
  const gltf = parseJson(bytes);
  const accessors = gltf.accessors ?? [];
  return {
    gltf_version: gltf.asset?.version ?? null,
    generator: gltf.asset?.generator ?? null,
    ...measure(gltf),
    materials: (gltf.materials ?? []).map(describeMaterial),
    animations: (gltf.animations ?? []).map((animation) => ({
      name: animation.name ?? null,
      duration: round(Math.max(0, ...animation.samplers.map((sampler) => accessors[sampler.input]?.max?.[0] ?? 0))),
    })),
  };
}
