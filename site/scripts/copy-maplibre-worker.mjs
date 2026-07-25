import { copyFile, mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const siteRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const workerSource = resolve(
  siteRoot,
  "node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs",
);
const sharedSource = resolve(
  siteRoot,
  "node_modules/maplibre-gl/dist/maplibre-gl-shared.mjs",
);
const workerDestination = resolve(
  siteRoot,
  "public/assets/maplibre-gl-worker.mjs",
);
const sharedDestination = resolve(
  siteRoot,
  "public/assets/maplibre-gl-shared.mjs",
);

await mkdir(dirname(workerDestination), { recursive: true });
await Promise.all([
  copyFile(workerSource, workerDestination),
  copyFile(sharedSource, sharedDestination),
]);
