import { defineConfig } from "vite";
import { resolve } from "node:path";

export default defineConfig({
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, "index.html"),
        booking: resolve(__dirname, "booking.html"),
        tracking: resolve(__dirname, "tracking.html"),
        admin: resolve(__dirname, "admin.html"),
        partner: resolve(__dirname, "partner.html")
      }
    }
  }
});
