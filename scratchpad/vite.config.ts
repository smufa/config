import { defineConfig } from "vite";

export default defineConfig({
  build: {
    target: "es2022",
  },
  server: {
    proxy: {
      // Local development: `npm run dev` with the collab server on 8091.
      "/collab": {
        target: "ws://127.0.0.1:8091",
        ws: true,
      },
    },
  },
});
