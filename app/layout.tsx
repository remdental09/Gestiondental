import type { Metadata, Viewport } from "next";
import { AndroidBack } from "@/components/android-back";
import "@fontsource/fira-sans/latin-400.css";
import "@fontsource/fira-sans/latin-500.css";
import "@fontsource/fira-sans/latin-600.css";
import "./globals.css";

declare const __SPEAKDENT_LAB__: boolean;
const labBuild = typeof __SPEAKDENT_LAB__ !== "undefined" && __SPEAKDENT_LAB__;

export const metadata: Metadata = {
  title: labBuild ? "SpeakDent LAB · Pruebas" : "Gestión Dental",
  description: "Ficha clínica odontológica gratuita para dentistas en Chile: evoluciones por voz, agenda, presupuestos y recetas.",
  applicationName: "Gestión Dental",
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
    apple: "/icons/apple-touch-icon.png",
  },
  // Instalable en el teléfono (pantalla de inicio): se abre a pantalla completa y ofrece «Hablar con Niza» (lib/install-app.ts).
  ...(labBuild ? { robots: { index: false, follow: false } } : { manifest: "/manifest.webmanifest" }),
  appleWebApp: { capable: true, title: "SpeakDent", statusBarStyle: "default" },
  other: { "mobile-web-app-capable": "yes" },
};

// Ancho del dispositivo sin bloquear el zoom (accesibilidad); el color acompaña la barra de Safari.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#f8f2ed",
};

const RECOVER = `(function(){var K="gd-recover",now=Date.now();function again(){try{var last=+sessionStorage.getItem(K)||0;if(now-last<60000)return;sessionStorage.setItem(K,String(Date.now()))}catch(e){}location.reload()}
window.addEventListener("error",function(e){var t=e.target;if(t&&(t.tagName==="SCRIPT"||t.tagName==="LINK")){var u=t.src||t.href;try{if(u)fetch(u,{cache:"reload"}).then(again,again);else again()}catch(x){again()}}},true);
window.addEventListener("unhandledrejection",function(e){var m=String(e.reason&&(e.reason.message||e.reason)||"");if(/dynamically imported module|Importing a module script failed|ChunkLoadError|Loading chunk/i.test(m))again()});
setTimeout(function(){if(!window.__gdReady&&document.visibilityState==="visible"&&document.body.innerText.indexOf("Cargando fichas")>=0)again()},20000);})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es-CL">
      <body className="antialiased">
        {labBuild && <div role="status" data-testid="lab-banner" className="sticky top-0 z-[100] bg-orange-700 px-3 py-2 text-center text-xs font-bold text-white sm:text-sm">SPEAKDENT LAB · ENTORNO DE PRUEBAS · SOLO DATOS FICTICIOS</div>}
        {children}
        <AndroidBack />
        {/* Si la página quedó de una versión anterior (tras una actualización) y no arrancó, se recarga sola una vez; antes se vuelve a pedir el archivo que falló sin caché, para reemplazar un 404 guardado por Safari. */}
        <script dangerouslySetInnerHTML={{ __html: RECOVER }} />
      </body>
    </html>
  );
}
