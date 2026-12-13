# Cápsula Android de Niza

App mínima (una WebView) que carga SpeakDent en la pantalla de Niza manos libres y fija los botones físicos de
volumen al volumen multimedia (`setVolumeControlStream(STREAM_MUSIC)`), cosa que Chrome no permite desde una página.
La conversación, las interrupciones y las reglas de Niza son las de la web.

- Se compila en GitHub: workflow «Cápsula Android de Niza» → artefacto `niza-capsula-android` (`app-debug.apk`).
- Instalar: pasar el `.apk` al teléfono y abrirlo (permitir «instalar apps desconocidas»).
- Entrar con **correo y código**: Google no deja iniciar sesión con Google dentro de una WebView.
- La página reconoce la cápsula por el texto `SpeakDentApp/1` en el user agent (`lib/install-app.ts`).
