import * as esbuild from "esbuild";
import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

const watch = process.argv.includes("--watch");
const outdir = "dist";

const MIT_TERMS = `Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;

await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });
await cp("static", outdir, { recursive: true });
await writeManifest();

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
  metafile: true,
};

const stampBuild = {
  name: "stamp-build",
  setup(build) {
    build.onEnd(() => writeFile(`${outdir}/ui/build-id.txt`, String(Date.now())));
  },
};

const builds = [
  { ...shared, entryPoints: ["src/host/main.ts"], outfile: `${outdir}/host.js`, external: ["uxp", "aftereffects", "os"] },
  { ...shared, entryPoints: ["src/web/main.tsx"], outfile: `${outdir}/ui/app.js`, plugins: [stampBuild] },
];

if (watch) {
  for (const options of builds) await (await esbuild.context(options)).watch();
} else {
  const results = await Promise.all(builds.map((options) => esbuild.build(options)));
  await writeNotices(results.flatMap((result) => Object.keys(result.metafile.inputs)));
}

function packageRoot(input) {
  const marker = "node_modules/";
  const at = input.lastIndexOf(marker);
  if (at < 0) return null;
  const rest = input.slice(at + marker.length).split("/");
  const depth = rest[0].startsWith("@") ? 2 : 1;
  return input.slice(0, at + marker.length) + rest.slice(0, depth).join("/");
}

function authorName(author) {
  return typeof author === "string" ? author : author?.name;
}

async function licenseText(root, manifest) {
  const file = (await readdir(root)).find((name) => /^(licen[cs]e|copying|notice)/i.test(name));
  if (file) return (await readFile(join(root, file), "utf8")).trim();
  const author = authorName(manifest.author);
  if (manifest.license !== "MIT" || !author) throw new Error(`No license file found for ${manifest.name} in ${root}`);
  const repository = typeof manifest.repository === "string" ? manifest.repository : manifest.repository?.url;
  return `This package does not include a license file. Its package.json declares the MIT license${repository ? ` and the source ${repository}` : ""}.\n\nCopyright (c) ${author}\n\n${MIT_TERMS}`;
}

async function writeNotices(inputs) {
  const roots = [...new Set(inputs.map(packageRoot).filter(Boolean))];
  const packages = [];
  for (const root of roots) {
    const manifest = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
    const text = await licenseText(root, manifest);
    packages.push({ name: manifest.name, version: manifest.version, license: manifest.license, text });
  }
  packages.sort((a, b) => a.name.localeCompare(b.name));
  const fonts = (await readFile("static/ui/fonts/OFL.txt", "utf8")).trim();
  const sections = [
    ...packages.map((entry) => `${entry.name} ${entry.version}\nLicense: ${entry.license}\n\n${entry.text}`),
    `Pretendard, Pretendard JP\nLicense: OFL-1.1\n\n${fonts}`,
  ];
  const separator = `\n\n${"=".repeat(72)}\n\n`;
  await writeFile(`${outdir}/THIRD_PARTY_NOTICES.txt`, `EXPRESSIVE includes the following third-party software.${separator}${sections.join(separator)}\n`);
}

async function writeManifest() {
  const { version } = JSON.parse(await readFile("package.json", "utf8"));
  const { manifestVersion, id, name, ...rest } = JSON.parse(await readFile("static/manifest.json", "utf8"));
  await writeFile(`${outdir}/manifest.json`, `${JSON.stringify({ manifestVersion, id, name, version, ...rest }, null, 2)}\n`);
}
