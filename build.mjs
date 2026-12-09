import * as esbuild from "esbuild";
import { cp, mkdir, rm, writeFile } from "node:fs/promises";

const watch = process.argv.includes("--watch");
const outdir = "dist";

await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });
await cp("static", outdir, { recursive: true });

const shared = {
  bundle: true,
  format: "iife",
  platform: "browser",
  target: "es2020",
  loader: { ".md": "text" },
  jsx: "automatic",
  sourcemap: watch ? "inline" : false,
  minify: !watch,
  define: { "process.env.NODE_ENV": JSON.stringify(watch ? "development" : "production") },
  logLevel: "info",
};

const stampBuild = {
  name: "stamp-build",
  setup(build) {
    build.onEnd(() => writeFile(`${outdir}/ui/build-id.txt`, String(Date.now())));
  },
};

const builds = [
  { ...shared, entryPoints: ["src/host/main.ts"], outfile: `${outdir}/host.js`, external: ["uxp", "aftereffects", "os", "fs"] },
  { ...shared, entryPoints: ["src/web/main.tsx"], outfile: `${outdir}/ui/app.js`, plugins: [stampBuild] },
];

if (watch) {
  for (const options of builds) await (await esbuild.context(options)).watch();
} else {
  await Promise.all(builds.map((options) => esbuild.build(options)));
}
