import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const sourceRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "frontend",
  "src",
);

function isRelativeSpecifier(specifier) {
  return specifier.startsWith("./") || specifier.startsWith("../");
}

export async function resolve(specifier, context, nextResolve) {
  const mappedSpecifier = specifier.startsWith("@/")
    ? pathToFileURL(path.join(sourceRoot, specifier.slice(2))).href
    : specifier;

  try {
    return await nextResolve(mappedSpecifier, context);
  } catch (error) {
    if (
      error.code !== "ERR_MODULE_NOT_FOUND"
      || (!isRelativeSpecifier(specifier) && !specifier.startsWith("@/"))
      || path.extname(mappedSpecifier.split("?")[0])
    ) {
      throw error;
    }

    for (const extension of [".js", ".jsx"]) {
      try {
        return await nextResolve(`${mappedSpecifier}${extension}`, context);
      } catch (extensionError) {
        if (extensionError.code !== "ERR_MODULE_NOT_FOUND") {
          throw extensionError;
        }
      }
    }

    throw error;
  }
}
