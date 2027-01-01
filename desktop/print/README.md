# SpeakDent Print · prototipo Windows
Servicio local por usuario, sin permisos de administrador ni puertos en la LAN. No usa credenciales de SpeakDent. Solo recibe el PDF auténtico que el navegador ya autorizó y generó, y lo entrega al spooler de Windows.
 
1. Instalar Node.js LTS y SumatraPDF desde sus sitios oficiales; configurar las impresoras físicas en Windows.
2. En Windows, abre una consola PowerShell en este directorio y ejecuta `powershell -NoProfile -File .\Iniciar-SpeakDent-Print.ps1`. Elige por número únicamente las impresoras autorizadas de este equipo. Alternativamente ejecuta `node windows.mjs "C:\Program Files\SumatraPDF\SumatraPDF.exe" "Epson clínica"` (ajusta rutas y nombres exactos).
3. Copiar la clave de emparejamiento de la consola en SpeakDent > Configuración > SpeakDent Print y conceder acceso a loopback si Chrome/Edge lo solicita. Clave nueva al reiniciar; solo dura la pestaña. No publicar ni enviar la clave.
4. Pedir a Niza «qué impresoras tengo» y «imprime la receta en [nombre]». Seleccionar una impresora exacta; la orden de impresión no autoriza enviar por correo. Las impresoras virtuales PDF se omiten: utilizar descarga PDF.
 
No instala un servicio persistente ni se distribuye un EXE firmado en esta etapa. Mantener la consola abierta. No confirma salida de papel. Si la respuesta se pierde, consultar la cola de Windows; no reenviar automáticamente. El servicio guarda temporalmente el PDF en la carpeta temporal del usuario y lo elimina al finalizar; ante cierre abrupto puede quedar un archivo temporal, revisar y eliminar carpetas speakdent-print-*. Usar solo un PC clínico controlado. No conectar desde otro equipo. Prueba física y de permisos del navegador pendientes.
