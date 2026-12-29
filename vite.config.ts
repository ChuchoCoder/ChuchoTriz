import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { crx } from "@crxjs/vite-plugin";
import manifest from "./manifest.json" with { type: "json" };

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [
    react(),
    // Build Chrome Extension
    crx({ manifest }),
  ],
  build: {
    target: "chrome107", sourcemap: false, emptyOutDir: true, modulePreload: false,
    rolldownOptions: {
      output: {
        codeSplitting: {
          // Group modules the Matriz content script already needs during startup.
          groups: [{
            // Shared with the service worker, which must not import DOM code.
            name: "storageSelection",
            test: /\/src\/storageSelection\.ts$/,
            priority: 1,
          }, {
            // Keep modules shared by Chrome's service worker and the UI independent of React and Matriz.
            name: "extensionConfig",
            test: /\/src\/(?:matrizHost|UsageEvents|usageEndpoint)\.ts$/,
            priority: 1,
          }, {
            name: "ChuchoTrizTools",
            test: /\/src\/(?:ChuchoTrizTools\.tsx|heatmap\/panels\.ts|InstrumentPresetsRepository\.tsx|InstrumentPresets\.ts|PresetBook\.ts|Matriz\.ts|pageStructure\.ts|optionsSimulator\/market\.ts|ratios\/RatiosDashboard\.tsx)$|\/public\/logo48\.png\?inline$|\/node_modules\/react-dom\/client\.js$/,
          }],
        },
      },
    },
  },
});
