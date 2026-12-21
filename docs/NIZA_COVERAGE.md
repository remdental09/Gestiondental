# Cobertura operativa de Niza

El catálogo con vademécum habilitado contiene 139 herramientas de negocio e interfaz. Voz agrega select_engine al activar motores. El chat excluye voice_volume y show_microphone. Los permisos se aplican en la cuenta, las rutas y los manejadores. El registro por sí solo no acredita ejecución.

## Accesos por pantalla

Cada sección admite open_section y cada pestaña de ficha admite open_patient_record dentro del rol. Las columnas recogen el mapa de descubrimiento. Las áreas administrativas usan manage_clinic_operations y sus validaciones.

| Vista | Herramientas | Operaciones o áreas |
|---|---|---|
| Menú · Inicio | open_section, list_agenda, structure_clinical_evolution, fill_new_patient_form | — |
| Menú · Resumen | open_section, list_agenda, manage_clinic_operations | dashboard |
| Menú · Dashboard | open_section, manage_clinic_operations | dashboard |
| Menú · Pacientes | import_clinical_records, update_patient_contact, find_patient, get_patient_record, open_patient_record, fill_new_patient_form, rename_patient, manage_clinic_operations | pacientes, patient_delete |
| Menú · Agenda | open_agenda_date, shift_agenda, list_agenda_blocks, preview_agenda_block, search_agenda_availability, list_app_appointments, agenda_confirmations, list_agenda, get_appointment_availability, create_appointment, move_app_appointment, cancel_app_appointment, set_appointment_status, create_agenda_block, remove_agenda_block, send_appointment_email, prepare_appointment_whatsapp, manage_clinic_operations | horarios, boxes, profesionales, correo_agenda, professional_create, professional_update, professional_delete, mail_settings, box_create, box_update, schedule_save, schedule_delete |
| Menú · Controles | manage_clinic_operations, list_call_lists | controles, control_create, control_update, control_delete, contactos, contact_mark |
| Menú · Presupuestos | list_patient_budgets, search_budget_tariffs, list_budget_protocols, apply_budget_protocol, make_budget, open_budget_draft, get_budget_draft, list_budget_drafts, resume_budget_draft, validate_budget_draft, get_budget_operation_status, edit_budget_draft, discard_budget_draft, show_budget_draft, save_budget_draft, preview_budget_pdf, print_budget, close_budget_preview, output_budget_pdf, prepare_budget_email, send_budget_email, complete_budget_treatment | — |
| Menú · Caja | get_cash_status, manage_clinic_operations | caja, cash_open, cash_movement, cash_void, cash_close |
| Menú · Finanzas y Auditoría | open_section, get_finance_report | — |
| Menú · Pagos | list_patient_payments, manage_patient_finance, prepare_budget_payment, register_budget_payment, open_payment_receipt_scanner | — |
| Menú · Imagenología recibida | list_received_imaging, open_received_file, manage_clinic_operations | bandeja, inbox_classify, inbox_assign, inbox_discard |
| Menú · Exámenes y pases | list_received_medical, open_received_file, manage_clinic_operations | bandeja, inbox_classify, inbox_assign, inbox_discard |
| Menú · Aranceles | search_budget_tariffs, manage_clinic_operations | aranceles, tariff_price, tariff_catalog, tariff_preference, tariff_custom_create, tariff_custom_update, tariff_custom_delete |
| Menú · Configuración | list_team, manage_clinic_operations, list_local_printers, print_local_document | perfil, equipo, clinica, numeracion, boxes, horarios, profesionales, correo_agenda, resumen_agenda, enlaces_pago, conexiones, professional_create, professional_update, professional_delete, mail_settings, numbering_update, clinic_update, box_create, box_update, schedule_save, schedule_delete, digest_update, digest_send, payment_link, profile_update, team_invite, team_resend, team_role, team_revoke |
| Menú · Documentación | structure_document_dictation, read_clinical_file, list_clinical_documents, fill_clinical_document, manage_clinical_document, list_consent_templates, print_local_document | — |
| Menú · Inventario | manage_clinic_operations | inventario, inventory_item, inventory_movement |
| Ficha · evoluciones | read_patient_anamnesis, structure_patient_anamnesis, get_current_evolution_draft, amend_clinical_review, revise_current_draft, structure_clinical_evolution, get_clinical_review_plan, save_clinical_review, list_patient_evolutions, get_evolution, revise_existing_evolution, remove_existing_evolution | — |
| Ficha · historial | get_patient_record, list_patient_evolutions, open_patient_record | — |
| Ficha · odontograma | consult_specialty_record, get_dental_chart, mark_teeth, set_tooth_status, set_tooth_surface | — |
| Ficha · periodontograma | consult_specialty_record, get_dental_chart, save_periodontal_exam, manage_periodontal_reading | — |
| Ficha · imagenes | read_clinical_file, list_patient_images, review_patient_image, upload_patient_image, manage_patient_image | — |
| Ficha · cadcam | upload_cadcam_file, consult_specialty_record, manage_specialty_record | cadcam |
| Ficha · productos | consult_specialty_record, manage_specialty_record | productos |
| Ficha · endodoncia | consult_specialty_record, manage_specialty_record | endodoncia |
| Ficha · implantologia | consult_specialty_record, manage_implant_record | — |
| Ficha · ortodoncia | consult_specialty_record, manage_specialty_record | ortodoncia |
| Ficha · presupuestos | list_patient_budgets, search_budget_tariffs, list_budget_protocols, apply_budget_protocol, make_budget, open_budget_draft, get_budget_draft, list_budget_drafts, resume_budget_draft, validate_budget_draft, get_budget_operation_status, edit_budget_draft, discard_budget_draft, show_budget_draft, save_budget_draft, preview_budget_pdf, print_budget, close_budget_preview, output_budget_pdf, prepare_budget_email, send_budget_email, complete_budget_treatment, list_patient_payments, manage_patient_finance, prepare_budget_payment, register_budget_payment, open_payment_receipt_scanner | — |
| Ficha · pagos | list_patient_payments, manage_patient_finance, prepare_budget_payment, register_budget_payment, open_payment_receipt_scanner | — |
| Ficha · aranceles | search_budget_tariffs, manage_clinic_operations | aranceles, tariff_price, tariff_catalog, tariff_preference, tariff_custom_create, tariff_custom_update, tariff_custom_delete |

