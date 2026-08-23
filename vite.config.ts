import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { resolve } from "path";

// @ts-expect-error process is a nodejs global
const host = process.env.TAURI_DEV_HOST;

// https://vite.dev/config/
export default defineConfig(async () => ({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": resolve(__dirname, "web"),
    },
  },
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, "index.html"),
      },
      output: {
        manualChunks: {
          "xterm": ["@xterm/xterm", "@xterm/addon-fit"],
          "radix": ["@radix-ui/react-dialog", "@radix-ui/react-dropdown-menu", "@radix-ui/react-context-menu", "@radix-ui/react-tooltip", "@radix-ui/react-alert-dialog"],
          "monaco-editor": ["monaco-editor"],
        },
      },
    },
  },

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 14200,
    strictPort: false,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      //
      // 仓库根目录堆着大量非前端产物，其中 .cargo/config.toml 把 Rust 的 target-dir
      // 指到了仓库根（实测 357GB / 22 万文件），且 tauri dev 期间 cargo 还在持续写入。
      // chokidar 默认只跳过 node_modules/.git，递归监听这些目录会吃光内存并让 dev
      // server 彻底停止响应（表现为窗口永久停在 "Loading CC-Panes..."）。
      // 新增顶层非前端目录时记得同步这里。
      ignored: [
        "**/src-tauri/**",
        "**/target/**",
        // Rust target-dir 在 .cargo/config.toml 里被指到仓库根并带 -target 后缀
        // (cc-book-target / cc-context-target / ...), chokidar 默认会监听它们,
        // cargo 持续写入 build/*.exe 期间会撞 Windows 文件锁触发 EBUSY 让 Vite 退出。
        // 加 *-target 通配兜底,新增 target 目录不再需要改这里。
        "**/*-target/**",
        // 后缀通配只兜住 xxx-target,漏掉**前缀式**命名(target-codex-check)——实测
        // 它被监听后 cargo 写 build/*.exe 触发 EBUSY,dev server 直接退出(exit 1)。
        "**/target-*/**",
        // 跑测试/检查时的临时 CARGO_TARGET_DIR 落在这里(实测 3.4 万文件)。
        "**/.tmp/**",
        "**/target-package*/**",
        "**/cc-panes-mobile/**",
        "**/_archived_v1/**",
        "**/_reference/**",
        "**/ref/**",
        "**/.ccpanes/**",
        "**/coverage/**",
        "**/dist/**",
        "**/tmp/**",
        "**/test-workspace/**",
      ],
    },
  },
}));
