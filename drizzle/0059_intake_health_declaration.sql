-- Declaración de salud del preingreso (prototipo): JSON con las respuestas sí/no, detalle, embarazo, firma simple y fecha.
ALTER TABLE `patient_intake_links` ADD COLUMN `submitted_health` text;
