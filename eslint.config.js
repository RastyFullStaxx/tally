import js from "@eslint/js"
import globals from "globals"
import reactHooks from "eslint-plugin-react-hooks"
import reactRefresh from "eslint-plugin-react-refresh"
import tseslint from "typescript-eslint"
import { defineConfig, globalIgnores } from "eslint/config"

/** What a folder may not import, so the layers in docs/architecture.md stay layers. */
const only = (folder, group, message) => ({ files: [`src/${folder}/**`], rules: { "no-restricted-imports": ["error", { patterns: [{ group, message }] }] } })

export default defineConfig([
  globalIgnores(["dist"]),
  {
    files: ["**/*.{ts,tsx}"],
    extends: [js.configs.recommended, tseslint.configs.recommended, reactHooks.configs.flat.recommended, reactRefresh.configs.vite],
    languageOptions: {
      globals: globals.browser,
    },
    rules: {
      "react-refresh/only-export-components": "off",
      // `const { own: _, ...rest } = entry` is how a field is left out.
      "@typescript-eslint/no-unused-vars": ["error", { ignoreRestSiblings: true }],
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "CallExpression[callee.name='change'] > ArrowFunctionExpression > ObjectExpression",
          message: "Change the notebook with a function that stamps what it does. Without one, the second copy undoes the change.",
        },
      ],
    },
  },
  only("lib", ["@/*", "react", "react-dom", "**/store/*", "**/components/*"], "lib is plain TypeScript and imports only lib."),
  only("store", ["@/app/*", "@/components/*", "@/screens/*", "@/sheets/*"], "store imports only lib and store."),
  only("components", ["@/screens/*", "@/sheets/*"], "Components don't know the screens."),
])
