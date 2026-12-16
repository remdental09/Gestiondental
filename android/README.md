# Cápsula Android de Niza

App mínima (una WebView) que carga SpeakDent en la pantalla de Niza manos libres y fija los botones físicos de
volumen al volumen multimedia (`setVolumeControlStream(STREAM_MUSIC)`), cosa que Chrome no permite desde una página.
La conversación, las interrupciones y las reglas de Niza son las de la web.

- Se compila en GitHub: workflow «Cápsula Android de Niza» → artefacto `niza-capsula-android` (`app-debug.apk`).
- Instalar: pasar el `.apk` al teléfono y abrirlo (permitir «instalar apps desconocidas»).
- Entrar con **correo y código**: Google no deja iniciar sesión con Google dentro de una WebView.
- La página reconoce la cápsula por el texto `SpeakDentApp/1` en el user agent (`lib/install-app.ts`).

## Volumen multimedia (versión 0.2)
La barra nativa consulta y modifica STREAM_MUSIC mediante un puente limitado al marco principal de https://speakdent.cl. Lee el valor efectivo de Android y sigue los cambios de los botones físicos. Chrome/PWA y las cápsulas anteriores conservan la ganancia de voz web: no pueden modificar el volumen multimedia del sistema. Para disponer del puente se debe instalar la APK 0.2; publicar el Worker no actualiza por sí solo una APK instalada. Probar con altavoz y Bluetooth, pues WebRTC puede usar una ruta de comunicación independiente.
