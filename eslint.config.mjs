import js from "@eslint/js";
import { defineConfig } from "eslint/config";
import tseslint from "typescript-eslint";
import playwright from "eslint-plugin-playwright";

export default defineConfig(
  {
    ignores: [
      "node_modules/**",
      "evidence/**",
      "test-results/**",
      "playwright-report/**",
      "allure-results/**",
      "allure-report/**",
      "dist/**",
    ],
  },
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    files: ["**/*.ts"],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
      "@typescript-eslint/no-floating-promises": "error",
      "@typescript-eslint/await-thenable": "error",
      "@typescript-eslint/no-misused-promises": "error",
      eqeqeq: ["error", "always"],
      "no-console": ["warn", { allow: ["warn", "error"] }],
    },
  },
  {
    ...playwright.configs["flat/recommended"],
    files: ["tests/**/*.ts", "tasks/*/specs/**/*.ts"],
    rules: {
      ...playwright.configs["flat/recommended"].rules,
      // Convención de la Skill: los POMs exponen aserciones como expect*()/has*(); ScenarioFlow.run y CollectionFlow.collectCash aseveran por dentro.
      "playwright/expect-expect": [
        "error",
        { assertFunctionNames: ["run", "collectCash"], assertFunctionPatterns: ["^expect[A-Z]", "^has[A-Z]"] },
      ],
      // Los flujos dirigidos por datos necesitan condicionales; el estilo de espaciado no aporta
      "playwright/no-conditional-in-test": "off",
      "playwright/consistent-spacing-between-blocks": "off",
    },
  },
  {
    // Herramienta de exploración: vuelca información, no valida
    files: ["tests/explore/**/*.ts"],
    rules: { "playwright/expect-expect": "off" },
  },
  {
    // Scripts de línea de comandos: la salida por consola es su propósito
    files: ["scripts/**/*.ts"],
    rules: { "no-console": "off" },
  }
);
