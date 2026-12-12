import { createRequire, isBuiltin } from "node:module";
import { runInNewContext } from "node:vm";
import { build, type BuildOptions } from "esbuild";
import { expect, it } from "vitest";

const require = createRequire(import.meta.url);
const bundleOptions: BuildOptions = require("../esbuild.js");

it("loads the production extension bundle without installed dependencies", async () => {
  const { outputFiles } = await build({ ...bundleOptions, write: false, logLevel: "silent" });
  const bundle = outputFiles.find(({ path }) => path.endsWith("extension.js"));
  expect(bundle).toBeDefined();

  const module = { exports: { activate: undefined } };
  runInNewContext(bundle!.text, {
    module,
    exports: module.exports,
    require(id: string) {
      if (id === "vscode") return { TreeItem: class {} };
      if (isBuiltin(id)) return require(id);
      throw new Error(`The extension bundle tried to load an unbundled module: ${id}`);
    }
  }, bundle!.path);

  expect(module.exports.activate).toBeTypeOf("function");
});