## Visibilidad según el rol

La tabla aplica las reglas de navegación de la interfaz. Una vista visible no concede permiso de escritura. La primera fila comprueba acceso a las rutas de voz y chat. Cada acción también está sujeta a la sesión y las comprobaciones de su módulo.

| Destino | titular | admin | dentista | recepcion | asistente |
|---|---|---|---|---|---|
| Voz y chat | Sí | Sí | Sí | No | No |
| Menú · Inicio | Sí | Sí | Sí | Sí | Sí |
| Menú · Resumen | Sí | Sí | Sí | No | No |
| Menú · Dashboard | Sí | Sí | Sí | Sí | No |
| Menú · Pacientes | Sí | Sí | Sí | Sí | Sí |
| Menú · Agenda | Sí | Sí | Sí | Sí | Sí |
| Menú · Controles | Sí | Sí | Sí | Sí | Sí |
| Menú · Presupuestos | Sí | Sí | Sí | Sí | No |
| Menú · Caja | Sí | Sí | Sí | Sí | No |
| Menú · Finanzas y Auditoría | Sí | Sí | Sí | No | No |
| Menú · Pagos | Sí | Sí | Sí | Sí | No |
| Menú · Imagenología recibida | Sí | Sí | Sí | No | No |
| Menú · Exámenes y pases | Sí | Sí | Sí | No | No |
| Menú · Aranceles | Sí | Sí | Sí | No | No |
| Menú · Configuración | Sí | Sí | Sí | Sí | Sí |
| Menú · Documentación | Sí | Sí | Sí | No | No |
| Menú · Inventario | Sí | Sí | Sí | No | No |
| Ficha · evoluciones | Sí | Sí | Sí | No | Sí |
| Ficha · historial | Sí | Sí | Sí | Sí | Sí |
| Ficha · odontograma | Sí | Sí | Sí | No | Sí |
| Ficha · periodontograma | Sí | Sí | Sí | No | Sí |
| Ficha · imagenes | Sí | Sí | Sí | No | Sí |
| Ficha · cadcam | Sí | Sí | Sí | No | No |
| Ficha · productos | Sí | Sí | Sí | No | No |
| Ficha · endodoncia | Sí | Sí | Sí | No | Sí |
| Ficha · implantologia | Sí | Sí | Sí | No | No |
| Ficha · ortodoncia | Sí | Sí | Sí | No | Sí |
| Ficha · presupuestos | Sí | Sí | Sí | Sí | Sí |
| Ficha · pagos | Sí | Sí | Sí | Sí | No |
| Ficha · aranceles | Sí | Sí | Sí | No | No |

## Sin ficha abierta (Inicio, Agenda, Pacientes y demás secciones)

Con un paciente identificado se pueden consultar siete especialidades y listar registros de especialidad, pagos y cuotas desde cualquier sección sin ficha abierta (antes solo desde Inicio). En implantes, imágenes y mediciones periodontales existentes se conserva la confirmación asociada a la clínica, paciente y versión. Las preparaciones que solo existen dentro de la ficha (revisor de evoluciones, anamnesis, visor de imágenes, visita clínica) abren esa ficha como soporte aunque no se pidiera verla, salvo que haya un formulario en edición. Una escritura o confirmación nunca abre otra ficha para ejecutarse. Una ficha abierta distinta no se sustituye de forma implícita.

## Esquemas de sesión

Se indican los parámetros de primer nivel. El asterisco marca los obligatorios. Los parámetros anidados y sus restricciones se consultan en clinicalFunctions. Las opciones pueden variar por cuenta.

La columna Ejecutor indica qué código real atiende la llamada; el script falla si alguna queda sin conexión. Voz y chat comparten el mismo ejecutor, permisos y confirmaciones; el chat solo omite las dos funciones de audio.

