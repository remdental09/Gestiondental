# SpeakDent para Windows x64 · piloto

El paquete SpeakDent-Windows-x64 se compila en el flujo SpeakDent Windows. Descomprime toda la carpeta y abre SpeakDent.exe en Windows con Edge WebView2 instalado. La ventana carga https://speakdent.cl y usa su propio perfil. El primer inicio requiere iniciar sesión. La web debe tener publicada la integración de este cambio. Esta versión limita la navegación al origen de SpeakDent y no abre ventanas emergentes ni sitios externos. Prueba los flujos de acceso antes de utilizarla en consulta.

## Rescate visual

Marca una vez **Rescate visual automático de Niza** en la barra de la aplicación y acepta el aviso. El permiso es de este perfil de Windows y persiste al reiniciar. No compartas ese perfil entre profesionales. Desmarca la opción para revocarlo. El permiso del micrófono se gestiona aparte.

Con Niza por voz y video negociado en Live 1.2, un control perdido, desactivado, ambiguo o cubierto puede activar el video. No se comparte todo el escritorio. La ventana de SpeakDent puede contener información clínica. La barra cambia de color y ofrece **Detener video**. Se corta al cambiar de ficha, perder el foco, interrumpir la sesión, completar el paso o alcanzar 12 segundos. Hay como máximo un rescate por turno. Un problema de permisos clínicos no se resuelve con video.

WebView2 produce fotogramas en memoria. Se convierten en una pista WebRTC mediante canvas, con un máximo de cuatro actualizaciones por segundo. El diagnóstico solo incluye códigos. Los fotogramas transmitidos pueden quedar en el contexto del proveedor y el uso de video tiene costo adicional.

## Validación antes de la prueba clínica

1. Con datos ficticios y el permiso desmarcado, comprobar que no se comparte video.
2. Habilitarlo y activar Niza por voz. Comprobar que no se envía video en una acción exitosa.
3. Provocar dos referencias caducadas en turnos distintos. Verificar recepción de video en ambos, el indicador, el corte y la ausencia del selector. Consultar los dos registros en Desarrollador → Centro de Diagnóstico → Atascos de pantalla.
4. Probar también minimizar, cambiar de ficha, cerrar, revocar y volver a iniciar. Comprobar que no se transmiten fotogramas posteriores al corte.
5. Confirmar que el modelo reconoce un detalle visible de la prueba y que respeta las confirmaciones clínicas.

Para compilar desde la raíz con el SDK .NET 10:

```powershell
dotnet publish desktop/windows/SpeakDent.csproj -c Release -r win-x64 --self-contained true -o dist-windows
```
