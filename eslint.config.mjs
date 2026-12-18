import { defineConfig } from "eslint/config";
import obsidian from "eslint-plugin-obsidianmd";
import globals from "globals";

export default defineConfig([
  ...obsidian.configs.recommended,
  {
    languageOptions: {
      globals: globals.browser,
      parserOptions: {
        projectService: { allowDefaultProject: ["manifest.json"] },
        tsconfigRootDir: import.meta.dirname,
        extraFileExtensions: [".json"],
      },
    },
  },
]);
