# Auditoría del coordinador de Niza

Corte del 26 de diciembre de 2026 a las 18:45 en Santiago. El Centro de Diagnóstico registró 956 eventos de 38 tipos desde medianoche. Un recorrido puede producir varios eventos. Cero significa que no hay registro en este intervalo. Las columnas cuentan eventos, sin identificar pacientes ni reproducir conversaciones. La última suma incluye bloqueos, fallos e interrupciones, incluso los preventivos.

El catálogo contiene 163 tipos, incluidos observadores técnicos. La matriz usa argumentos vacíos. En ejecución se decide según los argumentos. Por ejemplo, preparar un documento es un borrador, listar es lectura y solicitar correo es envío. Preparar un presupuesto y guardarlo también difieren. Una prueba automática verifica las 163 políticas. La ejecución real de cada variante requiere su propio comprobante.

## Decisiones

1. La orden directa de Live mantiene la política de su acción efectiva. La transcripción respalda la acción y puede rectificarla. Una llamada del modelo por sí sola no confirma un envío.
2. La recuperación solo completa fragmentos compatibles dentro de la misma captura, propuesta y sesión. Ante duda se conserva la propuesta y se pide aclarar.
3. Una pregunta externa registrada por la aplicación comparte el permiso original, con la misma caducidad, destino y uso único. El ejecutor coteja los valores definitivos.
4. Lo que se oiga después de aceptar un envío (ruido, cortesía u otra conversación) conserva el vínculo si la propuesta y la ficha siguen vigentes. Un cambio de destinatario o una negativa lo interrumpe, también entre emitir y enviar; en ese caso se informa que el documento quedó emitido. Si Live repite el envío sin identificador, se usa la pregunta vigente del mismo documento y se exige la misma respuesta afirmativa.
5. El fin de una frase es el aviso de Live o, si no llega, una pausa breve de la voz (1,2 s para leer lo dicho; 0,6 s antes de escribir). La pausa no autoriza: una negativa, una corrección u otra ficha se comprueban aparte. Si Niza repite la misma orden sin identificador y ya se oyó un «sí» claro a su pregunta, no se vuelve a preguntar.
6. La reserva en memoria distingue acción pendiente, informada, verificada o incierta. Cubre la misma respuesta, turno o permiso dentro de la sesión. El guardado de presupuestos usa su comprobante específico. No hay garantía de deduplicación entre sesiones distintas.
7. La respuesta de otra ficha o contradictoria no acredita éxito. El acuse de correo y la relectura del folio son comprobaciones separadas. La recepción por el destinatario queda fuera del alcance del acuse.
8. Solo se permite repetir automáticamente consultas incluidas en la lista de lecturas seguras de la ruta de recuperación. Una escritura incierta requiere consultar el estado. No se vuelve a enviar para comprobarla.

Diez trazas técnicas reales alimentan el laboratorio. Ocho permiten probar el contrato temporal con controles sintéticos. En los dos bloqueos de correo de 18:43–18:44 faltan eventos. Las pruebas de envío usan variantes controladas sin inferir lo dicho. El laboratorio no accede a fichas ni ejecuta acciones externas.

## Matriz

