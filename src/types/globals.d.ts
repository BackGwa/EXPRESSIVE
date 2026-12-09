declare function require(name: "aftereffects"): typeof import("aftereffects");
declare function require(name: "uxp"): typeof import("uxp");
declare function require(name: "os"): { platform(): string; homedir(): string };

declare module "*.md" {
  const content: string;
  export default content;
}

