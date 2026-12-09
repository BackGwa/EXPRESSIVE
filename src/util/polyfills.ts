class Utf8Encoder {
  readonly encoding = "utf-8";

  encode(input = ""): Uint8Array {
    const bytes: number[] = [];
    for (const char of input) {
      const code = char.codePointAt(0)!;
      if (code < 0x80) bytes.push(code);
      else if (code < 0x800) bytes.push(0xc0 | (code >> 6), 0x80 | (code & 63));
      else if (code < 0x10000) bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63));
      else bytes.push(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 63), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63));
    }
    return new Uint8Array(bytes);
  }
}

function sequenceLength(first: number): number {
  if (first >= 0xf0) return 4;
  if (first >= 0xe0) return 3;
  if (first >= 0xc0) return 2;
  return 1;
}

class Utf8Decoder {
  readonly encoding = "utf-8";
  private pending: number[] = [];

  decode(input?: ArrayBuffer | ArrayBufferView, options?: { stream?: boolean }): string {
    const incoming = input === undefined ? [] : Array.from(toBytes(input));
    const bytes = this.pending.concat(incoming);
    this.pending = [];
    let output = "";
    let i = 0;
    while (i < bytes.length) {
      const first = bytes[i]!;
      const length = sequenceLength(first);
      if (i + length > bytes.length) {
        if (options?.stream) {
          this.pending = bytes.slice(i);
          break;
        }
        output += "�";
        break;
      }
      let code = length === 1 ? first : first & (0xff >> (length + 1));
      for (let k = 1; k < length; k++) code = (code << 6) | (bytes[i + k]! & 63);
      output += String.fromCodePoint(length === 1 && first >= 0x80 ? 0xfffd : code);
      i += length;
    }
    return output;
  }
}

function toBytes(input: ArrayBuffer | ArrayBufferView): Uint8Array {
  return input instanceof ArrayBuffer ? new Uint8Array(input) : new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
}

export function installPolyfills(): void {
  const scope = globalThis as Record<string, unknown>;
  if (typeof scope.TextEncoder === "undefined") scope.TextEncoder = Utf8Encoder;
  if (typeof scope.TextDecoder === "undefined") scope.TextDecoder = Utf8Decoder;
}