| Operación | Política inicial | Reserva | Reintento de lectura | PC | Android | iOS | Adversos |
|---|---|---|---|---:|---:|---:|---:|
| adjust_image | Interfaz | — | — | 0 | 0 | 0 | 0 |
| agenda_confirmations | Lectura | — | Sí | 0 | 0 | 0 | 0 |
| amend_clinical_review | Borrador | Sesión | — | 0 | 0 | 0 | 0 |
| append_clinical_evolution | Acción | Sesión | — | 0 | 0 | 0 | 0 |
| apply_budget_protocol | Borrador | Sesión | — | 0 | 0 | 0 | 0 |
| assess_reviewed_regimen | Lectura | — | — | 0 | 0 | 0 | 0 |
| audio_route_check | Diagnóstico | — | — | 64 | 56 | 165 | 3 |
| cancel_agenda_event | Acción | Sesión | — | 0 | 0 | 0 | 0 |
| cancel_app_appointment | Acción | Sesión | — | 0 | 0 | 0 | 0 |
| choose_option | Borrador | Sesión | — | 0 | 0 | 0 | 0 |
| click | Acción | Sesión | — | 0 | 0 | 0 | 0 |
| clinical_preferences | Acción | Sesión | — | 0 | 0 | 0 | 0 |
| close_budget_preview | Interfaz | — | — | 0 | 0 | 0 | 0 |
| close_window | Interfaz | — | — | 0 | 0 | 1 | 0 |
| complete_budget_treatment | Acción | Sesión | — | 0 | 0 | 0 | 0 |
| complete_task | Acción | Sesión | — | 0 | 0 | 5 | 3 |
| consult_clinical_catalog | Lectura | — | — | 0 | 0 | 0 | 0 |
| consult_dental_knowledge | Lectura | — | — | 0 | 0 | 0 | 0 |
| consult_patient_sequence | Lectura | — | — | 0 | 0 | 0 | 0 |
| consult_reviewed_regimen | Lectura | — | — | 0 | 0 | 0 | 0 |
| consult_speakdent_manual | Lectura | — | — | 0 | 0 | 0 | 0 |
| consult_specialty_record | Lectura | — | — | 0 | 0 | 0 | 0 |
| consult_vademecum | Lectura | — | — | 0 | 0 | 0 | 0 |
| coordinate_clinical_visit | Acción | Sesión | — | 0 | 0 | 0 | 0 |
| create_agenda_block | Acción | Sesión | — | 0 | 0 | 0 | 0 |
| create_appointment | Acción | Sesión | — | 0 | 0 | 0 | 0 |
| create_reminder | Acción | Sesión | — | 0 | 0 | 0 | 0 |
| delete_reminder | Acción | Sesión | — | 0 | 0 | 0 | 0 |
| digest_send | Acción | Sesión | — | 0 | 0 | 0 | 0 |
| discard_budget_draft | Acción | Sesión | — | 0 | 0 | 0 | 0 |
| document_email | Acción | Sesión | — | 0 | 0 | 6 | 2 |
| document_issue | Acción | Sesión | — | 0 | 0 | 0 | 0 |
| document_pdf | Acción | Sesión | — | 0 | 0 | 0 | 0 |
| document_print | Acción | Sesión | — | 0 | 0 | 0 | 0 |
| document_save | Acción | Sesión | — | 0 | 0 | 5 | 1 |
| edit_budget_draft | Borrador | Sesión | — | 1 | 0 | 0 | 1 |
| fill_clinical_document | Borrador | Sesión | — | 0 | 0 | 12 | 0 |
| fill_field | Borrador | Sesión | — | 0 | 0 | 0 | 0 |
| fill_form | Borrador | Sesión | — | 0 | 0 | 0 | 0 |
| fill_new_patient_form | Acción | Sesión | — | 5 | 0 | 6 | 5 |
| find_evolutions_by_date | Lectura | — | Sí | 0 | 0 | 0 | 0 |
| find_patient | Lectura | — | Sí | 8 | 5 | 34 | 3 |
| find_ui_element | Lectura | — | — | 1 | 0 | 0 | 0 |
| get_appointment_availability | Lectura | — | Sí | 0 | 0 | 0 | 0 |
| get_budget_draft | Lectura | — | — | 1 | 1 | 1 | 0 |
| get_budget_operation_status | Lectura | — | — | 0 | 1 | 0 | 0 |
| get_cash_status | Lectura | — | — | 0 | 0 | 0 | 0 |
| get_clinical_review_plan | Lectura | — | — | 0 | 0 | 3 | 0 |
| get_clinical_review_status | Lectura | — | — | 0 | 0 | 0 | 0 |
| get_current_evolution_draft | Lectura | — | — | 0 | 0 | 0 | 0 |
| get_dental_chart | Lectura | — | Sí | 0 | 0 | 0 | 0 |
| get_evolution | Lectura | — | Sí | 0 | 1 | 0 | 0 |
| get_evolution_guide | Lectura | — | — | 0 | 0 | 0 | 0 |
| get_finance_report | Lectura | — | — | 0 | 0 | 0 | 0 |
| get_patient_record | Lectura | — | Sí | 0 | 0 | 0 | 0 |
| get_screen_state | Lectura | — | — | 0 | 1 | 1 | 0 |
| import_clinical_records | Acción | Sesión | — | 0 | 0 | 0 | 0 |
| intake_rut | Borrador | Sesión | — | 0 | 0 | 0 | 0 |
| intent_review | Diagnóstico | — | — | 74 | 76 | 257 | 12 |
| list_agenda | Lectura | — | Sí | 0 | 1 | 0 | 0 |
| list_agenda_blocks | Lectura | — | Sí | 0 | 0 | 0 | 0 |
| list_app_appointments | Lectura | — | Sí | 0 | 0 | 0 | 0 |
| list_budget_drafts | Lectura | — | — | 0 | 0 | 0 | 0 |
| list_budget_protocols | Lectura | — | — | 0 | 0 | 0 | 0 |
| list_budget_treatments | Lectura | — | Sí | 0 | 0 | 0 | 0 |
| list_buttons | Lectura | — | — | 1 | 0 | 0 | 0 |
| list_call_lists | Lectura | — | — | 0 | 0 | 0 | 0 |
| list_clinical_documents | Lectura | — | — | 0 | 0 | 2 | 0 |
| list_consent_templates | Lectura | — | — | 0 | 0 | 1 | 0 |
| list_local_printers | Lectura | — | — | 0 | 0 | 0 | 0 |
| list_patient_budgets | Lectura | — | — | 4 | 1 | 0 | 0 |
| list_patient_evolutions | Lectura | — | Sí | 0 | 1 | 0 | 0 |
| list_patient_images | Lectura | — | Sí | 0 | 0 | 0 | 0 |
| list_patient_payments | Lectura | — | Sí | 0 | 0 | 0 | 0 |
| list_received_imaging | Lectura | — | Sí | 0 | 0 | 0 | 0 |
| list_received_medical | Lectura | — | Sí | 0 | 0 | 0 | 0 |
| list_reminders | Lectura | — | — | 0 | 3 | 0 | 1 |
| list_team | Lectura | — | — | 0 | 0 | 0 | 0 |
| look_at_screen | Lectura | — | — | 3 | 0 | 0 | 0 |
| make_budget | Borrador | Sesión | — | 3 | 0 | 12 | 0 |
| manage_clinic_operations | Acción | Sesión | — | 0 | 0 | 0 | 0 |
| manage_clinical_document | Acción | Sesión | — | 0 | 0 | 0 | 0 |
| manage_implant_record | Acción | Sesión | — | 0 | 0 | 0 | 0 |
| manage_patient_finance | Acción | Sesión | — | 0 | 0 | 0 | 0 |
| manage_patient_image | Acción | Sesión | — | 0 | 0 | 0 | 0 |
| manage_periodontal_reading | Acción | Sesión | — | 0 | 0 | 0 | 0 |
| manage_specialty_record | Acción | Sesión | — | 0 | 0 | 0 | 0 |
| mark_teeth | Acción | Sesión | — | 0 | 0 | 10 | 2 |
| move_agenda_event | Acción | Sesión | — | 0 | 0 | 0 | 0 |
| move_app_appointment | Acción | Sesión | — | 0 | 0 | 0 | 0 |
| open_agenda_date | Interfaz | — | — | 0 | 0 | 0 | 0 |
| open_budget_draft | Borrador | Sesión | — | 1 | 0 | 0 | 0 |
| open_patient_record | Interfaz | — | — | 1 | 4 | 20 | 3 |
| open_payment_receipt_scanner | Interfaz | — | — | 0 | 0 | 0 | 0 |
| open_received_file | Interfaz | — | — | 0 | 0 | 0 | 0 |
| open_section | Interfaz | — | — | 0 | 0 | 0 | 0 |
| output_budget_pdf | Acción | Sesión | — | 0 | 0 | 0 | 0 |
| prepare_appointment_whatsapp | Borrador | Sesión | — | 0 | 0 | 0 | 0 |
| prepare_budget_email | Borrador | Sesión | — | 0 | 1 | 4 | 1 |
| prepare_budget_payment | Borrador | Sesión | — | 0 | 0 | 0 | 0 |
| press_button | Acción | Sesión | — | 2 | 0 | 0 | 0 |
| press_key | Acción | Sesión | — | 0 | 0 | 0 | 0 |
| preview_agenda_block | Lectura | — | Sí | 0 | 0 | 0 | 0 |
| preview_budget_pdf | Interfaz | — | — | 0 | 0 | 0 | 0 |
| print_budget | Acción | Sesión | — | 0 | 0 | 0 | 0 |
| print_local_document | Acción | Sesión | — | 0 | 0 | 0 | 0 |
| read_clinical_file | Acción | Sesión | — | 0 | 0 | 0 | 0 |
| read_patient_anamnesis | Lectura | — | — | 0 | 0 | 0 | 0 |
| register_budget_payment | Acción | Sesión | — | 0 | 0 | 0 | 0 |
| remove_agenda_block | Acción | Sesión | — | 0 | 0 | 0 | 0 |
| remove_existing_evolution | Acción | Sesión | — | 0 | 0 | 0 | 0 |
| rename_patient | Acción | Sesión | — | 0 | 0 | 0 | 0 |
| resolve_clinical_context | Lectura | — | — | 0 | 0 | 0 | 0 |
| resume_budget_draft | Borrador | Sesión | — | 0 | 0 | 0 | 0 |
| review_clinical_alerts | Lectura | — | — | 0 | 0 | 0 | 0 |
| review_patient_image | Interfaz | — | — | 0 | 0 | 0 | 0 |
| revise_current_draft | Borrador | Sesión | — | 0 | 0 | 0 | 0 |
| revise_existing_evolution | Acción | Sesión | — | 0 | 0 | 0 | 0 |
| save_budget_draft | Acción | Presupuesto | — | 1 | 1 | 1 | 1 |
| save_clinical_review | Acción | Sesión | — | 1 | 1 | 14 | 6 |
| save_periodontal_exam | Acción | Sesión | — | 0 | 0 | 0 | 0 |
| save_reviewed_evolution | Acción | Sesión | — | 0 | 0 | 0 | 0 |
| scroll_screen | Interfaz | — | — | 0 | 0 | 0 | 0 |
| scroll_to_element | Interfaz | — | — | 0 | 0 | 0 | 0 |
| search_agenda_availability | Lectura | — | Sí | 0 | 0 | 0 | 0 |
| search_budget_tariffs | Lectura | — | — | 3 | 0 | 0 | 1 |
| select_engine | Interfaz | — | — | 8 | 5 | 19 | 10 |
| select_option | Borrador | Sesión | — | 0 | 0 | 0 | 0 |
| send_appointment_email | Acción | Sesión | — | 0 | 0 | 0 | 0 |
| send_budget_email | Acción | Sesión | — | 0 | 3 | 4 | 3 |
| set_agenda_block_reason | Acción | Sesión | — | 0 | 0 | 0 | 0 |
| set_appointment_status | Acción | Sesión | — | 0 | 0 | 0 | 0 |
| set_tooth_status | Acción | Sesión | — | 0 | 0 | 2 | 0 |
| set_tooth_surface | Acción | Sesión | — | 0 | 0 | 0 | 0 |
| shift_agenda | Interfaz | — | — | 0 | 0 | 0 | 0 |
| show_app | Interfaz | — | — | 0 | 1 | 1 | 2 |
| show_budget_draft | Interfaz | — | — | 0 | 0 | 0 | 0 |
| show_microphone | Interfaz | — | — | 0 | 0 | 0 | 0 |
| stall_choose_option | Diagnóstico | — | — | 0 | 0 | 0 | 0 |
| stall_click | Diagnóstico | — | — | 0 | 0 | 0 | 0 |
| stall_fill_field | Diagnóstico | — | — | 0 | 0 | 0 | 0 |
| stall_fill_form | Diagnóstico | — | — | 0 | 0 | 0 | 0 |
| stall_find_ui_element | Diagnóstico | — | — | 0 | 0 | 0 | 0 |
| stall_focus_field | Diagnóstico | — | — | 0 | 0 | 0 | 0 |
| stall_press_button | Diagnóstico | — | — | 0 | 0 | 0 | 0 |
| stall_scroll_screen | Diagnóstico | — | — | 0 | 0 | 0 | 0 |
| stall_scroll_to_element | Diagnóstico | — | — | 0 | 0 | 0 | 0 |
| stall_select_option | Diagnóstico | — | — | 0 | 0 | 0 | 0 |
| stall_type_text | Diagnóstico | — | — | 0 | 0 | 0 | 0 |
| stop_ui_actions | Interfaz | — | — | 0 | 0 | 0 | 0 |
| structure_clinical_evolution | Borrador | Sesión | — | 2 | 3 | 20 | 1 |
| structure_document_dictation | Borrador | Sesión | — | 0 | 0 | 0 | 0 |
| structure_patient_anamnesis | Borrador | Sesión | — | 0 | 0 | 0 | 0 |
| track_patient_tasks | Acción | Sesión | — | 0 | 0 | 0 | 0 |
| type_text | Borrador | Sesión | — | 0 | 0 | 0 | 0 |
| unknown_tool | Diagnóstico | — | — | 0 | 0 | 0 | 0 |
| update_patient_contact | Acción | Sesión | — | 0 | 0 | 0 | 0 |
| update_reminder | Acción | Sesión | — | 0 | 0 | 0 | 0 |
| upload_cadcam_file | Acción | Sesión | — | 0 | 0 | 0 | 0 |
| upload_patient_image | Acción | Sesión | — | 0 | 0 | 0 | 0 |
| validate_budget_draft | Lectura | — | — | 0 | 0 | 0 | 0 |
| voice_volume | Interfaz | — | — | 0 | 0 | 0 | 0 |
| zoom_screen | Interfaz | — | — | 0 | 0 | 0 | 0 |