| Función | Motores | Ejecutor | Voz | Chat | Parámetros | Acciones declaradas |
|---|---|---|---|---|---|---|
| `adjust_image` | todos | liveUiNames | Sí | Sí | action∗, percent, confirmationId | center, in, out, reset, set |
| `agenda_confirmations` | todos | rama propia del panel | Sí | Sí | day, from, to, professional, offset, responseOffset, responseVersion, confirmationId |  |
| `amend_clinical_review` | clinico | rama propia del panel | Sí | Sí | patientId∗, reviewId∗, transcript∗, confirmationId |  |
| `append_clinical_evolution` | clinico | rama propia del panel | Sí | Sí | patientId∗, fullName∗, identityBirthDate, identityRut, clinicalDate, title, body∗, sourceDocumentId, requestId, confirmed∗, confirmationId |  |
| `apply_budget_protocol` | gestion | liveBudgetNames | Sí | Sí | patientId, draftId, revision∗, protocolId∗, confirmationId |  |
| `assess_reviewed_regimen` | clinico | liveVademecumNames | Sí | Sí | drug∗, indication∗, presentation∗, confirmationId |  |
| `cancel_agenda_event` | gestion | /api/live/action | Sí | Sí | agendaRef∗, day∗, time∗, title, action∗, confirmed∗, confirmationId | cancelar, eliminar |
| `cancel_app_appointment` | gestion | /api/live/action | Sí | Sí | appointmentId∗, patientId∗, fullName∗, identityRut, identityBirthDate, confirmed∗, confirmationId |  |
| `choose_option` | todos | liveUiNames | Sí | Sí | ref, label, context, option∗, confirmationId |  |
| `click` | todos | liveUiNames | Sí | Sí | ref, label, context, double, hover, confirmationId |  |
| `clinical_preferences` | todos | rama propia del panel | Sí | Sí | action∗, kind, phrase, replacement, confirmationId | list, remember, observe, forget |
| `close_budget_preview` | gestion | liveBudgetDeliveryNames | Sí | Sí | patientId∗, budgetId∗, confirmationId |  |
| `close_window` | todos | liveUiNames | Sí | Sí | confirmationId |  |
| `complete_budget_treatment` | todos | rama propia del panel | Sí | Sí | patientId∗, budgetId∗, treatmentRef∗, doneOn∗, confirmationId |  |
| `consult_clinical_catalog` | clinico | liveSpecialistNames | Sí | Sí | catalog∗, query∗, confirmationId |  |
| `consult_dental_knowledge` | clinico | liveSpecialistNames | Sí | Sí | query∗, confirmationId |  |
| `consult_patient_sequence` | todos | rama propia del panel | Sí | Sí | patientId∗, steps∗, confirmationId |  |
| `consult_reviewed_regimen` | clinico | liveVademecumNames | Sí | Sí | drug∗, indication∗, presentation∗, confirmationId |  |
| `consult_speakdent_manual` | todos | liveManualNames | Sí | Sí | query, confirmationId |  |
| `consult_specialty_record` | clinico | rama propia del panel | Sí | Sí | patientId∗, specialty∗, tooth, numbering, offset, confirmationId |  |
| `consult_vademecum` | clinico | liveVademecumNames | Sí | Sí | farmaco, escenario, anestesico, via, edad_anos, peso_kg, alergias_dichas, medicamentos_dichos, condiciones_dichas, confirmationId |  |
| `coordinate_clinical_visit` | todos | rama propia del panel | Sí | Sí | patientId∗, action∗, steps, confirmationId | start, status, skip, finish |
| `create_agenda_block` | gestion | rama propia del panel | Sí | Sí | day∗, start∗, end∗, scope∗, boxId, professionalId, reason∗, note, repeat, until, boxName∗, previewToken∗, confirmed∗, confirmationId |  |
| `create_appointment` | gestion | rama propia del panel | Sí | Sí | patientId, newPatient, phone, differentPerson, fullName∗, identityRut, identityBirthDate, day∗, time∗, minutes∗, reason∗, box, rememberBox, professional, acceptOverlap, confirmed∗, confirmationId |  |
| `create_reminder` | gestion | liveReminderNames | Sí | Sí | text∗, eventDate, daysBefore, time, frequency, everyHours, everyDays, patientId, patientName, note, repeatEvent, confirmationId |  |
| `delete_reminder` | gestion | liveReminderNames | Sí | Sí | id∗, confirmationId |  |
| `discard_budget_draft` | gestion | liveBudgetNames | Sí | Sí | patientId, draftId, draftIds, confirmationId |  |
| `edit_budget_draft` | gestion | liveBudgetNames | Sí | Sí | patientId, draftId, revision∗, operation∗, title, notes, index, row, confirmationId | title, add, update, remove, notes |
| `fill_clinical_document` | todos | liveDocumentNames | Sí | Sí | patientId, newDraft, list, kind∗, medications, removeMedication, instrucciones, prescripcion, diagnostico, examenes, motivo, observaciones, vigencia, templateId, procedimiento, descripcion, riesgos, alternativas, declaracion, skip, save, allowIncompleteDraft, expectedRevision, emit, print, downloadPdf, email, documentId, confirmationId |  |
| `fill_field` | todos | liveUiNames | Sí | Sí | label∗, text∗, confirmationId |  |
| `fill_form` | todos | liveUiNames | Sí | Sí | form, section, dictado, respuesta, target, fields, skip, append, finish, confirmationId |  |
| `fill_new_patient_form` | todos | livePatientNames | Sí | Sí | name, rut, documentType, occupation, gender, maritalStatus, nationality, education, documentCountry, birthDate, phone, email, reason, skip, quick, save, resume, differentPerson, confirmationId |  |
| `find_evolutions_by_date` | clinico | /api/live/action | Sí | Sí | clinicalDate∗, patientId, afterId, responseOffset, responseVersion, confirmationId |  |
| `find_patient` | todos | rama propia del panel | Sí | Sí | query∗, responseOffset, responseVersion, confirmationId |  |
| `find_ui_element` | todos | liveUiNames | Sí | Sí | query∗, context, kind, confirmationId |  |
| `get_appointment_availability` | gestion | /api/live/action | Sí | Sí | day, time, minutes, boxesOnly, responseOffset, responseVersion, confirmationId |  |
| `get_budget_draft` | gestion | liveBudgetNames | Sí | Sí | patientId, draftId, confirmationId |  |
| `get_budget_operation_status` | gestion | liveBudgetNames | Sí | Sí | patientId, confirmationId |  |
| `get_cash_status` | gestion | liveAdminNames | Sí | Sí | confirmationId |  |
| `get_clinical_review_plan` | clinico | rama propia del panel | Sí | Sí | patientId∗, reviewId∗, confirmationId |  |
| `get_clinical_review_status` | clinico | rama propia del panel | Sí | Sí | patientId∗, reviewId∗, confirmationId |  |
| `get_current_evolution_draft` | clinico | rama propia del panel | Sí | Sí | confirmationId |  |
| `get_dental_chart` | clinico | /api/live/action | Sí | Sí | patientId∗, responseOffset, responseVersion, confirmationId |  |
| `get_evolution` | clinico | rama propia del panel | Sí | Sí | patientId∗, evolutionId∗, responseOffset, responseVersion, confirmationId |  |
| `get_evolution_guide` | clinico | rama propia del panel | Sí | Sí | confirmationId |  |
| `get_finance_report` | gestion | liveAdminNames | Sí | Sí | from, to, section, offset, confirmationId |  |
| `get_patient_record` | todos | rama propia del panel | Sí | Sí | patientId∗, responseOffset, responseVersion, confirmationId |  |
| `get_screen_state` | todos | liveScreenNames | Sí | Sí | confirmationId |  |
| `import_clinical_records` | todos | nizaFileNames | Sí | Sí | numbering, confirmationId |  |
| `list_agenda` | gestion | rama propia del panel | Sí | Sí | from, to, patientId, query, offset, professional, includeCancelled, confirmation, priorityOnly, responseOffset, responseVersion, confirmationId |  |
| `list_agenda_blocks` | gestion | /api/live/action | Sí | Sí | from∗, to∗, offset, responseOffset, responseVersion, confirmationId |  |
| `list_app_appointments` | gestion | /api/live/action | Sí | Sí | day∗, patientId, responseOffset, responseVersion, confirmationId |  |
| `list_budget_drafts` | gestion | liveBudgetNames | Sí | Sí | patientId, confirmationId |  |
| `list_budget_protocols` | gestion | liveBudgetNames | Sí | Sí | confirmationId |  |
| `list_budget_treatments` | clinico, gestion | /api/live/action | Sí | Sí | patientId∗, clinicalDate, responseOffset, responseVersion, confirmationId |  |
| `list_buttons` | todos | liveUiNames | Sí | Sí | query, confirmationId |  |
| `list_call_lists` | gestion | liveAdminNames | Sí | Sí | list, months, limit, offset, confirmationId |  |
| `list_clinical_documents` | todos | rama propia del panel | Sí | Sí | patientId∗, kind, offset, confirmationId |  |
| `list_consent_templates` | todos | rama propia del panel | Sí | Sí | query, confirmationId |  |
| `list_local_printers` | todos | localPrintNames | Sí | Sí | confirmationId |  |
| `list_patient_budgets` | todos | liveBudgetNames | Sí | Sí | patientId∗, budgetId, confirmationId |  |
| `list_patient_evolutions` | clinico | /api/live/action | Sí | Sí | patientId∗, fromDate, toDate, cursor, responseOffset, responseVersion, confirmationId |  |
| `list_patient_images` | clinico | /api/live/action | Sí | Sí | patientId∗, kind, limit, offset, responseOffset, responseVersion, confirmationId |  |
| `list_patient_payments` | gestion | /api/live/action | Sí | Sí | patientId∗, limit, offset, responseOffset, responseVersion, confirmationId |  |
| `list_received_imaging` | clinico | /api/live/action | Sí | Sí | query, limit, offset, responseOffset, responseVersion, confirmationId |  |
| `list_received_medical` | clinico | /api/live/action | Sí | Sí | query, limit, offset, responseOffset, responseVersion, confirmationId |  |
| `list_reminders` | gestion | liveReminderNames | Sí | Sí | confirmationId |  |
| `list_team` | todos | liveTeamNames | Sí | Sí | confirmationId |  |
| `look_at_screen` | todos | liveUiNames | Sí | Sí | query, all, confirmationId |  |
| `make_budget` | todos | liveBudgetNames | Sí | Sí | patientId∗, target∗, draftId, budgetId, title, items, revision, discountPercent, save, allowUndefinedValues, confirmationId |  |
| `manage_clinic_operations` | todos | clinicOperationsNames | Sí | Sí | action∗, area, operation, fields, screen, offset, patientId, reviewId, month, year, professional, confirmationId | list, prepare, apply, capabilities, patient_delete, contact_mark, professional_create, professional_update, professional_delete, mail_settings, control_create, control_update, control_delete, cash_open, cash_movement, cash_void, cash_close, tariff_price, tariff_catalog, tariff_preference, tariff_custom_create, tariff_custom_update, tariff_custom_delete, inbox_classify, inbox_discard, inbox_assign, inventory_item, inventory_movement, numbering_update, clinic_update, box_create, box_update, schedule_save, schedule_delete, digest_update, digest_send, payment_link, profile_update, team_invite, team_resend, team_role, team_revoke |
| `manage_clinical_document` | todos | recordManagementNames | Sí | Sí | patientId∗, documentId∗, operation∗, content, confirmationId | update, replace, delete, annul |
| `manage_implant_record` | clinico | recordManagementNames | Sí | Sí | patientId∗, operation∗, implantId, fields, phase, date, text, imageId, view, confirmationId | create, update, stage, removeStage, note, linkImage, unlinkImage, delete |
| `manage_patient_finance` | gestion | rama propia del panel | Sí | Sí | patientId∗, action∗, operation, paymentId, budgetId, reason, changes, reviewId, offset, confirmationId | list, prepare, apply, edit_payment, plan_installments, save_link, send_link |
| `manage_patient_image` | clinico | recordManagementNames | Sí | Sí | patientId∗, imageId∗, operation∗, metadata, confirmationId | update, delete |
| `manage_periodontal_reading` | clinico | recordManagementNames | Sí | Sí | patientId∗, examId, toothFDI, offset, operation∗, reading, confirmationId | list, update, remove |
| `manage_specialty_record` | clinico | rama propia del panel | Sí | Sí | patientId∗, action∗, specialty∗, operation, recordId, childId, tooth, numbering, changes, reviewId, confirmationId | list, prepare, apply, create, update, add_session, add_control, update_plan, update_diagnosis, update_control, delete_control, update_session, delete_session, create_template, update_template, delete_template, finish, reopen, delete, create_link, create_folder |
| `mark_teeth` | clinico | liveChartNames | Sí | Sí | patientId, fullName∗, identityBirthDate, identityRut, changes∗, confirmationId |  |
| `move_agenda_event` | gestion | /api/live/action | Sí | Sí | agendaRef∗, day∗, time∗, newDay∗, newTime∗, minutes, confirmed∗, confirmationId |  |
| `move_app_appointment` | gestion | /api/live/action | Sí | Sí | appointmentId∗, patientId∗, fullName∗, identityRut, identityBirthDate, day∗, time∗, minutes, box, professional, acceptOverlap, confirmed∗, confirmationId |  |
| `open_agenda_date` | todos | liveNavigationNames | Sí | Sí | day∗, view, confirmationId |  |
| `open_budget_draft` | todos | liveBudgetNames | Sí | Sí | patientId∗, budgetId, title, newDraft, confirmationId |  |
| `open_patient_record` | todos | liveNavigationNames | Sí | Sí | patientId∗, tab, evolutionIds, expandAll, imageId, tooth, numbering, confirmationId |  |
| `open_payment_receipt_scanner` | gestion | liveBudgetNames | Sí | Sí | patientId∗, budgetId∗, confirmationId |  |
| `open_received_file` | todos | liveNavigationNames | Sí | Sí | imageId∗, mode∗, confirmationId | imagen, medico |
| `open_section` | todos | liveNavigationNames | Sí | Sí | section∗, confirmationId |  |
| `output_budget_pdf` | gestion | liveBudgetDeliveryNames | Sí | Sí | patientId∗, budgetId∗, mode∗, destination∗, confirmationId | detailed, total, no-prices, printer, pdf |
| `prepare_appointment_whatsapp` | gestion | rama propia del panel | Sí | Sí | agendaRef∗, patientId∗, day∗, time∗, confirmationId |  |
| `prepare_budget_email` | gestion | liveBudgetDeliveryNames | Sí | Sí | patientId, budgetId∗, confirmationId |  |
| `prepare_budget_payment` | gestion | liveBudgetNames | Sí | Sí | patientId∗, budgetId∗, amount∗, method∗, paidOn, concept, items, confirmationId |  |
| `press_button` | todos | liveUiNames | Sí | Sí | label∗, context, answer, confirmationId |  |
| `press_key` | todos | liveUiNames | Sí | Sí | key∗, ref, confirmationId |  |
| `preview_agenda_block` | gestion | /api/live/action | Sí | Sí | day∗, start∗, end∗, scope∗, boxId, professionalId, reason∗, note, repeat, until, responseOffset, responseVersion, confirmationId |  |
| `preview_budget_pdf` | gestion | liveBudgetDeliveryNames | Sí | Sí | patientId, budgetId∗, mode, confirmationId | detailed, total, no-prices |
| `print_budget` | gestion | liveBudgetNames | Sí | Sí | patientId, budgetId∗, mode, confirmationId | detailed, total, no-prices |
| `print_local_document` | todos | localPrintNames | Sí | Sí | patientId∗, documentId∗, printerName∗, copies, confirmationId |  |
| `read_clinical_file` | todos | nizaFileNames | Sí | Sí | source∗, patientId, imageId, inboxId, offset, version, ocr, entryIndex, archiveVersion, confirmationId |  |
| `read_patient_anamnesis` | todos | nizaFileNames | Sí | Sí | patientId∗, confirmationId |  |
| `register_budget_payment` | gestion | liveBudgetNames | Sí | Sí | patientId∗, reviewId∗, confirmationId |  |
| `remove_agenda_block` | gestion | rama propia del panel | Sí | Sí | blockId∗, revision∗, removeScope∗, occurrenceDay, day∗, start∗, end∗, reason∗, repeat∗, until, boxName∗, confirmed∗, confirmationId |  |
| `remove_existing_evolution` | clinico | rama propia del panel | Sí | Sí | patientId∗, evolutionId∗, mode∗, reason, expectedBody∗, expectedTitle∗, confirmationId | annul, delete |
| `rename_patient` | todos | livePatientNames | Sí | Sí | patientId∗, expectedName∗, name∗, confirmationId |  |
| `resolve_clinical_context` | todos | rama propia del panel | Sí | Sí | patientId∗, intent∗, tooth, numbering, surfaces, budgetId, amount, unit, confirmationId |  |
| `resume_budget_draft` | gestion | liveBudgetNames | Sí | Sí | patientId, draftId, confirmationId |  |
| `review_clinical_alerts` | todos | rama propia del panel | Sí | Sí | patientId∗, body, clinicalDate, teeth, confirmationId |  |
| `review_patient_image` | clinico | liveSpecialistNames | Sí | Sí | patientId∗, imageId∗, mode∗, confirmationId | recover, photo_quality, clinical_description |
| `revise_current_draft` | clinico | rama propia del panel | Sí | Sí | expectedRevision∗, body∗, title, confirmationId |  |
| `revise_existing_evolution` | clinico | rama propia del panel | Sí | Sí | patientId∗, evolutionId∗, expectedBody∗, body∗, title, confirmationId |  |
| `save_budget_draft` | gestion | liveBudgetNames | Sí | Sí | patientId, draftId, revision, allowUndefinedValues, confirmationId |  |
| `save_clinical_review` | clinico | rama propia del panel | Sí | Sí | patientId∗, reviewId∗, revision∗, confirmationId |  |
| `save_periodontal_exam` | clinico | rama propia del panel | Sí | Sí | patientId∗, fullName∗, identityBirthDate, identityRut, teeth∗, epb, classification, confirmed∗, confirmationId |  |
| `save_reviewed_evolution` | clinico | rama propia del panel | Sí | Sí | expectedRevision∗, confirmationId |  |
| `scroll_screen` | todos | liveUiNames | Sí | Sí | direction, ref, amount, confirmationId |  |
| `scroll_to_element` | todos | liveUiNames | Sí | Sí | ref, query, context, confirmationId |  |
| `search_agenda_availability` | gestion | /api/live/action | Sí | Sí | from∗, to∗, minutes, boxId, professionalId, offset, limit, responseOffset, responseVersion, confirmationId |  |
| `search_budget_tariffs` | gestion | liveBudgetNames | Sí | Sí | query∗, confirmationId |  |
| `select_option` | todos | liveUiNames | Sí | Sí | label∗, option∗, confirmationId |  |
| `send_appointment_email` | gestion | rama propia del panel | Sí | Sí | agendaRef∗, patientId∗, day∗, time∗, confirmationId |  |
| `send_budget_email` | gestion | liveBudgetDeliveryNames | Sí | Sí | patientId∗, budgetId∗, reviewId∗, confirmationId |  |
| `set_appointment_status` | gestion | /api/live/action | Sí | Sí | agendaRef∗, day∗, time∗, status, priority, note, remindDays, confirmationId |  |
| `set_tooth_status` | clinico | rama propia del panel | Sí | Sí | patientId∗, fullName∗, identityBirthDate, identityRut, toothFDI∗, status∗, remove, crownMaterial, crownShade, missingReason, confirmed∗, confirmationId |  |
| `set_tooth_surface` | clinico | rama propia del panel | Sí | Sí | patientId∗, fullName∗, identityBirthDate, identityRut, toothFDI∗, surface∗, finding∗, confirmed∗, confirmationId |  |
| `shift_agenda` | todos | liveNavigationNames | Sí | Sí | direction∗, unit∗, confirmationId |  |
| `show_app` | todos | liveViewNames | Sí | Sí | confirmationId |  |
| `show_budget_draft` | gestion | liveBudgetNames | Sí | Sí | patientId, draftId, confirmationId |  |
| `show_microphone` | todos | liveViewNames | Sí | No (audio) | confirmationId |  |
| `stop_ui_actions` | todos | liveUiNames | Sí | Sí | confirmationId |  |
| `structure_clinical_evolution` | clinico | rama propia del panel | Sí | Sí | patientId∗, fullName∗, transcript∗, clinicalDate, evolutionId, confirmationId |  |
| `structure_document_dictation` | clinico | liveSpecialistNames | Sí | Sí | patientId, kind∗, transcript∗, confirmationId |  |
| `structure_patient_anamnesis` | clinico | liveSpecialistNames | Sí | Sí | patientId∗, transcript∗, mode∗, confirmationId | interview, dictation |
| `track_patient_tasks` | todos | rama propia del panel | Sí | Sí | patientId∗, action∗, tasks, confirmationId | start, status, skip, clear |
| `type_text` | todos | liveUiNames | Sí | Sí | ref, label, context, text, mode, enter, confirmationId | replace, append, clear |
| `update_patient_contact` | gestion | rama propia del panel | Sí | Sí | patientId∗, fullName∗, identityBirthDate, identityRut, rut, documentType, documentCountry, phone, email, confirmed∗, confirmationId |  |
| `update_reminder` | gestion | liveReminderNames | Sí | Sí | id∗, text, eventDate, daysBefore, time, frequency, everyHours, everyDays, patientId, patientName, note, repeatEvent, status, snoozeMinutes, confirmationId |  |
| `upload_cadcam_file` | todos | nizaFileNames | Sí | Sí | patientId∗, kind∗, storage, metadata, confirmationId |  |
| `upload_patient_image` | clinico | rama propia del panel | Sí | Sí | patientId∗, kind∗, tooth∗, note∗, confirmationId |  |
| `validate_budget_draft` | gestion | liveBudgetNames | Sí | Sí | patientId, draftId, allowUndefinedValues, confirmationId |  |
| `voice_volume` | todos | liveUiNames | Sí | No (audio) | action∗, percent, confirmationId | up, down, reset, set |
| `zoom_screen` | todos | liveUiNames | Sí | Sí | action∗, percent, confirmationId | in, out, reset, set |

