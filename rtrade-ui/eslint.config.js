import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { globalIgnores } from 'eslint/config'

export default tseslint.config([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs['recommended-latest'],
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    rules: {
      // Prevent accidental use of the small helper classes we removed from globals.css
      // This flags string literal className values that contain any of the helper tokens.
      "no-restricted-syntax": [
        "error",
        {
          selector: "Literal[value=/\\b(text-2xl|mb-4|mb-3|mb-2|text-sm|text-gray-600|min-h-screen|p-6|p-4|w-full|rounded-2xl|shadow|font-bold)\\b/]",
          message: "Do not use helper utility classes (text-2xl, mb-4, etc.). Use CSS Modules or approved global primitives in globals.css instead."
        }
      ]
    }
  },
])
