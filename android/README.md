# Cápsula Android de Niza

App mínima (una WebView) que carga SpeakDent en la pantalla de Niza manos libres y fija los botones físicos de
volumen al volumen multimedia (`setVolumeControlStream(STREAM_MUSIC)`), cosa que Chrome no permite desde una página.
La conversación, las interrupciones y las reglas de Niza son las de la web.

- Se compila en GitHub: workflow «Cápsula Android de Niza» → artefacto `niza-capsula-android` (`app-debug.apk`).
- Instalar: pasar el `.apk` al teléfono y abrirlo (permitir «instalar apps desconocidas»).
- Entrar con **correo y código**: Google no deja iniciar sesión con Google dentro de una WebView.
- La página reconoce la cápsula por el texto `SpeakDentApp/1` en el user agent (`lib/install-app.ts`).

## Volumen de Niza (versión 0.3)
La barra de manos libres ajusta exclusivamente la ganancia de la pista de audio remota de Niza, igual en Chrome/PWA y la cápsula. No cambia el volumen multimedia del teléfono, el micrófono ni otras aplicaciones. La versión 0.3 retira el puente nativo de volumen de la versión 0.2. El cambio de la barra se aplica desde la web también a APK ya instaladas, sin reinstalación. Los botones físicos del teléfono siguen su comportamiento nativo, independiente de la barra. Probar con altavoz y Bluetooth.