## Controles de interfaz

Conteo estático de etiquetas JSX por archivo. Incluye variantes condicionales y componentes reutilizados. Un control repetido por fila se cuenta una vez. La última columna señala controles sin texto hijo ni etiqueta explícita en el mismo nodo para revisión en navegador. Pueden tener una etiqueta externa. La interacción genérica depende de la visibilidad, el formulario activo y las protecciones de la aplicación.

| Archivo | Botones | Campos | Listas | Sin texto ni etiqueta local |
|---|---:|---:|---:|---:|
| app/page.tsx | 79 | 30 | 3 | 31 |
| components/agenda-block-dialog.tsx | 6 | 6 | 1 | 5 |
| components/agenda-block-period.tsx | 5 | 2 | 0 | 3 |
| components/agenda-box-day.tsx | 27 | 11 | 9 | 20 |
| components/agenda-digest-settings.tsx | 4 | 4 | 1 | 2 |
| components/anamnesis-dialog.tsx | 10 | 14 | 1 | 13 |
| components/appointment-block-notice.tsx | 1 | 0 | 0 | 0 |
| components/appointment-mail-settings.tsx | 3 | 2 | 1 | 2 |
| components/appointment-week-mini.tsx | 6 | 0 | 0 | 1 |
| components/aranceles.tsx | 14 | 7 | 2 | 3 |
| components/audit-panel.tsx | 5 | 0 | 0 | 1 |
| components/biomedical-products.tsx | 17 | 20 | 1 | 13 |
| components/box-panel.tsx | 12 | 6 | 3 | 6 |
| components/budget-cards-board.tsx | 3 | 1 | 0 | 1 |
| components/budget-format-editor.tsx | 3 | 8 | 0 | 4 |
| components/budget-format-panel.tsx | 2 | 0 | 0 | 2 |
| components/budget-open-drafts.tsx | 2 | 0 | 0 | 0 |
| components/budget-payment-dialog.tsx | 8 | 9 | 1 | 7 |
| components/budget-plan.tsx | 18 | 4 | 1 | 9 |
| components/budget-print-dialog.tsx | 14 | 0 | 0 | 4 |
| components/budget-protocols.tsx | 9 | 3 | 1 | 4 |
| components/budget-trash.tsx | 1 | 0 | 0 | 0 |
| components/budget-tree.tsx | 7 | 0 | 0 | 3 |
| components/cad-viewer.tsx | 3 | 0 | 0 | 0 |
| components/cadcam-panel.tsx | 17 | 12 | 2 | 15 |
| components/calendar-sources.tsx | 3 | 2 | 0 | 2 |
| components/call-lists.tsx | 4 | 1 | 1 | 2 |
| components/camera-button.tsx | 0 | 1 | 0 | 0 |
| components/capture-link.tsx | 9 | 0 | 0 | 0 |
| components/cash-register.tsx | 16 | 4 | 0 | 6 |
| components/clima-encabezado.tsx | 1 | 1 | 0 | 1 |
| components/clinic-dialog.tsx | 5 | 9 | 0 | 3 |
| components/clinical-dictation.tsx | 37 | 36 | 9 | 19 |
| components/clinical-guidance.tsx | 2 | 0 | 0 | 1 |
| components/clinical-module-menu.tsx | 2 | 0 | 0 | 1 |
| components/clinical-voice-assistant.tsx | 7 | 1 | 0 | 0 |
| components/code-scanner.tsx | 2 | 1 | 0 | 1 |
| components/configuracion-panel.tsx | 3 | 2 | 0 | 2 |
| components/consent-signing.tsx | 8 | 5 | 0 | 3 |
| components/consent-template-picker.tsx | 2 | 0 | 0 | 2 |
| components/contact-dialog.tsx | 5 | 1 | 0 | 3 |
| components/contact-inbox.tsx | 6 | 1 | 0 | 5 |
| components/controls-section.tsx | 1 | 0 | 0 | 1 |
| components/country-phone-input.tsx | 0 | 1 | 1 | 0 |
| components/create-prestacion-dialog.tsx | 3 | 5 | 2 | 3 |
| components/cut-offer.tsx | 4 | 0 | 0 | 2 |
| components/dashboard-panel.tsx | 3 | 0 | 3 | 0 |
| components/dental-numbering-settings.tsx | 1 | 0 | 0 | 1 |
| components/dictation-health-panel.tsx | 1 | 0 | 0 | 0 |
| components/document-dictation.tsx | 3 | 0 | 0 | 2 |
| components/documentation-panel.tsx | 22 | 7 | 3 | 8 |
| components/endo-visual.tsx | 4 | 0 | 0 | 1 |
| components/endodontics.tsx | 18 | 25 | 16 | 22 |
| components/equipo-panel.tsx | 13 | 1 | 3 | 4 |
| components/evolution-annul.tsx | 7 | 6 | 0 | 7 |
| components/evolution-changes-sheet.tsx | 6 | 0 | 0 | 3 |
| components/evolution-history.tsx | 7 | 2 | 1 | 4 |
| components/evolution-lines.tsx | 4 | 2 | 4 | 8 |
| components/evolution-rail.tsx | 7 | 0 | 0 | 0 |
| components/finance-dashboard.tsx | 5 | 1 | 1 | 2 |
| components/finance-panel.tsx | 10 | 5 | 1 | 3 |
| components/global-dictation.tsx | 11 | 8 | 0 | 10 |
| components/google-drive-backup.tsx | 1 | 0 | 0 | 1 |
| components/gpt-live-panel.tsx | 37 | 7 | 1 | 4 |
| components/help-panel.tsx | 5 | 1 | 0 | 2 |
| components/image-lienzo.tsx | 14 | 0 | 0 | 1 |
| components/implant-sheet.tsx | 24 | 10 | 1 | 9 |
| components/implantology.tsx | 13 | 14 | 5 | 11 |
| components/improvement-panel.tsx | 1 | 0 | 0 | 0 |
| components/inbox-senders.tsx | 4 | 2 | 0 | 0 |
| components/inbox-upload.tsx | 4 | 1 | 0 | 4 |
| components/indicadores-ticker.tsx | 0 | 1 | 0 | 1 |
| components/intake-alert-banner.tsx | 3 | 0 | 0 | 2 |
| components/inventory-panel.tsx | 10 | 10 | 2 | 9 |
| components/medication-search.tsx | 0 | 1 | 0 | 0 |
| components/next-controls.tsx | 12 | 6 | 2 | 7 |
| components/niza-allocation-panel.tsx | 6 | 4 | 0 | 2 |
| components/niza-developer-panel.tsx | 3 | 0 | 0 | 2 |
| components/niza-diagnostic-history.tsx | 1 | 0 | 0 | 1 |
| components/niza-diagnostic-recovery.tsx | 3 | 0 | 0 | 1 |
| components/niza-diagnostics.tsx | 4 | 0 | 0 | 1 |
| components/niza-voice-models-panel.tsx | 3 | 4 | 4 | 5 |
| components/note-dialog.tsx | 3 | 2 | 0 | 2 |
| components/odontogram-date-bar.tsx | 2 | 0 | 0 | 1 |
| components/odontogram.tsx | 21 | 1 | 6 | 13 |
| components/orthodontics.tsx | 10 | 20 | 4 | 9 |
| components/patient-alerts-bar.tsx | 8 | 2 | 0 | 0 |
| components/patient-document-field.tsx | 0 | 1 | 1 | 1 |
| components/patient-images.tsx | 8 | 4 | 2 | 5 |
| components/patient-import-panel.tsx | 5 | 2 | 1 | 3 |
| components/patient-intake-dialog.tsx | 5 | 1 | 0 | 2 |
| components/patient-intake-public-dialog.tsx | 5 | 0 | 0 | 1 |
| components/patient-intake-sends-dialog.tsx | 2 | 0 | 0 | 0 |
| components/patient-payments-tab.tsx | 8 | 1 | 2 | 4 |
| components/patient-profile-fields.tsx | 5 | 11 | 6 | 7 |
| components/patient-search.tsx | 4 | 1 | 0 | 1 |
| components/patient-timeline.tsx | 5 | 1 | 1 | 3 |
| components/patient-toolbar.tsx | 2 | 0 | 0 | 1 |
| components/payment-link-panel.tsx | 5 | 1 | 2 | 4 |
| components/payment-links-settings.tsx | 2 | 1 | 0 | 2 |
| components/perio-arch.tsx | 2 | 1 | 0 | 1 |
| components/perio-dictation.tsx | 5 | 1 | 0 | 1 |
| components/perio-guide.tsx | 15 | 1 | 0 | 3 |
| components/perio-live-readout.tsx | 8 | 0 | 0 | 2 |
| components/perio-tooth-modal.tsx | 3 | 0 | 0 | 0 |
| components/periodontogram.tsx | 2 | 4 | 7 | 6 |
| components/personal-glossary-panel.tsx | 2 | 1 | 0 | 0 |
| components/pharmacology-regimen-editor.tsx | 2 | 2 | 0 | 1 |
| components/pharmacology-review-card.tsx | 1 | 0 | 0 | 1 |
| components/pharmacology-transfer-card.tsx | 2 | 2 | 0 | 2 |
| components/pharmacology-validation-panel.tsx | 4 | 6 | 1 | 3 |
| components/predictive-input.tsx | 0 | 1 | 0 | 1 |
| components/prestador-card.tsx | 2 | 3 | 0 | 1 |
| components/prestadores-review.tsx | 3 | 0 | 0 | 0 |
| components/priority.tsx | 8 | 4 | 1 | 5 |
| components/professional-registration.tsx | 1 | 5 | 3 | 6 |
| components/professional-title.tsx | 0 | 0 | 1 | 1 |
| components/professionals-panel.tsx | 7 | 5 | 1 | 2 |
| components/profile-dialog.tsx | 4 | 5 | 3 | 5 |
| components/quick-budget-dialog.tsx | 6 | 1 | 1 | 4 |
| components/radiograph-canvas.tsx | 2 | 0 | 0 | 1 |
| components/radiograph-review.tsx | 4 | 0 | 0 | 0 |
| components/received-imaging.tsx | 12 | 11 | 5 | 3 |
| components/recent-patients-dropdown.tsx | 1 | 0 | 0 | 1 |
| components/reminders.tsx | 27 | 6 | 1 | 7 |
| components/report-review.tsx | 2 | 5 | 0 | 0 |
| components/signature-editor.tsx | 9 | 3 | 0 | 5 |
| components/speakdent-print-settings.tsx | 3 | 1 | 1 | 1 |
| components/speakdent-usage-dashboard.tsx | 1 | 0 | 1 | 2 |
| components/stage-dictation.tsx | 6 | 0 | 0 | 1 |
| components/stamp-placement.tsx | 8 | 4 | 0 | 5 |
| components/today-panel.tsx | 6 | 1 | 0 | 3 |
| components/tooth-3d-modal.tsx | 5 | 0 | 1 | 4 |
| components/tooth-dictation.tsx | 22 | 4 | 0 | 10 |
| components/tooth-evolve.tsx | 8 | 6 | 19 | 26 |
| components/tooth-story.tsx | 3 | 0 | 0 | 2 |
| components/tooth-timeline.tsx | 8 | 6 | 2 | 0 |
| components/tramo-fields.tsx | 0 | 2 | 0 | 0 |
| components/ui/alert-dialog.tsx | 2 | 0 | 0 | 2 |
| components/ui/attachment.tsx | 1 | 0 | 0 | 1 |
| components/ui/combobox.tsx | 1 | 0 | 0 | 1 |
| components/ui/dialog.tsx | 1 | 0 | 0 | 0 |
| components/ui/input-group.tsx | 1 | 2 | 0 | 3 |
| components/ui/input.tsx | 0 | 1 | 0 | 1 |
| components/ui/message-scroller.tsx | 1 | 0 | 0 | 1 |
| components/ui/native-select.tsx | 0 | 0 | 1 | 1 |
| components/ui/sidebar.tsx | 2 | 1 | 0 | 2 |
| components/ui/textarea.tsx | 0 | 1 | 0 | 1 |
| components/waiting-room.tsx | 8 | 3 | 1 | 3 |
| components/zone-picker.tsx | 7 | 2 | 0 | 3 |

