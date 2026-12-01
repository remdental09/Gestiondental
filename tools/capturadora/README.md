# Capturadora SpeakDent (Windows, prueba 0.3)

Programa de escritorio (C# WinForms, .NET Framework 4) que reconoce un visor DICOM abierto, guarda la imagen de su
ventana en `Imágenes\SpeakDent` y la entrega a la ficha de SpeakDent abierta en el mismo computador (F8, botón propio o
botón «Capturar de Blue Sky» de la ficha). Queda junto al reloj y puede iniciar con Windows. No usa internet.

## Conexión con la ficha (`Puente.cs` ↔ `lib/capture-bridge.ts`)

Servidor HTTP mínimo en `127.0.0.1:47821`. Solo acepta las direcciones de SpeakDent (`Origin`) y su propio `Host`.
Cada ficha de implante genera una sesión; una captura queda marcada para la sesión que escuchaba en ese momento,
solo esa sesión puede leerla y se descarta a los 5 minutos. Las vistas (Transversal, Axial, Panorámica, Vista 3D) se marcan una vez
y cada captura viaja con su vista y el título de la ventana del visor; la ficha lo compara con el nombre del paciente y
retiene lo que no coincide. El título puede traer datos del paciente: no se guarda ni se registra. El navegador pide una vez permiso para conectarse
con este computador. Si cambian las direcciones del sitio, actualizar `Puente.Origenes` y publicar de nuevo el programa.

## Compilar y probar (Linux con `mono-devel`)

```sh
sh compilar.sh
```

Compila contra las bibliotecas de .NET Framework 4.8 (no contra las de Mono, que tienen funciones que Windows no trae:
así falló la versión 0.1), ejecuta `Pruebas.cs` y deja el paquete en `public/descargas/capturadora-speakdent-prueba.zip`.
Si cambia el código, hay que ejecutar el script y subir el paquete. Las ventanas solo se pueden probar en Windows.
`FakeViewer.cs` es una ventana de ejemplo para probar a mano.

## Estado de distribución

Por indicación del titular, el ZIP de prueba se descarga desde el inicio de la pestaña Imágenes. Se identifica como
versión de prueba y se advierte que el ejecutable no está firmado. La instalación debe hacerse desde la descarga de
SpeakDent. La revisión en Windows con distintos equipos, resoluciones y estudios, la firma digital y el mecanismo de
actualización siguen pendientes antes de considerarla una versión estable.
