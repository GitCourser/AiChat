import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const packageJson = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"));
const version = packageJson.version;

const cargoTomlPath = resolve(root, "src-tauri", "Cargo.toml");
const cargoToml = readFileSync(cargoTomlPath, "utf8");
const cargoTomlVersionPattern = /^(\[package\][\s\S]*?^version\s*=\s*)"[^"]*"/m;

if (!cargoTomlVersionPattern.test(cargoToml)) {
  throw new Error("Could not find [package].version in src-tauri/Cargo.toml");
}

writeFileSync(cargoTomlPath, cargoToml.replace(cargoTomlVersionPattern, `$1"${version}"`));

const cargoLockPath = resolve(root, "src-tauri", "Cargo.lock");
const cargoLock = readFileSync(cargoLockPath, "utf8");
const cargoLockVersionPattern = /(\[\[package\]\]\nname = "aichat"\nversion = )"[^"]*"/;

if (!cargoLockVersionPattern.test(cargoLock)) {
  throw new Error('Could not find [[package]] name = "aichat" in src-tauri/Cargo.lock');
}

writeFileSync(cargoLockPath, cargoLock.replace(cargoLockVersionPattern, `$1"${version}"`));

console.log(`Synced src-tauri/Cargo.toml and src-tauri/Cargo.lock to ${version}`);
