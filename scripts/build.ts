import { copyFile, writeFile } from "node:fs/promises";
import { build, transform, type BuildOptions } from "esbuild";
import { rollup } from "rollup";

const options = {
  entryPoints: ["src/index.ts"],
  bundle: true,
  platform: "neutral",
  target: "es2022",
  tsconfig: "tsconfig.json",
} satisfies BuildOptions;

await Promise.all([
  build({ ...options, format: "esm", outfile: "dist/index.mjs" }),
  build({ ...options, format: "cjs", outfile: "dist/index.js" }),
]);

const bundle = await rollup({ input: "dist/index.mjs" });
try {
  const { output: [umd] } = await bundle.generate({ format: "umd", name: "Contextbox", exports: "named" });
  const { code } = await transform(umd.code, { minify: true, target: options.target });
  await writeFile("dist/index.min.js", code);
} finally {
  await bundle.close();
}

const types = Bun.spawnSync(["node", "./node_modules/typescript/bin/tsc", "--emitDeclarationOnly", "-p", "tsconfig.json"], {
  stdout: "inherit",
  stderr: "inherit",
});
if (types.exitCode !== 0) {
  throw new Error(`TypeScript declaration build failed (exit ${types.exitCode})`);
}

// NodeNext needs format-specific declarations for the same exports.
await copyFile("dist/types/index.d.ts", "dist/types/index.d.mts");
