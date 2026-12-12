import React, {type ImgHTMLAttributes} from "react";

// Adaptador exclusivo del fixture Vite: Next Image depende del runtime de Next.
// Las imágenes de Documentación se usan con unoptimized y src local/data URL.
// No se usa este adaptador en la compilación ni en producción de Next.js.
export default function FixtureImage({unoptimized: _unoptimized, ...props}: ImgHTMLAttributes<HTMLImageElement> & {unoptimized?: boolean}) {
  return <img {...props}/>;
}
