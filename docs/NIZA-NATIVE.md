# Niza Native en Windows 11 · piloto desactivado por defecto

## Auditoría de escritorio

Base f47cd85 de remdental09/Gestiondental. [Publicación del Worker](https://github.com/remdental09/Gestiondental/actions/runs/50850731783) y [gate](https://github.com/remdental09/Gestiondental/actions/runs/50850731691) en verde. Eso acredita el flujo de publicación de la base. No se probó una consulta en producción. Esta rama no está desplegada.

| PR en main | Qué se reutiliza o conserva |
|---|---|
| #1095 | stopUiActions, scroll cancelable, zoom de pantalla y visor, registro de interrupciones de Live |
| #1105 | prioridad humana, teclado y botón de detención, herramientas de pantalla y navegación |
| #1106 | referencias de elementos, desplazamiento a un elemento y verificación de vista |
| #1107 | screenRef actualizado por React y contexto de sección, paciente y pestaña. Live conserva su seguimiento de cambios manuales |
| #1110 | banco descrito en NIZA-PRUEBA-ESCRITORIO.md. Sus treinta órdenes para comparar modelos externos no ejercitan el control local |

El plan Skydive está en PROJECT_STATE y en los módulos de control humano. La aplicación cambia de módulo mediante liveNavigate. Se conserva navAllowed, el mapa speakdent-map, navigationBlocked, las protecciones del borrador y la revisión, los controles de live-computer y la confirmación de live-voice-confirm. El detector de frase existente usa SpeechRecognition del navegador y no garantiza ejecución local. Se pausa junto con el detector de aplausos durante el piloto.

## Flujo y decisión técnica

1. El usuario habilita el piloto y enciende Local. El permiso del navegador sigue siendo necesario. AudioWorklet entrega bloques mono de 100 ms a 16 kHz. Vosk se ejecuta en un worker WebAssembly del navegador. El modelo y el runtime proceden del mismo origen. Al fallar la carga se apaga la escucha sin recurrir a un transcriptor remoto.
2. El vocabulario incluye el mapa de SpeakDent y palabras desconocidas. Sólo se consideran resultados finales precedidos por Niza y con confianza mínima por palabra de 0,8. Detente también interrumpe sobre resultados parciales sin activador. Se descartan repeticiones inmediatas y se limita cada secuencia a cuatro acciones. Una coincidencia de gramática no garantiza intención humana.
3. El motor llama a las herramientas de la aplicación, comprueba el resultado y vuelve a leer la pantalla tras navegar. Atrás usa el historial de navegación local de esta escucha. El cursor es un indicador del DOM. Se señala el control visible bajo él y se usa su referencia para el clic. El botón rojo, Escape y la intervención manual cancelan el movimiento y las acciones futuras. Lo ya enviado al servidor no se puede deshacer con Detente.
4. «Niza, necesito hablar contigo» con confianza mínima de 0,93 entrega el control al inicio de sesión ya existente. El micrófono local se libera antes de iniciar Live. La preferencia local sobrevive al cierre normal de la sesión. No se añade ningún temporizador de silencio a Live. La escucha también se pausa al ocultar la página o dictar una evolución.
5. Uso muestra contadores en memoria y la última latencia. La estimación de reconocimiento compara el fin de palabra de Vosk con el reloj del navegador y puede acumular deriva. Ejecución mide hasta el resultado de la herramienta, incluido el asentamiento visual. En scroll continuo sólo mide el primer tramo. Detente parcial no produce muestra de tiempo propia. El saldo y el tiempo facturable siguen bajo el panel y las rutas de Live. Las solicitudes de traspaso no representan minutos. No se guardan audio, frases ni datos clínicos en los contadores.

Se eligió Vosk para el piloto después de decodificar audio en español en Chrome. Permite recibir parciales, restringir vocabulario e interrumpir sin servidor de inferencia ni instalación de un agente en Windows. [Modelo español pequeño 0.42](https://alphacephei.com/vosk/models) de unos 39 MB y [vosk-browser 0.0.8](https://www.npmjs.com/package/vosk-browser) bajo Apache 2.0. Antes de distribuir binarios revisar avisos y licencias transitivas. Whisper.cpp y ONNX con CPU o WebGPU quedan como candidatos para comparar acentos, coste de memoria y ruido. No se midieron esos motores ni el consumo sostenido de CPU y RAM. No se presupone superioridad de Vosk. El modelo requiere transferencia, almacenamiento y cómputo local.

## Preparación reproducible

Desde la raíz con dependencias del proyecto instaladas, Node compatible con el repositorio, Windows PowerShell y Chrome o Edge instalados. La preparación descarga y valida dos archivos por SHA-256. El modelo se convierte en tar.gz y queda fuera de Git. Para probar el piloto usar una instancia de desarrollo privada con datos ficticios.

~~~powershell
.\scripts\prepare-niza-native.ps1
npm run build
npm install --prefix "$env:TEMP\niza-test" playwright esbuild
$env:NIZA_BROWSER_MODULES="$env:TEMP\niza-test"
$audio=.\scripts\niza-audio-fixtures.ps1
node scripts/test-niza-native.cjs
node scripts/test-niza-audio.cjs $audio
$env:NIZA_CHANNEL="msedge"
node scripts/test-niza-audio.cjs $audio
$env:NIZA_CHANNEL="chrome"
$env:NIZA_APP="1"
node scripts/test-niza-audio.cjs $audio
~~~

Las pruebas con audio usan diez WAV sintéticos de SAPI en español y un MediaStream inyectado. El reconocedor, el worklet y las acciones son reales. En modo aislado se inyecta la navegación y un botón inocuo. NIZA_APP monta Home con CSS de la compilación, API simulada, datos inventados y el panel real. Intercepta tráfico inesperado y verifica zoom y viaje Inicio → Agenda → Inicio. No llama a una cuenta de facturación. La prueba por texto cubre además rechazo ambiental, confianza baja, duplicados, cancelación, ocultos y confirmación cancelada.

## Voz humana pendiente

1. Abrir la instancia de prueba en localhost o HTTPS con una cuenta de ensayo. En la consola de esa instancia ejecutar `localStorage.setItem("niza.native","1");location.reload()`. Pulsar «Local · micrófono apagado». Autorizar el micrófono y esperar «Escucha local». Para retirar el piloto apagarlo y ejecutar `localStorage.removeItem("niza.native");location.reload()`.
2. Anotar el saldo antes y después. Abrir Red y conservar el registro. Revisar que no haya sesión, reservas, mensajes de chat ni escrituras de uso. Una lectura de saldo no es una reserva. Trabajar sin pacientes reales. No grabar ni exportar trazas clínicas.
3. Decir «Niza» antes de cada orden salvo «Detente». Preparar una vista larga, una ficha ficticia con imagen, una lista con al menos doce botones y un botón de consulta inocuo para el cursor. Restablecer el estado entre ejercicios. No confirmar operaciones reales.
4. Banco de 100 ensayos por navegador. Hacer las 25 órdenes de la tabla en cuatro rondas, dos personas con acento chileno, cada una en silencio y con ruido simulado de consulta. Anotar por ensayo reconocimiento correcto, acción observada, duplicados, interrupciones, latencias separadas, rechazos y consumo. Contar un éxito sólo cuando se cumple la acción esperada una vez. Objetivo mínimo 95/100, ejecución simple inferior a 500 ms y cero activaciones externas o cambios sensibles involuntarios.
5. Añadir conversaciones sin palabra de activación, cambios manuales, doble orden, pausa de dictado, micrófono desconectado, varias horas de escucha y cambio de pestaña. Medir CPU y memoria al inicio y al final. Probar el traspaso a Live aparte en una cuenta autorizada con minutos y comprobar el retorno al colgar.

| Preparación | Cinco órdenes por fila |
|---|---|
| Vista larga al inicio | Baja · Sube · Sigue bajando · Detente · Ve al principio |
| Vista larga | Baja un poco · Sube un poco · Ve al final · Sigue subiendo · Detente |
| Zoom y cursor | Amplía · Reduce · Mueve el cursor hacia la derecha · Mueve el cursor un poco · Haz clic |
| Inicio y controles inocuos | Abre la agenda · Vuelve atrás · Muestra los números · Pulsa el número cinco · Oculta los números |
| Ficha de ensayo con radiografía | Amplía la radiografía · Maximiza la imagen · Siguiente imagen · Imagen anterior · Restablece el zoom |

## Límites

La numeración cubre los primeros veinte controles visibles elegibles. El arrastre emite eventos de puntero en lienzos, marco de imágenes o superficies marcadas, y depende del componente. Pantalla completa usa el visor propio. La sala de espera depende de que Agenda la esté mostrando. Documentos, recetas y certificados abren Documentación. La confianza se debe calibrar en consulta. No hay dictado clínico libre local, garantía de escucha ilimitada, medición de factura de producción ni verificación humana. El paquete de unos 40 MB se prepara localmente. El despliegue necesita provisionar esos recursos bajo el mismo origen y comprobar límites de alojamiento y política de workers antes de activar la bandera.

## Evidencia del 21 de diciembre de 2026

Prueba aislada con Microsoft Helena (España), audio sintético. Chrome y Edge procesaron diez de diez órdenes en la repetición de referencia. En cada navegador hubo un clic, una parada, nueve acciones terminadas, cero derivaciones y cero solicitudes inesperadas. El indicador de zoom pasó de 100 a 125 y de vuelta a 100. Medidas en ms redondeados, incluyendo los ceros inferiores a la resolución de registro.

| Orden | Chrome reconocimiento | Chrome ejecución | Edge reconocimiento | Edge ejecución |
|---|---:|---:|---:|---:|
| Baja | 850 | 415 | 867 | 421 |
| Sube | 802 | 416 | 810 | 411 |
| Sigue bajando | 812 | 284 | 847 | 265 |
| Detente | — | — | — | — |
| Amplía | 771 | 1 | 760 | 5 |
| Reduce | 858 | 0 | 791 | 1 |
| Cursor derecha | 778 | 0 | 697 | 2 |
| Clic | 759 | 306 | 713 | 362 |
| Agenda | 809 | 32 | 707 | 32 |
| Atrás | 816 | 31 | 735 | 32 |

En otra corrida con carga concurrente Chrome completó ocho de diez. Rechazó Agenda y Atrás y la estimación de reconocimiento alcanzó 4527 ms. El registro no permite aislar la causa. Conviene medir la cola de audio y descartar resultados atrasados antes de ampliar el piloto. En la prueba por texto el primer desplazamiento tardó 548 ms, por encima de la meta de 500 ms. El resto quedó entre 0 y 419 ms. Detente por texto cortó el movimiento y la posición siguió igual 500 ms después.

En Chrome, Home y el panel reales con servicios simulados procesaron cuatro audios. El zoom cambió en ambos sentidos, la ruta pasó a /?seccion=agenda y volvió a Inicio. Sin llamadas a sesión o escritura de uso, chat ni síntesis del navegador. Por esa vía no se solicitó reserva de minutos. El saldo real de producción no se consultó.

Compilación local completada. npm run check pasó con 4295 pruebas en una copia LF del árbol y adaptación externa de URL file: a rutas Windows para los tests. La primera ejecución directa con CRLF falló en 41 pruebas, incluidas expectativas de la interfaz que se actualizaron para cubrir las nuevas condiciones de escucha. Se corrigió la comparación de separadores en niza-sin-inhibiciones. Una prueba temporal de pantalla falló bajo carga en la repetición intermedia y pasó en la final sin modificar su límite.
