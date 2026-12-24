# SpeakDent para Windows x64 · piloto

El paquete SpeakDent-Windows-x64 se compila en el flujo SpeakDent Windows. Descomprime toda la carpeta y abre SpeakDent.exe en Windows con Edge WebView2 instalado. La ventana carga https://speakdent.cl y usa su propio perfil. El primer inicio requiere iniciar sesión. La web debe tener publicada la integración de este cambio. Esta versión limita la navegación al origen de SpeakDent y no abre ventanas emergentes ni sitios externos. Prueba los flujos de acceso antes de utilizarla en consulta.

## Actualización automática

Para pasar del piloto original a este canal, descarga una vez el paquete SpeakDent-Windows-x64 del flujo de Windows correspondiente a main, descomprímelo en una carpeta nueva y conserva el acceso directo a ese SpeakDent.exe. No borres el perfil local. La versión aparece en el título de la ventana.

Con la misma cuenta de Windows se reutilizan las carpetas WebView y el permiso visual-v1 de %LOCALAPPDATA%\SpeakDent\Desktop. La sesión o los permisos que el usuario haya revocado no se restauran. La aplicación comprueba la versión después de iniciar el visor y cada seis horas. Si está sin conexión sigue funcionando la versión instalada. No se cierran ventanas ni se reinician llamadas. Al volver a abrir tras cerrar todas las ventanas, el programa comprueba otra vez la descarga y prueba la versión nueva. Si no llega a inicializar WebView2, el siguiente inicio recupera la anterior.

El despliegue incorpora a los archivos estáticos públicos del sitio únicamente el manifiesto y fragmentos de 16 MiB del ejecutable de Windows. El número de compilación cuenta los cambios del primer padre en desktop/windows. Para publicar una nueva versión se fusiona el cambio en ese directorio. Para revertir una publicación se crea otro cambio de versión superior. El cliente usa HTTPS de speakdent.cl sin redirecciones y comprueba tamaño y SHA-256. La confianza depende del dominio y del flujo de publicación. No incluye firma Authenticode independiente. Las pruebas del actualizador se ejecutan con `dotnet run --project desktop/checks/Checks.csproj` y no necesitan conexión a SpeakDent.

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
