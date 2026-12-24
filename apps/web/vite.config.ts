import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, "../../", "PORT");
  const target = "http://127.0.0.1:" + (env.PORT || 3000);
  return {
    plugins: [react(), tailwindcss()],
    server: {
      strictPort: true,
      proxy: {
        "/mcp": target,
        "/api": target,
        "/health": target,
        "/ready": target,
      },
    },
  };
});
