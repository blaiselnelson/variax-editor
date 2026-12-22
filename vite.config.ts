import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

// The build is one self-contained HTML file, so it keeps working from a disk
// with no server and no installation.
export default defineConfig({ plugins: [viteSingleFile()] });
