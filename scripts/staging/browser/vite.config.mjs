import {defineConfig} from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/postcss";
import {fileURLToPath} from "node:url";
export default defineConfig({
 root:fileURLToPath(new URL(".",import.meta.url)),
 plugins:[react()],
 css:{postcss:{plugins:[tailwindcss()]}},
 resolve:{alias:{"next/image":fileURLToPath(new URL("./next-image.tsx",import.meta.url)),"@":fileURLToPath(new URL("../../../",import.meta.url))}},
 server:{host:"127.0.0.1",strictPort:true,fs:{allow:[fileURLToPath(new URL("../../../",import.meta.url))]}}
});