## Verificación y límites

La prueba de navegador monta Home y el panel React en Chromium. Los turnos escritos usan el chat. La voz usa eventos de transcripción y herramientas simulados. Se interceptan todas las solicitudes. Se prueban la lectura de anamnesis sin navegar, la preparación sin ventanas, la corrección de precio y la separación de fichas en ambos tamaños. En móvil se muestra el borrador por petición. En escritorio se comprueban guardado único, relectura y correo con confirmación. Desde Inicio se consulta periodoncia de otra ficha y se corrige una medición tras confirmar. En ficha se comprueba un examen nuevo. Los formularios repetidos se prueban con HTML de prueba. NIZA_MODULES=1 activa el recorrido de navegación con servicios simulados. La navegación no valida cada acción del módulo.

Siguen pendientes la voz acústica, la selección de llamadas por el modelo real, los permisos de cada cuenta en producción, la entrega externa y el recorrido interactivo de cada control. WhatsApp prepara el mensaje. El dispositivo debe autorizar los archivos e impresoras. Los módulos que necesitan una ficha visible pueden pedir al profesional que la abra.

Para regenerar, ejecutar `node --experimental-strip-types scripts/niza-coverage.mjs`. Para navegador, compilar primero y ejecutar `node scripts/test-niza-browser.mjs` con esbuild, playwright-core y CHROMIUM configurado.