## La orden basta (27-dic-2026)

Lo que agrega o corrige un dato y se puede deshacer se hace con la orden, se relee y Niza dice qué quedó: piezas del odontograma, implantes, imágenes, borradores de documentos, especialidades, bloqueos de una vez, controles, bandeja, inventario y boxes. La lista está en `lib/niza-direct-order.ts` y en `canExecuteDirectly`.

Conservan una sola pregunta: eliminar, anular, cobrar o mover dinero, cambiar precios, firmar, enviar, permisos del equipo, y guardar una evolución o un examen periodontal. También se pregunta al marcar piezas si no se oyó la orden o si el cambio borra un hallazgo. Un «no», una corrección u otra ficha detienen la orden directa antes de escribir.

## Evolución y odontograma en dos pasos (27-dic-2026)

La pregunta de guardar la evolución es solo por el texto. Con la evolución ya guardada y comprobada, `save_clinical_review` trae `nextQuestion` con las piezas dictadas (`lib/niza-review-chart.ts`) y su propio `confirmationId` para `mark_teeth`. Con el «sí» se escriben solo esas piezas, ligadas a la evolución, sin pisar las que cambiaron entretanto, y se releen. Con un «no» la evolución queda guardada y el odontograma no cambia. Una pieza dudosa se nombra como pendiente y no frena a las demás.

«No, con odontograma» y «solo como texto» contestan cómo guardarla; no son una negativa. «Solo como texto» omite la segunda pregunta. Si la orden ya trae la marca («guárdala y marca la 16…»), Niza sigue con ella sin preguntar aparte.
