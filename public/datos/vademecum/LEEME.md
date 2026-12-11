# Vademécum de Niza (borrador, NO conectado a la app)

Estado 11-dic-2026: datos y scripts para revisión clínica. Nada de esto lo lee Niza todavía.

- Conexión: `lib/vademecum.ts` + herramienta `consult_vademecum` de Niza, APAGADA por defecto; se enciende con la variable del Worker `NIZA_VADEMECUM=1` (solo después de revisar las tablas). Las tablas las lee el navegador desde `/datos/vademecum/`.
- `nucleo-dental-sdcep.json`: 15 regímenes de uso dental (adultos y niños) de la guía SDCEP, con enlace a la página de origen. Transcrito desde la web, sin cotejar línea a línea (`verificado: false`).
- `fda-extractos.json`: extractos en inglés de fichas públicas de la FDA (openFDA) para 691 de 1.405 principios activos del registro del ISP, una ficha por principio activo y vía. Es de EE. UU.: no cubre fármacos no aprobados allá (p. ej. vildagliptina, etoricoxib, metamizol) ni combinaciones (anticonceptivos, amoxicilina + clavulánico), y a veces elige una presentación poco habitual (p. ej. clindamicina oral = suspensión pediátrica). Se regenera con `python3 scripts/vademecum/build-fda-extracts.py CARPETA_ZIPS`.
- Reglas previstas: el núcleo dental manda sobre la FDA; Niza cita la fuente, no inventa dosis, pregunta peso/edad en niños y solo anota con el sí del profesional. Sin datos de pacientes.
